import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { docsStatus, initProject } from "../lib/init.js";
import { buildInitPrompt } from "../lib/prompt.js";

function temp() {
  return mkdtempSync(join(tmpdir(), "factory-init-"));
}

test("creates glossary, ADR, and project context", () => {
  const cwd = temp();
  try {
    writeFileSync(join(cwd, "package.json"), JSON.stringify({ scripts: { test: "node --test" } }));
    const result = initProject(cwd);
    assert.deepEqual(result.created.sort(), [
      "GLOSSARY.md",
      "docs/adr/0001-record-architecture-decisions.md",
      "docs/factory/CONSTRAINTS.md",
      "docs/factory/PROJECT.md",
    ]);
    assert.match(readFileSync(join(cwd, "docs", "factory", "PROJECT.md"), "utf8"), /node --test/);
    assert.match(readFileSync(join(cwd, "GLOSSARY.md"), "utf8"), /Shared language/);
    assert.match(readFileSync(join(cwd, "docs", "adr", "0001-record-architecture-decisions.md"), "utf8"), /architecture decisions/i);
    assert.deepEqual(docsStatus(cwd), { glossary: true, adr: true, project: true });
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("detects a Python uv project and UI surface", () => {
  const cwd = temp();
  try {
    writeFileSync(join(cwd, "pyproject.toml"), "[project]\nname = 'loggerhead'\n");
    writeFileSync(join(cwd, "uv.lock"), "");
    mkdirSync(join(cwd, "frontend"), { recursive: true });
    mkdirSync(join(cwd, "tests"), { recursive: true });
    const result = initProject(cwd);
    assert.equal(result.context.testCommand, "uv run pytest tests/ -q");
    assert.ok(result.context.uiDirs.includes("frontend"));
    assert.match(readFileSync(join(cwd, "docs", "factory", "PROJECT.md"), "utf8"), /uv run pytest tests\/ -q/);
    assert.match(readFileSync(join(cwd, "docs", "factory", "PROJECT.md"), "utf8"), /frontend\//);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("init prompt asks for a real interview, not templates", () => {
  const prompt = buildInitPrompt({
    created: ["GLOSSARY.md"],
    existing: [],
    context: { testCommand: "uv run pytest tests/ -q", sourceDirs: ["src"], uiDirs: ["frontend"] },
  });
  assert.match(prompt, /grilling and domain-modeling/);
  assert.match(prompt, /one question at a time/);
  assert.match(prompt, /never overwrite blindly/);
  assert.match(prompt, /uv run pytest/);
});

test("is idempotent and never overwrites user edits", () => {
  const cwd = temp();
  try {
    initProject(cwd);
    const glossary = join(cwd, "GLOSSARY.md");
    writeFileSync(glossary, "# Glossary\n\n**Cart** — user's buy intent.\n");
    const second = initProject(cwd);
    assert.equal(second.created.length, 0);
    assert.equal(second.existing.length, 4);
    assert.match(readFileSync(glossary, "utf8"), /buy intent/);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
