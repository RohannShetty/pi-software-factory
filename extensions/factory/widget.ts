import type { ExtensionContext, Theme } from "@earendil-works/pi-coding-agent";
import type { Component } from "@earendil-works/pi-tui";
import { replaceControlCharacters, truncateToWidth } from "@earendil-works/pi-tui";
import { currentApproval, needsBrowser } from "../../lib/state.js";

type StyleTheme = Pick<Theme, "fg" | "bold">;

type FactoryState = {
  ticket?: { id?: string; title?: string };
  stage?: string;
  spec?: { risk?: string; ui?: boolean };
  evidence?: {
    redTest?: unknown;
    greenTest?: { status?: string } | null;
    fixAttempts?: unknown[];
    independentReview?: { ok?: boolean; skipped?: boolean };
    review?: { verdict?: string };
    browser?: unknown;
    humanApprovals?: unknown[];
  };
  history?: Array<{ stage?: string }>;
  tampered?: boolean;
};

const STAGES = ["TRIAGE", "SPEC", "RED_TEST", "FIX", "VERIFY", "REVIEW", "RETRO", "DONE"];
const STAGE_LABELS: Record<string, string> = {
  TRIAGE: "TRIAGE",
  SPEC: "SPEC",
  RED_TEST: "RED",
  FIX: "FIX",
  VERIFY: "VERIFY",
  REVIEW: "REVIEW",
  RETRO: "RETRO",
  DONE: "DONE",
};

const PLAIN_THEME: StyleTheme = {
  fg: (_token, text) => text,
  bold: (text) => text,
};

function safe(value: unknown): string {
  return replaceControlCharacters(String(value ?? ""));
}

function nextLabel(state: FactoryState): string {
  const stage = state.stage || "TRIAGE";
  if (stage === "TRIAGE") return "define acceptance + test command";
  if (stage === "SPEC") {
    return state.spec?.risk === "irreversible" && !currentApproval(state)
      ? "/factory approve"
      : "write the failing test";
  }
  if (stage === "RED_TEST") return "prove the test fails";
  if (stage === "FIX") return "fix the source";
  if (stage === "VERIFY") return needsBrowser(state) ? "record browser evidence" : "record verification";
  if (stage === "REVIEW") return state.spec?.risk === "contained" ? "write .factory/review.md" : "write review + wait for independent check";
  if (stage === "RETRO") return "write the retro";
  if (stage === "DONE") return "inspect the diff";
  if (stage === "BLOCKED") return "/factory replan";
  return "/factory status";
}

function stageStyle(theme: StyleTheme, stage: string, current: boolean, completed: boolean): (text: string) => string {
  if (current && stage === "DONE") return (text) => theme.fg("success", theme.bold(text));
  if (current) return (text) => theme.fg("accent", theme.bold(text));
  if (completed) return (text) => theme.fg("success", text);
  return (text) => theme.fg("dim", text);
}

function riskStyle(theme: StyleTheme, risk: string): (text: string) => string {
  if (risk === "irreversible") return (text) => theme.fg("error", text);
  if (risk === "wide") return (text) => theme.fg("warning", text);
  return (text) => theme.fg("muted", text);
}

function blockedStage(state: FactoryState): string {
  const history = Array.isArray(state.history) ? state.history : [];
  const previous = [...history].reverse().find((entry) => entry.stage && entry.stage !== "BLOCKED");
  return previous?.stage && STAGES.includes(previous.stage) ? previous.stage : "FIX";
}

function compactPipeline(state: FactoryState, theme: StyleTheme): string {
  const stage = state.stage || "TRIAGE";
  const blocked = stage === "BLOCKED";
  const activeStage = blocked ? blockedStage(state) : stage;
  const activeIndex = STAGES.indexOf(activeStage);
  const marks = STAGES.map((_, index) => index < activeIndex ? "✓" : index === activeIndex ? (blocked ? "!" : "●") : "·").join("");
  const label = blocked ? `BLOCKED at ${STAGE_LABELS[activeStage]}` : STAGE_LABELS[stage] || stage;
  return `${theme.fg("dim", marks)}  ${stageStyle(theme, blocked ? "BLOCKED" : stage, true, false)(label)}`;
}

function pipelineSegments(state: FactoryState, theme: StyleTheme, width = Infinity): string {
  const stage = state.stage || "TRIAGE";
  const blocked = stage === "BLOCKED";
  const activeStage = blocked ? blockedStage(state) : stage;
  const activeIndex = STAGES.indexOf(activeStage);
  if (width < 74) return compactPipeline(state, theme);
  const segments: string[] = [];

  for (let index = 0; index < STAGES.length; index += 1) {
    if (index > 0) segments.push(theme.fg("dim", " ─ "));
    const item = STAGES[index];
    const current = index === activeIndex;
    const completed = activeIndex >= 0 && index < activeIndex;
    const marker = current && blocked ? "!" : completed ? "✓" : current ? "●" : "·";
    segments.push(stageStyle(theme, blocked && current ? "BLOCKED" : item, current, completed)(`${marker} ${STAGE_LABELS[item]}`));
  }
  return segments.join("");
}

function evidenceSegments(state: FactoryState, theme: StyleTheme): string {
  const evidence = state.evidence || {};
  const spec = state.spec || {};
  const segments: string[] = [];
  const chip = (label: string, tone: "success" | "warning" | "error" | "muted" | "dim") => {
    if (segments.length) segments.push(theme.fg("dim", "  "));
    segments.push(theme.fg(tone, label));
  };

  chip(evidence.redTest ? "red ✓" : "red ·", evidence.redTest ? "success" : "dim");
  chip(evidence.greenTest?.status === "passed" ? "green ✓" : "green ·", evidence.greenTest?.status === "passed" ? "success" : "dim");
  const attempts = Array.isArray(evidence.fixAttempts) ? evidence.fixAttempts.length : 0;
  chip(`fix ${attempts}`, attempts ? "warning" : "muted");

  if (evidence.independentReview) {
    if (evidence.independentReview.skipped) {
      chip("review skipped", "warning");
    } else if (evidence.independentReview.ok) {
      chip("review PASS", "success");
    } else {
      chip("review FAIL", "error");
    }
  } else if (evidence.review) {
    const verdict = String(evidence.review.verdict || "recorded").toUpperCase();
    chip(`review ${verdict}`, verdict === "PASS" ? "success" : "error");
  } else {
    chip("review pending", "dim");
  }

  if (needsBrowser(state)) {
    chip(evidence.browser ? "browser ✓" : "browser ·", evidence.browser ? "success" : "warning");
  }
  if (spec.risk === "irreversible") {
    chip(currentApproval(state) ? "approval ✓" : "approval !", currentApproval(state) ? "success" : "error");
  }
  return segments.join("");
}

function buildWidgetLines(state: FactoryState | null, theme: StyleTheme, width = Infinity): string[] {
  if (!state) {
    return [
      `${theme.fg("dim", "◇ FACTORY")}${theme.fg("muted", "  idle")}`,
      `${theme.fg("dim", "next  ")}${theme.fg("muted", "/factory fix <description>")}`,
    ];
  }

  if (state.tampered) {
    return [
      theme.fg("error", theme.bold("! FACTORY  INTEGRITY")),
      theme.fg("error", "state failed its integrity check"),
      `${theme.fg("dim", "next  ")}${theme.fg("warning", "/factory reset")}`,
    ];
  }

  const ticket = safe(state.ticket?.id || "unknown");
  const stage = safe(state.stage || "UNKNOWN");
  const risk = safe(state.spec?.risk || "contained");
  const stageStyleFn =
    stage === "BLOCKED"
      ? (text: string) => theme.fg("error", theme.bold(text))
      : stage === "DONE"
        ? (text: string) => theme.fg("success", theme.bold(text))
        : (text: string) => theme.fg("accent", theme.bold(text));

  const header = [
    theme.fg("accent", "◆ "),
    theme.fg("accent", theme.bold("FACTORY")),
    theme.fg("dim", "  "),
    theme.fg("muted", ticket),
    theme.fg("dim", "  "),
    stageStyleFn(stage),
    theme.fg("dim", "  "),
    riskStyle(theme, risk)(risk),
  ].join("");

  const lines = [
    header,
    pipelineSegments(state, theme, width),
    `${theme.fg("dim", "next  ")}${theme.fg("muted", safe(nextLabel(state)))}`,
  ];

  if (["VERIFY", "REVIEW", "RETRO", "DONE", "BLOCKED"].includes(stage) ||
      (stage === "SPEC" && risk === "irreversible") ||
      (stage === "FIX" && (state.evidence?.fixAttempts?.length || 0) > 0)) {
    lines.push(evidenceSegments(state, theme));
  }
  return lines;
}

export function factoryWidgetLines(state: FactoryState | null): string[] {
  return buildWidgetLines(state, PLAIN_THEME);
}

export class FactoryWidget implements Component {
  private readonly state: FactoryState | null;
  private readonly theme: Theme;
  private cachedWidth: number | undefined;
  private cachedLines: string[] = [];

  constructor(state: FactoryState | null, theme: Theme) {
    this.state = state;
    this.theme = theme;
  }

  invalidate() {
    this.cachedWidth = undefined;
    this.cachedLines = [];
  }

  render(width: number): readonly string[] {
    if (!Number.isFinite(width) || width <= 0) return [];
    const safeWidth = Math.max(1, Math.floor(width));
    if (safeWidth === this.cachedWidth) return this.cachedLines;
    this.cachedWidth = safeWidth;
    this.cachedLines = buildWidgetLines(this.state, this.theme, safeWidth).map((line) =>
      truncateToWidth(line, safeWidth, "…"),
    );
    return this.cachedLines;
  }
}

export function setFactoryWidget(
  ctx: Pick<ExtensionContext, "ui"> & Partial<Pick<ExtensionContext, "mode" | "hasUI">>,
  state: FactoryState | null,
) {
  if (!ctx?.ui?.setWidget || ctx.hasUI === false || ctx.mode === "print" || ctx.mode === "json") return;
  if (ctx.mode === "tui") {
    ctx.ui.setWidget("factory", (_tui, theme) => new FactoryWidget(state, theme));
  } else {
    ctx.ui.setWidget("factory", factoryWidgetLines(state));
  }
}

export function clearFactoryWidget(
  ctx: Pick<ExtensionContext, "ui"> & Partial<Pick<ExtensionContext, "mode" | "hasUI">>,
) {
  if (!ctx?.ui?.setWidget || ctx.hasUI === false || ctx.mode === "print" || ctx.mode === "json") return;
  ctx.ui.setWidget("factory", undefined);
}
