import { existsSync, readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

function versionedDirs(root) {
  if (!existsSync(root)) return [];
  try {
    return readdirSync(root)
      .map((name) => join(root, name))
      .filter((path) => {
        try {
          return statSync(path).isDirectory();
        } catch {
          return false;
        }
      })
      .sort()
      .reverse();
  } catch {
    return [];
  }
}

function windowsCandidates() {
  const roots = [
    process.env.ProgramFiles,
    process.env["ProgramFiles(x86)"],
    process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, "Programs"),
    process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, "Citro Labs"),
  ].filter(Boolean);

  const candidates = [];
  for (const root of roots) {
    for (const app of ["ego lite", "ego"]) {
      const application = join(root, "Citro Labs", app, "Application");
      const direct = join(root, app, "Application");
      for (const base of [application, direct]) {
        for (const dir of versionedDirs(base)) {
          candidates.push(join(dir, "ego-browser.exe"));
          candidates.push(join(dir, "ego.exe"));
        }
        candidates.push(join(base, "ego-browser.exe"));
        candidates.push(join(base, "ego.exe"));
      }
    }
  }
  return candidates;
}

function looksLikeFile(path) {
  if (!path || !existsSync(path)) return false;
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

function probe(command, useShell = false) {
  const result = spawnSync(command, ["--version"], {
    shell: useShell,
    encoding: "utf8",
    timeout: 8000,
    windowsHide: true,
  });
  if (result.error || result.status !== 0) return null;
  const text = `${result.stdout || ""}${result.stderr || ""}`.trim();
  return text.split(/\r?\n/)[0] || "ego-browser";
}

/** @returns {{ available: true, command: string, version: string, source: string } | { available: false, command: null, reason: string }} */
export function egoAvailable(env = process.env) {
  const fileCandidates = [
    env.EGO_BROWSER_PATH,
    ...(process.platform === "win32" ? windowsCandidates() : []),
    join(homedir(), ".local", "bin", "ego-browser"),
    "/usr/local/bin/ego-browser",
    "/opt/homebrew/bin/ego-browser",
  ].filter(Boolean);

  for (const candidate of fileCandidates) {
    if (!looksLikeFile(candidate)) continue;
    const version = probe(candidate);
    if (version) {
      return { available: true, command: candidate, version, source: "path" };
    }
  }

  for (const candidate of ["ego-browser", "ego"]) {
    const version = probe(candidate, true);
    if (version) {
      return { available: true, command: candidate, version, source: "PATH" };
    }
  }

  return {
    available: false,
    command: null,
    reason:
      "ego-browser was not found. Install ego(lite), finish onboarding, then reopen the terminal. Set EGO_BROWSER_PATH if it is installed in a custom location.",
  };
}

export function buildEgoVerificationPrompt({ url, acceptance, artifactDir, command }) {
  const criteria = (acceptance || []).map((item, index) => `${index + 1}. ${item}`).join("\n");
  return [
    "Verify this change in a real browser using the ego-browser skill.",
    `Target URL: ${url}`,
    `ego-browser: ${command || "ego-browser"}`,
    "Acceptance criteria:",
    criteria || "(none recorded)",
    "",
    "Steps:",
    "1. Open the target URL in an ego Space, not the user's tabs.",
    "2. Follow the primary user flow exactly as a user would.",
    "3. Check every acceptance criterion and note pass/fail for each.",
    "4. Capture a screenshot with page.screenshot({ path: ... }) of the final state.",
    `5. Save the screenshot under ${artifactDir || ".factory/evidence"} and report its absolute path.`,
    "6. Report console errors, failed requests, and anything that looks visually wrong.",
    "",
    "Do not enter passwords, OTPs, card numbers, or other credentials. If login is required, stop and ask the user to complete it.",
  ].join("\n");
}

export function buildEgoTask({ url, acceptance }) {
  return {
    url,
    acceptance: [...(acceptance || [])],
    mode: "read-and-verify",
    space: "factory-verification",
    capture: ["screenshot", "console", "failed-requests"],
  };
}

