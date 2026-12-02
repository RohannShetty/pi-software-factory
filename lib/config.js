import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

export const ROLE_NAMES = [
  "planner",
  "worker",
  "reviewer",
  "researcher",
  "scout",
  "evidenceAuditor",
];

export const DEFAULT_CONFIG = {
  version: 1,
  roles: {
    planner: "openai-codex/gpt-6.2-sol",
    worker: "opencode-go/deepseek-v4.1-flash",
    reviewer: "opencode-go/glm-5.3",
    researcher: "opencode-go/deepseek-v4.1-flash",
    scout: "opencode-go/deepseek-v4.1-flash",
    evidenceAuditor: "openai-codex/gpt-6.2-sol",
  },
  jev: {
    enabled: true,
    profile: "auto",
    model: null,
    timeoutMs: 20000,
    gateOnInsufficientEvidence: true,
    gateOnLowConfidence: false,
    minConfidence: 0.5,
  },
  ego: {
    enabled: true,
    requireForUiChanges: true,
    command: null,
  },
  limits: {
    testTimeoutMs: 300000,
    maxFixAttempts: 3,
    maxEnvFailures: 3,
  },
};

export function mergeConfig(base, override) {
  if (!override || typeof override !== "object") return base;
  const out = { ...base };
  for (const [key, value] of Object.entries(override)) {
    if (value && typeof value === "object" && !Array.isArray(value)) {
      out[key] = mergeConfig(base?.[key] || {}, value);
    } else if (value !== undefined) {
      out[key] = value;
    }
  }
  return out;
}

function readJson(path) {
  if (!existsSync(path)) return null;
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return null;
  }
}

export function loadConfig(url = new URL("../factory.config.json", import.meta.url)) {
  const parsed = readJson(url);
  return parsed ? mergeConfig(DEFAULT_CONFIG, parsed) : DEFAULT_CONFIG;
}

export function configPaths(cwd = process.cwd()) {
  return {
    package: new URL("../factory.config.json", import.meta.url),
    global: join(homedir(), ".pi", "agent", "factory", "config.json"),
    project: join(cwd, ".factory", "config.json"),
  };
}

export function loadConfigFor(cwd = process.cwd()) {
  const paths = configPaths(cwd);
  let config = loadConfig(paths.package);
  const globalConfig = readJson(paths.global);
  if (globalConfig) config = mergeConfig(config, globalConfig);
  const projectConfig = readJson(paths.project);
  if (projectConfig) config = mergeConfig(config, projectConfig);
  return config;
}

export function saveProjectConfig(cwd, patch) {
  const paths = configPaths(cwd);
  const current = readJson(paths.project) || {};
  const next = mergeConfig(current, patch);
  mkdirSync(dirname(paths.project), { recursive: true });
  const tmp = `${paths.project}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(next, null, 2)}\n`, "utf8");
  renameSync(tmp, paths.project);
  return next;
}

export function resetProjectConfig(cwd) {
  const paths = configPaths(cwd);
  if (existsSync(paths.project)) rmSync(paths.project);
}

export function roleModel(config, role) {
  return config?.roles?.[role] || DEFAULT_CONFIG.roles[role] || null;
}

export function roleEntries(config) {
  return ROLE_NAMES.map((role) => ({
    role,
    model: roleModel(config, role),
  }));
}
