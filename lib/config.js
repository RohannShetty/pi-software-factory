import { existsSync, readFileSync } from "node:fs";

export const DEFAULT_CONFIG = {
  version: 1,
  roles: {
    planner: "openai-codex/gpt-6.2-sol",
    worker: "opencode-go/deepseek-v4.1-flash",
    reviewer: "opencode-go/glm-5.3",
    researcher: "opencode-go/hy4-flash-free",
    scout: "opencode-go/hy4-flash-free",
    evidenceAuditor: "openai-codex/gpt-6.2-sol",
  },
  jev: {
    enabled: true,
    profile: "auto",
    model: null,
    timeoutMs: 20000,
    gateOnInsufficientEvidence: true,
  },
  ego: {
    enabled: true,
    requireForUiChanges: true,
  },
  limits: {
    testTimeoutMs: 120000,
    maxFixAttempts: 3,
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

export function loadConfig(url = new URL("../factory.config.json", import.meta.url)) {
  if (!existsSync(url)) return DEFAULT_CONFIG;
  try {
    const parsed = JSON.parse(readFileSync(url, "utf8"));
    return mergeConfig(DEFAULT_CONFIG, parsed);
  } catch {
    return DEFAULT_CONFIG;
  }
}
