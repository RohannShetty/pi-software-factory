import { existsSync, statSync } from "node:fs";
import { isAbsolute, relative, resolve, sep } from "node:path";

const TEST_PATTERNS = [
  /(^|[\\/])tests?([\\/]|$)/i,
  /(^|[\\/])__tests__([\\/]|$)/i,
  /(^|[\\/])spec([\\/]|$)/i,
  /\.(test|spec)\.[cm]?[jt]sx?$/i,
  /(^|[\\/])test_[^\\/]+\.py$/i,
  /_test\.go$/i,
];

const FACTORY_ARTIFACT = /(^|[\\/])\.factory([\\/]|$)/i;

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

  const abs = isAbsolute(filePath) ? filePath : resolve(cwd, filePath);
  const rel = relative(cwd, abs) || filePath;

  if (state.tampered) {
    return {
      allow: false,
      reason: "Factory gate: state failed its integrity check. Run /factory reset.",
    };
  }

  if (/(^|[\\/])\.factory[\\/]state\.json$/i.test(rel)) {
    return {
      allow: false,
      reason:
        "Factory gate: .factory/state.json is managed by the factory_state tool. Direct writes are blocked.",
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
  return { ok: true, path: abs };
}

export function validateArtifact(filePath, label, cwd = process.cwd()) {
  if (!filePath) return { ok: false, reason: `${label} path is required.` };
  const abs = isAbsolute(filePath) ? filePath : resolve(cwd, filePath);
  if (!fileExistsNonEmpty(abs)) {
    return { ok: false, reason: `${label} not found or empty: ${abs}` };
  }
  return { ok: true, path: abs };
}

export function relativeToCwd(filePath, cwd = process.cwd()) {
  const abs = isAbsolute(filePath) ? filePath : resolve(cwd, filePath);
  return relative(cwd, abs).split(sep).join("/");
}
