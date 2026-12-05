import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { isToolCallEventType } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { checkEditAllowed, isProtectedPath, searchTouchesProtected, shellTouchesProtected } from "../../lib/gates.js";
import { buildContextMessage } from "../../lib/prompt.js";
import { safeReadState } from "../../lib/state.js";
import { handleFactoryCommand } from "./actions.js";
import { executeFactoryState } from "./state-tool.js";
import { clearFactoryWidget, setFactoryWidget } from "./widget.js";

export default function factoryExtension(pi: ExtensionAPI) {
  pi.registerCommand("factory", {
    description: "Gated bug-fix loop: spec, failing test, fix, verify, review, retro",
    getArgumentCompletions: (prefix) => {
      const subcommands = [
        "fix",
        "init",
        "status",
        "resume",
        "learn",
        "replan",
        "approve",
        "reset",
        "help",
        "verify",
        "setup",
        "settings",
        "roles",
        "doctor",
        "update",
      ];
      return subcommands
        .filter((item) => item.startsWith(prefix.trim()))
        .map((item) => ({ value: item, label: item }));
    },
    handler: async (args, ctx) => {
      const result = await handleFactoryCommand(`/factory ${args}`, ctx);
      if (result.action === "detail") {
        if (typeof (pi as any).sendMessage === "function") {
          pi.sendMessage({ customType: "factory-detail", content: result.text, display: true });
        } else {
          pi.sendUserMessage(result.text);
        }
        return;
      }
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
        ],
      }),
      title: Type.Optional(Type.String()),
      description: Type.Optional(Type.String()),
      acceptance: Type.Optional(Type.Array(Type.String())),
      testCommand: Type.Optional(Type.String()),
      verifyCommand: Type.Optional(Type.String()),
      timeoutMs: Type.Optional(Type.Number()),
      risk: Type.Optional(
        Type.Unsafe<string>({
          type: "string",
          enum: ["contained", "wide", "irreversible"],
        }),
      ),
      ui: Type.Optional(Type.Boolean()),
      url: Type.Optional(Type.String()),
      screenshot: Type.Optional(Type.String()),
      notes: Type.Optional(Type.String()),
      path: Type.Optional(Type.String()),
      cause: Type.Optional(Type.String()),
      prevention: Type.Optional(Type.String()),
      constraint: Type.Optional(Type.String()),
    }),
    async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
      return executeFactoryState(params, ctx);
    },
  });

  pi.on("context", async (event) => {
    return {
      messages: event.messages.filter(
        (message) => !(message.role === "custom" && message.customType === "factory-detail"),
      ),
    };
  });

  pi.on("tool_call", async (event, ctx) => {
    if (isToolCallEventType("bash", event) || isToolCallEventType("powershell", event)) {
      const command = String((event.input as any)?.command || "");
      if (shellTouchesProtected(command, ctx.cwd, event.toolName)) {
        return {
          block: true,
          reason:
            "Factory gate: state/config and the HMAC secret are harness-owned. Do not read, write, move, or delete them with a shell.",
        };
      }
      return;
    }
    if (isToolCallEventType("read", event)) {
      const input = event.input as any;
      const readPath = input?.path ?? input?.file_path ?? input?.filePath;
      if (readPath && isProtectedPath(readPath, ctx.cwd)) {
        return {
          block: true,
          reason:
            "Factory gate: state/config and the HMAC secret are harness-owned. Read them through /factory status instead.",
        };
      }
      return;
    }
    if ((event as any).toolName === "grep") {
      const input = event.input as any;
      const grepPath = input?.path ?? input?.file_path ?? input?.filePath;
      if (searchTouchesProtected(typeof grepPath === "string" ? grepPath : ctx.cwd, ctx.cwd)) {
        return {
          block: true,
          reason:
            "Factory gate: do not grep harness state, config, or the HMAC secret. Search a specific source directory instead.",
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
        content: buildContextMessage(loaded.state, ctx.cwd),
        display: false,
      },
    };
  });

  pi.on("session_start", async (_event, ctx) => {
    const loaded = safeReadState(ctx.cwd);
    if (loaded.error) {
      ctx.ui.setStatus("factory", "factory: state error");
      if (loaded.state?.tampered) setFactoryWidget(ctx, loaded.state);
      else clearFactoryWidget(ctx);
      ctx.ui.notify(`Factory state error: ${loaded.error}. Run /factory reset.`, "error");
      return;
    }
    ctx.ui.setStatus("factory", loaded.state ? `factory: ${loaded.state.stage}` : undefined);
    setFactoryWidget(ctx, loaded.state ?? null);
  });
}
