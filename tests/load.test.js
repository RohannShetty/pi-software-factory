import test from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { readState } from "../lib/state.js";

const hostRoot = join(
  process.env.USERPROFILE || process.env.HOME,
  ".pi",
  "agent",
  "install",
  "releases",
  "1.7.0",
  "node_modules",
);

const { createJiti } = await import(
  pathToFileURL(join(hostRoot, "jiti", "lib", "jiti.mjs")).href
);

test("extension registers tool and hooks", async () => {
  const jiti = createJiti(import.meta.url, {
    interopDefault: true,
    alias: {
      "@earendil-works/pi-coding-agent": join(hostRoot, "@earendil-works/pi-coding-agent", "dist", "index.js"),
      typebox: join(hostRoot, "typebox", "build", "index.mjs"),
    },
  });

  const extensionPath = join(process.cwd(), "extensions", "factory", "index.ts");
  const mod = await jiti.import(pathToFileURL(extensionPath).href);

  const tools = {};
  const hooks = {};
  const commands = {};

  const pi = {
    registerCommand: (name, options) => {
      commands[name] = options;
    },
    registerTool: (definition) => {
      tools[definition.name] = definition;
    },
    on: (event, handler) => {
      hooks[event] = handler;
    },
    sendUserMessage: () => {},
  };

  mod.default(pi);

  assert.ok(commands.factory, "factory command is registered");
  assert.ok(tools.factory_state, "factory_state tool is registered");
  assert.ok(hooks.input, "input handler is registered");
  assert.ok(hooks.tool_call, "tool_call gate is registered");
  assert.ok(hooks.before_agent_start, "before_agent_start hook is registered");
  assert.match(tools.factory_state.description, /software-factory/i);
});

test("input handler starts a ticket and transforms the prompt", async () => {
  const jiti = createJiti(import.meta.url, {
    interopDefault: true,
    alias: {
      "@earendil-works/pi-coding-agent": join(hostRoot, "@earendil-works/pi-coding-agent", "dist", "index.js"),
      typebox: join(hostRoot, "typebox", "build", "index.mjs"),
    },
  });
  const mod = await jiti.import(
    pathToFileURL(join(process.cwd(), "extensions", "factory", "index.ts")).href,
  );

  const hooks = {};
  const pi = {
    registerCommand: () => {},
    registerTool: () => {},
    on: (event, handler) => {
      hooks[event] = handler;
    },
    sendUserMessage: () => {},
  };
  mod.default(pi);

  const cwd = mkdtempSync(join(tmpdir(), "factory-cmd-"));
  const ctx = {
    cwd,
    hasUI: false,
    ui: {
      notify: () => {},
      setStatus: () => {},
      setWidget: () => {},
      confirm: async () => true,
      input: async () => "",
    },
  };

  try {
    const result = await hooks.input(
      { text: "/factory fix cart total ignores quantity", source: "interactive" },
      ctx,
    );
    assert.equal(result.action, "transform");
    const state = readState(cwd);
    assert.equal(state.stage, "TRIAGE");
    assert.equal(state.ticket.title, "cart total ignores quantity");
    assert.match(result.text, /gated software-factory/);
    assert.match(result.text, /diagnosing-bugs|tdd/);
    assert.match(result.text, /Do not read, write, move, or delete \.factory\/state\.json/);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("command handler sends the kickoff through sendUserMessage", async () => {
  const jiti = createJiti(import.meta.url, {
    interopDefault: true,
    alias: {
      "@earendil-works/pi-coding-agent": join(hostRoot, "@earendil-works/pi-coding-agent", "dist", "index.js"),
      typebox: join(hostRoot, "typebox", "build", "index.mjs"),
    },
  });
  const mod = await jiti.import(
    pathToFileURL(join(process.cwd(), "extensions", "factory", "index.ts")).href,
  );

  const commands = {};
  const sent = [];
  const pi = {
    registerCommand: (name, options) => {
      commands[name] = options;
    },
    registerTool: () => {},
    on: () => {},
    sendUserMessage: (message) => sent.push(message),
  };
  mod.default(pi);

  const cwd = mkdtempSync(join(tmpdir(), "factory-cmd-send-"));
  const ctx = {
    cwd,
    hasUI: false,
    isIdle: () => true,
    ui: {
      notify: () => {},
      setStatus: () => {},
      setWidget: () => {},
      confirm: async () => true,
      input: async () => "",
    },
  };

  try {
    await commands.factory.handler("fix cart total ignores quantity", ctx);
    assert.equal(sent.length, 1);
    assert.match(sent[0], /gated software-factory/);
    assert.equal(readState(cwd).stage, "TRIAGE");
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("runs the full loop on the sandbox bug without an LLM", async () => {
  const jiti = createJiti(import.meta.url, {
    interopDefault: true,
    alias: {
      "@earendil-works/pi-coding-agent": join(hostRoot, "@earendil-works/pi-coding-agent", "dist", "index.js"),
      typebox: join(hostRoot, "typebox", "build", "index.mjs"),
    },
  });
  const mod = await jiti.import(
    pathToFileURL(join(process.cwd(), "extensions", "factory", "index.ts")).href,
  );

  const tools = {};
  const pi = {
    registerCommand: () => {},
    registerTool: (definition) => {
      tools[definition.name] = definition;
    },
    on: () => {},
    sendUserMessage: () => {},
  };
  mod.default(pi);

  const cwd = mkdtempSync(join(tmpdir(), "factory-e2e-"));
  const sandbox = join(process.cwd(), "..", "factory-sandbox");
  cpSync(sandbox, cwd, { recursive: true });
  rmSync(join(cwd, ".factory"), { recursive: true, force: true });
  process.env.FACTORY_JEV_DISABLED = "1";

  const ctx = { cwd };
  const invoke = (params) => tools.factory_state.execute("test", params, null, null, ctx);

  try {
    await invoke({ action: "start", title: "cart total ignores quantity" });
    await invoke({
      action: "set_spec",
      acceptance: ["lineTotal multiplies price by quantity", "cartTotal sums line totals to 10"],
      testCommand: "npm test",
      verifyCommand: "npm test",
      ui: false,
    });

    const red = await invoke({ action: "run_test" });
    assert.match(red.content[0].text, /Red test recorded/);
    assert.equal(readState(cwd).stage, "FIX");

    const cartPath = join(cwd, "src", "cart.js");
    const fixed = readFileSync(cartPath, "utf8").replace(
      "return item.price;",
      "return item.price * item.quantity;",
    );
    writeFileSync(cartPath, fixed);

    const green = await invoke({ action: "run_test" });
    assert.match(green.content[0].text, /Green test recorded/);
    assert.equal(readState(cwd).stage, "VERIFY");

    const verify = await invoke({ action: "record_verify" });
    assert.match(verify.content[0].text, /Verification recorded/);
    assert.equal(readState(cwd).stage, "REVIEW");

    mkdirSync(join(cwd, ".factory"), { recursive: true });
    writeFileSync(join(cwd, ".factory", "review.md"), "No blocking findings.\n");
    const review = await invoke({ action: "record_review", path: ".factory/review.md" });
    assert.match(review.content[0].text, /Review recorded/);
    assert.equal(readState(cwd).stage, "RETRO");

    writeFileSync(join(cwd, ".factory", "retro.md"), "Root cause: quantity ignored.\n");
    const retro = await invoke({ action: "record_retro", path: ".factory/retro.md" });
    assert.match(retro.content[0].text, /Ticket complete/);
    assert.equal(readState(cwd).stage, "DONE");
  } finally {
    delete process.env.FACTORY_JEV_DISABLED;
    rmSync(cwd, { recursive: true, force: true });
  }
});
