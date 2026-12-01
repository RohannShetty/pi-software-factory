import { spawnSync } from "node:child_process";

export function egoAvailable() {
  for (const command of ["ego-browser", "ego"]) {
    const result = spawnSync(command, ["--version"], {
      shell: true,
      encoding: "utf8",
      timeout: 5000,
      windowsHide: true,
    });
    if (!result.error && result.status === 0) {
      return { available: true, command, version: String(result.stdout || "").trim() };
    }
  }
  return {
    available: false,
    command: null,
    reason:
      "ego-browser not found on PATH. Install ego(lite) and its ego-browser skill, then retry.",
  };
}

export function buildEgoVerificationPrompt({ url, acceptance, artifactDir }) {
  const criteria = (acceptance || []).map((item, index) => `${index + 1}. ${item}`).join("\n");
  return [
    "Verify this change in a real browser using the ego-browser skill.",
    `Target URL: ${url}`,
    "Acceptance criteria:",
    criteria || "(none recorded)",
    "",
    "Steps:",
    "1. Open the target URL in an ego Space, not the user's tabs.",
    "2. Follow the primary user flow exactly as a user would.",
    "3. Check every acceptance criterion and note pass/fail for each.",
    "4. Capture a screenshot of the final state.",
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
