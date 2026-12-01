import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

export const FACTORY_DIR = ".factory";
export const STATE_FILE = join(FACTORY_DIR, "state.json");

export const STAGES = [
  "TRIAGE",
  "SPEC",
  "RED_TEST",
  "FIX",
  "VERIFY",
  "REVIEW",
  "RETRO",
  "DONE",
];

const ALLOWED = {
  TRIAGE: ["SPEC"],
  SPEC: ["RED_TEST"],
  RED_TEST: ["FIX"],
  FIX: ["VERIFY"],
  VERIFY: ["REVIEW"],
  REVIEW: ["RETRO"],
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
      ui: false,
    },
    evidence: {
      redTest: null,
      greenTest: null,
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
  if (!parsed || typeof parsed !== "object" || !STAGES.includes(parsed.stage)) {
    throw new Error(`Invalid factory state at ${path}: unknown or missing stage`);
  }
  return parsed;
}

export function writeState(cwd, state) {
  const path = statePath(cwd);
  mkdirSync(dirname(path), { recursive: true });
  const next = { ...state, updatedAt: now() };
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(next, null, 2)}\n`, "utf8");
  renameSync(tmp, path);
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

export function resetState(cwd) {
  const path = statePath(cwd);
  if (existsSync(path)) {
    renameSync(path, `${path}.bak-${Date.now()}`);
  }
}

export function nextAction(state) {
  if (!state) return "Start a ticket with /factory fix <description>";
  switch (state.stage) {
    case "TRIAGE":
      return "Define acceptance criteria and the test command with factory_state set_spec";
    case "SPEC":
      return "Write a failing test, then run factory_state run_test";
    case "RED_TEST":
      return "Add or adjust the test so it fails for the right reason, then run factory_state run_test";
    case "FIX":
      return "Fix the source until factory_state run_test passes";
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
  const lines = [
    `Factory: ${state.ticket.id} — ${state.ticket.title}`,
    `Stage: ${state.stage}`,
    `Acceptance: ${state.spec.acceptance.length ? state.spec.acceptance.join("; ") : "(not set)"}`,
    `Test: ${state.spec.testCommand || "(not set)"}`,
    `UI change: ${state.spec.ui ? "yes" : "no"}`,
    `Red test: ${state.evidence.redTest ? state.evidence.redTest.status : "pending"}`,
    `Green test: ${state.evidence.greenTest ? state.evidence.greenTest.status : "pending"}`,
    `Browser: ${state.evidence.browser ? state.evidence.browser.url : "pending"}`,
    `Review: ${state.evidence.review ? state.evidence.review.path : "pending"}`,
    `Retro: ${state.evidence.retro ? state.evidence.retro.path : "pending"}`,
    `Next: ${nextAction(state)}`,
  ];
  return lines.join("\n");
}
