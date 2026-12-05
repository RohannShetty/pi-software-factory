import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { changedFiles, currentHead, diffExcerpt, dirtyFiles, fileFingerprints, reviewFingerprint, testTampering } from "../lib/git-helpers.js";

function git(cwd, args) {
  return execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
}

function repo() {
  const cwd = mkdtempSync(join(tmpdir(), "factory-git-"));
  git(cwd, ["init", "-q"]);
  git(cwd, ["config", "user.email", "test@example.com"]);
  git(cwd, ["config", "user.name", "Test"]);
  mkdirSync(join(cwd, "src"), { recursive: true });
  mkdirSync(join(cwd, "test"), { recursive: true });
  mkdirSync(join(cwd, "public"), { recursive: true });
  writeFileSync(join(cwd, "src", "cart.js"), "export const total = 1;\n");
  writeFileSync(join(cwd, "test", "cart.test.js"), "test('ok', () => {});\n");
  writeFileSync(join(cwd, "public", "index.html"), "<html></html>\n");
  git(cwd, ["add", "."]);
  git(cwd, ["commit", "-qm", "init"]);
  return cwd;
}

test("the library does not shadow the Windows git command", () => {
  // cmd.exe searches the current directory and PATHEXT before Git on PATH.
  assert.equal(existsSync(new URL("../lib/git.js", import.meta.url)), false);
});

test("review diff includes staged content before a Git repo has its first commit", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "factory-unborn-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  git(cwd, ["init", "-q"]);
  writeFileSync(join(cwd, "new.js"), "export const stagedBeforeHead = true;\n");
  git(cwd, ["add", "new.js"]);
  assert.equal(currentHead(cwd), null);
  assert.match(diffExcerpt(cwd, null, 1024, true), /stagedBeforeHead/);
});

test("untracked content enters the review brief and changes its fingerprint", (t) => {
  const cwd = repo();
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const base = currentHead(cwd);
  const file = join(cwd, "src", "new.js");
  writeFileSync(file, "export const fresh = true;\n" + "x".repeat(5000));
  const brief = diffExcerpt(cwd, base, 1024, true);
  assert.match(brief, /Untracked: "src\/new\.js"/);
  assert.match(brief, /export const fresh/);
  assert.ok(brief.length <= 1024);
  const first = reviewFingerprint(cwd, base);
  writeFileSync(file, "export const fresh = false;\n" + "x".repeat(5000));
  assert.notEqual(first, reviewFingerprint(cwd, base));
});

test("untracked credential files are named but their contents are not sent", (t) => {
  const cwd = repo();
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  for (const name of [".env.local", "credentials.json", "private-key.pem", "src/secrets.js"]) {
    writeFileSync(join(cwd, name), "synthetic-marker-not-for-the-brief");
  }
  const brief = diffExcerpt(cwd, currentHead(cwd), 6000, true);
  assert.match(brief, /Untracked: "credentials\.json"/);
  assert.doesNotMatch(brief, /synthetic-marker-not-for-the-brief/);
});

test("tracked sensitive diffs are redacted from the review brief", (t) => {
  const cwd = repo();
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  writeFileSync(join(cwd, ".env.local"), "TRACKED_OLD_VALUE=1\n");
  git(cwd, ["add", ".env.local"]);
  git(cwd, ["commit", "-qm", "tracked env"]);
  const base = currentHead(cwd);
  writeFileSync(join(cwd, ".env.local"), "TRACKED_NEW_SECRET_MARKER=2\n");
  const brief = diffExcerpt(cwd, base, 6000, true);
  assert.doesNotMatch(brief, /TRACKED_NEW_SECRET_MARKER/);
  assert.doesNotMatch(brief, /TRACKED_OLD_VALUE/);
  assert.doesNotMatch(brief, /\.env\.local/);
});

test("changedFiles sees committed UI changes after the base commit", () => {
  const cwd = repo();
  try {
    const base = currentHead(cwd);
    writeFileSync(join(cwd, "public", "index.html"), "<html>changed</html>\n");
    git(cwd, ["add", "."]);
    git(cwd, ["commit", "-qm", "ui"]);
    assert.deepEqual(changedFiles(cwd, base), ["public/index.html"]);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("baseline dirty files are subtracted", () => {
  const cwd = repo();
  try {
    const base = currentHead(cwd);
    writeFileSync(join(cwd, "scratch.txt"), "pre-existing\n");
    const baseline = dirtyFiles(cwd);
    const fingerprints = fileFingerprints(cwd, baseline);
    writeFileSync(join(cwd, "src", "cart.js"), "export const total = 2;\n");
    assert.deepEqual(changedFiles(cwd, base, [], true, fingerprints), ["src/cart.js"]);
    writeFileSync(join(cwd, "scratch.txt"), "changed after the spec\n");
    assert.deepEqual(changedFiles(cwd, base, [], true, fingerprints).sort(), ["scratch.txt", "src/cart.js"]);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("tracks the new path of a rename in dirtyFiles", () => {
  const cwd = repo();
  try {
    writeFileSync(join(cwd, "src", "new-cart.js"), "export const total = 1;\n");
    rmSync(join(cwd, "src", "cart.js"));
    git(cwd, ["add", "-A"]);
    const dirty = dirtyFiles(cwd);
    assert.ok(dirty.includes("src/new-cart.js"), dirty.join(", "));
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("tamper checks survive a changed-file list larger than the OS command line", () => {
  const cwd = repo();
  try {
    const names = [];
    for (let index = 0; index < 500; index += 1) {
      const name = `case-${String(index).padStart(3, "0")}-${"x".repeat(70)}.test.js`;
      names.push(name);
      writeFileSync(join(cwd, "test", name), "test('ok', () => {});\n");
    }
    git(cwd, ["add", "-A"]);
    git(cwd, ["commit", "-qm", "many tests"]);
    const base = currentHead(cwd);
    for (const name of names) rmSync(join(cwd, "test", name));
    const changed = changedFiles(cwd, base);
    assert.equal(changed.length, names.length);
    const findings = testTampering(cwd, base, changed);
    assert.equal(findings.filter((item) => item.startsWith("Test file deleted:")).length, names.length);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("detects test skips and deletions", () => {
  const cwd = repo();
  try {
    const base = currentHead(cwd);
    writeFileSync(join(cwd, "test", "cart.test.js"), "test.skip('ok', () => {});\n");
    const changed = changedFiles(cwd, base);
    const findings = testTampering(cwd, base, changed);
    assert.ok(findings.some((item) => /skip/i.test(item)), findings.join("\n"));
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
