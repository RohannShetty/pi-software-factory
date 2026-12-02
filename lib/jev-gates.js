import { loadConfigFor } from "./config.js";
import { askJev, choiceQuestion, resolveJevConfig } from "./jev.js";
import { now } from "./state.js";

function answerConfidence(answer) {
  const value = Number(answer?.confidence ?? answer?.probability ?? NaN);
  return Number.isFinite(value) ? value : null;
}

/**
 * One atomic Jev question per gate. Returns a structured decision, never prose.
 * It fails closed when Jev returns an invalid answer or is unavailable on a
 * non-contained ticket.
 */
export async function jevGate(state, cwd, kind, context = {}) {
  const config = loadConfigFor(cwd);
  if (!config.jev?.enabled || process.env.FACTORY_JEV_DISABLED === "1") {
    return { ok: true, skipped: true, reason: "Jev disabled" };
  }
  const jevConfig = resolveJevConfig(process.env, config.jev);
  const questions =
    kind === "browser"
      ? {
          evidence: choiceQuestion(
            "Is the recorded browser evidence sufficient to prove every acceptance criterion passed?",
            ["sufficient", "insufficient"],
          ),
        }
      : {
          blocking: choiceQuestion(
            "Does this review report a blocking defect that should stop the ticket?",
            ["none", "minor", "blocking"],
          ),
        };

  const result = await askJev({
    state: {
      ticket: state.ticket,
      acceptance: state.spec.acceptance,
      stage: state.stage,
      test: state.evidence.greenTest
        ? {
            status: state.evidence.greenTest.status,
            command: state.evidence.greenTest.command,
            exitCode: state.evidence.greenTest.exitCode,
          }
        : null,
      review: context.review || null,
      browser: context.browser || state.evidence.browser || null,
    },
    questions,
    config: jevConfig,
  });

  if (!Array.isArray(state.evidence.jev)) state.evidence.jev = [];
  state.evidence.jev.push({
    at: now(),
    kind,
    profile: result.profile || jevConfig.profile,
    ok: result.ok,
    skipped: Boolean(result.skipped),
    answers: result.answers || null,
    error: result.error || result.reason || null,
  });

  if (!result.ok) {
    if (state.spec?.risk && state.spec.risk !== "contained") {
      return {
        ok: false,
        reason: `Jev is unavailable for a ${state.spec.risk} ticket; fail closed. ${result.error || result.reason || ""}`.trim(),
      };
    }
    return { ok: true, skipped: true, reason: result.error || result.reason };
  }

  const id = kind === "browser" ? "evidence" : "blocking";
  const answer = result.answers?.[id];
  const choice = answer?.type === "choice" ? answer.choice : null;
  const confidence = answerConfidence(answer);
  const minConfidence = Number(config.jev?.minConfidence ?? 0.5);

  if (kind === "browser") {
    if (choice !== "sufficient" && choice !== "insufficient") {
      return { ok: false, reason: "Jev returned no valid browser choice; fail closed." };
    }
    if (choice === "insufficient" && config.jev.gateOnInsufficientEvidence) {
      return { ok: false, reason: "Jev judged the browser evidence insufficient.", choice, confidence };
    }
  } else {
    if (choice !== "none" && choice !== "minor" && choice !== "blocking") {
      return { ok: false, reason: "Jev returned no valid review choice; fail closed." };
    }
    if (choice === "blocking") {
      return { ok: false, reason: "Jev judged the review contains a blocking finding.", choice, confidence };
    }
  }

  if (
    config.jev.gateOnLowConfidence &&
    confidence !== null &&
    confidence < minConfidence
  ) {
    return {
      ok: false,
      reason: `Jev confidence ${confidence.toFixed(2)} is below the ${minConfidence.toFixed(2)} floor; fail closed.`,
      choice,
      confidence,
    };
  }

  return { ok: true, choice, confidence };
}
