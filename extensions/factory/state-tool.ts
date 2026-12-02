import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { loadConfigFor } from "../../lib/config.js";
import { analyzeTestOutput, isUiPath, relativeToCwd, validateBrowserEvidence, validateRetroArtifact, validateReviewArtifact, validateTestCommand } from "../../lib/gates.js";
import { changedFiles, currentHead, diffExcerpt, diffStat, dirtyFiles, testTampering } from "../../lib/git.js";
import { jevGate } from "../../lib/jev-gates.js";
import { independentReview } from "../../lib/review.js";
import { advance, createState, now, readState, resetState, summary, writeState } from "../../lib/state.js";
import { runShell, saveLog, tail, text } from "../../lib/shell.js";
import { createFollowUpTickets } from "./actions.js";

const RISKS = new Set(["contained", "wide", "irreversible"]);

function hasHumanApproval(state: any) {
  return Array.isArray(state.evidence?.humanApprovals) && state.evidence.humanApprovals.length > 0;
}

function reviewPrompt(state: any, cwd: string, reviewText: string, config: any) {
  const diff = [diffStat(cwd, state.spec.baseSha), diffExcerpt(cwd, state.spec.baseSha, 12000)]
    .filter(Boolean)
    .join("\n\n");
  return [
    "You are the independent reviewer in a gated software-factory loop.",
    "Read the ticket, the diff, and the worker's review. Judge the code, not the worker's confidence.",
    "",
    `Ticket: ${state.ticket.id} — ${state.ticket.title}`,
    `Risk: ${state.spec.risk}`,
    "Acceptance criteria:",
    ...state.spec.acceptance.map((item: string) => `- ${item}`),
    "",
    "Changed files:",
    ...(state.evidence.changedFiles || []).map((item: string) => `- ${item}`),
    "",
    "Worker review:",
    reviewText.slice(0, 8000),
    "",
    "Diff:",
    diff.slice(0, 16000),
    "",
    "Return ONLY JSON, no markdown:",
    '{"verdict":"PASS"|"FAIL","blocking":["..."],"notes":"..."}',
    "FAIL if the diff does not satisfy the acceptance criteria, weakens tests, or has a correctness/security defect.",
  ].join("\n");
}

function appendConstraint(cwd: string, rule: string) {
  const path = `${cwd}/docs/factory/CONSTRAINTS.md`;
  const header = [
    "# Constraints",
    "",
    "Rules learned from factory retros. Maximum 30. Humans may edit or remove.",
    "",
  ].join("\n");
  let body = "";
  try {
    body = readFileSync(path, "utf8");
  } catch {
    body = header;
  }
  if (body.split(/\r?\n/).some((line) => line.trim() === `- ${rule}`)) return false;
  const rules = body
    .split(/\r?\n/)
    .filter((line) => line.trim().startsWith("- "))
    .map((line) => line.trim());
  if (rules.length >= 30) return false;
  const next = `${body.trimEnd()}\n- ${rule}\n`;
  mkdirSync(`${cwd}/docs/factory`, { recursive: true });
  writeFileSync(path, next, "utf8");
  return true;
}

export async function executeFactoryState(params: any, ctx: ExtensionContext) {
  const cwd = ctx.cwd;
  let state = readState(cwd);

  if (params.action === "status") return text(summary(state));

  if (params.action === "reset") {
    resetState(cwd);
    return text("Factory state reset.");
  }

  if (params.action === "start") {
    if (state && state.stage !== "DONE") {
      return text(`A ticket is already active at ${state.stage}. Reset it first.`);
    }
    if (!params.title) return text("start requires title.");
    state = writeState(cwd, createState(params.title, params.description || ""));
    return text(summary(state));
  }

  if (!state) return text("No active ticket. Run /factory fix <description> first.");
  if (state.tampered) {
    return text("Factory state failed its integrity check. Run /factory reset, then start again.");
  }

  if (params.action === "set_spec") {
    if (state.stage !== "TRIAGE" && state.stage !== "SPEC") {
      return text(`set_spec is only valid in TRIAGE or SPEC, current stage is ${state.stage}.`);
    }
    const acceptance = (params.acceptance || []).map((item: string) => item.trim()).filter(Boolean);
    if (acceptance.length === 0) return text("set_spec requires at least one acceptance criterion.");
    if (!params.testCommand) return text("set_spec requires testCommand, for example `npm test`.");
    const commandVerdict = validateTestCommand(params.testCommand);
    if (!commandVerdict.ok) return text(commandVerdict.reason);
    const chosenVerify = params.verifyCommand || params.testCommand;
    const verifyVerdict = validateTestCommand(chosenVerify);
    if (!verifyVerdict.ok) return text(`verifyCommand rejected: ${verifyVerdict.reason}`);

    const risk = String(params.risk || state.spec.risk || "contained");
    if (!RISKS.has(risk)) {
      return text("risk must be contained, wide, or irreversible.");
    }
    if (risk !== "contained" && !params.verifyCommand) {
      return text(`${risk} tickets require verifyCommand for the full suite, distinct from the targeted testCommand.`);
    }
    if (risk !== "contained" && params.verifyCommand && params.verifyCommand === params.testCommand) {
      return text(`${risk} tickets require verifyCommand to be the full suite, not the same targeted command.`);
    }

    state.spec.acceptance = acceptance;
    state.spec.testCommand = params.testCommand;
    state.spec.verifyCommand = chosenVerify;
    state.spec.risk = risk;
    if (params.timeoutMs !== undefined) {
      const timeout = Number(params.timeoutMs);
      if (!Number.isFinite(timeout) || timeout < 5000 || timeout > 1800000) {
        return text("timeoutMs must be between 5000 and 1800000 (5 seconds to 30 minutes).");
      }
      state.spec.timeoutMs = timeout;
    }
    state.spec.ui = Boolean(params.ui);
    if (!state.spec.baseSha) {
      state.spec.baseSha = currentHead(cwd);
      state.spec.baselineDirty = dirtyFiles(cwd);
    }
    if (state.stage === "TRIAGE") advance(state, "SPEC", "Acceptance criteria recorded");

    if (risk === "irreversible" && !hasHumanApproval(state)) {
      writeState(cwd, state);
      return text(
        [
          summary(state),
          "",
          "This is an irreversible ticket. It cannot proceed until a human runs `/factory approve` in an interactive session.",
          "Headless sessions fail closed; there is no agent-callable approval action.",
        ].join("\n"),
      );
    }

    advance(state, "RED_TEST", "Ready for a failing test");
    writeState(cwd, state);
    return text(`${summary(state)}\n\nNow write a test that fails for the right reason, then call run_test.`);
  }

  if (params.action === "run_test") {
    if (state.stage !== "RED_TEST" && state.stage !== "FIX") {
      return text(`run_test is only valid in RED_TEST or FIX, current stage is ${state.stage}.`);
    }
    const command = state.spec.testCommand;
    if (!command) return text("No testCommand recorded. Call set_spec first.");

    const config = loadConfigFor(cwd);
    const timeoutMs = state.spec.timeoutMs || config.limits?.testTimeoutMs || 300000;
    const result = await runShell(command, cwd, timeoutMs);
    const log = saveLog(cwd, state.stage.toLowerCase(), command, result);
    const analysis = analyzeTestOutput(command, result);
    const evidence = {
      command,
      exitCode: result.exitCode,
      status: result.exitCode === 0 ? "passed" : "failed",
      timedOut: result.timedOut,
      zeroTests: analysis.zeroTests,
      planVersion: Number(state.spec.planVersion || 1),
      log,
      at: now(),
    };

    if (analysis.commandError || analysis.timedOut) {
      const envFailures = Array.isArray(state.evidence.envFailures) ? state.evidence.envFailures : [];
      envFailures.push(evidence);
      state.evidence.envFailures = envFailures;
      state.evidence.lastEnvFailure = evidence;
      const planVersion = Number(state.spec.planVersion || 1);
      const currentEnvFailures = envFailures.filter((item: any) => item.planVersion === planVersion);
      const maxEnvFailures = Number(config.limits?.maxEnvFailures || 3);
      if (currentEnvFailures.length >= maxEnvFailures) {
        advance(state, "BLOCKED", `Max environment failures reached (${maxEnvFailures})`);
        writeState(cwd, state);
        return text(
          [
            `${summary(state)}`,
            "",
            `Blocked after ${currentEnvFailures.length} environment failures on plan v${planVersion}.`,
            "Fix the test command or environment, then run /factory replan.",
            `Log: ${log}`,
            tail(result.stdout + result.stderr),
          ].join("\n"),
        );
      }
      writeState(cwd, state);
      return text(
        [
          analysis.timedOut
            ? `Test command timed out after ${timeoutMs} ms. Environment failure ${currentEnvFailures.length}/${maxEnvFailures}; not a code-fix attempt.`
            : `Test command did not run (missing binary or shell error). Environment failure ${currentEnvFailures.length}/${maxEnvFailures}; not a code-fix attempt.`,
          `Log: ${log}`,
          tail(result.stdout + result.stderr),
        ].join("\n"),
      );
    }

    if (state.stage === "RED_TEST") {
      if (analysis.zeroTests) {
        return text(
          [
            "The test command ran zero tests. That is not a red test.",
            "Add a test that exercises the bug, then run_test again.",
            `Log: ${log}`,
            tail(result.stdout + result.stderr),
          ].join("\n"),
        );
      }
      if (result.exitCode === 0) {
        return text(
          [
            "The test passed, so it is not a red test.",
            "Make the test reproduce the bug and fail for the right reason.",
            `Log: ${log}`,
            tail(result.stdout + result.stderr),
          ].join("\n"),
        );
      }
      state.evidence.redTest = evidence;
      advance(state, "FIX", "Failing test recorded");
      writeState(cwd, state);
      return text(`${summary(state)}\n\nRed test recorded. Fix the source, then call run_test again.`);
    }

    state.evidence.greenTest = evidence;
    if (analysis.zeroTests) {
      writeState(cwd, state);
      return text(
        [
          "The green run executed 0 tests. Rejected.",
          "Make the test command run at least one test before claiming green.",
          `Log: ${log}`,
        ].join("\n"),
      );
    }
    if (result.exitCode !== 0) {
      const planVersion = Number(state.spec.planVersion || 1);
      const allAttempts = Array.isArray(state.evidence.fixAttempts) ? state.evidence.fixAttempts : [];
      const attempts = allAttempts.filter((item: any) => Number(item.planVersion || 1) === planVersion);
      const attempt = { ...evidence, planVersion, summary: tail(result.stdout + result.stderr, 800) };
      attempts.push(attempt);
      state.evidence.fixAttempts = [...allAttempts, attempt];
      const maxAttempts = Number(config.limits?.maxFixAttempts || 3);
      if (attempts.length >= maxAttempts) {
        advance(state, "BLOCKED", `Max fix attempts reached (${maxAttempts})`);
        writeState(cwd, state);
        return text(
          [
            `${summary(state)}`,
            "",
            `Blocked after ${attempts.length} failed fix attempts. Do not guess again.`,
            "Inspect the evidence, then ask the user to run /factory replan.",
            `Log: ${log}`,
            tail(result.stdout + result.stderr),
          ].join("\n"),
        );
      }
      writeState(cwd, state);
      return text(
        [
          `Test still failing (exit ${result.exitCode}), attempt ${attempts.length}/${maxAttempts}.`,
          `Log: ${log}`,
          tail(result.stdout + result.stderr),
        ].join("\n"),
      );
    }
    advance(state, "VERIFY", "Green test recorded");
    writeState(cwd, state);
    return text(`${summary(state)}\n\nGreen test recorded. Record verification evidence next.`);
  }

  if (params.action === "record_verify") {
    if (state.stage !== "VERIFY") return text(`record_verify requires VERIFY, current stage is ${state.stage}.`);
    if (!state.evidence.greenTest || state.evidence.greenTest.status !== "passed") {
      return text("No passing test evidence. Run run_test in FIX first.");
    }
    const config = loadConfigFor(cwd);
    const changed = changedFiles(cwd, state.spec.baseSha, state.spec.baselineDirty);
    const tampering = testTampering(cwd, state.spec.baseSha, changed);
    if (tampering.length > 0) {
      state.evidence.testTampering = tampering;
      writeState(cwd, state);
      return text(
        [
          "Rejected: the diff weakens or deletes tests.",
          ...tampering.map((finding: string) => `- ${finding}`),
          "",
          "Restore the test coverage before recording verification.",
        ].join("\n"),
      );
    }
    state.evidence.changedFiles = changed;
    const uiFiles = changed.filter((file: string) => isUiPath(file));
    if (!state.spec.ui && uiFiles.length > 0 && config.ego?.requireForUiChanges) {
      state.spec.ui = true;
      writeState(cwd, state);
      return text(
        [
          "UI files changed:",
          ...uiFiles.map((file: string) => `- ${file}`),
          "",
          "This is a UI change. Use the factory-verify skill and ego-browser, capture a screenshot, then call record_browser.",
        ].join("\n"),
      );
    }
    if (state.spec.ui && config.ego?.requireForUiChanges) {
      return text("This is a UI change. Use record_browser with a screenshot instead.");
    }

    let verifyResult = null;
    if (state.spec.verifyCommand) {
      const verifyTimeout = state.spec.timeoutMs || config.limits?.testTimeoutMs || 300000;
      const result = await runShell(state.spec.verifyCommand, cwd, verifyTimeout);
      const log = saveLog(cwd, "verify", state.spec.verifyCommand, result);
      const analysis = analyzeTestOutput(state.spec.verifyCommand, result);
      verifyResult = {
        command: state.spec.verifyCommand,
        exitCode: result.exitCode,
        status: result.exitCode === 0 ? "passed" : "failed",
        zeroTests: analysis.zeroTests,
        commandError: analysis.commandError,
        log,
        at: now(),
      };
      if (result.exitCode !== 0 || analysis.zeroTests || analysis.commandError) {
        state.evidence.commandVerify = verifyResult;
        writeState(cwd, state);
        return text(
          [
            analysis.zeroTests
              ? "Verification command ran zero tests."
              : analysis.commandError
                ? "Verification command did not run (missing binary or shell error)."
                : `Verification command failed (exit ${result.exitCode}).`,
            `Log: ${log}`,
            tail(result.stdout + result.stderr),
          ].join("\n"),
        );
      }
    }

    state.evidence.commandVerify = verifyResult || { status: "passed", at: now(), command: state.spec.testCommand };
    advance(state, "REVIEW", "Verification recorded");
    writeState(cwd, state);
    return text(`${summary(state)}\n\nVerification recorded. Get an independent review and save it to .factory/review.md.`);
  }

  if (params.action === "record_browser") {
    if (state.stage !== "VERIFY") return text(`record_browser requires VERIFY, current stage is ${state.stage}.`);
    if (!state.evidence.greenTest || state.evidence.greenTest.status !== "passed") {
      return text("No passing test evidence. Run run_test in FIX first.");
    }
    const verdict = validateBrowserEvidence({ url: params.url, screenshot: params.screenshot }, cwd);
    if (!verdict.ok) return text(verdict.reason);

    const config = loadConfigFor(cwd);
    const changed = changedFiles(cwd, state.spec.baseSha, state.spec.baselineDirty);
    const tampering = testTampering(cwd, state.spec.baseSha, changed);
    if (tampering.length > 0) {
      state.evidence.testTampering = tampering;
      writeState(cwd, state);
      return text(
        [
          "Rejected: the diff weakens or deletes tests.",
          ...tampering.map((finding: string) => `- ${finding}`),
          "",
          "Restore the test coverage before recording browser evidence.",
        ].join("\n"),
      );
    }
    state.evidence.changedFiles = changed;

    if (state.spec.verifyCommand) {
      const verifyTimeout = state.spec.timeoutMs || config.limits?.testTimeoutMs || 300000;
      const verify = await runShell(state.spec.verifyCommand, cwd, verifyTimeout);
      const verifyLog = saveLog(cwd, "verify-browser", state.spec.verifyCommand, verify);
      const verifyAnalysis = analyzeTestOutput(state.spec.verifyCommand, verify);
      state.evidence.commandVerify = {
        command: state.spec.verifyCommand,
        exitCode: verify.exitCode,
        status: verify.exitCode === 0 ? "passed" : "failed",
        zeroTests: verifyAnalysis.zeroTests,
        commandError: verifyAnalysis.commandError,
        log: verifyLog,
        at: now(),
      };
      if (verify.exitCode !== 0 || verifyAnalysis.zeroTests || verifyAnalysis.commandError) {
        writeState(cwd, state);
        return text(
          [
            verifyAnalysis.zeroTests
              ? "Verification command ran zero tests."
              : verifyAnalysis.commandError
                ? "Verification command did not run (missing binary or shell error)."
                : `Verification command failed (exit ${verify.exitCode}).`,
            `Log: ${verifyLog}`,
            tail(verify.stdout + verify.stderr),
          ].join("\n"),
        );
      }
    }

    const gate = await jevGate(state, cwd, "browser", {
      browser: { url: params.url, screenshot: relativeToCwd(verdict.path, cwd), notes: params.notes || "" },
    });
    state.evidence.browser = {
      url: params.url,
      screenshot: relativeToCwd(verdict.path, cwd),
      notes: params.notes || "",
      jev: gate.choice || (gate.skipped ? "skipped" : "unknown"),
      jevConfidence: gate.confidence ?? null,
      at: now(),
    };
    if (!gate.ok) {
      writeState(cwd, state);
      return text(gate.reason);
    }
    advance(state, "REVIEW", "Browser evidence recorded");
    writeState(cwd, state);
    return text(`${summary(state)}\n\nBrowser evidence recorded. Get an independent review.`);
  }

  if (params.action === "record_review") {
    if (state.stage !== "REVIEW") return text(`record_review requires REVIEW, current stage is ${state.stage}.`);
    if (state.spec.risk === "irreversible" && !hasHumanApproval(state)) {
      return text("Irreversible ticket has no recorded human approval. Run /factory approve first.");
    }
    const verdict = validateReviewArtifact(params.path || ".factory/review.md", cwd) as any;
    if (!verdict.ok) return text(`${verdict.reason}\nWrite a standards/spec review with \`Verdict: PASS\` to .factory/review.md first.`);

    const config = loadConfigFor(cwd);
    const reviewText = readFileSync(verdict.path, "utf8").slice(0, 8000);
    if (state.spec.risk !== "contained") {
      const independent = await independentReview({
        cwd,
        model: config.roles?.reviewer,
        prompt: reviewPrompt(state, cwd, reviewText, config),
        timeoutMs: Number(config.limits?.independentReviewTimeoutMs || 180000),
      });
      state.evidence.independentReview = {
        ok: independent.ok,
        skipped: Boolean(independent.skipped),
        reason: independent.reason || null,
        decision: independent.decision || null,
        at: now(),
      };
      if (!independent.ok) {
        writeState(cwd, state);
        return text(`Independent review failed: ${independent.reason}`);
      }
    }

    const gate = await jevGate(state, cwd, "review", {
      review: {
        text: reviewText,
        diff: [diffStat(cwd, state.spec.baseSha), diffExcerpt(cwd, state.spec.baseSha, 4000)]
          .filter(Boolean)
          .join("\n\n"),
      },
    });
    state.evidence.review = {
      path: relativeToCwd(verdict.path, cwd),
      verdict: verdict.verdict || "PASS",
      jev: gate.choice || (gate.skipped ? "skipped" : "unknown"),
      jevConfidence: gate.confidence ?? null,
      followUps: [],
      at: now(),
    };
    if (!gate.ok) {
      writeState(cwd, state);
      return text(gate.reason);
    }
    (state.evidence.review as any).followUps = createFollowUpTickets(cwd, (verdict as any).followUps || []);
    advance(state, "RETRO", "Review recorded");
    writeState(cwd, state);
    return text(`${summary(state)}\n\nReview recorded. Write .factory/retro.md, then call record_retro.`);
  }

  if (params.action === "record_retro") {
    if (state.stage !== "RETRO") return text(`record_retro requires RETRO, current stage is ${state.stage}.`);
    const verdict = validateRetroArtifact(params.path || ".factory/retro.md", cwd) as any;
    if (!verdict.ok) return text(`${verdict.reason}\nWrite the retro to .factory/retro.md first.`);
    const constraint = String(params.constraint || "").trim();
    if (constraint.length > 160) return text("constraint must be 160 characters or fewer.");
    state.evidence.retro = {
      path: relativeToCwd(verdict.path, cwd),
      cause: params.cause || verdict.cause || "",
      prevention: params.prevention || verdict.prevention || "",
      at: now(),
    };
    if (constraint) {
      state.evidence.retro.constraint = constraint;
      state.evidence.retro.constraintSaved = appendConstraint(cwd, constraint);
    }
    advance(state, "DONE", "Retro recorded");
    writeState(cwd, state);
    return text(`${summary(state)}\n\nTicket complete.`);
  }

  return text(`Unknown action: ${params.action}`);
}
