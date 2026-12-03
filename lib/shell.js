import { exec, execFile } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { factoryDir } from "./state.js";

const execAsync = promisify(exec);
const execFileAsync = promisify(execFile);

/** @param {string} value
 * @returns {{ content: { type: "text", text: string }[], details: object }} */
export function text(value) {
  return { content: [{ type: "text", text: value }], details: {} };
}

function childEnv() {
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  delete env.NODE_TEST_ISOLATION;
  delete env.NODE_OPTIONS;
  return env;
}

function settle({ stdout, stderr, exitCode, timedOut }) {
  return {
    exitCode,
    stdout: String(stdout || ""),
    stderr: String(stderr || ""),
    timedOut: Boolean(timedOut),
  };
}

function onError(error) {
  return settle({
    exitCode: typeof error?.code === "number" ? error.code : 1,
    stdout: error?.stdout,
    stderr: error?.stderr || error?.message,
    timedOut: error?.killed,
  });
}

/** Runs a user-supplied command string, which needs a shell by design. */
export async function runShell(command, cwd, timeoutMs) {
  try {
    const result = await execAsync(command, {
      cwd,
      env: childEnv(),
      timeout: timeoutMs,
      maxBuffer: 20 * 1024 * 1024,
      windowsHide: true,
    });
    return settle({ stdout: result.stdout, stderr: result.stderr, exitCode: 0 });
  } catch (error) {
    return onError(error);
  }
}

/** Runs a known executable with an argv array, so no path is ever interpolated. */
export async function runProgram(file, args, cwd, timeoutMs) {
  try {
    const result = await execFileAsync(file, args, {
      cwd,
      env: childEnv(),
      timeout: timeoutMs,
      maxBuffer: 20 * 1024 * 1024,
      windowsHide: true,
    });
    return settle({ stdout: result.stdout, stderr: result.stderr, exitCode: 0 });
  } catch (error) {
    return onError(error);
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
