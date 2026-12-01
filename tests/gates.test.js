import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createState } from "../lib/state.js";
import {
  checkEditAllowed,
  isTestPath,
  validateArtifact,
  validateBrowserEvidence,
} from "../lib/gates.js";

function temp() {
  return mkdtempSync(join(tmpdir(), "factory-gates-"));
}

test("blocks all edits when no ticket exists", () => {
  const verdict = checkEditAllowed(null, "src/cart.js", process.cwd());
  assert.equal(verdict.allow, false);
  assert.match(verdict.reason, /No active factory ticket/);
});

test("blocks direct writes to the state file in every stage", () => {
  for (const stage of ["FIX", "VERIFY", "REVIEW", "RETRO"]) {
    const state = createState("cart bug");
    state.stage = stage;
    const verdict = checkEditAllowed(state, ".factory/state.json", process.cwd());
    assert.equal(verdict.allow, false, stage);
    assert.match(verdict.reason, /managed by the factory_state tool/);
  }
});

test("blocks every edit when state is tampered", () => {
  const state = createState("cart bug");
  state.stage = "FIX";
  state.tampered = true;
  const verdict = checkEditAllowed(state, "src/cart.js", process.cwd());
  assert.equal(verdict.allow, false);
  assert.match(verdict.reason, /integrity check/);
});

test("blocks source and test edits during TRIAGE and SPEC", () => {
  const state = createState("cart bug");
  assert.equal(checkEditAllowed(state, "src/cart.js", process.cwd()).allow, false);
  state.stage = "SPEC";
  assert.equal(checkEditAllowed(state, "test/cart.test.js", process.cwd()).allow, false);
});

test("allows test files but blocks source during RED_TEST", () => {
  const state = createState("cart bug");
  state.stage = "RED_TEST";
  assert.equal(checkEditAllowed(state, "test/cart.test.js", process.cwd()).allow, true);
  assert.equal(checkEditAllowed(state, "src/cart.js", process.cwd()).allow, false);
});

test("allows source edits during FIX", () => {
  const state = createState("cart bug");
  state.stage = "FIX";
  assert.equal(checkEditAllowed(state, "src/cart.js", process.cwd()).allow, true);
});

test("locks source but allows factory artifacts during VERIFY", () => {
  const state = createState("cart bug");
  state.stage = "VERIFY";
  assert.equal(checkEditAllowed(state, "src/cart.js", process.cwd()).allow, false);
  assert.equal(checkEditAllowed(state, ".factory/review.md", process.cwd()).allow, true);
});

test("recognizes common test paths", () => {
  assert.equal(isTestPath("test/cart.test.js"), true);
  assert.equal(isTestPath("src/__tests__/cart.js"), true);
  assert.equal(isTestPath("src/cart.js"), false);
});

test("validates browser evidence and artifacts", () => {
  const cwd = temp();
  try {
    mkdirSync(join(cwd, ".factory"), { recursive: true });
    writeFileSync(join(cwd, ".factory", "review.md"), "no blocking findings\n");
    assert.equal(validateArtifact(".factory/review.md", "Review", cwd).ok, true);
    assert.equal(validateArtifact(".factory/missing.md", "Review", cwd).ok, false);
    writeFileSync(join(cwd, "shot.png"), "not really a png");
    assert.equal(
      validateBrowserEvidence({ url: "http://127.0.0.1:4310", screenshot: "shot.png" }, cwd).ok,
      true,
    );
    assert.equal(
      validateBrowserEvidence({ url: "not-a-url", screenshot: "shot.png" }, cwd).ok,
      false,
    );
    assert.equal(
      validateBrowserEvidence({ url: "http://127.0.0.1:4310", screenshot: "missing.png" }, cwd).ok,
      false,
    );
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
