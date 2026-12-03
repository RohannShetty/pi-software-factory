import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { jevGate } from "../lib/jev-gates.js";
import { independentReview, reviewerModel } from "../lib/review.js";
import { createState, summary } from "../lib/state.js";

function project(t, jev = {}) {
  const cwd = mkdtempSync(join(tmpdir(), "factory-judges-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  mkdirSync(join(cwd, ".factory"));
  writeFileSync(join(cwd, ".factory", "config.json"), JSON.stringify({ jev: { enabled: true, profile: "typesafe", apiKey: "unit-test-only", ...jev } }));
  return cwd;
}

function env(t, name, value) {
  const previous = process.env[name];
  process.env[name] = value;
  t.after(() => {
    if (previous === undefined) delete process.env[name];
    else process.env[name] = previous;
  });
}

function stateFor(risk) {
  const state = createState("prove gate behavior");
  state.spec.risk = risk;
  return state;
}

test("disabled Jev records a skip for contained only", async (t) => {
  const cwd = project(t);
  env(t, "FACTORY_JEV_DISABLED", "1");
  for (const risk of ["contained", "wide", "irreversible"]) {
    const state = stateFor(risk);
    const result = await jevGate(state, cwd, "review");
    assert.equal(result.ok, risk === "contained", risk);
    assert.equal(Boolean(result.skipped), risk === "contained", risk);
    assert.ok(state.evidence.jev.at(-1).error);
  }
});

test("insufficient evidence cannot pass a required browser gate", async (t) => {
  const cwd = project(t, { gateOnInsufficientEvidence: false });
  env(t, "FACTORY_JEV_DISABLED", "0");
  env(t, "FACTORY_JEV_PROFILE", "typesafe");
  t.mock.method(globalThis, "fetch", async (_url, init) => {
    const { questions } = JSON.parse(init.body);
    const answers = Object.fromEntries(Object.entries(questions).map(([id, q]) => [
      id, q.type === "noul" ? { type: "noul", noul: 0.1 } : { type: "choice", choice: "insufficient" },
    ]));
    return new Response(JSON.stringify({ answers }), { status: 200 });
  });
  for (const risk of ["wide", "irreversible"]) {
    const result = await jevGate(stateFor(risk), cwd, "browser");
    assert.equal(result.ok, false, risk);
    assert.match(result.reason, /insufficient/i);
  }
});

test("noul probability and optional choice confidence remain distinct", async (t) => {
  const cwd = project(t, { gateOnLowConfidence: true, minConfidence: 0.7 });
  env(t, "FACTORY_JEV_DISABLED", "0");
  env(t, "FACTORY_JEV_PROFILE", "typesafe");
  t.mock.method(globalThis, "fetch", async (_url, init) => {
    const { questions } = JSON.parse(init.body);
    return new Response(JSON.stringify({ answers: questions.evidence
      ? { evidence: { type: "noul", noul: 0.84 } }
      : { blocking: { type: "choice", choice: "none", probability: 0.2 } } }), { status: 200 });
  });
  const state = stateFor("wide");
  const browser = await jevGate(state, cwd, "browser");
  assert.equal(browser.ok, true);
  assert.equal(browser.probability, 0.84);
  assert.equal(browser.confidence, null);
  const review = await jevGate(state, cwd, "review");
  assert.equal(review.ok, true);
  assert.equal(review.confidence, null);
});

test("unavailable Jev is advisory only for contained", async (t) => {
  const cwd = project(t);
  env(t, "FACTORY_JEV_DISABLED", "0");
  env(t, "FACTORY_JEV_PROFILE", "typesafe");
  t.mock.method(globalThis, "fetch", async () => new Response("unavailable", { status: 503 }));
  assert.equal((await jevGate(stateFor("wide"), cwd, "review")).ok, false);
  const contained = await jevGate(stateFor("contained"), cwd, "review");
  assert.deepEqual([contained.ok, contained.skipped], [true, true]);
});

test("reviewer prefers a different available model without rejecting single-model installs", () => {
  assert.equal(reviewerModel("a/m", "a/m", ["a/m", "b/m"]), "b/m");
  assert.equal(reviewerModel("a/m", "a/m", ["a/m"]), "a/m");
  assert.equal(reviewerModel("absent/m", "a/m", ["a/m"]), "a/m");
});

test("malformed or contradictory verdicts cannot be bypassed with the old disable flag", async (t) => {
  const cwd = project(t);
  const entry = join(cwd, "reviewer.mjs");
  env(t, "FACTORY_INDEPENDENT_DISABLED", "1");
  for (const output of [
    '{"verdict":"PASS","blocking":[],"notes":"no sentinel"}',
    'FACTORY_REVIEW_JSON: {"verdict":"PASS","blocking":["a defect"],"notes":"contradiction"}',
    'FACTORY_REVIEW_JSON: {"verdict":"PASS","blocking":[],"notes":"valid body"}\nextra text',
  ]) {
    writeFileSync(entry, `process.stdin.resume(); console.log(${JSON.stringify(output)});`);
    const verdict = await independentReview({ cwd, entry, model: "test/model", prompt: "brief", timeoutMs: 5000 });
    assert.equal(verdict.ok, false);
    assert.match(verdict.reason, /valid final verdict/i);
  }
});

test("a skipped independent review never renders as PASS", () => {
  const state = stateFor("contained");
  state.evidence.independentReview = { ok: true, skipped: true };
  assert.match(summary(state), /^Independent review: skipped$/m);
});

test("reviewer accepts an extensionless Node launcher", async (t) => {
  const cwd = project(t);
  const entry = join(cwd, "pi");
  const script = process.platform === "win32" ? entry : join(cwd, "cli.cjs");
  if (script !== entry) symlinkSync(script, entry);
  writeFileSync(script, `process.stdin.resume(); console.log('FACTORY_REVIEW_JSON: {"verdict":"PASS","blocking":[],"notes":"launcher works"}');`);
  const result = await independentReview({ cwd, entry, model: "test/model", prompt: "brief", timeoutMs: 5000 });
  assert.equal(result.ok, true, result.reason);
});

test("reviewer receives a large brief on stdin with read-only tools and a final sentinel", async (t) => {
  const cwd = project(t);
  const entry = join(cwd, "reviewer.mjs");
  const prompt = "bounded brief details\n".repeat(1100);
  writeFileSync(entry, `
import assert from "node:assert/strict";
const args = process.argv.slice(2);
const chunks = [];
for await (const chunk of process.stdin) chunks.push(chunk);
const body = Buffer.concat(chunks).toString("utf8");
assert.equal(body.length, ${prompt.length});
assert.ok(args.join(" ").length < 1000);
assert.equal(args[args.indexOf("--tools") + 1], "read,grep,find,ls");
for (const flag of ["--no-extensions", "--no-mcp", "--no-skills", "--no-context-files", "--no-approve"]) assert.ok(args.includes(flag), flag);
console.log('Reviewer notes included {braces}.');
console.log('FACTORY_REVIEW_JSON: {"verdict":"PASS","blocking":[],"notes":"looks good"}');
`);
  const result = await independentReview({ cwd, entry, model: "test/model", prompt, timeoutMs: 5000 });
  assert.equal(result.ok, true, result.reason);
  assert.equal(result.decision.verdict, "PASS");
});
