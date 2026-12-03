import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export const JEV_PROFILES = {
  typesafe: {
    baseUrl: "https://api.typesafe.ai/v1",
    model: "jev-latest",
    envKeys: ["TYPESAFE_API_KEY", "TYPESAFE_KEY"],
    authProviders: ["typesafe"],
  },
  "opencode-go": {
    baseUrl: "https://opencode.ai/inference/systemone/v1",
    model: "jev-1.13-free",
    envKeys: ["OPENCODE_API_KEY", "OPENCODE_ZEN_API_KEY"],
    authProviders: ["opencode-go", "opencode"],
  },
  // Optional, not auto-detected and not in the setup menu. Kept only because
  // the URL was wrong; the supported stack is TypeSafe + OpenCode Go.
  vercel: {
    baseUrl: "https://ai-gateway.vercel.sh/typesafe/v1",
    model: "typesafe-ai/jev",
    envKeys: ["AI_GATEWAY_API_KEY", "VERCEL_AI_GATEWAY_KEY"],
    authProviders: [],
  },
};

export const PROFILE_ALIASES = {
  "opencode-zen": "opencode-go",
};

export const AUTO_ORDER = ["typesafe", "opencode-go"];

function readPiAuthKey(provider, agentDir) {
  if (!provider) return null;
  const path = join(agentDir || join(homedir(), ".pi", "agent"), "auth.json");
  if (!existsSync(path)) return null;
  try {
    const data = JSON.parse(readFileSync(path, "utf8"));
    const entry = data?.[provider];
    if (!entry || typeof entry !== "object") return null;
    if (typeof entry.key === "string" && entry.key) return entry.key;
    if (typeof entry.apiKey === "string" && entry.apiKey) return entry.apiKey;
    return null;
  } catch {
    return null;
  }
}

export function resolveJevConfig(env = process.env, overrides = {}) {
  const requestedRaw =
    env.FACTORY_JEV_PROFILE ||
    (overrides.profile && overrides.profile !== "auto" ? overrides.profile : "auto");
  const requested = PROFILE_ALIASES[requestedRaw] || requestedRaw;
  const candidates = requested === "auto" ? AUTO_ORDER : [requested];

  for (const name of candidates) {
    const profile = JEV_PROFILES[name];
    if (!profile) continue;
    let apiKey = overrides.apiKey || null;
    if (!apiKey) {
      for (const keyName of profile.envKeys) {
        if (env[keyName]) {
          apiKey = env[keyName];
          break;
        }
      }
    }
    if (!apiKey && overrides.allowPiAuth !== false) {
      for (const provider of profile.authProviders || []) {
        apiKey = readPiAuthKey(provider, env.PI_CODING_AGENT_DIR);
        if (apiKey) break;
      }
    }
    if (!apiKey) continue;
    return {
      profile: name,
      baseUrl: overrides.baseUrl || env.FACTORY_JEV_BASE_URL || profile.baseUrl,
      model: env.FACTORY_JEV_MODEL || overrides.model || profile.model,
      apiKey,
      timeoutMs: Number(env.FACTORY_JEV_TIMEOUT_MS || overrides.timeoutMs || 20000),
    };
  }

  return {
    profile: requested,
    baseUrl: overrides.baseUrl || env.FACTORY_JEV_BASE_URL || null,
    model: env.FACTORY_JEV_MODEL || overrides.model || null,
    apiKey: overrides.apiKey || null,
    timeoutMs: Number(env.FACTORY_JEV_TIMEOUT_MS || 20000),
    missing: true,
  };
}

function normalizeQuestion(question) {
  const type = question.type === "bool" ? "noul" : question.type;
  const normalized = {
    type,
    instructions: question.instructions,
  };
  if (question.criteria) normalized.criteria = question.criteria;
  if (question.description) normalized.description = question.description;
  return normalized;
}

export function buildJevRequest({ model, state, questions }) {
  const normalized = {};
  for (const [id, question] of Object.entries(questions || {})) {
    normalized[id] = normalizeQuestion(question);
  }
  return { model, state, questions: normalized };
}

export async function askJev({
  state,
  questions,
  config,
  fetchImpl = globalThis.fetch,
  signal,
}) {
  if (!config || config.missing || !config.apiKey || !config.baseUrl || !config.model) {
    return {
      ok: false,
      skipped: true,
      reason:
        "Jev is not configured. Add a TypeSafe key in Pi (provider `typesafe`) or an OpenCode Go key (provider `opencode-go`).",
    };
  }

  const url = `${config.baseUrl.replace(/\/+$/, "")}/systemone`;
  const body = buildJevRequest({ model: config.model, state, questions });
  const timeout = AbortSignal.timeout(config.timeoutMs || 20000);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;

  try {
    const response = await fetchImpl(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${config.apiKey}`,
      },
      body: JSON.stringify(body),
      signal: combined,
    });

    const text = await response.text();
    let payload;
    try {
      payload = text ? JSON.parse(text) : {};
    } catch {
      return {
        ok: false,
        profile: config.profile,
        status: response.status,
        error: `Jev returned non-JSON: ${text.slice(0, 300)}`,
      };
    }

    if (!response.ok) {
      return {
        ok: false,
        profile: config.profile,
        status: response.status,
        error:
          payload?.error?.message ||
          payload?.error ||
          `Jev HTTP ${response.status}: ${text.slice(0, 300)}`,
      };
    }

    const answers = payload?.answers;
    if (!answers || typeof answers !== "object" || Array.isArray(answers)) {
      return {
        ok: false,
        profile: config.profile,
        status: response.status,
        error: "Jev response did not contain a valid answers object.",
      };
    }

    return {
      ok: true,
      profile: config.profile,
      model: config.model,
      answers,
      usage: payload?.usage ?? null,
    };
  } catch (error) {
    return {
      ok: false,
      profile: config.profile,
      error: error?.name === "AbortError" || error?.name === "TimeoutError" ? "Jev request timed out" : String(error?.message || error),
    };
  }
}

export function choiceQuestion(instructions, criteria) {
  return {
    type: "choice",
    instructions,
    criteria: Object.fromEntries(criteria.map((value) => [value, null])),
  };
}

export function noulQuestion(instructions) {
  return { type: "noul", instructions };
}

export function scoredQuestion(instructions, criteria) {
  return { type: "score", instructions, criteria: Object.fromEntries(criteria.map((value) => [value, null])) };
}
