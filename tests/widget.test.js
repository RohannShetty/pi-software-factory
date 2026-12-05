import test from "node:test";
import assert from "node:assert/strict";
import { createJiti } from "jiti";
import { visibleWidth } from "@earendil-works/pi-tui";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const jiti = createJiti(import.meta.url);
const { FactoryWidget, clearFactoryWidget, factoryWidgetLines, setFactoryWidget } = await jiti.import(
  "../extensions/factory/widget.ts",
);
const { handleFactoryCommand } = await jiti.import("../extensions/factory/actions.ts");

const ansiTheme = {
  fg: (_token, text) => `\x1b[31m${text}\x1b[0m`,
  bold: (text) => `\x1b[1m${text}\x1b[22m`,
};

function state(overrides = {}) {
  return {
    ticket: { id: "T-widget", title: "widget test" },
    stage: "REVIEW",
    spec: { risk: "wide", acceptance: ["one", "two"] },
    evidence: {
      redTest: { status: "failed" },
      greenTest: { status: "passed" },
      fixAttempts: [],
      independentReview: { ok: true, skipped: false, model: "reviewer" },
    },
    ...overrides,
  };
}

test("compact widget keeps the status glanceable", () => {
  const lines = factoryWidgetLines(state());
  assert.equal(lines.length, 4);
  assert.match(lines[0], /FACTORY/);
  assert.match(lines[0], /T-widget/);
  assert.match(lines[0], /REVIEW/);
  assert.match(lines[1], /TRIAGE/);
  assert.match(lines[1], /REVIEW/);
  assert.match(lines[2], /^next/);
  assert.match(lines[3], /red ✓/);
  assert.match(lines[3], /green ✓/);
  assert.doesNotMatch(lines.join("\n"), /Acceptance|Test command|Verify command/);
});

test("widget renders within display width, including ANSI and wide glyphs", () => {
  const widget = new FactoryWidget(
    state({ ticket: { id: "漢字🔥-T-widget" } }),
    ansiTheme,
  );
  for (const width of [0, 24, 32, 60, 100]) {
    const lines = widget.render(width);
    if (width === 0) { assert.deepEqual(lines, []); continue; }
    for (const line of lines) {
      assert.ok(visibleWidth(line) <= width, `${visibleWidth(line)} > ${width}: ${JSON.stringify(line)}`);
    }
  }
});

test("control characters cannot inject extra lines", () => {
  const lines = factoryWidgetLines(
    state({ ticket: { id: "T-1\n\x1b[31mFAKE" }, stage: "FIX\nRETRO" }),
  );
  assert.equal(lines.length, 3);
  assert.doesNotMatch(lines.join("\n"), /\x1b/);
  assert.ok(lines.every((line) => !line.includes("\n")));
});

test("idle and tampered states stay short and explicit", () => {
  const idle = factoryWidgetLines(null);
  assert.equal(idle.length, 2);
  assert.match(idle[0], /idle/);

  const tampered = factoryWidgetLines(state({ tampered: true }));
  assert.equal(tampered.length, 3);
  assert.match(tampered[0], /INTEGRITY/);
  assert.match(tampered[2], /factory reset/);
});

test("narrow widget keeps the active late stage visible", () => {
  const lines = new FactoryWidget(state(), ansiTheme).render(40);
  assert.match(lines[1], /REVIEW/);
  assert.ok(lines[1].includes("✓"));
  assert.ok(lines[1].includes("●"));
  for (const line of lines) assert.ok(visibleWidth(line) <= 40);
});

test("RPC gets text lines, TUI gets a component factory, headless stays empty", () => {
  const calls = [];
  const rpc = { mode: "rpc", ui: { setWidget: (_key, content) => calls.push(content) } };
  setFactoryWidget(rpc, state());
  assert.ok(Array.isArray(calls[0]));

  const tui = { mode: "tui", ui: { setWidget: (_key, content) => calls.push(content) } };
  setFactoryWidget(tui, state());
  assert.equal(typeof calls[1], "function");
  const component = calls[1]({}, ansiTheme);
  assert.ok(Array.isArray(component.render(80)));
  const before = component.render(80);
  component.invalidate();
  assert.deepEqual(component.render(80), before);

  const idle = { mode: "rpc", ui: { setWidget: (_key, content) => calls.push(content) } };
  setFactoryWidget(idle, null);
  assert.match(calls[2].join("\n"), /idle/);
  clearFactoryWidget(idle);
  assert.equal(calls[3], undefined);

  const print = { mode: "print", hasUI: false, ui: { setWidget: () => assert.fail("headless wrote a widget") } };
  setFactoryWidget(print, state());
});

test("BLOCKED keeps completed stages and marks the stage that blocked", () => {
  const lines = factoryWidgetLines(
    state({
      stage: "BLOCKED",
      history: [
        { stage: "TRIAGE" },
        { stage: "SPEC" },
        { stage: "RED_TEST" },
        { stage: "FIX" },
        { stage: "BLOCKED" },
      ],
    }),
  );
  assert.match(lines[1], /✓ TRIAGE/);
  assert.match(lines[1], /✓ SPEC/);
  assert.match(lines[1], /! FIX/);
  assert.doesNotMatch(lines[1], /· TRIAGE/);
});

test("status detail goes to the transcript, not the factory widget slot", async (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "factory-widget-status-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const widgetCalls = [];
  const ctx = {
    cwd,
    hasUI: true,
    mode: "tui",
    ui: {
      notify() {},
      setStatus() {},
      setWidget: (...args) => widgetCalls.push(args),
      confirm: async () => true,
      input: async () => "",
    },
  };
  const result = await handleFactoryCommand("/factory status", ctx);
  assert.equal(result.action, "detail");
  assert.match(result.text, /Factory/);
  assert.equal(widgetCalls.length, 0);
});

test("factory detail messages are removed from model context", async () => {
  const index = await jiti.import("../extensions/factory/index.ts");
  const hooks = {};
  index.default({
    registerCommand() {},
    registerTool() {},
    on(name, handler) { hooks[name] = handler; },
    sendUserMessage() {},
    sendMessage() {},
  });
  const filtered = await hooks.context({
    messages: [
      { role: "custom", customType: "factory-detail", content: "detail", display: true, timestamp: 1 },
      { role: "user", content: "keep", timestamp: 2 },
    ],
  });
  assert.equal(filtered.messages.length, 1);
  assert.equal(filtered.messages[0].role, "user");
});
