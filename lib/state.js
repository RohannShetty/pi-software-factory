import { createHmac, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

export const FACTORY_DIR = ".factory";
export const STATE_FILE = join(FACTORY_DIR, "state.json");
const SECRET_FILE =
  process.env.FACTORY_SECRET_FILE || join(homedir(), ".pi", "agent", "factory", "secret");

export const STAGES = [
  "TRIAGE",
  "SPEC",
  "RED_TEST",
  "FIX",
  "BLOCKED",
  "VERIFY",
  "REVIEW",
  "RETRO",
  "DONE",
];

const ALLOWED = {
  TRIAGE: ["SPEC"],
  SPEC: ["RED_TEST"],
  RED_TEST: ["FIX"],
  FIX: ["VERIFY", "BLOCKED"],
  BLOCKED: ["SPEC"],
  VERIFY: ["REVIEW", "FIX"],
  REVIEW: ["RETRO", "FIX"],
  RETRO: ["DONE"],
  DONE: [],
};

export function statePath(cwd) {
  return join(cwd, STATE_FILE);
}

export function factoryDir(cwd) {
  return join(cwd, FACTORY_DIR);
}

export function now() {
  return new Date().toISOString();
}

function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, stable(value[key])]),
    );
  }
  return value;
}

let cachedSecret = null;

function getSecret() {
  if (cachedSecret) return cachedSecret;
  if (existsSync(SECRET_FILE)) {
    cachedSecret = readFileSync(SECRET_FILE, "utf8").trim();
    if (cachedSecret) return cachedSecret;
  }
  mkdirSync(dirname(SECRET_FILE), { recursive: true });
  cachedSecret = randomBytes(32).toString("hex");
  writeFileSync(SECRET_FILE, `${cachedSecret}\n`, { encoding: "utf8", mode: 0o600 });
  return cachedSecret;
}

function signState(state) {
  const copy = { ...state };
  delete copy.sig;
  delete copy.tampered;
  const payload = JSON.stringify(stable(copy));
  const sig = createHmac("sha256", getSecret()).update(payload).digest("hex");
  return { ...copy, sig };
}

function verifyState(state) {
  if (typeof state?.sig !== "string") return false;
  const copy = { ...state };
  delete copy.sig;
  delete copy.tampered;
  const expected = createHmac("sha256", getSecret()).update(JSON.stringify(stable(copy))).digest("hex");
  return expected === state.sig;
}

export function createState(title, description = "") {
  const timestamp = now();
  return {
    version: 1,
    ticket: {
      id: `T-${Date.now().toString(36)}`,
      title: String(title || "Untitled bug").trim(),
      description: String(description || "").trim(),
    },
    stage: "TRIAGE",
    createdAt: timestamp,
    updatedAt: timestamp,
    spec: {
      acceptance: [],
      testCommand: "",
      verifyCommand: "",
      timeoutMs: null,
      risk: "contained",
      scopeGlobs: [],
      baseSha: null,
      baselineDirty: [],
      planVersion: 1,
      ui: false,
    },
    evidence: {
      redTest: null,
      greenTest: null,
      fixAttempts: [],
      envFailures: [],
      humanApprovals: [],
      browser: null,
      review: null,
      retro: null,
      jev: [],
    },
    history: [{ stage: "TRIAGE", at: timestamp, note: "Ticket created" }],
  };
}

export function readState(cwd) {
  const path = statePath(cwd);
  if (!existsSync(path)) return null;
  const raw = readFileSync(path, "utf8");
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new Error(`Invalid factory state at ${path}: ${error.message}`);
  }
  if (!parsed || typeof parsed !== "object") {
    throw new Error(`Invalid factory state at ${path}: not an object`);
  }
  const tampered = !verifyState(parsed);
  if (!tampered && !STAGES.includes(parsed.stage)) {
    throw new Error(`Invalid factory state at ${path}: unknown or missing stage`);
  }
  if (tampered) {
    return { ...parsed, tampered: true };
  }
  return parsed;
}

export function safeReadState(cwd) {
  try {
    return { state: readState(cwd), error: null };
  } catch (error) {
    return { state: null, error: String(error?.message || error) };
  }
}

export function writeState(cwd, state) {
  const path = statePath(cwd);
  mkdirSync(dirname(path), { recursive: true });
  const next = signState({ ...state, updatedAt: now() });
  const tmp = `${path}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(next, null, 2)}\n`, "utf8");
  let lastError;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      renameSync(tmp, path);
      return next;
    } catch (error) {
      lastError = error;
      if (error?.code !== "EPERM" && error?.code !== "EBUSY") break;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25 * (attempt + 1));
    }
  }
  throw lastError;
}

export function advance(state, nextStage, note = "") {
  if (!STAGES.includes(nextStage)) {
    throw new Error(`Unknown stage: ${nextStage}`);
  }
  const allowed = ALLOWED[state.stage] || [];
  if (!allowed.includes(nextStage)) {
    throw new Error(
      `Illegal transition ${state.stage} -> ${nextStage}. Allowed: ${allowed.join(", ") || "none"}`,
    );
  }
  const at = now();
  state.stage = nextStage;
  state.updatedAt = at;
  state.history.push({ stage: nextStage, at, note });
  return state;
}

export function recoverToFix(state, reason) {
  const plan = state.spec.planVersion;
  const attempts = state.evidence.recoveryAttempts ??= [];
  attempts.push({ plan, stage: state.stage, at: now(), reason });
  state.evidence.greenTest = null;
  advance(state, "FIX", reason);
  if (attempts.filter(attempt => attempt.plan === plan).length > 3) {
    advance(state, "BLOCKED", "Recovery budget exhausted: " + reason);
  }
}

export function resetState(cwd) {
  const path = statePath(cwd);
  if (existsSync(path)) {
    renameSync(path, `${path}.bak-${Date.now()}`);
  }
}

export function nextAction(state) {
  if (!state) return "Start a ticket with /factory fix <description>";
  if (state.tampered) return "State failed its integrity check. Run /factory reset and start again.";
  switch (state.stage) {
    case "TRIAGE":
      return "Define acceptance criteria and the test command with factory_state set_spec";
    case "SPEC":
      return state.spec?.risk === "irreversible" && !state.evidence?.humanApprovals?.length
        ? "Irreversible ticket: ask the human to run /factory approve before writing the failing test"
        : "Write a failing test, then run factory_state run_test";
    case "RED_TEST":
      return "Add or adjust the test so it fails for the right reason, then run factory_state run_test";
    case "FIX":
      return "Fix the source until factory_state run_test passes";
    case "BLOCKED":
      return "Max fix attempts reached. Inspect the failing evidence, then run /factory replan.";
    case "VERIFY":
      return state.spec.ui
        ? "Capture browser evidence with factory_state record_browser"
        : "Record verification evidence with factory_state record_verify";
    case "REVIEW":
      return "Get an independent review, save it under .factory/review.md, then factory_state record_review";
    case "RETRO":
      return "Write .factory/retro.md, then factory_state record_retro";
    case "DONE":
      return "Ticket complete. Start another with /factory fix";
    default:
      return "Unknown stage";
  }
}

export function summary(state) {
  if (!state) {
    return [
      "Factory: no active ticket",
      "Next: /factory fix <description>",
    ].join("\n");
  }
  const ticket = state.ticket || {};
  const spec = state.spec || {};
  const evidence = state.evidence || {};
  const acceptance = Array.isArray(spec.acceptance) ? spec.acceptance : [];
  const lines = [
    `Factory: ${ticket.id || "unknown"} — ${ticket.title || "untitled"}`,
    `Stage: ${state.stage || "unknown"}`,
    `Risk: ${spec.risk || "contained"}`,
    ...(state.tampered ? ["INTEGRITY: tampered state — reset required"] : []),
    `Acceptance: ${acceptance.length ? acceptance.join("; ") : "(not set)"}`,
    `Test: ${spec.testCommand || "(not set)"}`,
    `Test timeout: ${spec.timeoutMs ? `${spec.timeoutMs} ms` : "default"}`,
    `Verify: ${spec.verifyCommand || "(not set)"}`,
    `UI change: ${spec.ui ? "yes" : "no"}`,
    `Human approval: ${Array.isArray(evidence.humanApprovals) && evidence.humanApprovals.length ? "recorded" : spec.risk === "irreversible" ? "REQUIRED" : "not required"}`,
    `Red test: ${evidence.redTest?.status || "pending"}`,
    `Green test: ${evidence.greenTest?.status || "pending"}`,
    `Fix attempts: ${Array.isArray(evidence.fixAttempts) ? evidence.fixAttempts.length : 0}`,
    `Independent review: ${evidence.independentReview ? (evidence.independentReview.ok ? "PASS" : evidence.independentReview.skipped ? "skipped" : "FAIL") : "not run"}`,
    `Browser: ${evidence.browser?.url || "pending"}`,
    `Review: ${evidence.review?.path || "pending"}`,
    `Retro: ${evidence.retro?.path || "pending"}`,
    `Next: ${nextAction(state)}`,
  ];
  return lines.join("\n");
}
