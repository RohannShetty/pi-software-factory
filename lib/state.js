import { createHash, createHmac, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { writeFileAtomicSync } from "./atomic-write.js";

export const FACTORY_DIR = ".factory";
export const STATE_FILE = join(FACTORY_DIR, "state.json");

/** Pi's agent directory, including an isolated --agent-dir / PI_CODING_AGENT_DIR. */
export function piAgentDir(env = process.env) {
  return env.PI_CODING_AGENT_DIR || join(homedir(), ".pi", "agent");
}

/** Resolved per call so a FACTORY_SECRET_FILE override set after import is honored. */
export function secretPath() {
  const override = process.env.FACTORY_SECRET_FILE;
  return override ? (isAbsolute(override) ? override : resolve(override)) : join(piAgentDir(), "factory", "secret");
}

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
  RED_TEST: ["FIX", "BLOCKED"],
  FIX: ["VERIFY", "BLOCKED"],
  BLOCKED: ["SPEC"],
  VERIFY: ["REVIEW", "FIX", "BLOCKED"],
  REVIEW: ["RETRO", "FIX", "BLOCKED"],
  RETRO: ["DONE", "FIX", "BLOCKED"],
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
let cachedSecretPath = null;

function readStoredSecret() {
  const path = secretPath();
  if (!existsSync(path)) return null;
  const stored = readFileSync(path, "utf8").trim();
  if (!stored) return null;
  cachedSecret = stored;
  cachedSecretPath = path;
  return stored;
}

function getSecret() {
  const stored = readStoredSecret();
  if (stored) return stored;
  const path = secretPath();
  mkdirSync(dirname(path), { recursive: true });
  cachedSecret = randomBytes(32).toString("hex");
  cachedSecretPath = path;
  writeFileSync(path, `${cachedSecret}\n`, { encoding: "utf8", mode: 0o600 });
  return cachedSecret;
}

const APPROVED_SPEC_FIELDS = ["acceptance", "testCommand", "verifyCommand", "risk", "ui"];

/** Stable digest of the semantic spec that an approval covers. */
export function specDigest(spec) {
  const semantic = Object.fromEntries(
    APPROVED_SPEC_FIELDS.map((field) => [field, spec?.[field] ?? null]),
  );
  return createHash("sha256").update(JSON.stringify(stable(semantic))).digest("hex");
}

/** The approval that authorizes the current plan and spec, or null when stale. */
export function currentApproval(state) {
  const approvals = Array.isArray(state?.evidence?.humanApprovals) ? state.evidence.humanApprovals : [];
  const planVersion = Number(state?.spec?.planVersion || 1);
  const digest = specDigest(state?.spec);
  return (
    approvals.findLast(
      (approval) =>
        Number(approval?.planVersion || 1) === planVersion && approval?.specDigest === digest,
    ) || null
  );
}

export function recordApproval(state, note = "") {
  const approval = {
    at: now(),
    by: "human",
    note,
    planVersion: Number(state.spec.planVersion || 1),
    specDigest: specDigest(state.spec),
  };
  state.evidence.humanApprovals.push(approval);
  return approval;
}

/** Browser evidence is required for a UI spec, including UI escalation after approval. */
export function needsBrowser(state) {
  return Boolean(state?.spec?.ui || state?.evidence?.uiEscalation);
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
  const secret = readStoredSecret();
  if (!secret) return false;
  const copy = { ...state };
  delete copy.sig;
  delete copy.tampered;
  const expected = createHmac("sha256", secret).update(JSON.stringify(stable(copy))).digest("hex");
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
    const state = readState(cwd);
    return { state, error: state?.tampered ? "Factory state failed its integrity check." : null };
  } catch (error) {
    return { state: null, error: String(error?.message || error) };
  }
}

export function writeState(cwd, state) {
  if (state.tampered) throw new Error("Refusing to re-sign tampered factory state.");
  const path = statePath(cwd);
  const next = signState({ ...state, updatedAt: now() });
  writeFileAtomicSync(path, `${JSON.stringify(next, null, 2)}\n`);
  return next;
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

export function recoverToFix(state, reason, maxRecoveries = 3) {
  const plan = Number(state.spec.planVersion || 1);
  const attempts = (state.evidence.recoveryAttempts ??= []);
  attempts.push({ plan, stage: state.stage, at: now(), reason });
  state.evidence.greenTest = null;
  clearDownstreamEvidence(state);
  const used = attempts.filter((attempt) => attempt.plan === plan).length;
  const configured = typeof maxRecoveries === "number" ? maxRecoveries : NaN;
  const limit = Number.isSafeInteger(configured) && configured >= 0 ? configured : 3;
  if (used > limit) {
    advance(state, "BLOCKED", `Recovery budget exhausted after ${used} rejections: ${reason}`);
    return state;
  }
  advance(state, "FIX", reason);
  return state;
}

/** Evidence from a later stage cannot survive a return to FIX or a replan. */
export function clearDownstreamEvidence(state) {
  const evidence = state.evidence ?? (state.evidence = {});
  evidence.commandVerify = null;
  evidence.browser = null;
  evidence.independentReview = null;
  evidence.review = null;
  evidence.testTampering = null;
  evidence.verifyFingerprint = null;
}

/** An artifact or parameter mistake stays in the current stage and keeps green evidence. */
export function recordArtifactError(state, reason) {
  const errors = (state.evidence.artifactErrors ??= []);
  errors.push({ plan: Number(state.spec.planVersion || 1), stage: state.stage, at: now(), reason });
  return state;
}

export function resetState(cwd) {
  const path = statePath(cwd);
  if (existsSync(path)) {
    renameSync(path, `${path}.bak-${Date.now()}`);
  }
}

/** Retire artifacts from a previous ticket/plan so they cannot close a new gate. */
export function archiveArtifacts(cwd, names = ["review.md", "retro.md"]) {
  for (const name of names) {
    const path = join(factoryDir(cwd), name);
    if (!existsSync(path)) continue;
    renameSync(path, `${path}.stale-${Date.now()}`);
  }
}

export function nextAction(state) {
  if (!state) return "Start a ticket with /factory fix <description>";
  if (state.tampered) return "State failed its integrity check. Run /factory reset and start again.";
  switch (state.stage) {
    case "TRIAGE":
      return "Define acceptance criteria and the test command with factory_state set_spec";
    case "SPEC":
      return state.spec?.risk === "irreversible" && !currentApproval(state)
        ? "Irreversible ticket: ask the human to run /factory approve before writing the failing test"
        : "Write a failing test, then run factory_state run_test";
    case "RED_TEST":
      return "Add or adjust the test so it fails for the right reason, then run factory_state run_test";
    case "FIX":
      return "Fix the source until factory_state run_test passes";
    case "BLOCKED":
      return "Recovery budget exhausted or max fix attempts reached. Inspect the failing evidence, then run /factory replan.";
    case "VERIFY":
      return needsBrowser(state)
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
  const plan = Number(spec.planVersion || 1);
  const recoveries = (Array.isArray(evidence.recoveryAttempts) ? evidence.recoveryAttempts : []).filter(
    (attempt) => Number(attempt.plan || 1) === plan,
  ).length;
  const approval = currentApproval(state);
  const approvalText = approval
    ? `recorded for plan v${plan}`
    : spec.risk === "irreversible"
      ? "REQUIRED (not approved for the current plan and spec)"
      : "not required";
  const lines = [
    `Factory: ${ticket.id || "unknown"} — ${ticket.title || "untitled"}`,
    `Stage: ${state.stage || "unknown"}`,
    `Risk: ${spec.risk || "contained"}`,
    ...(state.tampered ? ["INTEGRITY: tampered state — reset required"] : []),
    `Acceptance: ${acceptance.length ? acceptance.join("; ") : "(not set)"}`,
    `Test: ${spec.testCommand || "(not set)"}`,
    `Test timeout: ${spec.timeoutMs ? `${spec.timeoutMs} ms` : "default"}`,
    `Verify: ${spec.verifyCommand || "(not set)"}`,
    `UI change: ${needsBrowser(state) ? "yes" : "no"}`,
    `Human approval: ${approvalText}`,
    `Plan: v${plan}`,
    `Red test: ${evidence.redTest?.status || "pending"}`,
    `Green test: ${evidence.greenTest?.status || "pending"}`,
    `Fix attempts: ${Array.isArray(evidence.fixAttempts) ? evidence.fixAttempts.length : 0}`,
    `Recoveries this plan: ${recoveries}`,
    `Artifact errors: ${Array.isArray(evidence.artifactErrors) ? evidence.artifactErrors.length : 0}`,
    `Independent review: ${evidence.independentReview ? (evidence.independentReview.skipped ? "skipped" : evidence.independentReview.ok ? "PASS" : "FAIL") : "not run"}`,
    `Browser: ${evidence.browser?.url || "pending"}`,
    `Review: ${evidence.review?.path || "pending"}`,
    `Retro: ${evidence.retro?.path || "pending"}`,
    `Next: ${nextAction(state)}`,
  ];
  return lines.join("\n");
}
