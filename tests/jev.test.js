import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  askJev,
  buildJevRequest,
  choiceQuestion,
  resolveJevConfig,
} from "../lib/jev.js";

test("resolves Jev auth only from the selected Pi agent directory", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "jev-auth-isolated-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const env = { PI_CODING_AGENT_DIR: dir };
  assert.ok(resolveJevConfig(env, { profile: "typesafe" }).missing, "empty agent dir must not fall back to home");
  const fake = "synthetic-only";
  writeFileSync(join(dir, "auth.json"), JSON.stringify({ typesafe: { key: fake } }));
  assert.ok(resolveJevConfig(env, { profile: "typesafe" }).apiKey === fake, "must use the isolated fixture");
});

test("normalizes bool questions to noul", () => {
  const body = buildJevRequest({
    model: "jev-latest",
    state: "hello",
    questions: {
      ok: { type: "bool", instructions: "Is it ok?" },
      pick: choiceQuestion("Pick one", ["a", "b"]),
    },
  });
  assert.equal(body.questions.ok.type, "noul");
  assert.deepEqual(body.questions.pick.criteria, { a: null, b: null });
});

test("auto-detects TypeSafe from environment", () => {
  const config = resolveJevConfig({ TYPESAFE_API_KEY: "test-key" }, {});
  assert.equal(config.profile, "typesafe");
  assert.equal(config.model, "jev-latest");
  assert.equal(config.apiKey, "test-key");
});

test("auto-detects OpenCode Go when TypeSafe is absent", () => {
  const config = resolveJevConfig({ OPENCODE_API_KEY: "go-key" }, { allowPiAuth: false });
  assert.equal(config.profile, "opencode-go");
  assert.match(config.baseUrl, /opencode\.ai/);
  assert.equal(config.model, "jev-1.13-free");
});

test("accepts opencode-zen as a legacy alias", () => {
  const config = resolveJevConfig(
    { OPENCODE_ZEN_API_KEY: "zen-key", FACTORY_JEV_PROFILE: "opencode-zen" },
    { allowPiAuth: false },
  );
  assert.equal(config.profile, "opencode-go");
});

test("environment profile overrides an auto config value", () => {
  const config = resolveJevConfig(
    { OPENCODE_API_KEY: "go-key", FACTORY_JEV_PROFILE: "opencode-go" },
    { profile: "auto" },
  );
  assert.equal(config.profile, "opencode-go");
  assert.equal(config.model, "jev-1.13-free");
});

test("has the corrected Vercel System One base URL", () => {
  const config = resolveJevConfig(
    { AI_GATEWAY_API_KEY: "vg-key", FACTORY_JEV_PROFILE: "vercel" },
    { allowPiAuth: false },
  );
  assert.equal(config.profile, "vercel");
  assert.equal(config.baseUrl, "https://ai-gateway.vercel.sh/typesafe/v1");
});

test("returns missing config when no key is present", () => {
  const config = resolveJevConfig({}, { allowPiAuth: false });
  assert.equal(config.missing, true);
});

test("posts the System One shape and parses answers", async () => {
  let captured;
  const fetchImpl = async (url, init) => {
    captured = { url, init, body: JSON.parse(init.body) };
    return new Response(
      JSON.stringify({
        answers: {
          evidence: {
            type: "choice",
            choice: "sufficient",
            probabilities: { sufficient: 0.9, insufficient: 0.1 },
            confidence: 0.8,
          },
        },
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  };

  const result = await askJev({
    state: { ticket: "T-1" },
    questions: { evidence: choiceQuestion("Enough?", ["sufficient", "insufficient"]) },
    config: {
      profile: "typesafe",
      baseUrl: "https://api.typesafe.ai/v1",
      model: "jev-latest",
      apiKey: "secret",
      timeoutMs: 5000,
    },
    fetchImpl,
  });

  assert.equal(captured.url, "https://api.typesafe.ai/v1/systemone");
  assert.equal(captured.init.headers.authorization, "Bearer secret");
  assert.equal(captured.body.model, "jev-latest");
  assert.equal(captured.body.questions.evidence.type, "choice");
  assert.equal(result.ok, true);
  assert.equal(result.answers.evidence.choice, "sufficient");
});

test("reports HTTP errors without throwing", async () => {
  const fetchImpl = async () =>
    new Response(JSON.stringify({ error: { message: "bad key" } }), { status: 401 });
  const result = await askJev({
    state: {},
    questions: { q: choiceQuestion("x", ["a", "b"]) },
    config: {
      profile: "typesafe",
      baseUrl: "https://api.typesafe.ai/v1",
      model: "jev-latest",
      apiKey: "bad",
      timeoutMs: 5000,
    },
    fetchImpl,
  });
  assert.equal(result.ok, false);
  assert.equal(result.status, 401);
  assert.match(result.error, /bad key/);
});
