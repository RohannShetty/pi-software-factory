import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";
import { stripVTControlCharacters } from "node:util";
import { isAbsolute, basename, dirname, join, relative, resolve, sep } from "node:path";
import { piAgentDir, secretPath } from "./state.js";
import { CONSTRAINTS_PATH } from "./constraints.js";
import { METRICS_PATH } from "./metrics.js";

const TEST_PATTERNS = [
  /(^|[\\/])tests?([\\/]|$)/i,
  /(^|[\\/])__tests__([\\/]|$)/i,
  /(^|[\\/])spec([\\/]|$)/i,
  /\.(test|spec)\.[cm]?[jt]sx?$/i,
  /(^|[\\/])test_[^\\/]+\.py$/i,
  /_test\.go$/i,
];

const UI_PATTERNS = [
  /(^|[\\/])(public|static|assets|templates|pages|app|frontend|web|src[\\/]components|src[\\/]routes)([\\/]|$)/i,
  /\.(html|css|scss|sass|less|tsx|jsx|vue|svelte)$/i,
];

export function isUiPath(filePath) {
  const normalized = String(filePath || "").replace(/\\/g, "/");
  return UI_PATTERNS.some((pattern) => pattern.test(normalized));
}

const FACTORY_ARTIFACT = /(^|[\\/])\.factory([\\/]|$)/i;

function foldPath(value) {
  const slashed = String(value || "").replace(/\\/g, "/").replace(/\/{2,}/g, "/");
  return process.platform === "win32" ? slashed.toLowerCase() : slashed;
}

function pathWithin(parent, child) {
  const p = String(parent || "").replace(/\/+$/, "") || "/";
  const c = String(child || "").replace(/\/+$/, "") || "/";
  if (p === "/") return c.startsWith("/");
  return c === p || c.startsWith(`${p}/`);
}

function globRegExp(value) {
  return new RegExp(`^${String(value).replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".")}$`, "i");
}

function shellSegments(command) {
  return String(command).split(/[\n;|&]+/).map((segment) => segment.trim()).filter(Boolean);
}

function shellTokens(command, cwd) {
  const tokens = String(command).match(/[^\s"'`;|&<>()]+/g) || [];
  return tokens.some((token) => {
    const value = token.replace(/^[,]+|[,]+$/g, "");
    if (!value) return false;
    if (isProtectedPath(value, cwd)) return true;
    const base = basename(value);
    if (!/[*?]/.test(base)) return false;
    const directory = foldPath(normalizeToolPath(dirname(value), cwd));
    const pattern = globRegExp(foldPath(base));
    return protectedPaths(cwd).some((candidate) => {
      const target = normalizeToolPath(candidate, cwd);
      return foldPath(dirname(target)) === directory && pattern.test(foldPath(basename(target)));
    });
  });
}

/** Match Pi's file-tool path semantics before comparing protected paths. */
export function normalizeToolPath(filePath, cwd = process.cwd()) {
  let value = String(filePath ?? "").trim();
  if (value.startsWith("@")) value = value.slice(1);
  if (process.platform === "win32") {
    const drive = value.match(/^\/(?:mnt\/|cygdrive\/)?([A-Za-z])(?:\/(.*))?$/);
    if (drive) value = `${drive[1].toUpperCase()}:\\${(drive[2] || "").replace(/\//g, "\\")}`;
  }
  if (value === "~") value = homedir();
  else if (value.startsWith("~/") || (process.platform === "win32" && value.startsWith("~\\"))) {
    value = join(homedir(), value.slice(2));
  }
  if (/^file:\/\//i.test(value)) {
    try {
      value = fileURLToPath(value);
    } catch {
      // Keep the original spelling; it will fail closed below.
    }
  }
  const abs = isAbsolute(value) ? resolve(value) : resolve(cwd, value);
  try {
    return realpathSync(abs);
  } catch {
    return abs;
  }
}

/** Harness-owned files: state, config, and both the default and resolved secret. */
export function protectedPaths(cwd = process.cwd()) {
  return [
    join(cwd, ".factory", "state.json"),
    join(cwd, ".factory", "config.json"),
    join(cwd, METRICS_PATH),
    join(cwd, CONSTRAINTS_PATH),
    join(piAgentDir(), "factory", "config.json"),
    join(piAgentDir(), "factory", "secret"),
    secretPath(),
  ];
}

/** True for protected files, their state backups, and their temp files. */
export function isProtectedPath(filePath, cwd = process.cwd()) {
  const abs = foldPath(normalizeToolPath(filePath, cwd));
  return protectedPaths(cwd).some((candidate) => {
    const target = foldPath(normalizeToolPath(candidate, cwd));
    return abs === target || abs.startsWith(`${target}.`);
  });
}

/** Directory searches can reach protected files even when the path itself is not protected. */
export function searchTouchesProtected(filePath, cwd = process.cwd()) {
  const target = foldPath(normalizeToolPath(filePath || cwd, cwd));
  const protectedDirs = [join(cwd, ".factory"), join(piAgentDir(), "factory")];
  return protectedDirs.some((dir) => {
    const protectedDir = foldPath(normalizeToolPath(dir, cwd));
    return pathWithin(protectedDir, target) || pathWithin(target, protectedDir);
  }) || protectedPaths(cwd).some((candidate) => {
    const protectedPath = foldPath(normalizeToolPath(candidate, cwd));
    return (
      pathWithin(protectedPath, target) ||
      pathWithin(target, protectedPath) ||
      target.startsWith(`${protectedPath}.`)
    );
  });
}

/**
 * Guardrail for shell tools: they receive an opaque command string, so this
 * matches normalized spellings of the harness paths. It is not an OS sandbox.
 */
function recursiveList(segment, toolName) {
  const isDir = /^[({]?\s*dir\b/i.test(segment);
  if (!isDir && !/^[({]?\s*ls\b/i.test(segment)) return false;
  const powershell = toolName === "powershell" || (!toolName && isDir);
  if (powershell) {
    return /(?:^|\s)(?:-r|-d|-rec[a-z]*|-recurse|-depth|-dep|--recursive|\/s)\b/i.test(segment);
  }
  return /(?:^|\s)(?:-R|--recursive|-rec[a-z]*|-depth|-dep)\b/i.test(segment) ||
    /(?:^|\s)-[A-Za-z]*R\b/.test(segment);
}

function listSegmentReachesProtected(segment, cwd) {
  if (!/^[({]?\s*(?:dir|ls|Get-ChildItem|gci)\b/i.test(segment)) return false;
  const tokens = segment.match(/[^\s"'`;|&<>()]+/g) || [];
  return tokens.some((token) => {
    const value = token.replace(/^[,]+|[,]+$/g, "");
    if (!value || value.startsWith("-") || /^\/[A-Za-z]$/.test(value)) return false;
    return searchTouchesProtected(value, cwd);
  });
}

export function shellTouchesProtected(command, cwd = process.cwd(), toolName = "") {
  let text = foldPath(command).replace(/["']/g, "");
  text = text.replace(/@(?=[.~\/])/g, "");
  text = text.replace(/\/\.\//g, "/").replace(/\/{2,}/g, "/");
  text = text.replace(/file:\/\/[^\s"'`]+/gi, (match) => {
    try {
      return foldPath(fileURLToPath(match));
    } catch {
      return match;
    }
  });
  if (process.platform === "win32") {
    text = text.replace(/(^|[\s=:(])\/(?:mnt\/|cygdrive\/)?([a-z])\//g, "$1$2:/");
  }
  text = text.replace(/(^|[\s=:(])~(?=\/)/g, `$1${foldPath(homedir())}`);
  if (!text) return false;
  // Shell expansion is intentionally not interpreted here; reject glob syntax
  // rather than trying to prove a pattern cannot reach a protected file.
  if (/[*?\[\]]/.test(command)) return true;
  // Recursive shell search tools can walk into protected directories through a
  // parent path. The grep tool remains available and is ancestor-guarded.
  const segments = shellSegments(command);
  if (segments.some((segment) => /^[({]?\s*(?:rg|ripgrep|grep|find|findstr|Get-ChildItem|gci|Select-String|sls)\b/i.test(segment))) return true;
  if (segments.some((segment) => recursiveList(segment, toolName))) return true;
  if (command.includes('|') && segments.some((segment) => listSegmentReachesProtected(segment, cwd))) return true;
  // Conservative: shell access to the harness directories is never needed.
  if (/(?:^|[\s=:(\\/])\.factory(?:[\\/]|$)/.test(text)) return true;
  if (/(?:^|[\s=:(\\/])(?:\.pi|agent)[\\/]factory(?:[\\/]|$)/.test(text)) return true;
  if (/factory_secret_file/i.test(text)) return true;
  if (shellTokens(command, cwd)) return true;
  return protectedPaths(cwd).some((candidate) => {
    const target = foldPath(normalizeToolPath(candidate, cwd));
    if (text.includes(target)) return true;
    const local = foldPath(relative(cwd, candidate));
    return Boolean(local) && text.includes(local);
  });
}

const NON_TEST_COMMAND =
  /^(true|false|:|exit\s+0?|echo\b|printf\b|sleep\b|cat\b|type\b|dir\b|ls\b)/i;

/** @returns {{ ok: false, reason: string } | { ok: true, command: string }} */
export function validateTestCommand(command) {
  const value = String(command || "").trim();
  if (value.length < 3) {
    return { ok: false, reason: "Test command is empty or too short." };
  }
  if (NON_TEST_COMMAND.test(value)) {
    return { ok: false, reason: `"${value}" is not a test command. It cannot fail for the right reason.` };
  }
  const controls = value.replace(/\b[12]>&[12]\b/g, "");
  if (/[|;\r\n]|(^|[^&])&(?!&)|\bexit\s+0\b|--pass-?with-?no-?tests\b/i.test(controls)) {
    return { ok: false, reason: "Test command can mask failure or allow no tests. Use a direct test command." };
  }
  const onlyList = /(?:^|\s)(?:--co(?:llect(?:-only)?)?|--list(?:-?tests)?|--no-run|-list)(?=[\s=]|$)|\bgo\s+list\b/i;
  const onlyEval = /(?:^|\s)--(?:eval|print)(?=[\s=]|$)|\b(?:node|bun|perl|ruby)(?:\.exe)?\s+(?:--[\w-]+[ \t]+)*-(?:e|p)\b|\b(?:deno(?:\.exe)?\s+eval|(?:python3?|py|(?:ba|da|k|z)?sh|pwsh)(?:\.exe)?\s+-c|(?:pwsh|powershell)(?:\.exe)?\s+-(?:command|encodedcommand))(?=\s|$)/i;
  if (onlyList.test(value) || onlyEval.test(value)) {
    return { ok: false, reason: "Test command is evaluation/collection-only, not a test run." };
  }
  return { ok: true, command: value };
}

const EMPTY_TEST_REPORTS = [
  /^(?:#|ℹ)\s*tests\s+0\b/im,
  /^1\.\.0\b/m,
  /collected 0 items|\/\s*\d+ deselected\s*\/\s*0 selected/i,
  /no tests (?:ran|found|to run)|no test (?:modules found|files)/i,
  /\b0 passed,\s*0 total\b|\b0 passing\b/i,
  /\b0 examples,\s*0 failures|\b(\d+) examples,\s*0 failures,\s*\1 pending\b/i,
  /^\s*Tests:?\s*(?:0 total|\d+\s+skipped\s*(?:[,(\s]|$))/im,
  /Ran 0 tests|running 0 tests|0 tests? (?:ran|found|collected)/i,
  /\b0 passed\s*(?:[;|,])\s*0 failed\b/i,
  /^(?:(?:=+)?\s*\d+\s+(?:skipped|deselected))(?:\s*,\s*\d+\s+(?:skipped|deselected))*\s+in\s+[\d.]+s/im,
  /Error:\s*no test specified/i,
];

function hasExecutedTests(output) {
  return (
    /^(?:#|ℹ)\s*(?:pass|fail)\s+[1-9]\d*\b/im.test(output) ||
    /(?:^|[\s.;|,])([1-9]\d*)\s+(?:passed|failed|passing|failing|xfailed|xpassed)\b/im.test(output) ||
    output.split(/\r?\n/).some((line) =>
      /^ok\s+\S+\s+(?:[\d.]+s|\(cached\))(?:\s+coverage:\s+.+)?\s*$/.test(line) &&
      !line.includes("[no tests to run]"),
    )
  );
}

export function analyzeTestOutput(command, result) {
  const output = stripVTControlCharacters(`${result?.stdout || ""}\n${result?.stderr || ""}`);
  const exitCode = Number(result?.exitCode ?? 1);
  const isPytest = /\b(pytest|py\.test)\b/i.test(String(command || ""));
  const emptyGoPackage = /\bgo\s+test\b/i.test(command) &&
    /^testing: warning: no tests to run\s*$/m.test(output) &&
    (output.match(/^ok\s+\S+\s+/gm) || []).length <= 1 &&
    !/^(?:=== RUN|--- (?:PASS|FAIL):)/m.test(output);
  const noNodePasses = /^(?:#|ℹ)\s*pass\s+0\b/im.test(output);
  const nodeSkipped = /^(?:#|ℹ)\s*(?:skipped|todo|cancelled)\s+[1-9]\d*\b/im.test(output);
  const tapResults = output.match(/^(?:not )?ok \d+\b.*$/gm) || [];
  const allTapSkipped = tapResults.length > 0 && tapResults.every((line) => /#\s*(?:SKIP|TODO)\b/i.test(line));
  const zeroTests =
    emptyGoPackage || (isPytest && (exitCode === 5 || exitCode === 2 || exitCode === 4)) ||
    (!hasExecutedTests(output) && (
      (noNodePasses && nodeSkipped) || allTapSkipped ||
      EMPTY_TEST_REPORTS.some((pattern) => pattern.test(output))
    ));
  const commandError =
    (exitCode !== 0 && (exitCode === 127 || exitCode === 9009 || /not recognized as an internal or external command|command not found|is not recognized as/i.test(output))) ||
    (isPytest && (exitCode === 2 || exitCode === 4));
  return {
    zeroTests,
    commandError,
    timedOut: Boolean(result?.timedOut),
    exitCode,
  };
}

export function isTestPath(filePath) {
  const normalized = String(filePath || "").replace(/\\/g, "/");
  return TEST_PATTERNS.some((pattern) => pattern.test(normalized));
}

export function isFactoryArtifact(filePath) {
  return FACTORY_ARTIFACT.test(String(filePath || "").replace(/\\/g, "/"));
}

export function checkEditAllowed(state, filePath, cwd = process.cwd()) {
  if (!state) {
    return {
      allow: false,
      reason:
        "No active factory ticket. Run /factory fix <description> before editing files.",
    };
  }

  const abs = normalizeToolPath(filePath, cwd);
  const rel = relative(cwd, abs) || filePath;

  if (state.tampered) {
    return {
      allow: false,
      reason: "Factory gate: state failed its integrity check. Run /factory reset.",
    };
  }

  if (isProtectedPath(abs, cwd)) {
    return {
      allow: false,
      reason:
        "Factory gate: State, config, and signing secrets are managed by the harness. Direct writes are blocked.",
    };
  }

  if (state.stage === "TRIAGE" || state.stage === "SPEC") {
    return {
      allow: false,
      reason:
        "Factory gate: define acceptance criteria and the test command first (factory_state set_spec).",
    };
  }

  if (state.stage === "RED_TEST") {
    if (isTestPath(rel)) {
      return { allow: true, reason: "Factory gate: test files are allowed during RED_TEST." };
    }
    return {
      allow: false,
      reason:
        "Factory gate: write the failing test first. Source edits unlock after factory_state run_test records a failing test.",
    };
  }

  if (state.stage === "FIX") {
    return { allow: true, reason: "Factory gate: fix stage, source edits allowed." };
  }

  if (state.stage === "BLOCKED") {
    return {
      allow: false,
      reason: "Factory gate: ticket is BLOCKED after repeated failures. Run /factory replan after diagnosis.",
    };
  }

  if (state.stage === "DONE") {
    return {
      allow: false,
      reason: "Factory gate: ticket is DONE. Start a new ticket before editing.",
    };
  }

  if (isFactoryArtifact(rel)) {
    return { allow: true, reason: "Factory gate: review and retro artifacts are allowed." };
  }

  return {
    allow: false,
    reason: `Factory gate: source edits are locked during ${state.stage}. Record evidence and advance the stage.`,
  };
}

export function fileExistsNonEmpty(filePath) {
  if (!existsSync(filePath)) return false;
  try {
    return statSync(filePath).size > 0;
  } catch {
    return false;
  }
}

/**
 * @param {{ url?: string, screenshot?: string }} evidence
 * @returns {{ ok: false, reason: string } | { ok: true, path: string, bytes: number }}
 */
export function validateBrowserEvidence({ url, screenshot }, cwd = process.cwd()) {
  if (!/^https?:\/\//i.test(String(url || ""))) {
    return { ok: false, reason: "Browser evidence needs an http(s) URL." };
  }
  if (!screenshot) {
    return { ok: false, reason: "Browser evidence needs a screenshot path." };
  }
  const abs = isAbsolute(screenshot) ? screenshot : resolve(cwd, screenshot);
  if (!fileExistsNonEmpty(abs)) {
    return { ok: false, reason: `Screenshot not found or empty: ${abs}` };
  }
  let buffer;
  try {
    buffer = readFileSync(abs);
  } catch {
    return { ok: false, reason: `Screenshot could not be read: ${abs}` };
  }
  if (buffer.length < 8192) {
    return { ok: false, reason: `Screenshot is too small to be real evidence (${buffer.length} bytes).` };
  }
  const isPng = buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const isJpeg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  const isWebp = buffer.subarray(0, 4).toString("ascii") === "RIFF" && buffer.subarray(8, 12).toString("ascii") === "WEBP";
  if (!isPng && !isJpeg && !isWebp) {
    return { ok: false, reason: `Screenshot is not a PNG, JPEG, or WebP image: ${abs}` };
  }
  return { ok: true, path: abs, bytes: buffer.length };
}

export function validateArtifact(filePath, label, cwd = process.cwd()) {
  if (!filePath) return { ok: false, reason: `${label} path is required.` };
  const abs = isAbsolute(filePath) ? filePath : resolve(cwd, filePath);
  if (!fileExistsNonEmpty(abs)) {
    return { ok: false, reason: `${label} not found or empty: ${abs}` };
  }
  return { ok: true, path: abs };
}

export function parseReviewFollowUps(text) {
  const section = String(text || "").match(/^#{1,3}\s*Follow-ups\s*$([\s\S]*)/im);
  if (!section) return { found: false, items: [] };
  const body = section[1];
  const items = [...body.matchAll(/^\s*-\s*\[\s\]\s*(.+?)\s*$/gm)]
    .map((match) => match[1].trim())
    .filter(Boolean);
  const none = /^\s*(?:-\s*)?none\s*$/im.test(body);
  return { found: true, items, none };
}

export function validateReviewArtifact(filePath, cwd = process.cwd()) {
  const base = validateArtifact(filePath || ".factory/review.md", "Review", cwd);
  if (!base.ok) return base;
  const text = readFileSync(base.path, "utf8");
  if (text.length < 200) {
    return { ok: false, reason: "Review is too short to be an independent review." };
  }
  const hasStandards = /^#{1,3}\s*Standards\b/im.test(text);
  const hasSpec = /^#{1,3}\s*Spec\b/im.test(text);
  const verdict = text.match(/^\s*Verdict\s*:\s*(PASS|FAIL)\s*$/im);
  if (!hasStandards || !hasSpec || !verdict) {
    return {
      ok: false,
      reason:
        "Review must contain `## Standards`, `## Spec`, and a `Verdict: PASS|FAIL` line. Use the factory-review skill output.",
    };
  }
  const follow = parseReviewFollowUps(text);
  if (!follow.found || (!follow.items.length && !follow.none)) {
    return {
      ok: false,
      reason: "Review must contain `## Follow-ups` with `- [ ] ...` items, or `None`.",
    };
  }
  // Only a well-formed FAIL is a review verdict worth reopening FIX for; a malformed one stays retryable.
  if (verdict[1].toUpperCase() === "FAIL") {
    return { ok: false, verdict: "FAIL", reason: "Review verdict is FAIL. Fix the findings before recording it." };
  }
  return { ...base, verdict: "PASS", bytes: text.length, followUps: follow.items };
}

export function validateRetroArtifact(filePath, cwd = process.cwd()) {
  const base = validateArtifact(filePath || ".factory/retro.md", "Retro", cwd);
  if (!base.ok) return base;
  const text = readFileSync(base.path, "utf8");
  if (text.length < 150) {
    return { ok: false, reason: "Retro is too short to record a cause and a prevention." };
  }
  if (!/root cause/i.test(text) || !/prevent/i.test(text)) {
    return {
      ok: false,
      reason: "Retro must name the root cause and the prevention/check that stops recurrence.",
    };
  }
  const section = (name) => {
    const match = text.match(new RegExp(`^#{0,3}\\s*${name}\\s*:?\\s*(.*)$`, "im"));
    if (!match) return "";
    const first = match[1].trim();
    const rest = text.slice(match.index + match[0].length);
    const next = rest.search(/^#{1,3}\s/m);
    const body = (next === -1 ? rest : rest.slice(0, next)).replace(/\s+/g, " ").trim();
    return `${first} ${body}`.replace(/\s+/g, " ").trim().slice(0, 500);
  };
  return { ...base, bytes: text.length, cause: section("Root cause"), prevention: section("Prevention") };
}

/** Reject an artifact created before the current attempt entered its stage. */
export function artifactFreshnessError(filePath, state, stage, cwd = process.cwd()) {
  const history = Array.isArray(state?.history) ? state.history : [];
  const entry = [...history].reverse().find((item) => item?.stage === stage);
  const since = Date.parse(entry?.at || state?.updatedAt);
  if (!Number.isFinite(since)) return `No ${stage} stage timestamp is recorded; rewrite the artifact for this attempt.`;
  const abs = isAbsolute(filePath) ? filePath : resolve(cwd, filePath);
  try {
    if (statSync(abs).mtimeMs + 2000 < since) {
      return `${stage} artifact predates the current attempt. Rewrite it for this ticket and plan.`;
    }
  } catch {
    return `${stage} artifact could not be checked for freshness. Rewrite it.`;
  }
  return null;
}

export function relativeToCwd(filePath, cwd = process.cwd()) {
  const abs = isAbsolute(filePath) ? filePath : resolve(cwd, filePath);
  return relative(cwd, abs).split(sep).join("/");
}
