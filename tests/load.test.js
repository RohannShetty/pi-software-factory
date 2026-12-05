import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";

process.env.FACTORY_SECRET_FILE = join(mkdtempSync(join(tmpdir(), "factory-test-secret-")), "secret");
import { join } from "node:path";
import { createJiti } from "jiti";
import { readState } from "../lib/state.js";

const mod = await createJiti(import.meta.url).import("../extensions/factory/index.ts");

function seedCart(cwd) {
  mkdirSync(join(cwd, "src"));
  mkdirSync(join(cwd, "test"));
  writeFileSync(join(cwd, "package.json"), '{"type":"module","scripts":{"test":"node --test test/cart.test.js"}}\n');
  writeFileSync(join(cwd, "src", "cart.js"), `
export function lineTotal(item) {
  return item.price;
}

export function cartTotal(items) {
  return items.reduce((sum, item) => sum + lineTotal(item), 0);
}
`);
  writeFileSync(join(cwd, "test", "cart.test.js"), `
import test from "node:test";
import assert from "node:assert/strict";
import { cartTotal, lineTotal } from "../src/cart.js";

test("line total multiplies price by quantity", () => {
  assert.equal(lineTotal({ price: 2, quantity: 3 }), 6);
});
test("cart sums the line totals", () => {
  assert.equal(cartTotal([{ price: 2, quantity: 3 }, { price: 4, quantity: 1 }]), 10);
});
`);
}

test("extension registers tool and hooks", async () => {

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
  assert.ok(hooks.tool_call, "tool_call gate is registered");
  assert.ok(hooks.before_agent_start, "before_agent_start hook is registered");
  assert.match(tools.factory_state.description, /software-factory/i);
});

test("command handler sends the kickoff through sendUserMessage", async () => {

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

test("doctor and settings commands resolve", async () => {

  const commands = {};
  const widgets = {};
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

  const cwd = mkdtempSync(join(tmpdir(), "factory-ui-"));
  const ctx = {
    cwd,
    hasUI: true,
    isIdle: () => true,
    modelRegistry: {
      getAvailable: () => [
        { provider: "opencode-go", id: "deepseek-v4.1-flash" },
        { provider: "opencode-go", id: "glm-5.3" },
      ],
    },
    ui: {
      notify: () => {},
      setStatus: () => {},
      setWidget: (name, lines) => {
        widgets[name] = lines;
      },
      confirm: async () => true,
      input: async () => "",
      select: async () => "Close",
    },
  };

  try {
    await commands.factory.handler("doctor", ctx);
    assert.match(sent.join("\n"), /package:/);
    assert.match(sent.join("\n"), /ego:/);
    assert.equal(widgets["factory-doctor"], undefined, "doctor stays out of the widget");

    let selects = 0;
    ctx.ui.select = async () => (selects++ === 0 ? "Jev gate: on" : "Close");
    await commands.factory.handler("settings", ctx);
    const project = JSON.parse(readFileSync(join(cwd, ".factory", "config.json"), "utf8"));
    assert.equal(project.jev.enabled, false);

    ctx.ui.select = async () => "Close";
    await commands.factory.handler("setup", ctx);
    assert.equal(readState(cwd), null);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("runs the full loop on the sandbox bug without an LLM", async () => {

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
  seedCart(cwd);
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
      timeoutMs: 60000,
      ui: false,
    });
    assert.equal(readState(cwd).spec.timeoutMs, 60000);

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
    writeFileSync(
      join(cwd, ".factory", "review.md"),
      [
        "## Standards",
        "No documented standard violations. The change is one line and follows the existing style.",
        "",
        "## Spec",
        "Both acceptance criteria are implemented and covered by the two existing tests.",
        "",
        "## Follow-ups",
        "- [ ] public/index.html still renders item.price in the line column",
        "",
        "Verdict: PASS",
      ].join("\n"),
    );
    const review = await invoke({ action: "record_review", path: ".factory/review.md" });
    assert.match(review.content[0].text, /Review recorded/);
    assert.equal(readState(cwd).stage, "RETRO");
    const tickets = readdirSync(join(cwd, ".factory", "tickets"));
    assert.equal(tickets.length, 1);
    assert.match(readFileSync(join(cwd, ".factory", "tickets", tickets[0]), "utf8"), /public\/index\.html/);

    mkdirSync(join(cwd, ".factory"), { recursive: true });
    writeFileSync(
      join(cwd, ".factory", "retro.md"),
      [
        "# Retro",
        "",
        "Root cause: lineTotal ignored item.quantity, so carts with quantity above one undercounted.",
        "",
        "Prevention: keep the leaf and aggregate tests; both fail immediately if quantity is ignored again.",
      ].join("\n"),
    );
    const retro = await invoke({
      action: "record_retro",
      path: ".factory/retro.md",
      constraint: "Keep quantity checks at both the leaf and aggregate levels.",
    });
    assert.match(retro.content[0].text, /Ticket complete/);
    const done = readState(cwd);
    assert.equal(done.stage, "DONE");
    assert.equal(done.evidence.retro.proposedConstraint, "Keep quantity checks at both the leaf and aggregate levels.");
    const metrics = JSON.parse(readFileSync(join(cwd, ".factory", "metrics.jsonl"), "utf8"));
    assert.equal(metrics.stage, "DONE");
  } finally {
    delete process.env.FACTORY_JEV_DISABLED;
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("blocks after max fix attempts and replan preserves the attempt log", async () => {

  const commands = {};
  const tools = {};
  const pi = {
    registerCommand: (name, options) => {
      commands[name] = options;
    },
    registerTool: (definition) => {
      tools[definition.name] = definition;
    },
    on: () => {},
    sendUserMessage: () => {},
  };
  mod.default(pi);

  const cwd = mkdtempSync(join(tmpdir(), "factory-blocked-"));
  seedCart(cwd);
  process.env.FACTORY_JEV_DISABLED = "1";
  const ctx = { cwd, hasUI: false, isIdle: () => true, ui: { notify: () => {}, setStatus: () => {}, setWidget: () => {}, confirm: async () => true, input: async () => "" } };
  const invoke = (params) => tools.factory_state.execute("test", params, null, null, ctx);

  try {
    await invoke({ action: "start", title: "retry cap" });
    await invoke({
      action: "set_spec",
      acceptance: ["the failing test stays failing"],
      testCommand: "npm test",
      verifyCommand: "npm test",
      timeoutMs: 60000,
    });
    await invoke({ action: "run_test" });
    await invoke({ action: "run_test" });
    await invoke({ action: "run_test" });
    const blocked = await invoke({ action: "run_test" });
    assert.equal(readState(cwd).stage, "BLOCKED");
    assert.equal(readState(cwd).evidence.fixAttempts.length, 3);
    assert.match(blocked.content[0].text, /Blocked after 3/);

    await commands.factory.handler("replan", ctx);
    const replanned = readState(cwd);
    assert.equal(replanned.stage, "SPEC");
    assert.equal(replanned.evidence.fixAttempts.length, 3);

    await invoke({
      action: "set_spec",
      acceptance: ["the failing test stays failing"],
      testCommand: "npm test",
      verifyCommand: "npm test",
      timeoutMs: 60000,
    });
    await invoke({ action: "run_test" }); // red on the new plan
    const newPlanAttempt = await invoke({ action: "run_test" }); // first FIX failure on plan v2
    assert.equal(readState(cwd).stage, "FIX");
    assert.match(newPlanAttempt.content[0].text, /attempt 1\/3/);
  } finally {
    delete process.env.FACTORY_JEV_DISABLED;
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("irreversible tickets need an interactive human approval", async () => {
  const commands = {};
  const tools = {};
  const sent = [];
  const notifications = [];
  const pi = {
    registerCommand: (name, options) => {
      commands[name] = options;
    },
    registerTool: (definition) => {
      tools[definition.name] = definition;
    },
    on: () => {},
    sendUserMessage: (message) => sent.push(message),
  };
  mod.default(pi);

  const cwd = mkdtempSync(join(tmpdir(), "factory-approval-"));
  const ctx = {
    cwd,
    hasUI: false,
    isIdle: () => true,
    ui: {
      notify: (message) => notifications.push(String(message)),
      setStatus: () => {},
      setWidget: () => {},
      confirm: async () => true,
      input: async () => "",
    },
  };
  const invoke = (params) => tools.factory_state.execute("test", params, null, null, ctx);
  process.env.FACTORY_JEV_DISABLED = "1";

  try {
    await invoke({ action: "start", title: "rewrite the billing schema" });
    const noVerify = await invoke({
      action: "set_spec",
      acceptance: ["the migration is reversible"],
      testCommand: "npm test",
      risk: "wide",
    });
    assert.match(noVerify.content[0].text, /verifyCommand/);
    const sameVerify = await invoke({
      action: "set_spec",
      acceptance: ["the migration is reversible"],
      testCommand: "npm test",
      verifyCommand: "npm test",
      risk: "wide",
    });
    assert.match(sameVerify.content[0].text, /full suite/);

    const spec = await invoke({
      action: "set_spec",
      acceptance: ["the migration is reversible"],
      testCommand: "npm test",
      verifyCommand: "npm run verify",
      risk: "irreversible",
    });
    assert.equal(readState(cwd).stage, "SPEC");
    assert.match(spec.content[0].text, /\/factory approve/);

    await commands.factory.handler("approve", ctx);
    assert.equal(readState(cwd).stage, "SPEC");
    assert.match(notifications.join("\n"), /interactive confirmation/);

    ctx.hasUI = true;
    await commands.factory.handler("approve", ctx);
    assert.equal(readState(cwd).stage, "RED_TEST");
    assert.equal(readState(cwd).evidence.humanApprovals.length, 1);
    assert.equal(sent.length, 1);
  } finally {
    delete process.env.FACTORY_JEV_DISABLED;
    rmSync(cwd, { recursive: true, force: true });
  }
});
