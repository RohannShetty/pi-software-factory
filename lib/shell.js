import { exec } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { factoryDir } from "./state.js";

const execAsync = promisify(exec);

/**
 * @param {string} value
 * @returns {{ content: { type: "text", text: string }[], details: object }}
 */
export function text(value) {
  return { content: [{ type: "text", text: value }], details: {} };
}

export async function runShell(command, cwd, timeoutMs) {
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  delete env.NODE_TEST_ISOLATION;
  delete env.NODE_OPTIONS;
  try {
    const result = await execAsync(command, {
      cwd,
      env,
      timeout: timeoutMs,
      maxBuffer: 20 * 1024 * 1024,
      windowsHide: true,
    });
    return {
      exitCode: 0,
      stdout: String(result.stdout || ""),
      stderr: String(result.stderr || ""),
      timedOut: false,
    };
  } catch (error) {
    return {
      exitCode: typeof error?.code === "number" ? error.code : 1,
      stdout: String(error?.stdout || ""),
      stderr: String(error?.stderr || error?.message || ""),
      timedOut: Boolean(error?.killed),
    };
  }
}

export function saveLog(cwd, label, command, result) {
  const dir = join(factoryDir(cwd), "evidence");
  mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const path = join(dir, `${label}-${stamp}.log`);
  const body = [
    `command: ${command}`,
    `exitCode: ${result.exitCode}`,
    `timedOut: ${result.timedOut}`,
    "",
    "--- stdout ---",
    result.stdout,
    "",
    "--- stderr ---",
    result.stderr,
  ].join("\n");
  writeFileSync(path, body, "utf8");
  return path;
}

export function tail(value, limit = 4000) {
  if (value.length <= limit) return value;
  return value.slice(value.length - limit);
}
