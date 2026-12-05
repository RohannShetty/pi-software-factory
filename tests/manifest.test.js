import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));

test("distribution docs do not advertise the unpublished npm install or optional gateways", () => {
  for (const path of ["README.md", "docs/QUICKSTART.md", "docs/REFERENCES.md", "docs/RELEASING.md"]) {
    const body = readFileSync(join(root, path), "utf8");
    assert.doesNotMatch(body, /pi\s+install\s+npm:pi-software-factory-gated|npmjs\.com\/package\/pi-software-factory-gated|ai-gateway\.vercel\.sh/i, path);
  }
});

test("the operator manual and release metadata describe the same package", () => {
  const readme = readFileSync(join(root, "README.md"), "utf8");
  const changelog = readFileSync(join(root, "CHANGELOG.md"), "utf8");
  const lock = JSON.parse(readFileSync(join(root, "package-lock.json"), "utf8"));
  assert.equal(lock.version, manifest.version);
  assert.equal(lock.packages[""].version, manifest.version);
  assert.ok(changelog.includes(`## [${manifest.version}]`));
  const quickstart = readFileSync(join(root, "docs", "QUICKSTART.md"), "utf8");
  assert.ok(quickstart.includes(`pi-software-factory@v${manifest.version}`));
  assert.ok(readme.includes(`pi install git:github.com/RohannShetty/pi-software-factory@v${manifest.version}`));
  for (const section of ["Install", "Quick start", "Commands", "Configuration", "How it works", "Module map", "Troubleshooting"]) {
    assert.ok(readme.includes(`## ${section}\n`) || readme.includes(`## ${section}\r\n`), section);
  }
});

test("the release job waits for the shared CI matrix", () => {
  const ci = readFileSync(join(root, ".github/workflows/ci.yml"), "utf8");
  const release = readFileSync(join(root, ".github/workflows/release.yml"), "utf8");
  assert.match(ci, /^  workflow_call:/m);
  assert.match(ci, /node: \[22, 24, 26\]/);
  assert.match(release, /verify:\s*\r?\n\s+uses: \.\/\.github\/workflows\/ci\.yml/);
  assert.match(release, /release:\s*\r?\n\s+needs: verify/);
});

test("manifest paths exist", () => {
  for (const path of manifest.pi.extensions || []) {
    assert.ok(existsSync(join(root, path)), `extension exists: ${path}`);
  }
  for (const path of manifest.pi.skills || []) {
    assert.ok(existsSync(join(root, path, "SKILL.md")), `skill exists: ${path}`);
  }
  for (const path of manifest.pi.prompts || []) {
    assert.ok(typeof path === "string" && path.length > 0, "prompt path is a string");
  }
});

test("skill names are unique", () => {
  const names = new Map();
  for (const path of manifest.pi.skills || []) {
    const body = readFileSync(join(root, path, "SKILL.md"), "utf8").replace(/\r\n/g, "\n");
    const match = body.match(/^---\n([\s\S]*?)\n---/);
    assert.ok(match, `frontmatter exists: ${path}`);
    const nameLine = match[1].split("\n").find((line) => line.startsWith("name:"));
    assert.ok(nameLine, `name exists: ${path}`);
    const name = nameLine.slice(5).trim();
    assert.ok(!names.has(name), `duplicate skill name ${name}: ${path} and ${names.get(name)}`);
    names.set(name, path);
  }
});

test("vendored skills are recorded with a commit and license", () => {
  const dir = join(root, "skills", "vendor", "mattpocock");
  const readme = readFileSync(join(dir, "README.md"), "utf8");
  assert.match(readme, /fe3b143d813e0d9f0b22531e4e4c5f239745d643/);
  assert.match(readme, /MIT/);
  assert.ok(existsSync(join(dir, "LICENSE")));
  assert.ok(existsSync(join(dir, "in-progress", "software-factory", "SKILL.md")));

  const vendored = JSON.parse(readFileSync(join(dir, "VENDORED.json"), "utf8"));
  assert.equal(vendored.commit, "fe3b143d813e0d9f0b22531e4e4c5f239745d643");
  assert.equal(vendored.license, "MIT");
  assert.equal(vendored.skills.length, 18);
  for (const relative of vendored.skills) {
    assert.ok(existsSync(join(dir, relative, "SKILL.md")), `vendored skill: ${relative}`);
  }
});
