import { spawn } from "node:child_process";
import { basename, resolve } from "node:path";

const SENTINEL = "FACTORY_REVIEW_JSON: ";

function parseDecision(stdout) {
  const last = String(stdout).trimEnd().split(/\r?\n/).at(-1);
  if (!last?.startsWith(SENTINEL)) return null;
  try {
    const value = JSON.parse(last.slice(SENTINEL.length));
    if (!value || !["PASS", "FAIL"].includes(value.verdict) ||
        !Array.isArray(value.blocking) || !value.blocking.every((item) => typeof item === "string") ||
        typeof value.notes !== "string" || (value.verdict === "PASS" && value.blocking.length > 0)) {
      return null;
    }
    return { verdict: value.verdict, blocking: value.blocking, notes: value.notes };
  } catch {
    return null;
  }
}

function runProcess(args, prompt, cwd, timeoutMs) {
  return new Promise((resolveResult) => {
    const env = { ...process.env, FACTORY_INDEPENDENT_CHILD: "1" };
    delete env.NODE_OPTIONS;
    delete env.NODE_PATH;
    const child = spawn(process.execPath, args, {
      cwd, env, windowsHide: true, stdio: ["pipe", "pipe", "ignore"],
    });
    let stdout = "";
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, timeoutMs);
    child.stdout.setEncoding("utf8").on("data", (chunk) => {
      stdout = (stdout + chunk).slice(-200_000);
    });
    child.stdin.on("error", () => {});
    child.on("error", () => {
      clearTimeout(timer);
      resolveResult({ exitCode: 1, stdout: "", timedOut });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolveResult({ exitCode: Number(code ?? 1), stdout, timedOut });
    });
    child.stdin.end(prompt);
  });
}

/** Select a different callable model when one is available. */
export function reviewerModel(configured, session, available) {
  const preferred = configured && (!available.length || available.includes(configured)) ? configured : null;
  if (preferred && preferred !== session) return preferred;
  return available.find((model) => model !== session) || preferred || available[0] || null;
}

/** `entry` is an explicit in-process test seam, not a project or environment setting. */
export async function independentReview({ cwd, model, prompt, entry = process.argv[1], timeoutMs = 180000 }) {
  if (!model) return { ok: false, reason: "No reviewer model is available. Run /factory roles." };
  const nativePi = /^pi(?:\.exe)?$/i.test(basename(process.execPath));
  const cli = typeof entry === "string" && /\.[cm]?js$/i.test(entry) ? [resolve(entry)] : null;
  if (!nativePi && !cli) {
    return { ok: false, reason: "Cannot locate the Pi entrypoint for independent review." };
  }
  const args = [
    ...(nativePi ? [] : cli), "-p", "--model", model,
    "--no-mcp", "--no-extensions", "--no-skills", "--no-prompt-templates", "--no-themes",
    "--no-context-files", "--no-session", "--no-approve", "--tools", "read,grep,find,ls",
  ];
  const result = await runProcess(args, prompt, cwd, timeoutMs);
  if (result.timedOut) return { ok: false, reason: `Independent reviewer timed out after ${timeoutMs} ms.` };
  if (result.exitCode !== 0) return { ok: false, reason: `Independent reviewer exited ${result.exitCode}.` };
  const decision = parseDecision(result.stdout);
  if (!decision) return { ok: false, reason: "Independent reviewer did not return a valid final verdict." };
  if (decision.verdict === "FAIL") {
    return { ok: false, reason: `Independent review rejected the change. ${decision.blocking.join("; ") || decision.notes}`, decision };
  }
  return { ok: true, decision };
}
