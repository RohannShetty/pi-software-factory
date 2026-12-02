import { spawn } from "node:child_process";

function extractJson(value) {
  const text = String(value || "").trim();
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
}

function runProcess(command, args, cwd, timeoutMs) {
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      cwd,
      env: { ...process.env, FACTORY_INDEPENDENT_CHILD: "1" },
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, timeoutMs);
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
      if (stdout.length > 200_000) stdout = stdout.slice(-200_000);
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
      if (stderr.length > 50_000) stderr = stderr.slice(-50_000);
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      resolve({ exitCode: 1, stdout, stderr: String(error?.message || error), timedOut });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ exitCode: Number(code ?? 1), stdout, stderr, timedOut });
    });
  });
}

/**
 * Run the reviewer in a fresh Pi process. The parent model cannot approve its
 * own work by switching models inside the same session.
 */
export async function independentReview({ cwd, model, prompt, timeoutMs = 180000 }) {
  if (process.env.FACTORY_INDEPENDENT_DISABLED === "1") {
    return { ok: true, skipped: true, reason: "Independent review disabled by FACTORY_INDEPENDENT_DISABLED." };
  }
  const rawEntry = process.env.FACTORY_PI_ENTRY || process.argv[1];
  if (!rawEntry) {
    return { ok: false, reason: "Cannot locate the Pi entrypoint for an independent review." };
  }
  const entry = /^\/[A-Za-z]\//.test(rawEntry) ? `${rawEntry[1]}:${rawEntry.slice(2)}` : rawEntry;
  if (!model) {
    return { ok: false, reason: "No reviewer model is configured. Run /factory roles." };
  }

  const args = [
    entry,
    "-p",
    prompt,
    "--model",
    model,
    "--no-mcp",
    "--no-extensions",
    "--no-session",
    "--tools",
    "read,bash",
  ];
  const result = await runProcess(process.execPath, args, cwd, timeoutMs);
  if (result.timedOut) {
    return { ok: false, reason: `Independent reviewer timed out after ${timeoutMs} ms.` };
  }
  if (result.exitCode !== 0) {
    return {
      ok: false,
      reason: `Independent reviewer exited ${result.exitCode}. ${result.stderr.slice(-1000)}`.trim(),
    };
  }

  const decision = extractJson(result.stdout);
  if (!decision || typeof decision.verdict !== "string") {
    return {
      ok: false,
      reason: `Independent reviewer did not return JSON. Output: ${result.stdout.slice(-1000)}`,
    };
  }
  const verdict = decision.verdict.toUpperCase();
  if (verdict !== "PASS") {
    return {
      ok: false,
      reason: `Independent reviewer verdict: ${verdict}. ${Array.isArray(decision.blocking) ? decision.blocking.join("; ") : decision.notes || ""}`.trim(),
      decision,
    };
  }
  return { ok: true, decision };
}
