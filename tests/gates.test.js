import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createState } from "../lib/state.js";
import {
  artifactFreshnessError,
  checkEditAllowed,
  isTestPath,
  isUiPath,
  validateArtifact,
  validateBrowserEvidence,
  validateRetroArtifact,
  validateReviewArtifact,
  validateTestCommand,
  analyzeTestOutput,
} from "../lib/gates.js";

function temp() {
  return mkdtempSync(join(tmpdir(), "factory-gates-"));
}

test("blocks all edits when no ticket exists", () => {
  const verdict = checkEditAllowed(null, "src/cart.js", process.cwd());
  assert.equal(verdict.allow, false);
  assert.match(verdict.reason, /No active factory ticket/);
});

test("blocks direct writes to the state and config files in every stage", () => {
  for (const stage of ["FIX", "VERIFY", "REVIEW", "RETRO"]) {
    for (const file of [".factory/state.json", ".factory/config.json"]) {
      const state = createState("cart bug");
      state.stage = stage;
      const verdict = checkEditAllowed(state, file, process.cwd());
      assert.equal(verdict.allow, false, `${stage} ${file}`);
      assert.match(verdict.reason, /managed by the harness/);
    }
  }
});

test("blocks every edit when state is tampered", () => {
  const state = createState("cart bug");
  state.stage = "FIX";
  state.tampered = true;
  const verdict = checkEditAllowed(state, "src/cart.js", process.cwd());
  assert.equal(verdict.allow, false);
  assert.match(verdict.reason, /integrity check/);
});

test("blocks edits when the ticket is BLOCKED", () => {
  const state = createState("cart bug");
  state.stage = "BLOCKED";
  const verdict = checkEditAllowed(state, "src/cart.js", process.cwd());
  assert.equal(verdict.allow, false);
  assert.match(verdict.reason, /BLOCKED/);
});

test("blocks source and test edits during TRIAGE and SPEC", () => {
  const state = createState("cart bug");
  assert.equal(checkEditAllowed(state, "src/cart.js", process.cwd()).allow, false);
  state.stage = "SPEC";
  assert.equal(checkEditAllowed(state, "test/cart.test.js", process.cwd()).allow, false);
});

test("allows test files but blocks source during RED_TEST", () => {
  const state = createState("cart bug");
  state.stage = "RED_TEST";
  assert.equal(checkEditAllowed(state, "test/cart.test.js", process.cwd()).allow, true);
  assert.equal(checkEditAllowed(state, "src/cart.js", process.cwd()).allow, false);
});

test("allows source edits during FIX", () => {
  const state = createState("cart bug");
  state.stage = "FIX";
  assert.equal(checkEditAllowed(state, "src/cart.js", process.cwd()).allow, true);
});

test("locks source but allows factory artifacts during VERIFY", () => {
  const state = createState("cart bug");
  state.stage = "VERIFY";
  assert.equal(checkEditAllowed(state, "src/cart.js", process.cwd()).allow, false);
  assert.equal(checkEditAllowed(state, ".factory/review.md", process.cwd()).allow, true);
});

test("recognizes common test paths", () => {
  assert.equal(isTestPath("test/cart.test.js"), true);
  assert.equal(isTestPath("src/__tests__/cart.js"), true);
  assert.equal(isTestPath("src/cart.js"), false);
});

test("validates browser evidence and artifacts", () => {
  const cwd = temp();
  try {
    mkdirSync(join(cwd, ".factory"), { recursive: true });
    writeFileSync(join(cwd, ".factory", "review.md"), "no blocking findings\n");
    assert.equal(validateArtifact(".factory/review.md", "Review", cwd).ok, true);
    assert.equal(validateArtifact(".factory/missing.md", "Review", cwd).ok, false);

    const png = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      Buffer.alloc(9000),
    ]);
    writeFileSync(join(cwd, "shot.png"), png);
    assert.equal(
      validateBrowserEvidence({ url: "http://127.0.0.1:4310", screenshot: "shot.png" }, cwd).ok,
      true,
    );
    writeFileSync(join(cwd, "fake.png"), "not really a png");
    assert.equal(
      validateBrowserEvidence({ url: "http://127.0.0.1:4310", screenshot: "fake.png" }, cwd).ok,
      false,
    );
    assert.equal(
      validateBrowserEvidence({ url: "not-a-url", screenshot: "shot.png" }, cwd).ok,
      false,
    );
    assert.equal(
      validateBrowserEvidence({ url: "http://127.0.0.1:4310", screenshot: "missing.png" }, cwd).ok,
      false,
    );
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("rejects non-test commands and masked failures", () => {
  assert.equal(validateTestCommand("npm test").ok, true);
  assert.equal(validateTestCommand("node --test").ok, true);
  assert.equal(validateTestCommand("true").ok, false);
  assert.equal(validateTestCommand("echo ok").ok, false);
  assert.equal(validateTestCommand("npm test || true").ok, false);
  assert.equal(validateTestCommand("npm test; exit 0").ok, false);
  assert.equal(validateTestCommand("jest --passWithNoTests").ok, false);
  assert.equal(validateTestCommand('node -e "process.exit(0)"').ok, false);
});

test("detects zero-test and command-error runs", () => {
  assert.equal(analyzeTestOutput("pytest", { exitCode: 5, stdout: "", stderr: "" }).zeroTests, true);
  assert.equal(analyzeTestOutput("npm test", { exitCode: 5, stdout: "", stderr: "" }).zeroTests, false);
  assert.equal(analyzeTestOutput("node --test", { exitCode: 0, stdout: "# tests 0", stderr: "" }).zeroTests, true);
  assert.equal(analyzeTestOutput("jest", { exitCode: 0, stdout: "No tests found", stderr: "" }).zeroTests, true);
  assert.equal(analyzeTestOutput("go test", { exitCode: 0, stdout: "[no test files]", stderr: "" }).zeroTests, true);
  assert.equal(analyzeTestOutput("cargo test", { exitCode: 0, stdout: "running 0 tests", stderr: "" }).zeroTests, true);
  assert.equal(analyzeTestOutput("npm test", { exitCode: 127, stdout: "", stderr: "command not found" }).commandError, true);
  assert.equal(analyzeTestOutput("npm test", { exitCode: 1, stdout: "1 failed", stderr: "" }).zeroTests, false);
});

test("recognizes zero runs and all-skipped reporter summaries", () => {
  const cases = [
    ["node --test", "ℹ tests 0\nℹ pass 0\nℹ fail 0\nℹ skipped 0"],
    ["node --test", "ℹ tests 3\nℹ pass 0\nℹ fail 0\nℹ skipped 2\nℹ todo 1"],
    ["node --test", "# tests 2\n# pass 0\n# fail 0\n# skipped 2"],
    ["tap", "TAP version 13\n1..2\nok 1 - first # SKIP missing prerequisite\nok 2 - second # SKIP"],
    ["jest", "Tests:       3 skipped, 3 total"],
    ["vitest run", "      Tests  3 skipped (3)"],
    ["mocha", "  0 passing (2ms)\n  1 pending"],
    ["rspec", "2 examples, 0 failures, 2 pending"],
    ["pytest", "================ 2 skipped, 1 deselected in 0.01s ================"],
    ["go test", "ok  example.com/project  0.003s [no tests to run]"],
    ["go test", "testing: warning: no tests to run\nPASS\nok example.com/project 0.003s"],
    ["cargo test", "running 2 tests\ntest result: ok. 0 passed; 0 failed; 2 ignored; 0 measured; 0 filtered out"],
    ["deno test", "ok | 0 passed | 0 failed | 2 ignored (9ms)"],
  ];
  for (const [command, stdout] of cases) {
    assert.equal(analyzeTestOutput(command, { exitCode: 0, stdout }).zeroTests, true, command);
  }
});

test("does not treat real failures or mixed suites as zero tests", () => {
  for (const [command, stdout] of [
    ["node --test", "ℹ tests 2\nℹ pass 0\nℹ fail 1\nℹ skipped 1"],
    ["mocha", "  0 passing (2ms)\n  1 failing"],
    ["pytest", "==== 1 failed, 2 skipped in 0.01s ===="],
    ["go test ./...", "? example.com/empty [no test files]\nok example.com/actual 0.005s"],
    ["go test -cover ./...", "? example.com/empty [no test files]\nok example.com/actual 0.005s coverage: 78.0% of statements"],
    ["tap", "TAP version 13\n1..2\nok 1 - first # SKIP\nnot ok 2 - real failure"],
    ["cargo test", "running 0 tests\ntest result: ok. 0 passed; 0 failed; 0 ignored\nrunning 1 test\ntest result: ok. 1 passed; 0 failed; 0 ignored"],
  ]) {
    assert.equal(analyzeTestOutput(command, { exitCode: 1, stdout }).zeroTests, false, command);
  }
});

test("rejects commands that mask failure, only evaluate, or only list", () => {
  for (const command of ["npm test || ls", "npm test; ls", "npm test | tee log", "node -p 0", "node --print 0", "py -c pass", "sh -c true", "cargo test -- --list", "go test -list .", "pytest --co", "pytest --collect", "deno eval 1", "cargo test --no-run", "node --no-warnings -e 1", "bun -e 1", "ruby -e 1", "perl -e 1", "powershell -Command true"]) {
    assert.equal(validateTestCommand(command).ok, false, command);
  }
  assert.equal(validateTestCommand("npm run prepare && npm test").ok, true);
  assert.equal(validateTestCommand("npm test 2>&1").ok, true);
});

test("detects frontend and web source paths as a UI change", () => {
  assert.equal(isUiPath("frontend/cart.js"), true);
  assert.equal(isUiPath("packages/web/cart.js"), true);
  assert.equal(isUiPath("packages/webhook/cart.js"), false);
});

test("requires a structured review and retro", () => {
  const cwd = temp();
  try {
    mkdirSync(join(cwd, ".factory"), { recursive: true });
    writeFileSync(
      join(cwd, ".factory", "review.md"),
      [
        "## Standards",
        "No documented standard violations. The change is one line and follows the existing style.",
        "",
        "## Spec",
        "Both acceptance criteria are implemented and covered by the two existing tests.",
        "",
        "## Follow-ups",
        "None",
        "",
        "Verdict: PASS",
      ].join("\n"),
    );
    assert.equal(validateReviewArtifact(".factory/review.md", cwd).ok, true);
    const reviewPath = join(cwd, ".factory", "review.md");
    const review = readFileSync(reviewPath, "utf8");
    writeFileSync(reviewPath, review.replace("\nNone\n", "\n"));
    assert.equal(validateReviewArtifact(".factory/review.md", cwd).ok, false);

    writeFileSync(join(cwd, ".factory", "review.md"), "## Standards\nfine\n\n## Spec\nfine\n\nVerdict: FAIL\n");
    assert.equal(validateReviewArtifact(".factory/review.md", cwd).ok, false);

    writeFileSync(
      join(cwd, ".factory", "retro.md"),
      [
        "# Retro",
        "",
        "Root cause: lineTotal ignored item.quantity, so carts with quantity above one undercounted.",
        "",
        "Prevention: keep the leaf and aggregate tests; both fail immediately if quantity is ignored again.",
      ].join("\n"),
    );
    assert.equal(validateRetroArtifact(".factory/retro.md", cwd).ok, true);
    const retroVerdict = validateRetroArtifact(".factory/retro.md", cwd);
    assert.match(retroVerdict.cause, /lineTotal ignored item\.quantity/);
    assert.match(retroVerdict.prevention, /keep the leaf and aggregate tests/i);

    writeFileSync(join(cwd, ".factory", "retro.md"), "fixed it\n");
    assert.equal(validateRetroArtifact(".factory/retro.md", cwd).ok, false);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("artifacts must be newer than the current stage entry", () => {
  const cwd = mkdtempSync(join(tmpdir(), "factory-artifact-fresh-"));
  try {
    const file = join(cwd, "review.md");
    writeFileSync(file, "review text");
    const future = new Date(Date.now() + 60_000).toISOString();
    const stale = { history: [{ stage: "REVIEW", at: future }] };
    assert.match(artifactFreshnessError(file, stale, "REVIEW", cwd), /predates/);

    const past = new Date(Date.now() - 60_000).toISOString();
    const fresh = { history: [{ stage: "REVIEW", at: past }] };
    assert.equal(artifactFreshnessError(file, fresh, "REVIEW", cwd), null);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
