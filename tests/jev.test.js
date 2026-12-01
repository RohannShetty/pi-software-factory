import test from "node:test";
import assert from "node:assert/strict";
import {
  askJev,
  buildJevRequest,
  choiceQuestion,
  resolveJevConfig,
} from "../lib/jev.js";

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

test("auto-detects OpenCode Zen when TypeSafe is absent", () => {
  const config = resolveJevConfig({ OPENCODE_ZEN_API_KEY: "zen-key" }, { allowPiAuth: false });
  assert.equal(config.profile, "opencode-zen");
  assert.match(config.baseUrl, /opencode\.ai/);
  assert.equal(config.model, "jev-1.13-free");
});

test("environment profile overrides an auto config value", () => {
  const config = resolveJevConfig(
    { OPENROUTER_API_KEY: "or-key", FACTORY_JEV_PROFILE: "openrouter" },
    { profile: "auto" },
  );
  assert.equal(config.profile, "openrouter");
  assert.equal(config.model, "typesafe/jev-1.13");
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
