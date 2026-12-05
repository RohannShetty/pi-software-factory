import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";

process.env.FACTORY_SECRET_FILE = join(mkdtempSync(join(tmpdir(), "factory-test-secret-")), "secret");
import { join } from "node:path";
import * as factoryState from "../lib/state.js";
import {
  advance,
  createState,
  nextAction,
  readState,
  resetState,
  summary,
  writeState,
} from "../lib/state.js";

function temp() {
  return mkdtempSync(join(tmpdir(), "factory-state-"));
}

test("writes and reads state atomically", () => {
  const cwd = temp();
  try {
    const state = writeState(cwd, createState("cart bug", "total is wrong"));
    const loaded = readState(cwd);
    assert.equal(loaded.ticket.id, state.ticket.id);
    assert.equal(loaded.stage, "TRIAGE");
    assert.equal(loaded.ticket.title, "cart bug");
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("advances only along allowed transitions", () => {
  const state = createState("cart bug");
  advance(state, "SPEC", "spec done");
  advance(state, "RED_TEST", "test ready");
  advance(state, "FIX", "red recorded");
  assert.equal(state.stage, "FIX");
  assert.equal(state.history.length, 4);
  advance(state, "BLOCKED", "three failures");
  assert.equal(state.stage, "BLOCKED");
  advance(state, "SPEC", "replanned");
  assert.equal(state.stage, "SPEC");
  assert.throws(() => advance(state, "DONE"), /Illegal transition/);
});

test("summary and next action describe the gate", () => {
  const state = createState("cart bug");
  assert.match(summary(state), /Stage: TRIAGE/);
  assert.match(nextAction(state), /acceptance criteria/i);
  advance(state, "SPEC", "spec");
  advance(state, "RED_TEST", "red");
  state.spec.testCommand = "npm test";
  assert.match(summary(state), /npm test/);
});

test("detects a tampered state file", () => {
  const cwd = temp();
  try {
    const state = writeState(cwd, createState("cart bug"));
    const path = join(cwd, ".factory", "state.json");
    const raw = readFileSync(path, "utf8");
    writeFileSync(path, raw.replace(`"stage": "${state.stage}"`, `"stage": "DONE"`));
    const loaded = readState(cwd);
    assert.equal(loaded.tampered, true);
    assert.match(nextAction(loaded), /integrity check/);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("a failed state write cleans up its temp file", () => {
  const cwd = temp();
  try {
    // A directory at the target path makes the final rename fail.
    mkdirSync(join(cwd, ".factory", "state.json"), { recursive: true });
    assert.throws(() => writeState(cwd, createState("blocked write")));
    const leftovers = readdirSync(join(cwd, ".factory")).filter((name) => name.includes(".tmp"));
    assert.deepEqual(leftovers, []);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("an approval is bound to the approved plan and spec", () => {
  const state = createState("irreversible change");
  state.spec.risk = "irreversible";
  state.spec.acceptance = ["migrates the billing table"];
  state.spec.planVersion = 1;
  factoryState.recordApproval(state, "approved at SPEC");
  assert.match(summary(state), /Human approval: recorded for plan v1/);

  state.spec.planVersion = 2;
  assert.match(summary(state), /Human approval: REQUIRED/);

  state.spec.planVersion = 1;
  state.spec.acceptance.push("and drops the legacy column");
  assert.match(summary(state), /Human approval: REQUIRED/);
});

test("reset backs up the current state", () => {
  const cwd = temp();
  try {
    writeState(cwd, createState("cart bug"));
    resetState(cwd);
    assert.equal(readState(cwd), null);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
