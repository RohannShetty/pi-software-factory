import { currentApproval, needsBrowser, nextAction } from "./state.js";
import { activeConstraints } from "./constraints.js";

export function buildContextMessage(state, cwd = process.cwd(), kickoff = false) {
  if (!state) {
    return "Factory: no active ticket. Start one with /factory fix <description>.";
  }
  if (state.tampered) {
    return "Factory: state failed its integrity check. Stop and ask the user to run /factory reset before doing any work.";
  }
  const rules = kickoff || ["SPEC", "REVIEW"].includes(state.stage) ? activeConstraints(cwd) : [];
  const acceptance = state.spec.acceptance.length
    ? state.spec.acceptance.map((item) => `- ${item}`).join("\n")
    : "- (not defined yet)";
  const planVersion = Number(state.spec.planVersion || 1);
  const approval = currentApproval(state)
    ? `recorded for plan v${planVersion}`
    : state.spec.risk === "irreversible"
      ? "REQUIRED (not approved for the current plan and spec)"
      : "not required";
  return [
    `Factory ticket ${state.ticket.id}: ${state.ticket.title}`,
    `Stage: ${state.stage}`,
    `Risk: ${state.spec.risk || "contained"}`,
    `Definition of done:\n${acceptance}`,
    `Test command: ${state.spec.testCommand || "(not set)"}`,
    `Verify command: ${state.spec.verifyCommand || "(not set)"}`,
    `UI change: ${needsBrowser(state) ? "yes" : "no"}`,
    `Human approval: ${approval}`,
    `Next action: ${nextAction(state)}`,
    ...(rules.length ? ["Human-confirmed constraints:", ...rules.map((rule) => `- ${rule}`)] : []),
    "Use the factory_state tool to record evidence and advance stages. Do not skip stages.",
    "Do not read, write, move, or delete .factory/state.json with bash or file tools. The tool owns it; direct writes are blocked and invalidate the run.",
  ].join("\n");
}

export function buildKickoffPrompt(state, config, cwd = process.cwd()) {
  if (state.stage !== "TRIAGE") return buildContextMessage(state, cwd);
  const roles = config?.roles || {};
  return [
    "You are running a gated software-factory bug-fix loop in this repository.",
    "",
    buildContextMessage(state, cwd, true),
    "",
    "Work in this order and stop at the first blocked gate:",
    "1. Inspect the repo and the failing behavior. Use the read/ls/rg/find tools; do not use bash for file listing or counting, and avoid `head`, `tail`, `wc`, `xargs` because they may be missing on this host. Read GLOSSARY.md, docs/factory/PROJECT.md, and relevant docs/adr/*.md if they exist. Use the diagnosing-bugs skill if the cause is not obvious. Do not edit source yet.",
    "2. Call factory_state with action=set_spec, supplying concrete acceptance criteria, a fast targeted testCommand, the full-suite verifyCommand, timeoutMs when the suite exceeds 5 minutes, and risk (contained, wide, or irreversible).",
    "   For an irreversible ticket, stop after set_spec and ask the human to run /factory approve. Do not edit source before that approval.",
    "3. Use the tdd skill. Add or adjust one test at a public seam that fails for the right reason. Test files are the only files you may edit in RED_TEST.",
    "4. Call factory_state with action=run_test. A non-zero exit is required to enter FIX.",
    "5. Fix the source. Do not weaken or delete the test.",
    "6. Call factory_state with action=run_test until it passes. That moves the ticket to VERIFY.",
    "7. For UI changes, use the factory-verify skill and ego-browser, capture a screenshot, then call factory_state action=record_browser.",
    "   For non-UI changes, record verification with factory_state action=record_verify.",
    "8. Use the factory-review skill. Review the diff yourself in this turn; do not spawn subagents. Write .factory/review.md with `## Standards`, `## Spec`, `## Follow-ups` (`None` or `- [ ] ...`), and a final `Verdict: PASS` line, then call factory_state action=record_review. Wide and irreversible tickets also get a fresh-process independent reviewer.",
    "9. Use the retro skill. Write .factory/retro.md with explicit `Root cause:` and `Prevention:` sections, then call factory_state action=record_retro. Optionally propose one single-line constraint (max 160 chars). Only a human can accept it with /factory learn.",
    "",
    "Use the software-factory skill's vocabulary when you report: task, trigger, run, runner, ticket tracker, git host, orchestrator.",
    `Role preferences: planner=${roles.planner || "default"}, worker=${roles.worker || "default"}, reviewer=${roles.reviewer || "default"}.`,
    "If a gate blocks you, report the exact reason instead of trying to bypass it.",
  ].join("\n");
}

/** @param {{ created?: string[], existing?: string[], context?: { testCommand?: string, sourceDirs?: string[], uiDirs?: string[] } }} [result] */
export function buildInitPrompt({ created = [], existing = [], context = {} } = {}) {
  return [
    "You are initializing the factory's shared project docs. Do not just leave templates.",
    "",
    `Created: ${created.length ? created.join(", ") : "none"}`,
    `Already present: ${existing.length ? existing.join(", ") : "none"}`,
    `Detected test command: ${context.testCommand || "(none — ask the user)"}`,
    `Detected source roots: ${(context.sourceDirs || []).join(", ") || "(none)"}`,
    `Detected UI surfaces: ${(context.uiDirs || []).join(", ") || "(none)"}`,
    "",
    "Use the grilling and domain-modeling skills. Ask the user one question at a time,",
    "with a recommended answer, until you can fill these files with real content:",
    "1. GLOSSARY.md — the project's actual domain terms, not placeholder examples.",
    "2. docs/factory/PROJECT.md — the real test command, seams to test, source roots, UI surfaces.",
    "3. docs/adr/ — only add an ADR if there is a real decision (data ownership, seam, auth, money).",
    "",
    "If you open a factory ticket for the docs, use a fast targeted testCommand",
    "(the docs contract test), the full suite as verifyCommand, and a timeoutMs",
    "large enough for the full suite.",
    "",
    "Rules:",
    "- Read README, pyproject.toml/package.json, tests, and existing docs first.",
    "- Preserve existing terms and user edits. Append or update; never overwrite blindly.",
    "- If the test command is detected, confirm it with the user before writing.",
    "- Do not invent domain terms. If the repo does not make it clear, ask.",
    "- Stop after the docs are filled and report the files and the test command.",
  ].join("\n");
}

export function buildVerifyKickoff(state) {
  return [
    `Verify ticket ${state.ticket.id}: ${state.ticket.title}`,
    "Use the factory-verify skill.",
    "Run the configured test command first.",
    needsBrowser(state)
      ? "Then verify the UI in ego-browser, capture a screenshot, and record browser evidence."
      : "Then record non-UI verification evidence.",
    "Do not edit source during VERIFY.",
  ].join("\n");
}
