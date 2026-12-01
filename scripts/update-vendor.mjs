import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const vendorDir = join(root, "skills", "vendor", "mattpocock");
const metaPath = join(vendorDir, "VENDORED.json");
const repo = "https://github.com/mattpocock/skills.git";

function git(args, cwd = root) {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

function readMeta() {
  return JSON.parse(readFileSync(metaPath, "utf8"));
}

function remoteHead() {
  const line = git(["ls-remote", repo, "refs/heads/main"]);
  return line.split(/\s+/)[0];
}

const mode = process.argv.includes("--apply") ? "apply" : "check";
const meta = readMeta();
const latest = remoteHead();

console.log(`vendored: ${meta.commit}`);
console.log(`upstream: ${latest}`);

if (meta.commit === latest) {
  console.log("up to date");
  process.exit(0);
}

if (mode === "check") {
  console.log("update available: run `node scripts/update-vendor.mjs --apply`");
  process.exit(2);
}

const temp = mkdtempSync(join(tmpdir(), "matt-skills-"));
try {
  console.log("cloning upstream...");
  git(["clone", "--depth", "1", repo, temp], root);
  const commit = git(["rev-parse", "HEAD"], temp);
  const commitDate = git(["log", "-1", "--format=%cI"], temp);

  for (const relative of meta.skills) {
    const source = join(temp, "skills", relative);
    if (!existsSync(source)) {
      throw new Error(`upstream skill missing: skills/${relative}`);
    }
    cpSync(source, join(vendorDir, relative), { recursive: true, force: true });
    console.log(`copied skills/${relative}`);
  }

  cpSync(join(temp, "LICENSE"), join(vendorDir, "LICENSE"), { force: true });
  const next = {
    ...meta,
    commit,
    commitDate,
    vendoredAt: new Date().toISOString().slice(0, 10),
  };
  writeFileSync(metaPath, `${JSON.stringify(next, null, 2)}\n`, "utf8");
  console.log(`updated to ${commit}`);
} finally {
  rmSync(temp, { recursive: true, force: true });
}
