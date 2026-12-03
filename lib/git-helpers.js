import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, lstatSync, openSync, readFileSync, readlinkSync, readSync, statSync } from "node:fs";
import { join } from "node:path";
import { isProtectedPath, isTestPath } from "./gates.js";

function git(cwd, args, required = false) {
  try {
    return execFileSync("git", args, {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 15000,
      maxBuffer: 32 * 1024 * 1024,
    });
  } catch {
    if (required) throw new Error(`Git ${args[0]} could not produce review evidence.`);
    return null;
  }
}

function splitZ(value) {
  return String(value || "")
    .split("\0")
    .map((item) => item.trim())
    .filter(Boolean);
}

export function currentHead(cwd) {
  return git(cwd, ["rev-parse", "HEAD"])?.trim() || null;
}

export function dirtyFiles(cwd) {
  const raw = git(cwd, ["status", "--porcelain=v1", "-z", "--find-renames"]);
  if (!raw) return [];
  const parts = raw.split("\0");
  const files = [];
  for (let index = 0; index < parts.length; index += 1) {
    const entry = parts[index];
    if (!entry || entry.length < 4) continue;
    const status = entry.slice(0, 2);
    const path = entry.slice(3);
    if (status[0] === "R" || status[0] === "C") {
      files.push(path);
      index += 1; // skip the old path
      continue;
    }
    if (path) files.push(path);
  }
  return files;
}

export function changedFiles(cwd, baseSha, baselineDirty = [], required = false) {
  const files = new Set();
  const diffArgs = baseSha
    ? ["diff", "--name-only", "-z", "--no-renames", "--relative", baseSha, "--"]
    : ["diff", "--name-only", "-z", "--no-renames", "--relative", "--"];
  for (const file of splitZ(git(cwd, diffArgs, required))) files.add(file);
  if (!baseSha) {
    for (const file of splitZ(git(cwd, ["diff", "--cached", "--name-only", "-z", "--no-renames", "--relative"], required))) {
      files.add(file);
    }
  }
  for (const file of splitZ(git(cwd, ["ls-files", "--others", "--exclude-standard", "-z"], required))) {
    files.add(file);
  }
  const baseline = new Set(baselineDirty.map((file) => String(file).replace(/\\/g, "/")));
  return [...files]
    .map((file) => file.replace(/\\/g, "/"))
    .filter((file) => !baseline.has(file))
    .filter((file) => !/(^|\/)\.factory(\/|$)/.test(file));
}

export function diffStat(cwd, baseSha) {
  if (!baseSha) return "";
  return (git(cwd, ["diff", "--stat", baseSha, "--"]) || "").trim();
}

const SOURCE_OR_DOC = /\.(?:[cm]?[jt]sx?|py|rb|rs|go|sh|ps1|css|html|vue|svelte|md|mdx)$/i;
const SENSITIVE_NAME = /(?:^|[\/._-])(?:env|auth|tokens?|credentials?|secrets?|(?:private|signing)[_-]?key)(?:[\/._-]|$)/i;

function fileExcerpt(cwd, file, limit) {
  if (!SOURCE_OR_DOC.test(file) || SENSITIVE_NAME.test(file) || isProtectedPath(file, cwd)) return "[content omitted]";
  const path = join(cwd, file);
  try {
    if (!lstatSync(path).isFile()) return "[not a regular file]";
    const buffer = Buffer.alloc(limit);
    const fd = openSync(path, "r");
    try {
      const bytes = buffer.subarray(0, readSync(fd, buffer));
      return bytes.includes(0) ? "[binary file]" : bytes.toString("utf8");
    } finally {
      closeSync(fd);
    }
  } catch {
    return "[file unavailable]";
  }
}

export function diffExcerpt(cwd, baseSha, limit = 5000, required = false) {
  const untracked = splitZ(git(cwd, ["ls-files", "--others", "--exclude-standard", "-z"], required))
    .filter((file) => !/(^|\/)\.factory(\/|$)/.test(file));
  const extraLimit = untracked.length ? Math.floor(limit / 3) : 0;
  const trackedLimit = limit - extraLimit;
  const tracked = git(cwd, ["diff", "--no-ext-diff", "--no-textconv", "--unified=1", ...(baseSha ? [baseSha] : ["HEAD"]), "--"], required) || "";
  let excerpts = "";
  for (const file of untracked) {
    const header = `\nUntracked: ${JSON.stringify(file)}\n`;
    const room = extraLimit - excerpts.length - header.length;
    if (room <= 0) break;
    excerpts += header + fileExcerpt(cwd, file, Math.min(2000, room)).slice(0, room);
  }
  return tracked.slice(0, trackedLimit) + excerpts;
}

/** Detect path and content changes, including same-name edits during review. */
export function reviewFingerprint(cwd, baseSha) {
  const hash = createHash("sha256");
  const files = changedFiles(cwd, baseSha, [], true).sort();
  const buffer = Buffer.alloc(64 * 1024);
  for (const file of files) {
    const path = join(cwd, file);
    hash.update(JSON.stringify(file));
    let stat;
    try {
      stat = lstatSync(path);
    } catch (error) {
      if (error?.code !== "ENOENT") throw error;
    }
    if (stat?.isSymbolicLink()) {
      hash.update(readlinkSync(path));
    } else if (stat?.isFile()) {
      hash.update(String(stat.mode));
      const fd = openSync(path, "r");
      try {
        for (let read; (read = readSync(fd, buffer)) > 0;) hash.update(buffer.subarray(0, read));
      } finally {
        closeSync(fd);
      }
    }
    hash.update("\0");
  }
  return hash.digest("hex");
}

const SUSPICIOUS_TEST_CHANGE =
  /\.(skip|only)\(|\bxit\(|\bxdescribe\(|@pytest\.mark\.(skip|skipif|xfail)|unittest\.skip|\bt\.Skip\(|\bit\.skip\(|\bdescribe\.skip\(|\bxtest\(|\bfit\(|\bfdescribe\(|test\.todo|\bit\.todo\(|\bpytest\.skip\(|\btest\.fixme\(|#\[ignore\]/i;

function diffTarget(line) {
  return String(line || "")
    .replace(/\\/g, "/")
    .replace(/^b\//, "")
    .replace(/\t.*$/, "")
    .trim();
}

/**
 * Git args stay constant-size: the whole diff is fetched once and filtered to
 * the test files here, so a large change list cannot overflow the OS command line.
 */
export function testTampering(cwd, baseSha, files = []) {
  const tests = new Set(files.filter((file) => isTestPath(file)).map((file) => file.replace(/\\/g, "/")));
  const findings = [];
  if (tests.size === 0) return findings;

  const diff = baseSha
    ? git(cwd, ["diff", "--unified=0", "--no-renames", "--relative", baseSha]) || ""
    : "";
  let current = null;
  for (const line of diff.split(/\r?\n/)) {
    if (line.startsWith("+++ ")) {
      current = diffTarget(line.slice(4));
      continue;
    }
    if (!current || !tests.has(current)) continue;
    if (line.startsWith("+") && !line.startsWith("+++") && SUSPICIOUS_TEST_CHANGE.test(line)) {
      findings.push(`Suspicious test change: ${line.slice(0, 160)}`);
    }
  }

  const untracked = new Set(splitZ(git(cwd, ["ls-files", "--others", "--exclude-standard", "-z"])));
  for (const file of tests) {
    if (!untracked.has(file)) continue;
    try {
      if (!statSync(`${cwd}/${file}`).isFile()) continue;
      const body = readFileSync(`${cwd}/${file}`, "utf8");
      if (SUSPICIOUS_TEST_CHANGE.test(body)) findings.push(`Suspicious new test file: ${file}`);
    } catch {
      // ignore unreadable files; the gate will still see the path
    }
  }

  const status = baseSha
    ? git(cwd, ["diff", "--name-status", "--no-renames", "--relative", baseSha]) || ""
    : "";
  for (const line of status.split(/\r?\n/)) {
    const match = line.match(/^D\s+(.+)$/);
    if (match && tests.has(match[1].trim())) findings.push(`Test file deleted: ${match[1].trim()}`);
  }
  return findings;
}
