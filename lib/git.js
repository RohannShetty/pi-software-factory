import { execFileSync } from "node:child_process";
import { isTestPath } from "./gates.js";

function git(cwd, args) {
  try {
    return execFileSync("git", args, {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 15000,
    });
  } catch {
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
  const raw = git(cwd, ["status", "--porcelain=v1", "-z"]);
  if (!raw) return [];
  const parts = raw.split("\0");
  const files = [];
  for (let index = 0; index < parts.length; index += 1) {
    const entry = parts[index];
    if (!entry || entry.length < 4) continue;
    const status = entry.slice(0, 2);
    const path = entry.slice(3);
    if (status[0] === "R" || status[0] === "C") {
      const next = parts[index + 1];
      if (next) {
        files.push(next);
        index += 1;
      } else {
        files.push(path);
      }
      continue;
    }
    if (path) files.push(path);
  }
  return files;
}

export function changedFiles(cwd, baseSha, baselineDirty = []) {
  const files = new Set();
  const diffArgs = baseSha
    ? ["diff", "--name-only", "-z", baseSha, "--"]
    : ["diff", "--name-only", "-z", "--"];
  for (const file of splitZ(git(cwd, diffArgs))) files.add(file);
  for (const file of splitZ(git(cwd, ["ls-files", "--others", "--exclude-standard", "-z"]))) {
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

export function diffExcerpt(cwd, baseSha, limit = 5000) {
  if (!baseSha) return "";
  const value = git(cwd, ["diff", "--unified=1", baseSha, "--"]) || "";
  if (value.length <= limit) return value;
  return `${value.slice(0, limit)}\n... truncated ...`;
}

export function testTampering(cwd, baseSha, files = []) {
  const tests = files.filter((file) => isTestPath(file));
  const findings = [];
  if (!baseSha || tests.length === 0) return findings;

  const diff = git(cwd, ["diff", "--unified=0", baseSha, "--", ...tests]) || "";
  const suspicious = /\.(skip|only)\(|\bxit\(|\bxdescribe\(|@pytest\.mark\.(skip|xfail)|unittest\.skip|\bt\.Skip\(/i;
  for (const line of diff.split(/\r?\n/)) {
    if (line.startsWith("+") && !line.startsWith("+++") && suspicious.test(line)) {
      findings.push(`Suspicious test change: ${line.slice(0, 160)}`);
    }
  }

  const status = git(cwd, ["diff", "--name-status", baseSha, "--", ...tests]) || "";
  for (const line of status.split(/\r?\n/)) {
    if (/^D\s/.test(line)) findings.push(`Test file deleted: ${line.slice(2)}`);
  }
  return findings;
}
