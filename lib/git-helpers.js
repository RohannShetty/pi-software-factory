import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, lstatSync, openSync, readFileSync, readlinkSync, readSync, statSync } from "node:fs";
import { join } from "node:path";
import { isProtectedPath, isTestPath } from "./gates.js";

function git(cwd, args, required = false) {
  try {
    return execFileSync("git", ["-c", "core.quotePath=false", ...args], {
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
    .filter(Boolean);
}

export function currentHead(cwd) {
  return git(cwd, ["rev-parse", "HEAD"])?.trim() || null;
}

export function dirtyFiles(cwd) {
  const raw = git(cwd, ["status", "--porcelain=v1", "-z", "--find-renames"]);
  if (!raw) return [];
  const prefix = (git(cwd, ["rev-parse", "--show-prefix"]) || "").replace(/\r?\n$/, "");
  const parts = raw.split("\0");
  const files = [];
  for (let index = 0; index < parts.length; index += 1) {
    const entry = parts[index];
    if (!entry || entry.length < 4) continue;
    const status = entry.slice(0, 2);
    const path = entry.slice(3);
    if (status[0] === "R" || status[0] === "C") index += 1;
    if (path && path.startsWith(prefix)) files.push(path.slice(prefix.length));
  }
  return files;
}

function diffParts(cwd, baseSha, flags, required) {
  const run = (extra) => git(cwd, ["diff", "--no-ext-diff", "--no-textconv", "--no-renames", "--relative", ...flags, ...extra, "--"], required) || "";
  return baseSha ? [run([baseSha])] : [run([]), run(["--cached"])];
}

export function changedFiles(cwd, baseSha, baselineDirty = [], required = false, baselineFingerprints = null) {
  const files = new Set(diffParts(cwd, baseSha, ["--name-only", "-z"], required).flatMap(splitZ));
  for (const file of splitZ(git(cwd, ["ls-files", "--others", "--exclude-standard", "-z"], required))) files.add(file);
  const candidates = [...files].map((file) => file.replace(/\\/g, "/")).filter((file) => !/(^|\/)\.factory(\/|$)/.test(file));
  if (!baselineFingerprints) {
    const baseline = new Set(baselineDirty.map((file) => String(file).replace(/\\/g, "/")));
    return candidates.filter((file) => !baseline.has(file));
  }
  const preExisting = candidates.filter((file) => Object.hasOwn(baselineFingerprints, file));
  const current = fileFingerprints(cwd, preExisting);
  return candidates.filter((file) => !Object.hasOwn(current, file) || current[file] !== baselineFingerprints[file]);
}

export function diffStat(cwd, baseSha) {
  const files = safeTrackedFiles(cwd, baseSha, false);
  return diffForFiles(cwd, baseSha, files, ["--stat"], false).trim();
}

const SOURCE_OR_DOC = /\.(?:[cm]?[jt]sx?|py|rb|rs|go|sh|ps1|css|html|vue|svelte|md|mdx)$/i;
const SENSITIVE_NAME = /(?:^|[\/._-])(?:env|auth|tokens?|credentials?|secrets?|(?:private|signing)[_-]?key)(?:[\/._-]|$)/i;

function safeTrackedFiles(cwd, baseSha, required) {
  return diffParts(cwd, baseSha, ["--name-only", "-z"], required)
    .flatMap(splitZ)
    .map((file) => file.replace(/\\/g, "/"))
    .filter((file) => !SENSITIVE_NAME.test(file) && !isProtectedPath(file, cwd))
    .slice(0, 50);
}

function diffForFiles(cwd, baseSha, files, flags, required) {
  if (!files.length) return "";
  const args = ["diff", "--no-ext-diff", "--no-textconv", "--no-renames", ...flags, ...(baseSha ? [baseSha] : []), "--", ...files];
  if (baseSha) return git(cwd, args, required) || "";
  return [git(cwd, args, required) || "", git(cwd, [args[0], "--cached", ...args.slice(1)], required) || ""].join("\n");
}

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
  const trackedFiles = safeTrackedFiles(cwd, baseSha, required);
  const tracked = diffForFiles(cwd, baseSha, trackedFiles, ["--unified=1"], required);
  let excerpts = "";
  for (const file of untracked) {
    const header = `\nUntracked: ${JSON.stringify(file)}\n`;
    const room = extraLimit - excerpts.length - header.length;
    if (room <= 0) break;
    excerpts += header + fileExcerpt(cwd, file, Math.min(2000, room)).slice(0, room);
  }
  return tracked.slice(0, trackedLimit) + excerpts;
}

export function fileFingerprints(cwd, files) {
  const buffer = Buffer.alloc(64 * 1024);
  return Object.fromEntries(files.map((file) => {
    const path = join(cwd, file);
    const hash = createHash("sha256");
    let stat;
    try {
      stat = lstatSync(path);
    } catch (error) {
      if (error?.code !== "ENOENT") throw error;
    }
    hash.update(String(stat?.mode ?? "missing") + "\0");
    if (stat?.isSymbolicLink()) {
      hash.update(readlinkSync(path));
    } else if (stat?.isFile()) {
      const fd = openSync(path, "r");
      try {
        for (let read; (read = readSync(fd, buffer)) > 0;) hash.update(buffer.subarray(0, read));
      } finally {
        closeSync(fd);
      }
    }
    return [file, hash.digest("hex")];
  }));
}

/** Detect path and content changes, including same-name edits during review. */
export function reviewFingerprint(cwd, baseSha) {
  const files = changedFiles(cwd, baseSha, [], true).sort();
  return createHash("sha256").update(JSON.stringify(fileFingerprints(cwd, files))).digest("hex");
}

const SUSPICIOUS_TEST_CHANGE =
  /\.(skip|only)\(|\bxit\(|\bxdescribe\(|@pytest\.mark\.(skip|skipif|xfail)|unittest\.skip|\bt\.Skip\(|\bit\.skip\(|\bdescribe\.skip\(|\bxtest\(|\bfit\(|\bfdescribe\(|test\.todo|\bit\.todo\(|\bpytest\.skip\(|\btest\.fixme\(|#\[ignore\]/i;

function diffTarget(line) {
  const name = String(line || "").replace(/\t.*$/, "");
  try {
    const decoded = name.startsWith('"') ? JSON.parse(name) : name;
    return decoded.replace(/\\/g, "/").replace(/^b\//, "");
  } catch {
    throw new Error("Could not decode the Git diff path for test verification.");
  }
}

/**
 * Git args stay constant-size: the whole diff is fetched once and filtered to
 * the test files here, so a large change list cannot overflow the OS command line.
 */
export function testTampering(cwd, baseSha, files = [], required = false) {
  const tests = new Set(files.filter((file) => isTestPath(file)).map((file) => file.replace(/\\/g, "/")));
  const findings = [];
  if (tests.size === 0) return findings;

  const diff = diffParts(cwd, baseSha, ["--unified=0"], required).join("\n");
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

  const untracked = new Set(splitZ(git(cwd, ["ls-files", "--others", "--exclude-standard", "-z"], required)));
  for (const file of tests) {
    if (!untracked.has(file)) continue;
    try {
      if (!statSync(`${cwd}/${file}`).isFile()) continue;
      const body = readFileSync(`${cwd}/${file}`, "utf8");
      if (SUSPICIOUS_TEST_CHANGE.test(body)) findings.push(`Suspicious new test file: ${file}`);
    } catch {
      if (required) throw new Error("An untracked test could not be read for review.");
    }
  }

  const status = diffParts(cwd, baseSha, ["--name-status", "-z"], required).join("").split("\0");
  for (let i = 0; i + 1 < status.length; i += 2) {
    if (status[i] === "D" && tests.has(status[i + 1])) findings.push(`Test file deleted: ${status[i + 1]}`);
  }
  return findings;
}
