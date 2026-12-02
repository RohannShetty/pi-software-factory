import { exec } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { isToolCallEventType } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { loadConfigFor, roleEntries, saveProjectConfig, resetProjectConfig, configPaths } from "../../lib/config.js";
import { askJev, choiceQuestion, resolveJevConfig } from "../../lib/jev.js";
import { buildEgoVerificationPrompt, egoAvailable } from "../../lib/ego.js";
import { initProject, docsStatus } from "../../lib/init.js";
import { packageInfo, vendoredInfo } from "../../lib/package.js";
import {
  advance,
  createState,
  factoryDir,
  nextAction,
  now,
  readState,
  resetState,
  summary,
  writeState,
} from "../../lib/state.js";
import {
  analyzeTestOutput,
  checkEditAllowed,
  isUiPath,
  relativeToCwd,
  validateBrowserEvidence,
  validateRetroArtifact,
  validateReviewArtifact,
  validateTestCommand,
} from "../../lib/gates.js";
import { changedFiles, currentHead, diffExcerpt, diffStat, dirtyFiles, testTampering } from "../../lib/git.js";
import { buildContextMessage, buildInitPrompt, buildKickoffPrompt, buildVerifyKickoff } from "../../lib/prompt.js";

const execAsync = promisify(exec);

function text(value: string) {
  return { content: [{ type: "text" as const, text: value }], details: {} };
}

async function runShell(command: string, cwd: string, timeoutMs: number) {
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  delete env.NODE_TEST_ISOLATION;
  delete env.NODE_OPTIONS;
  try {
    const result = await execAsync(command, {
      cwd,
      env,
      timeout: timeoutMs,
      maxBuffer: 20 * 1024 * 1024,
      windowsHide: true,
    });
    return {
      exitCode: 0,
      stdout: String(result.stdout || ""),
      stderr: String(result.stderr || ""),
      timedOut: false,
    };
  } catch (error: any) {
    return {
      exitCode: typeof error?.code === "number" ? error.code : 1,
      stdout: String(error?.stdout || ""),
      stderr: String(error?.stderr || error?.message || ""),
      timedOut: Boolean(error?.killed),
    };
  }
}

function saveLog(cwd: string, label: string, command: string, result: any) {
  const dir = join(factoryDir(cwd), "evidence");
  mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const path = join(dir, `${label}-${stamp}.log`);
  const body = [
    `command: ${command}`,
    `exitCode: ${result.exitCode}`,
    `timedOut: ${result.timedOut}`,
    "",
    "--- stdout ---",
    result.stdout,
    "",
    "--- stderr ---",
    result.stderr,
  ].join("\n");
  writeFileSync(path, body, "utf8");
  return path;
}

function tail(value: string, limit = 4000) {
  if (value.length <= limit) return value;
  return value.slice(value.length - limit);
}

async function jevGate(
  state: any,
  cwd: string,
  kind: "browser" | "review",
  context: { review?: { text: string; diff: string }; browser?: any } = {},
) {
  const config = loadConfigFor(cwd);
  if (!config.jev?.enabled || process.env.FACTORY_JEV_DISABLED === "1") {
    return { ok: true, skipped: true, reason: "Jev disabled" };
  }
  const jevConfig = resolveJevConfig(process.env, config.jev);
  const questions =
    kind === "browser"
      ? {
          evidence: choiceQuestion(
            "Is the recorded browser evidence sufficient to prove every acceptance criterion passed?",
            ["sufficient", "insufficient"],
          ),
        }
      : {
          blocking: choiceQuestion(
            "Does this review report a blocking defect that should stop the ticket?",
            ["none", "minor", "blocking"],
          ),
        };

  const result = await askJev({
    state: {
      ticket: state.ticket,
      acceptance: state.spec.acceptance,
      stage: state.stage,
      test: state.evidence.greenTest
        ? {
            status: state.evidence.greenTest.status,
            command: state.evidence.greenTest.command,
            exitCode: state.evidence.greenTest.exitCode,
          }
        : null,
      review: context.review || null,
      browser: context.browser || state.evidence.browser || null,
    },
    questions: questions as any,
    config: jevConfig as any,
  } as any);

  state.evidence.jev.push({
    at: now(),
    kind,
    profile: result.profile || jevConfig.profile,
    ok: result.ok,
    skipped: Boolean(result.skipped),
    answers: result.answers || null,
    error: result.error || result.reason || null,
  });

  if (!result.ok) {
    if (state.spec?.risk && state.spec.risk !== "contained") {
      return {
        ok: false,
        reason: `Jev is unavailable for a ${state.spec.risk} ticket; fail closed. ${result.error || result.reason || ""}`.trim(),
      };
    }
    return { ok: true, skipped: true, reason: result.error || result.reason };
  }

  if (kind === "browser") {
    const answer = result.answers?.evidence;
    const choice = answer?.type === "choice" ? answer.choice : null;
    if (choice !== "sufficient" && choice !== "insufficient") {
      return { ok: false, reason: "Jev returned no valid browser choice; fail closed." };
    }
    if (choice === "insufficient" && config.jev.gateOnInsufficientEvidence) {
      return { ok: false, reason: "Jev judged the browser evidence insufficient." };
    }
    return { ok: true, choice };
  }

  const answer = result.answers?.blocking;
  const choice = answer?.type === "choice" ? answer.choice : null;
  if (choice !== "none" && choice !== "minor" && choice !== "blocking") {
    return { ok: false, reason: "Jev returned no valid review choice; fail closed." };
  }
  if (choice === "blocking") {
    return { ok: false, reason: "Jev judged the review contains a blocking finding." };
  }
  return { ok: true, choice };
}

function parseFactoryArgs(args: string) {
  const trimmed = String(args || "").trim();
  const [sub = "status", ...rest] = trimmed.split(/\s+/);
  return { sub, rest, tail: rest.join(" ") };
}

async function startTicket(args: string, ctx: ExtensionContext) {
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
      return { ok: true, text: buildKickoffPrompt(state, loadConfigFor(cwd)) };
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
  return { ok: true, text: buildKickoffPrompt(state, loadConfigFor(cwd)) };
}

function safeReadState(cwd: string) {
  try {
    return { state: readState(cwd), error: null as string | null };
  } catch (error: any) {
    return { state: null, error: String(error?.message || error) };
  }
}

function availableModelIds(ctx: ExtensionContext) {
  const registry = (ctx as any).modelRegistry;
  const models = registry?.getAvailable?.() || [];
  return models
    .map((model: any) => `${model.provider}/${model.id}`)
    .filter(Boolean)
    .sort();
}

function doctorLines(ctx: ExtensionContext) {
  const config = loadConfigFor(ctx.cwd);
  const ego = egoAvailable({
    ...process.env,
    EGO_BROWSER_PATH: config.ego?.command || process.env.EGO_BROWSER_PATH,
  });
  const jev = resolveJevConfig(process.env, config.jev);
  const models = availableModelIds(ctx);
  const roles = roleEntries(config);
  const missing = roles.filter((entry) => !models.includes(entry.model));
  const loaded = safeReadState(ctx.cwd);
  const pkg = packageInfo();
  const vendor = vendoredInfo();
  const docs = docsStatus(ctx.cwd);

  const stateText = loaded.error
    ? `error — ${loaded.error}`
    : loaded.state
      ? `${loaded.state.stage}${loaded.state.tampered ? " (TAMPERED)" : ""}`
      : "none";

  return [
    `package: ${pkg.name || "pi-software-factory"} @ ${pkg.version || "unknown"}`,
    `state: ${stateText}`,
    `ego: ${ego.available ? `${ego.version} (${ego.source})` : `MISSING — ${ego.reason}`}`,
    `jev: ${jev.missing ? `MISSING (profile ${jev.profile})` : `${jev.profile} / ${jev.model}`}`,
    `models: ${models.length} available; ${missing.length} role(s) unavailable`,
    `docs: glossary ${docs.glossary ? "present" : "missing"}, ADR ${docs.adr ? "present" : "missing"}, project context ${docs.project ? "present" : "missing"}`,
    `vendor: ${vendor ? `${vendor.commit.slice(0, 12)} (${vendor.commitDate?.slice(0, 10) || "unknown"})` : "MISSING"}`,
    ...(missing.length
      ? ["", "Role models not found in this session:", ...missing.map((entry) => `- ${entry.role}: ${entry.model}`)]
      : []),
    "",
    "Run /factory setup to fix the gaps.",
  ];
}

async function pickModel(ctx: ExtensionContext, role: string, current: string | null) {
  const ids = availableModelIds(ctx);
  if (ids.length === 0) {
    ctx.ui.notify("No models are available in this session. Run /login or /model first.", "warning");
    return null;
  }
  const choice = await ctx.ui.select(`Model for ${role} (current: ${current || "none"})`, ids);
  return choice || null;
}

async function pickRoleLoop(ctx: ExtensionContext) {
  while (ctx.hasUI) {
    const config = loadConfigFor(ctx.cwd);
    const models = availableModelIds(ctx);
    const entries = roleEntries(config);
    const items = [
      ...entries.map((entry) => `${entry.role} — ${entry.model}${models.includes(entry.model) ? "" : " (unavailable)"}`),
      "Done",
    ];
    const selected = await ctx.ui.select("Factory role models", items);
    if (!selected || selected === "Done") return;
    const role = selected.split(" — ")[0];
    const current = entries.find((entry) => entry.role === role)?.model || null;
    const model = await pickModel(ctx, role, current);
    if (!model) continue;
    saveProjectConfig(ctx.cwd, { roles: { [role]: model } });
    ctx.ui.notify(`${role} → ${model} saved to .factory/config.json`, "info");
  }
}

async function setJevProfileMenu(ctx: ExtensionContext) {
  const config = loadConfigFor(ctx.cwd);
  const choice = await ctx.ui.select(`Jev profile (current: ${config.jev.profile})`, [
    "auto",
    "typesafe",
    "opencode-zen",
    "openrouter",
    "vercel",
  ]);
  if (!choice) return;
  saveProjectConfig(ctx.cwd, { jev: { profile: choice } });
  ctx.ui.notify(`Jev profile → ${choice}`, "info");
}

async function settingsMenu(ctx: ExtensionContext) {
  while (ctx.hasUI) {
    const config = loadConfigFor(ctx.cwd);
    const choice = await ctx.ui.select("Factory settings", [
      `Jev profile: ${config.jev.profile}`,
      `Jev model: ${config.jev.model || "(provider default)"}`,
      `Jev gate: ${config.jev.enabled ? "on" : "off"}`,
      `Ego required for UI: ${config.ego.requireForUiChanges ? "yes" : "no"}`,
      `Ego command: ${config.ego.command || "(auto-detect)"}`,
      `Test timeout: ${config.limits.testTimeoutMs} ms`,
      "Role models",
      "Show effective config",
      "Reset project config",
      "Close",
    ]);

    if (!choice || choice === "Close") return;

    if (choice.startsWith("Jev profile")) {
      await setJevProfileMenu(ctx);
      continue;
    }

    if (choice.startsWith("Jev model")) {
      const value = await ctx.ui.input("Jev model", "Leave blank for the provider default");
      saveProjectConfig(ctx.cwd, { jev: { model: value?.trim() || null } });
      ctx.ui.notify(value?.trim() ? `Jev model → ${value.trim()}` : "Jev model → provider default", "info");
      continue;
    }

    if (choice.startsWith("Jev gate")) {
      saveProjectConfig(ctx.cwd, { jev: { enabled: !config.jev.enabled } });
      ctx.ui.notify(`Jev gate ${config.jev.enabled ? "off" : "on"}`, "info");
      continue;
    }

    if (choice.startsWith("Ego required")) {
      saveProjectConfig(ctx.cwd, { ego: { requireForUiChanges: !config.ego.requireForUiChanges } });
      ctx.ui.notify(`Ego requirement ${config.ego.requireForUiChanges ? "off" : "on"}`, "info");
      continue;
    }

    if (choice.startsWith("Ego command")) {
      const value = await ctx.ui.input("ego-browser command or absolute path", config.ego.command || "");
      saveProjectConfig(ctx.cwd, { ego: { command: value?.trim() || null } });
      ctx.ui.notify(value?.trim() ? `Ego command → ${value.trim()}` : "Ego command → auto-detect", "info");
      continue;
    }

    if (choice.startsWith("Test timeout")) {
      const value = await ctx.ui.input("Test timeout in ms", String(config.limits.testTimeoutMs));
      const parsed = Number(value);
      if (!Number.isFinite(parsed) || parsed < 1000) {
        ctx.ui.notify("Timeout must be at least 1000 ms.", "error");
        continue;
      }
      saveProjectConfig(ctx.cwd, { limits: { testTimeoutMs: parsed } });
      ctx.ui.notify(`Test timeout → ${parsed} ms`, "info");
      continue;
    }

    if (choice === "Role models") {
      await pickRoleLoop(ctx);
      continue;
    }

    if (choice === "Show effective config") {
      const lines = JSON.stringify(config, null, 2).split("\n");
      ctx.ui.setWidget("factory-settings", lines);
      ctx.ui.notify(`Config: ${configPaths(ctx.cwd).project}`, "info");
      continue;
    }

    if (choice === "Reset project config") {
      const ok = await ctx.ui.confirm("Reset project config", "Delete .factory/config.json and fall back to package defaults?");
      if (!ok) continue;
      resetProjectConfig(ctx.cwd);
      ctx.ui.notify("Project config removed.", "info");
    }
  }
}

async function setupWizard(ctx: ExtensionContext) {
  const lines = doctorLines(ctx);
  ctx.ui.setWidget("factory-setup", lines);
  if (!ctx.hasUI) {
    ctx.ui.notify(lines.join("\n"), "info");
    return;
  }
  const choice = await ctx.ui.select("Factory setup", [
    "Show checks",
    "Initialize project docs",
    "Pick role models",
    "Set Jev profile",
    "Open settings",
    "Close",
  ]);
  if (!choice || choice === "Close" || choice === "Show checks") return;
  if (choice === "Initialize project docs") {
    const result = initProject(ctx.cwd);
    ctx.ui.notify(
      result.created.length ? `Created ${result.created.length} project doc(s).` : "Project docs already exist.",
      "info",
    );
    return;
  }
  if (choice === "Pick role models") return pickRoleLoop(ctx);
  if (choice === "Set Jev profile") return setJevProfileMenu(ctx);
  if (choice === "Open settings") return settingsMenu(ctx);
}

async function updateVendoredSkills(ctx: ExtensionContext, tail: string) {
  const apply = tail.includes("--apply");
  if (apply) {
    const ok = await ctx.ui.confirm(
      "Update vendored skills",
      "Fetch Matt Pocock's upstream repo and overwrite the vendored skill directories?",
    );
    if (!ok) return;
  }
  const script = fileURLToPath(new URL("../../scripts/update-vendor.mjs", import.meta.url));
  const result = await runShell(`node "${script}"${apply ? " --apply" : ""}`, ctx.cwd, 180000);
  const output = `${result.stdout}${result.stderr}`.trim();
  ctx.ui.setWidget("factory-update", output.split("\n"));
  ctx.ui.notify(
    result.exitCode === 0 ? "Vendored skills are current." : result.exitCode === 2 ? "Update available." : "Update check failed.",
    result.exitCode === 0 ? "info" : "warning",
  );
}

function createFollowUpTickets(cwd: string, items: string[]) {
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

async function handleFactoryCommand(text: string, ctx: ExtensionContext) {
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
    return { action: "transform" as const, text: buildKickoffPrompt(loaded.state, loadConfigFor(ctx.cwd)) };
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
    state.evidence.redTest = null;
    state.evidence.greenTest = null;
    advance(state, "SPEC", `Replanned after block (plan v${state.spec.planVersion})`);
    writeState(ctx.cwd, state);
    return { action: "transform" as const, text: buildKickoffPrompt(state, loadConfigFor(ctx.cwd)) };
  }

  if (sub === "status") {
    const loaded = safeReadState(ctx.cwd);
    if (loaded.error) {
      ctx.ui.notify(`Factory state error: ${loaded.error}. Run /factory reset.`, "error");
      return { action: "handled" as const };
    }
    const body = summary(loaded.state);
    ctx.ui.setWidget("factory", body.split("\n"));
    ctx.ui.notify(loaded.state ? `Factory: ${loaded.state.stage}` : "Factory: no active ticket", "info");
    return { action: "handled" as const };
  }

  if (sub === "reset") {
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
    "/factory replan — re-spec a BLOCKED ticket while keeping attempts",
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

export default function factoryExtension(pi: ExtensionAPI) {
  pi.registerCommand("factory", {
    description: "Gated bug-fix loop: spec, failing test, fix, verify, review, retro",
    getArgumentCompletions: (prefix) => {
      const subcommands = ["fix", "init", "status", "resume", "replan", "reset", "help", "verify", "setup", "settings", "roles", "doctor", "update"];
      return subcommands
        .filter((item) => item.startsWith(prefix.trim()))
        .map((item) => ({ value: item, label: item }));
    },
    handler: async (args, ctx) => {
      const result = await handleFactoryCommand(`/factory ${args}`, ctx);
      if (result.action !== "transform") return;
      if (ctx.isIdle()) {
        pi.sendUserMessage(result.text);
      } else {
        pi.sendUserMessage(result.text, { deliverAs: "followUp" });
      }
    },
  });

  pi.registerTool({
    name: "factory_state",
    label: "Factory State",
    description:
      "Read or advance the gated software-factory ticket. Use set_spec before editing source, run_test to prove red/green, and record_* for verification, review, and retro evidence.",
    promptSnippet:
      "Read or advance the software-factory ticket: spec, red test, fix, verify, review, retro.",
    promptGuidelines: [
      "Call factory_state set_spec before editing source.",
      "Call factory_state run_test to prove the test fails before the fix and passes after it.",
      "Never claim verification without recording evidence through factory_state.",
    ],
    parameters: Type.Object({
      action: Type.Unsafe<string>({
        type: "string",
        enum: [
          "status",
          "start",
          "set_spec",
          "run_test",
          "record_verify",
          "record_browser",
          "record_review",
          "record_retro",
          "reset",
        ],
      }),
      title: Type.Optional(Type.String()),
      description: Type.Optional(Type.String()),
      acceptance: Type.Optional(Type.Array(Type.String())),
      testCommand: Type.Optional(Type.String()),
      verifyCommand: Type.Optional(Type.String()),
      timeoutMs: Type.Optional(Type.Number()),
      ui: Type.Optional(Type.Boolean()),
      url: Type.Optional(Type.String()),
      screenshot: Type.Optional(Type.String()),
      notes: Type.Optional(Type.String()),
      path: Type.Optional(Type.String()),
      cause: Type.Optional(Type.String()),
      prevention: Type.Optional(Type.String()),
    }),
    async execute(_toolCallId, params, signal, _onUpdate, ctx) {
      const cwd = ctx.cwd;
      let state = readState(cwd);

      if (params.action === "status") return text(summary(state));

      if (params.action === "reset") {
        resetState(cwd);
        return text("Factory state reset.");
      }

      if (params.action === "start") {
        if (state && state.stage !== "DONE") {
          return text(`A ticket is already active at ${state.stage}. Reset it first.`);
        }
        if (!params.title) return text("start requires title.");
        state = writeState(cwd, createState(params.title, params.description || ""));
        return text(summary(state));
      }

      if (!state) return text("No active ticket. Run /factory fix <description> first.");
      if (state.tampered) {
        return text("Factory state failed its integrity check. Run /factory reset, then start again.");
      }

      if (params.action === "set_spec") {
        if (state.stage !== "TRIAGE" && state.stage !== "SPEC") {
          return text(`set_spec is only valid in TRIAGE or SPEC, current stage is ${state.stage}.`);
        }
        const acceptance = (params.acceptance || []).map((item) => item.trim()).filter(Boolean);
        if (acceptance.length === 0) return text("set_spec requires at least one acceptance criterion.");
        if (!params.testCommand) return text("set_spec requires testCommand, for example `npm test`.");
        const commandVerdict = validateTestCommand(params.testCommand);
        if (!commandVerdict.ok) return text(commandVerdict.reason);

        state.spec.acceptance = acceptance;
        state.spec.testCommand = params.testCommand;
        state.spec.verifyCommand = params.verifyCommand || params.testCommand;
        if (params.timeoutMs !== undefined) {
          const timeout = Number(params.timeoutMs);
          if (!Number.isFinite(timeout) || timeout < 5000 || timeout > 1800000) {
            return text("timeoutMs must be between 5000 and 1800000 (5 seconds to 30 minutes).");
          }
          state.spec.timeoutMs = timeout;
        }
        state.spec.ui = Boolean(params.ui);
        if (!state.spec.baseSha) {
          state.spec.baseSha = currentHead(cwd);
          state.spec.baselineDirty = dirtyFiles(cwd);
        }
        if (state.stage === "TRIAGE") advance(state, "SPEC", "Acceptance criteria recorded");
        advance(state, "RED_TEST", "Ready for a failing test");
        writeState(cwd, state);
        return text(`${summary(state)}\n\nNow write a test that fails for the right reason, then call run_test.`);
      }

      if (params.action === "run_test") {
        if (state.stage !== "RED_TEST" && state.stage !== "FIX") {
          return text(`run_test is only valid in RED_TEST or FIX, current stage is ${state.stage}.`);
        }
        const command = state.spec.testCommand;
        if (!command) return text("No testCommand recorded. Call set_spec first.");

        const config = loadConfigFor(cwd);
        const timeoutMs = state.spec.timeoutMs || config.limits?.testTimeoutMs || 300000;
        const result = await runShell(command, cwd, timeoutMs);
        const log = saveLog(cwd, state.stage.toLowerCase(), command, result);
        const analysis = analyzeTestOutput(command, result);
        const evidence = {
          command,
          exitCode: result.exitCode,
          status: result.exitCode === 0 ? "passed" : "failed",
          timedOut: result.timedOut,
          zeroTests: analysis.zeroTests,
          planVersion: Number(state.spec.planVersion || 1),
          log,
          at: now(),
        };

        if (analysis.commandError || analysis.timedOut) {
          const envFailures = Array.isArray(state.evidence.envFailures) ? state.evidence.envFailures : [];
          envFailures.push(evidence);
          state.evidence.envFailures = envFailures;
          state.evidence.lastEnvFailure = evidence;
          const planVersion = Number(state.spec.planVersion || 1);
          const currentEnvFailures = envFailures.filter((item: any) => item.planVersion === planVersion);
          const maxEnvFailures = Number(config.limits?.maxEnvFailures || 3);
          if (currentEnvFailures.length >= maxEnvFailures) {
            advance(state, "BLOCKED", `Max environment failures reached (${maxEnvFailures})`);
            writeState(cwd, state);
            return text(
              [
                `${summary(state)}`,
                "",
                `Blocked after ${currentEnvFailures.length} environment failures on plan v${planVersion}.`,
                "Fix the test command or environment, then run /factory replan.",
                `Log: ${log}`,
                tail(result.stdout + result.stderr),
              ].join("\n"),
            );
          }
          writeState(cwd, state);
          return text(
            [
              analysis.timedOut
                ? `Test command timed out after ${timeoutMs} ms. Environment failure ${currentEnvFailures.length}/${maxEnvFailures}; not a code-fix attempt.`
                : `Test command did not run (missing binary or shell error). Environment failure ${currentEnvFailures.length}/${maxEnvFailures}; not a code-fix attempt.`,
              `Log: ${log}`,
              tail(result.stdout + result.stderr),
            ].join("\n"),
          );
        }

        if (state.stage === "RED_TEST") {
          if (analysis.zeroTests) {
            return text(
              [
                "The test command ran zero tests. That is not a red test.",
                "Add a test that exercises the bug, then run run_test again.",
                `Log: ${log}`,
                tail(result.stdout + result.stderr),
              ].join("\n"),
            );
          }
          if (result.exitCode === 0) {
            return text(
              [
                "The test passed, so it is not a red test.",
                "Make the test reproduce the bug and fail for the right reason.",
                `Log: ${log}`,
                tail(result.stdout + result.stderr),
              ].join("\n"),
            );
          }
          state.evidence.redTest = evidence;
          advance(state, "FIX", "Failing test recorded");
          writeState(cwd, state);
          return text(`${summary(state)}\n\nRed test recorded. Fix the source, then call run_test again.`);
        }

        state.evidence.greenTest = evidence;
        if (analysis.zeroTests) {
          writeState(cwd, state);
          return text(
            [
              "The green run executed 0 tests. Rejected.",
              "Make the test command run at least one test before claiming green.",
              `Log: ${log}`,
            ].join("\n"),
          );
        }
        if (result.exitCode !== 0) {
          const planVersion = Number(state.spec.planVersion || 1);
          const allAttempts = Array.isArray(state.evidence.fixAttempts) ? state.evidence.fixAttempts : [];
          const attempts = allAttempts.filter((item: any) => Number(item.planVersion || 1) === planVersion);
          const attempt = { ...evidence, planVersion, summary: tail(result.stdout + result.stderr, 800) };
          attempts.push(attempt);
          state.evidence.fixAttempts = [...allAttempts, attempt];
          const maxAttempts = Number(config.limits?.maxFixAttempts || 3);
          if (attempts.length >= maxAttempts) {
            advance(state, "BLOCKED", `Max fix attempts reached (${maxAttempts})`);
            writeState(cwd, state);
            return text(
              [
                `${summary(state)}`,
                "",
                `Blocked after ${attempts.length} failed fix attempts. Do not guess again.`,
                "Inspect the evidence, then ask the user to run /factory replan.",
                `Log: ${log}`,
                tail(result.stdout + result.stderr),
              ].join("\n"),
            );
          }
          writeState(cwd, state);
          return text(
            [
              `Test still failing (exit ${result.exitCode}), attempt ${attempts.length}/${maxAttempts}.`,
              `Log: ${log}`,
              tail(result.stdout + result.stderr),
            ].join("\n"),
          );
        }
        advance(state, "VERIFY", "Green test recorded");
        writeState(cwd, state);
        return text(`${summary(state)}\n\nGreen test recorded. Record verification evidence next.`);
      }

      if (params.action === "record_verify") {
        if (state.stage !== "VERIFY") return text(`record_verify requires VERIFY, current stage is ${state.stage}.`);
        if (!state.evidence.greenTest || state.evidence.greenTest.status !== "passed") {
          return text("No passing test evidence. Run run_test in FIX first.");
        }
        const config = loadConfigFor(cwd);
        const changed = changedFiles(cwd, state.spec.baseSha, state.spec.baselineDirty);
        const tampering = testTampering(cwd, state.spec.baseSha, changed);
        if (tampering.length > 0) {
          state.evidence.testTampering = tampering;
          writeState(cwd, state);
          return text(
            [
              "Rejected: the diff weakens or deletes tests.",
              ...tampering.map((finding) => `- ${finding}`),
              "",
              "Restore the test coverage before recording verification.",
            ].join("\n"),
          );
        }
        state.evidence.changedFiles = changed;
        const uiFiles = changed.filter((file) => isUiPath(file));
        if (!state.spec.ui && uiFiles.length > 0 && config.ego?.requireForUiChanges) {
          state.spec.ui = true;
          writeState(cwd, state);
          return text(
            [
              "UI files changed:",
              ...uiFiles.map((file) => `- ${file}`),
              "",
              "This is a UI change. Use the factory-verify skill and ego-browser, capture a screenshot, then call record_browser.",
            ].join("\n"),
          );
        }
        if (state.spec.ui && config.ego?.requireForUiChanges) {
          return text("This is a UI change. Use record_browser with a screenshot instead.");
        }

        let verifyResult = null;
        if (state.spec.verifyCommand) {
          const verifyTimeout = state.spec.timeoutMs || config.limits?.testTimeoutMs || 300000;
          const result = await runShell(state.spec.verifyCommand, cwd, verifyTimeout);
          const log = saveLog(cwd, "verify", state.spec.verifyCommand, result);
          const analysis = analyzeTestOutput(state.spec.verifyCommand, result);
          verifyResult = {
            command: state.spec.verifyCommand,
            exitCode: result.exitCode,
            status: result.exitCode === 0 ? "passed" : "failed",
            zeroTests: analysis.zeroTests,
            commandError: analysis.commandError,
            log,
            at: now(),
          };
          if (result.exitCode !== 0 || analysis.zeroTests || analysis.commandError) {
            state.evidence.commandVerify = verifyResult;
            writeState(cwd, state);
            return text(
              [
                analysis.zeroTests
                  ? "Verification command ran zero tests."
                  : analysis.commandError
                    ? "Verification command did not run (missing binary or shell error)."
                    : `Verification command failed (exit ${result.exitCode}).`,
                `Log: ${log}`,
                tail(result.stdout + result.stderr),
              ].join("\n"),
            );
          }
        }

        state.evidence.commandVerify = verifyResult || { status: "passed", at: now(), command: state.spec.testCommand };
        advance(state, "REVIEW", "Verification recorded");
        writeState(cwd, state);
        return text(`${summary(state)}\n\nVerification recorded. Get an independent review and save it to .factory/review.md.`);
      }

      if (params.action === "record_browser") {
        if (state.stage !== "VERIFY") return text(`record_browser requires VERIFY, current stage is ${state.stage}.`);
        if (!state.evidence.greenTest || state.evidence.greenTest.status !== "passed") {
          return text("No passing test evidence. Run run_test in FIX first.");
        }
        const verdict = validateBrowserEvidence({ url: params.url, screenshot: params.screenshot }, cwd);
        if (!verdict.ok) return text(verdict.reason);

        const config = loadConfigFor(cwd);
        const changed = changedFiles(cwd, state.spec.baseSha, state.spec.baselineDirty);
        const tampering = testTampering(cwd, state.spec.baseSha, changed);
        if (tampering.length > 0) {
          state.evidence.testTampering = tampering;
          writeState(cwd, state);
          return text(
            [
              "Rejected: the diff weakens or deletes tests.",
              ...tampering.map((finding) => `- ${finding}`),
              "",
              "Restore the test coverage before recording browser evidence.",
            ].join("\n"),
          );
        }
        state.evidence.changedFiles = changed;

        if (state.spec.verifyCommand) {
          const verifyTimeout = state.spec.timeoutMs || config.limits?.testTimeoutMs || 300000;
          const verify = await runShell(state.spec.verifyCommand, cwd, verifyTimeout);
          const verifyLog = saveLog(cwd, "verify-browser", state.spec.verifyCommand, verify);
          const verifyAnalysis = analyzeTestOutput(state.spec.verifyCommand, verify);
          state.evidence.commandVerify = {
            command: state.spec.verifyCommand,
            exitCode: verify.exitCode,
            status: verify.exitCode === 0 ? "passed" : "failed",
            zeroTests: verifyAnalysis.zeroTests,
            commandError: verifyAnalysis.commandError,
            log: verifyLog,
            at: now(),
          };
          if (verify.exitCode !== 0 || verifyAnalysis.zeroTests || verifyAnalysis.commandError) {
            writeState(cwd, state);
            return text(
              [
                verifyAnalysis.zeroTests
                  ? "Verification command ran zero tests."
                  : verifyAnalysis.commandError
                    ? "Verification command did not run (missing binary or shell error)."
                    : `Verification command failed (exit ${verify.exitCode}).`,
                `Log: ${verifyLog}`,
                tail(verify.stdout + verify.stderr),
              ].join("\n"),
            );
          }
        }

        const gate = await jevGate(state, cwd, "browser", {
          browser: { url: params.url, screenshot: relativeToCwd(verdict.path, cwd), notes: params.notes || "" },
        });
        state.evidence.browser = {
          url: params.url,
          screenshot: relativeToCwd(verdict.path, cwd),
          notes: params.notes || "",
          jev: gate.choice || (gate.skipped ? "skipped" : "unknown"),
          at: now(),
        };
        if (!gate.ok) {
          writeState(cwd, state);
          return text(gate.reason);
        }
        advance(state, "REVIEW", "Browser evidence recorded");
        writeState(cwd, state);
        return text(`${summary(state)}\n\nBrowser evidence recorded. Get an independent review.`);
      }

      if (params.action === "record_review") {
        if (state.stage !== "REVIEW") return text(`record_review requires REVIEW, current stage is ${state.stage}.`);
        const verdict = validateReviewArtifact(params.path || ".factory/review.md", cwd);
        if (!verdict.ok) return text(`${verdict.reason}\nWrite a standards/spec review with \`Verdict: PASS\` to .factory/review.md first.`);

        const gate = await jevGate(state, cwd, "review", {
          review: {
            text: readFileSync(verdict.path, "utf8").slice(0, 8000),
            diff: [
              diffStat(cwd, state.spec.baseSha),
              diffExcerpt(cwd, state.spec.baseSha, 4000),
            ]
              .filter(Boolean)
              .join("\n\n"),
          },
        });
        state.evidence.review = {
          path: relativeToCwd(verdict.path, cwd),
          verdict: verdict.verdict || "PASS",
          jev: gate.choice || (gate.skipped ? "skipped" : "unknown"),
          followUps: [],
          at: now(),
        };
        if (!gate.ok) {
          writeState(cwd, state);
          return text(gate.reason);
        }
        (state.evidence.review as any).followUps = createFollowUpTickets(cwd, (verdict as any).followUps || []);
        advance(state, "RETRO", "Review recorded");
        writeState(cwd, state);
        return text(`${summary(state)}\n\nReview recorded. Write .factory/retro.md, then call record_retro.`);
      }

      if (params.action === "record_retro") {
        if (state.stage !== "RETRO") return text(`record_retro requires RETRO, current stage is ${state.stage}.`);
        const verdict = validateRetroArtifact(params.path || ".factory/retro.md", cwd);
        if (!verdict.ok) return text(`${verdict.reason}\nWrite the retro to .factory/retro.md first.`);
        state.evidence.retro = {
          path: relativeToCwd(verdict.path, cwd),
          cause: params.cause || verdict.cause || "",
          prevention: params.prevention || verdict.prevention || "",
          at: now(),
        };
        advance(state, "DONE", "Retro recorded");
        writeState(cwd, state);
        return text(`${summary(state)}\n\nTicket complete.`);
      }

      return text(`Unknown action: ${params.action}`);
    },
  });

  pi.on("tool_call", async (event, ctx) => {
    if (isToolCallEventType("bash", event)) {
      const command = String((event.input as any)?.command || "");
      if (/\.factory[\\/](state|config)\.json|\.pi[\\/]agent[\\/]factory[\\/]secret|FACTORY_SECRET_FILE/i.test(command)) {
        return {
          block: true,
          reason:
            "Factory gate: state/config and the HMAC secret are harness-owned. Do not read, write, move, or delete them with bash.",
        };
      }
      return;
    }
    if (!isToolCallEventType("edit", event) && !isToolCallEventType("write", event)) return;
    const input = event.input as any;
    const filePath = input?.path ?? input?.file_path ?? input?.filePath;
    if (!filePath) return;
    const loaded = safeReadState(ctx.cwd);
    if (loaded.error) {
      return {
        block: true,
        reason: `Factory gate: state is unreadable (${loaded.error}). Run /factory reset.`,
      };
    }
    const verdict = checkEditAllowed(loaded.state, filePath, ctx.cwd);
    if (!verdict.allow) {
      return { block: true, reason: verdict.reason };
    }
  });

  pi.on("before_agent_start", async (_event, ctx) => {
    const loaded = safeReadState(ctx.cwd);
    if (loaded.error) {
      return {
        message: {
          customType: "factory-state",
          content: `Factory state is unreadable: ${loaded.error}. Stop and ask the user to run /factory reset.`,
          display: false,
        },
      };
    }
    if (!loaded.state) return;
    if (loaded.state.stage === "DONE") return;
    return {
      message: {
        customType: "factory-state",
        content: buildContextMessage(loaded.state),
        display: false,
      },
    };
  });

  pi.on("session_start", async (_event, ctx) => {
    const loaded = safeReadState(ctx.cwd);
    if (loaded.error) {
      ctx.ui.setStatus("factory", "factory: state error");
      ctx.ui.notify(`Factory state error: ${loaded.error}. Run /factory reset.`, "error");
      return;
    }
    if (loaded.state) {
      ctx.ui.setStatus("factory", `factory: ${loaded.state.stage}`);
      ctx.ui.setWidget("factory", summary(loaded.state).split("\n"));
    }
  });
}
