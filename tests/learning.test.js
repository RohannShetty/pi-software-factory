import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";

process.env.FACTORY_SECRET_FILE = join(mkdtempSync(join(tmpdir(), "factory-test-secret-")), "secret");
import { join } from "node:path";
import { createJiti } from "jiti";
import { buildContextMessage, buildKickoffPrompt } from "../lib/prompt.js";
import { createState, readState, writeState } from "../lib/state.js";
import { checkEditAllowed, shellTouchesProtected } from "../lib/gates.js";
import { initProject } from "../lib/init.js";

const jiti = createJiti(import.meta.url);
const { executeFactoryState } = await jiti.import("../extensions/factory/state-tool.ts");
const { handleFactoryCommand } = await jiti.import("../extensions/factory/actions.ts");

function fixture(t, stage = "RETRO") {
  const cwd = mkdtempSync(join(tmpdir(), "factory-learn-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const state = createState("learn from a bug");
  state.stage = stage;
  writeState(cwd, state);
  const file = join(cwd, "docs", "factory", "CONSTRAINTS.md");
  const ctx = { cwd, hasUI: false, ui: { notify() {}, setStatus() {}, setWidget() {}, confirm: async () => false } };
  writeFileSync(join(cwd, ".factory", "retro.md"), "# Retro\n\nRoot cause: The change missed an edge case during verification. The previous unit test did not assert the contract.\n\nPrevention: Add a matching test case whenever an input edge case can violate the contract.\n");
  return { cwd, ctx, file };
}

test("retro rejects newlines and only proposes a rule; an interactive human must confirm", async (t) => {
  const { cwd, ctx, file } = fixture(t);
  await executeFactoryState({ action: "record_retro", constraint: "first\n- second" }, ctx);
  assert.equal(readState(cwd).stage, "RETRO");
  assert.equal(existsSync(file), false);
  await executeFactoryState({ action: "record_retro", constraint: "Keep edge cases visible." }, ctx);
  assert.equal(readState(cwd).evidence.retro.proposedConstraint, "Keep edge cases visible.");
  assert.equal(existsSync(file), false);
  await handleFactoryCommand("/factory learn", ctx);
  assert.equal(existsSync(file), false);
  ctx.hasUI = true;
  await handleFactoryCommand("/factory learn", ctx);
  assert.equal(existsSync(file), false);
  ctx.ui.confirm = async () => true;
  await handleFactoryCommand("/factory learn", ctx);
  assert.match(readFileSync(file, "utf8"), /^- Keep edge cases visible\.$/m);
  const outcomes = readFileSync(join(cwd, ".factory", "metrics.jsonl"), "utf8").trim().split("\n").map(JSON.parse);
  assert.equal(outcomes.length, 1);
  assert.equal(outcomes[0].stage, "DONE");
  assert.equal(outcomes[0].risk, "contained");
});

test("learn normalizes rules, rejects multiline text, and caps accepted rules at thirty", async (t) => {
  const { cwd, ctx, file } = fixture(t, "DONE");
  initProject(cwd);
  assert.equal(existsSync(file), true);
  ctx.hasUI = true;
  ctx.ui.confirm = async () => true;
  for (const rule of ["Keep    one rule", "keep one rule", "first\n- second"]) {
    await handleFactoryCommand(`/factory learn ${rule}`, ctx);
  }
  for (let n = 1; n <= 30; n++) await handleFactoryCommand(`/factory learn Rule number ${n}`, ctx);
  const rules = readFileSync(file, "utf8").split(/\r?\n/).filter((line) => line.startsWith("- "));
  assert.equal(rules.length, 30);
  assert.equal(rules[0], "- Keep one rule");
  assert.ok(!rules.includes("- Rule number 30"));
  assert.ok(!rules.some((line) => /first|second/.test(line)));
});

test("learned constraints are injected only at planning and review boundaries", async (t) => {
  const { cwd, ctx } = fixture(t, "DONE");
  ctx.hasUI = true;
  ctx.ui.confirm = async () => true;
  await handleFactoryCommand("/factory learn Use the cart vocabulary.", ctx);
  const state = createState("next kickoff");
  assert.match(buildKickoffPrompt(state, {}, cwd), /Use the cart vocabulary/);
  for (const stage of ["SPEC", "REVIEW", "FIX", "VERIFY"]) {
    state.stage = stage;
    assert.equal(buildContextMessage(state, cwd).includes("Use the cart vocabulary"), ["SPEC", "REVIEW"].includes(stage));
  }
  writeState(cwd, state);
  const resume = await handleFactoryCommand("/factory resume", ctx);
  assert.match(resume.text, /Stage: VERIFY/);
  assert.doesNotMatch(resume.text, /Call factory_state with action=set_spec/);
});

test("agent tools cannot directly write the learning ledger", () => {
  const state = createState("guard constraints");
  state.stage = "FIX";
  const constraints = "docs/factory/CONSTRAINTS.md";
  assert.equal(checkEditAllowed(state, constraints).allow, false);
  assert.equal(shellTouchesProtected(`tee ${constraints}`), true);
});

test("BLOCKED writes one terminal metrics entry per plan", async (t) => {
  const { cwd, ctx } = fixture(t, "RED_TEST");
  const state = readState(cwd);
  state.spec.testCommand = "node --test passing.test.js";
  writeState(cwd, state);
  writeFileSync(join(cwd, "passing.test.js"), 'require("node:test")("runs", () => {});');
  writeFileSync(join(cwd, ".factory", "config.json"), JSON.stringify({ limits: { maxInvalidRuns: 1 } }));
  for (const action of ["run_test", "status", "run_test"]) await executeFactoryState({ action }, ctx);
  const rows = readFileSync(join(cwd, ".factory", "metrics.jsonl"), "utf8").trim().split("\n").map(JSON.parse);
  assert.equal(readState(cwd).stage, "BLOCKED");
  assert.equal(rows.length, 1);
  assert.equal(rows[0].stage, "BLOCKED");
  assert.equal(rows[0].invalidRuns, 1);
});
