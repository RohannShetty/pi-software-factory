import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { loadConfigFor } from "../../lib/config.js";
import { egoAvailable } from "../../lib/ego.js";
import { initProject } from "../../lib/init.js";
import { addConstraint, normalizeConstraint } from "../../lib/constraints.js";
import { buildInitPrompt, buildKickoffPrompt, buildVerifyKickoff } from "../../lib/prompt.js";
import {
  advance,
  createState,
  factoryDir,
  now,
  recordApproval,
  resetState,
  safeReadState,
  summary,
  writeState,
} from "../../lib/state.js";
import { relativeToCwd } from "../../lib/gates.js";
import { doctorLines, pickRoleLoop, settingsMenu, setupWizard, syncUi, updateVendoredSkills } from "./ui.js";

function parseFactoryArgs(args: string) {
  const trimmed = String(args || "").trim();
  const [sub = "status", ...rest] = trimmed ? trimmed.split(/\s+/) : [];
  return { sub, rest, tail: rest.join(" ") };
}

async function startTicket(args: string, ctx: ExtensionContext): Promise<{ ok: true; text: string } | { ok: false }> {
  const cwd = ctx.cwd;
  const loaded = safeReadState(cwd);
  if (loaded.error) {
    ctx.ui.notify(`Factory state error: ${loaded.error}. Run /factory reset.`, "error");
    return { ok: false };
  }
  let state = loaded.state;
  if (state && state.stage !== "DONE") {
    const emptySpec = !state.spec?.acceptance?.length && !state.spec?.testCommand;
    if (state.stage === "TRIAGE" && emptySpec) {
      const title = args.trim() || state.ticket.title;
      state.ticket.title = title;
      state.ticket.description = state.ticket.description || "";
      state = writeState(cwd, state);
      ctx.ui.notify(`Resuming ${state.ticket.id} at TRIAGE.`, "info");
      ctx.ui.setWidget("factory", summary(state).split("\n"));
      return { ok: true, text: buildKickoffPrompt(state, loadConfigFor(cwd), cwd) };
    }
    ctx.ui.notify(
      state.stage === "BLOCKED"
        ? `Factory ${state.ticket.id} is BLOCKED after repeated failures. Use /factory replan.`
        : `Factory already has ${state.ticket.id} at ${state.stage}. Use /factory reset first, or /factory resume.`,
      "warning",
    );
    return { ok: false };
  }

  let title = args.trim();
  if (!title && ctx.hasUI) {
    title = (await ctx.ui.input("Bug title", "What is broken?")) || "";
  }
  if (!title) {
    ctx.ui.notify("Usage: /factory fix <short description>", "error");
    return { ok: false };
  }

  state = createState(title);
  state = writeState(cwd, state);
  ctx.ui.setStatus("factory", `factory: ${state.stage}`);
  ctx.ui.notify(`Started ${state.ticket.id}: ${state.ticket.title}`, "info");
  ctx.ui.setWidget("factory", summary(state).split("\n"));
  return { ok: true, text: buildKickoffPrompt(state, loadConfigFor(cwd), cwd) };
}

export function createFollowUpTickets(cwd: string, items: string[]) {
  if (!items.length) return [];
  const dir = join(factoryDir(cwd), "tickets");
  mkdirSync(dir, { recursive: true });
  return items.map((item, index) => {
    const id = `FU-${Date.now().toString(36)}-${index + 1}`;
    const path = join(dir, `${id}.md`);
    const body = [
      `# ${item}`,
      "",
      `- Created: ${now()}`,
      "- Source: factory review follow-up",
      "- Status: open",
      "",
      "## Context",
      "",
      "This came from the review artifact. Reproduce it, write the failing test, then run the factory loop.",
    ].join("\n");
    writeFileSync(path, `${body}\n`, "utf8");
    return { id, path: relativeToCwd(path, cwd), title: item };
  });
}

export async function handleFactoryCommand(text: string, ctx: ExtensionContext) {
  const args = String(text || "").replace(/^\/factory\s*/, "");
  const { sub, tail } = parseFactoryArgs(args);

  if (sub === "fix") {
    const result = await startTicket(tail, ctx);
    if (!result.ok) return { action: "handled" as const };
    return { action: "transform" as const, text: result.text };
  }

  if (sub === "resume") {
    const loaded = safeReadState(ctx.cwd);
    if (loaded.error) {
      ctx.ui.notify(`Factory state error: ${loaded.error}. Run /factory reset.`, "error");
      return { action: "handled" as const };
    }
    if (!loaded.state) {
      ctx.ui.notify("No active factory ticket to resume.", "info");
      return { action: "handled" as const };
    }
    ctx.ui.notify(`Resuming ${loaded.state.ticket.id} at ${loaded.state.stage}.`, "info");
    syncUi(ctx, loaded.state);
    return { action: "transform" as const, text: buildKickoffPrompt(loaded.state, loadConfigFor(ctx.cwd), ctx.cwd) };
  }

  if (sub === "replan") {
    const loaded = safeReadState(ctx.cwd);
    if (loaded.error) {
      ctx.ui.notify(`Factory state error: ${loaded.error}. Run /factory reset.`, "error");
      return { action: "handled" as const };
    }
    if (!loaded.state) {
      ctx.ui.notify("No active factory ticket.", "info");
      return { action: "handled" as const };
    }
    if (loaded.state.stage !== "BLOCKED") {
      ctx.ui.notify(`Replan is only valid from BLOCKED; current stage is ${loaded.state.stage}.`, "warning");
      return { action: "handled" as const };
    }
    if (ctx.hasUI) {
      const ok = await ctx.ui.confirm(
        "Replan ticket",
        "Clear the current spec, keep the attempt history, and return to SPEC?",
      );
      if (!ok) return { action: "handled" as const };
    }
    const state = loaded.state;
    state.spec.planVersion = Number(state.spec.planVersion || 1) + 1;
    state.spec.acceptance = [];
    state.spec.testCommand = "";
    state.spec.verifyCommand = "";
    state.spec.ui = false;
    // Risk is monotonic per ticket; set_spec still rejects any downgrade.
    state.evidence.redTest = null;
    state.evidence.greenTest = null;
    state.evidence.verifyFingerprint = null;
    state.evidence.uiEscalation = null;
    state.evidence.humanApprovals = [];
    advance(state, "SPEC", `Replanned after block (plan v${state.spec.planVersion})`);
    const saved = writeState(ctx.cwd, state);
    syncUi(ctx, saved);
    return { action: "transform" as const, text: buildKickoffPrompt(saved, loadConfigFor(ctx.cwd), ctx.cwd) };
  }

  if (sub === "approve") {
    const loaded = safeReadState(ctx.cwd);
    if (loaded.error || !loaded.state) {
      ctx.ui.notify(loaded.error ? `Factory state error: ${loaded.error}` : "No active factory ticket.", "error");
      return { action: "handled" as const };
    }
    const state = loaded.state;
    if (state.spec?.risk !== "irreversible") {
      ctx.ui.notify("Only an irreversible ticket needs human approval.", "info");
      return { action: "handled" as const };
    }
    if (state.stage !== "SPEC") {
      ctx.ui.notify(`Approval is recorded at SPEC; current stage is ${state.stage}.`, "warning");
      return { action: "handled" as const };
    }
    if (!state.spec.acceptance?.length || !state.spec.testCommand || !state.spec.verifyCommand) {
      ctx.ui.notify("Record the complete spec before requesting approval.", "warning");
      return { action: "handled" as const };
    }
    if (!ctx.hasUI) {
      ctx.ui.notify("Refusing to record human approval without an interactive confirmation.", "error");
      return { action: "handled" as const };
    }
    const ok = await ctx.ui.confirm(
      `Approve irreversible ticket ${state.ticket.id}?`,
      [
        `Risk: ${state.spec.risk}; UI evidence: ${state.spec.ui ? "required" : "not declared"}`,
        `Test: ${state.spec.testCommand}`,
        `Verify: ${state.spec.verifyCommand}`,
        "",
        ...state.spec.acceptance,
      ].join("\n"),
    );
    if (!ok) return { action: "handled" as const };
    const latest = safeReadState(ctx.cwd);
    if (latest.error || latest.state?.sig !== state.sig) {
      ctx.ui.notify("The factory state changed during confirmation. Review the current spec and confirm again.", "warning");
      return { action: "handled" as const };
    }
    recordApproval(state, tail || "approved at SPEC");
    advance(state, "RED_TEST", "Human approved irreversible ticket");
    const saved = writeState(ctx.cwd, state);
    syncUi(ctx, saved);
    return { action: "transform" as const, text: buildKickoffPrompt(saved, loadConfigFor(ctx.cwd), ctx.cwd) };
  }

  if (sub === "status") {
    const loaded = safeReadState(ctx.cwd);
    if (loaded.error) {
      ctx.ui.notify(`Factory state error: ${loaded.error}. Run /factory reset.`, "error");
      return { action: "handled" as const };
    }
    const body = summary(loaded.state);
    ctx.ui.setWidget("factory", body.split("\n"));
    ctx.ui.setStatus?.("factory", loaded.state ? `factory: ${loaded.state.stage}` : undefined);
    ctx.ui.notify(loaded.state ? `Factory: ${loaded.state.stage}` : "Factory: no active ticket", "info");
    return { action: "handled" as const };
  }

  if (sub === "reset") {
    if (!ctx.hasUI) {
      ctx.ui.notify("Reset requires interactive confirmation.", "warning");
      return { action: "handled" as const };
    }
    const loaded = safeReadState(ctx.cwd);
    const state = loaded.state;
    if (!state && !loaded.error) {
      ctx.ui.notify("No active factory ticket.", "info");
      return { action: "handled" as const };
    }
    if (ctx.hasUI) {
      const ok = await ctx.ui.confirm("Reset factory", `Abandon ${state?.ticket?.id || "the current state"}?`);
      if (!ok) return { action: "handled" as const };
    }
    resetState(ctx.cwd);
    ctx.ui.setStatus("factory", undefined);
    ctx.ui.setWidget("factory", []);
    ctx.ui.notify("Factory reset.", "info");
    return { action: "handled" as const };
  }

  if (sub === "learn") {
    if (!ctx.hasUI) {
      ctx.ui.notify("Learning requires interactive human confirmation.", "warning");
      return { action: "handled" as const };
    }
    const loaded = safeReadState(ctx.cwd);
    const supplied = args.replace(/^\s*learn[ \t]*/, "");
    try {
      const proposed = !loaded.state?.tampered ? loaded.state?.evidence?.retro?.proposedConstraint : null;
      const rule = normalizeConstraint(supplied || proposed);
      if (!rule) throw new Error("No constraint was supplied or proposed.");
      const ok = await ctx.ui.confirm("Accept a standing constraint?", rule);
      if (ok) ctx.ui.notify(addConstraint(ctx.cwd, rule), "info");
    } catch (error) {
      ctx.ui.notify(error instanceof Error ? error.message : "Could not record constraint.", "warning");
    }
    return { action: "handled" as const };
  }

  if (sub === "verify") {
    const loaded = safeReadState(ctx.cwd);
    if (loaded.error) {
      ctx.ui.notify(`Factory state error: ${loaded.error}. Run /factory reset.`, "error");
      return { action: "handled" as const };
    }
    const state = loaded.state;
    if (!state) {
      ctx.ui.notify("No active factory ticket.", "error");
      return { action: "handled" as const };
    }
    const config = loadConfigFor(ctx.cwd);
    const ego = egoAvailable({
      ...process.env,
      EGO_BROWSER_PATH: config.ego?.command || process.env.EGO_BROWSER_PATH,
    });
    const lines = [
      buildVerifyKickoff(state),
      "",
      ego.available
        ? `ego-browser: available (${ego.command})`
        : `ego-browser: ${ego.reason}`,
    ];
    ctx.ui.setWidget("factory", lines);
    ctx.ui.notify(ego.available ? "Verification prompt ready." : ego.reason, ego.available ? "info" : "warning");
    return { action: "transform" as const, text: lines.join("\n") };
  }

  if (sub === "init") {
    const result = initProject(ctx.cwd);
    const lines = [
      ...result.created.map((path) => `created ${path}`),
      ...result.existing.map((path) => `kept ${path}`),
      "",
      "Next: fill GLOSSARY.md and docs/factory/PROJECT.md with the project's real terms and seams.",
    ];
    ctx.ui.setWidget("factory-init", lines);
    ctx.ui.notify(result.created.length ? `Created ${result.created.length} project doc(s).` : "Project docs already exist.", "info");
    if (ctx.hasUI && !tail.includes("--quick")) {
      return { action: "transform" as const, text: buildInitPrompt(result) };
    }
    return { action: "handled" as const };
  }

  if (sub === "settings") {
    await settingsMenu(ctx);
    return { action: "handled" as const };
  }

  if (sub === "setup") {
    await setupWizard(ctx);
    return { action: "handled" as const };
  }

  if (sub === "doctor") {
    const lines = doctorLines(ctx);
    ctx.ui.setWidget("factory-doctor", lines);
    ctx.ui.notify(lines[0] || "Factory doctor", "info");
    return { action: "handled" as const };
  }

  if (sub === "roles") {
    await pickRoleLoop(ctx);
    return { action: "handled" as const };
  }

  if (sub === "update") {
    await updateVendoredSkills(ctx, tail);
    return { action: "handled" as const };
  }

  const help = [
    "/factory fix <description> — start a gated bug-fix loop",
    "/factory init — create GLOSSARY.md, an ADR, and project context",
    "/factory status — show stage, evidence, next action",
    "/factory resume — continue the active ticket",
    "/factory learn [rule] — confirm a standing rule or the retro proposal",
    "/factory replan — re-spec a BLOCKED ticket while keeping attempts",
    "/factory approve — human sign-off for an irreversible ticket",
    "/factory verify — run test and browser verification",
    "/factory setup — walk through ego, Jev, and role models",
    "/factory settings — edit project settings",
    "/factory roles — pick a model for each role",
    "/factory doctor — check ego, Jev, models, state, vendor",
    "/factory update [--apply] — check or update vendored skills",
    "/factory reset — clear the current ticket",
    "/factory help — this list",
    "",
    "Gates: SPEC -> RED_TEST -> FIX -> VERIFY -> REVIEW -> RETRO -> DONE",
  ];
  ctx.ui.setWidget("factory", help);
  ctx.ui.notify("Factory commands ready.", "info");
  return { action: "handled" as const };
}
