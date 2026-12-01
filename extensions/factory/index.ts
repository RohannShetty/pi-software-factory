import { exec } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { isToolCallEventType } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { loadConfig } from "../../lib/config.js";
import { askJev, choiceQuestion, resolveJevConfig } from "../../lib/jev.js";
import { buildEgoVerificationPrompt, egoAvailable } from "../../lib/ego.js";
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
  checkEditAllowed,
  relativeToCwd,
  validateArtifact,
  validateBrowserEvidence,
} from "../../lib/gates.js";
import { buildContextMessage, buildKickoffPrompt, buildVerifyKickoff } from "../../lib/prompt.js";

const execAsync = promisify(exec);
const config = loadConfig();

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

async function jevGate(state: any, cwd: string, kind: "browser" | "review") {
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
      evidence: state.evidence,
      cwd,
    },
    questions,
    config: jevConfig,
  });

  state.evidence.jev.push({
    at: now(),
    kind,
    profile: result.profile || jevConfig.profile,
    ok: result.ok,
    skipped: Boolean(result.skipped),
    answers: result.answers || null,
    error: result.error || result.reason || null,
  });

  if (!result.ok) return { ok: true, skipped: true, reason: result.error || result.reason };

  if (kind === "browser") {
    const answer = result.answers?.evidence;
    const choice = answer?.type === "choice" ? answer.choice : null;
    if (choice === "insufficient" && config.jev.gateOnInsufficientEvidence) {
      return { ok: false, reason: "Jev judged the browser evidence insufficient." };
    }
    return { ok: true, choice };
  }

  const answer = result.answers?.blocking;
  const choice = answer?.type === "choice" ? answer.choice : null;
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
  let state = readState(cwd);
  if (state && state.stage !== "DONE") {
    ctx.ui.notify(`Factory already has ${state.ticket.id} at ${state.stage}. Use /factory reset first.`, "warning");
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
  return { ok: true, text: buildKickoffPrompt(state, config) };
}

async function handleFactoryCommand(text: string, ctx: ExtensionContext) {
  const args = String(text || "").replace(/^\/factory\s*/, "");
  const { sub, tail } = parseFactoryArgs(args);

  if (sub === "fix") {
    const result = await startTicket(tail, ctx);
    if (!result.ok) return { action: "handled" as const };
    return { action: "transform" as const, text: result.text };
  }

  if (sub === "status") {
    const state = readState(ctx.cwd);
    const body = summary(state);
    ctx.ui.setWidget("factory", body.split("\n"));
    ctx.ui.notify(state ? `Factory: ${state.stage}` : "Factory: no active ticket", "info");
    return { action: "handled" as const };
  }

  if (sub === "reset") {
    const state = readState(ctx.cwd);
    if (!state) {
      ctx.ui.notify("No active factory ticket.", "info");
      return { action: "handled" as const };
    }
    if (ctx.hasUI) {
      const ok = await ctx.ui.confirm("Reset factory", `Abandon ${state.ticket.id} at ${state.stage}?`);
      if (!ok) return { action: "handled" as const };
    }
    resetState(ctx.cwd);
    ctx.ui.setStatus("factory", undefined);
    ctx.ui.setWidget("factory", []);
    ctx.ui.notify("Factory reset.", "info");
    return { action: "handled" as const };
  }

  if (sub === "verify") {
    const state = readState(ctx.cwd);
    if (!state) {
      ctx.ui.notify("No active factory ticket.", "error");
      return { action: "handled" as const };
    }
    const ego = egoAvailable();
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

  const help = [
    "/factory fix <description> — start a gated bug-fix loop",
    "/factory status — show stage, evidence, next action",
    "/factory verify — run test and browser verification",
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
      const subcommands = ["fix", "status", "reset", "help", "verify"];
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

  pi.on("input", async (event, ctx) => {
    if (event.source === "extension") return;
    const text = String(event.text || "").trim();
    if (!/^\/factory(\s|$)/.test(text)) return;
    return handleFactoryCommand(text, ctx);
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
      action: Type.Union([
        Type.Literal("status"),
        Type.Literal("start"),
        Type.Literal("set_spec"),
        Type.Literal("run_test"),
        Type.Literal("record_verify"),
        Type.Literal("record_browser"),
        Type.Literal("record_review"),
        Type.Literal("record_retro"),
        Type.Literal("reset"),
      ]),
      title: Type.Optional(Type.String()),
      description: Type.Optional(Type.String()),
      acceptance: Type.Optional(Type.Array(Type.String())),
      testCommand: Type.Optional(Type.String()),
      verifyCommand: Type.Optional(Type.String()),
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

        state.spec.acceptance = acceptance;
        state.spec.testCommand = params.testCommand;
        state.spec.verifyCommand = params.verifyCommand || params.testCommand;
        state.spec.ui = Boolean(params.ui);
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

        const result = await runShell(command, cwd, config.limits?.testTimeoutMs || 120000);
        const log = saveLog(cwd, state.stage.toLowerCase(), command, result);
        const evidence = {
          command,
          exitCode: result.exitCode,
          status: result.exitCode === 0 ? "passed" : "failed",
          timedOut: result.timedOut,
          log,
          at: now(),
        };

        if (state.stage === "RED_TEST") {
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
        if (result.exitCode !== 0) {
          writeState(cwd, state);
          return text(
            [
              `Test still failing (exit ${result.exitCode}).`,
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
        if (state.spec.ui && config.ego?.requireForUiChanges) {
          return text("This is a UI change. Use record_browser with a screenshot instead.");
        }

        let verifyResult = null;
        if (state.spec.verifyCommand) {
          const result = await runShell(state.spec.verifyCommand, cwd, config.limits?.testTimeoutMs || 120000);
          const log = saveLog(cwd, "verify", state.spec.verifyCommand, result);
          verifyResult = {
            command: state.spec.verifyCommand,
            exitCode: result.exitCode,
            status: result.exitCode === 0 ? "passed" : "failed",
            log,
            at: now(),
          };
          if (result.exitCode !== 0) {
            state.evidence.commandVerify = verifyResult;
            writeState(cwd, state);
            return text(`Verification command failed (exit ${result.exitCode}).\nLog: ${log}\n${tail(result.stdout + result.stderr)}`);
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

        const gate = await jevGate(
          state,
          cwd,
          "browser",
        );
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
        const verdict = validateArtifact(params.path || ".factory/review.md", "Review", cwd);
        if (!verdict.ok) return text(`${verdict.reason}\nWrite the review to .factory/review.md first.`);

        const gate = await jevGate(state, cwd, "review");
        state.evidence.review = {
          path: relativeToCwd(verdict.path, cwd),
          jev: gate.choice || (gate.skipped ? "skipped" : "unknown"),
          at: now(),
        };
        if (!gate.ok) {
          writeState(cwd, state);
          return text(gate.reason);
        }
        advance(state, "RETRO", "Review recorded");
        writeState(cwd, state);
        return text(`${summary(state)}\n\nReview recorded. Write .factory/retro.md, then call record_retro.`);
      }

      if (params.action === "record_retro") {
        if (state.stage !== "RETRO") return text(`record_retro requires RETRO, current stage is ${state.stage}.`);
        const verdict = validateArtifact(params.path || ".factory/retro.md", "Retro", cwd);
        if (!verdict.ok) return text(`${verdict.reason}\nWrite the retro to .factory/retro.md first.`);
        state.evidence.retro = {
          path: relativeToCwd(verdict.path, cwd),
          cause: params.cause || "",
          prevention: params.prevention || "",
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
      if (/\.factory[\\/]state\.json/i.test(command)) {
        return {
          block: true,
          reason:
            "Factory gate: .factory/state.json is managed by the factory_state tool. Do not read, write, move, or delete it with bash.",
        };
      }
      return;
    }
    if (!isToolCallEventType("edit", event) && !isToolCallEventType("write", event)) return;
    const input = event.input as any;
    const filePath = input?.path ?? input?.file_path ?? input?.filePath;
    if (!filePath) return;
    const state = readState(ctx.cwd);
    const verdict = checkEditAllowed(state, filePath, ctx.cwd);
    if (!verdict.allow) {
      return { block: true, reason: verdict.reason };
    }
  });

  pi.on("before_agent_start", async (_event, ctx) => {
    const state = readState(ctx.cwd);
    if (!state) return;
    return {
      message: {
        customType: "factory-state",
        content: buildContextMessage(state),
        display: false,
      },
    };
  });

  pi.on("session_start", async (_event, ctx) => {
    const state = readState(ctx.cwd);
    if (state) {
      ctx.ui.setStatus("factory", `factory: ${state.stage}`);
      ctx.ui.setWidget("factory", summary(state).split("\n"));
    }
  });
}
