import { loadConfigFor } from "./config.js";
import { askJev, choiceQuestion, noulQuestion, resolveJevConfig } from "./jev.js";
import { now } from "./state.js";

function probability(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1 ? value : null;
}

function bounded(value, max) {
  return String(value ?? "").slice(0, max);
}

/** Judge compact, explicit evidence; missing required judges fail closed. */
export async function jevGate(state, cwd, kind, context = {}) {
  const config = loadConfigFor(cwd).jev;
  const required = state.spec.risk !== "contained";
  const browser = kind === "browser";
  const record = (profile, verdict) => {
    (state.evidence.jev ??= []).push({ at: now(), kind, profile, ...verdict });
    return verdict;
  };
  const unavailable = (profile, reason) => record(profile, { ok: !required, skipped: !required, reason, error: reason });
  if (!config?.enabled || process.env.FACTORY_JEV_DISABLED === "1") {
    return unavailable("disabled", "Jev disabled.");
  }

  const jevConfig = resolveJevConfig(process.env, config);
  const artifact = context.browser || state.evidence.browser;
  const green = state.evidence.greenTest;
  const result = await askJev({
    state: {
      ticket: { title: bounded(state.ticket.title, 400), description: bounded(state.ticket.description, 1500) },
      acceptance: state.spec.acceptance.slice(0, 30).map((item) => bounded(item, 500)),
      stage: state.stage,
      test: green ? { status: green.status, command: bounded(green.command, 800), exitCode: green.exitCode } : null,
      browser: artifact ? { url: bounded(artifact.url, 1000), screenshot: bounded(artifact.screenshot, 500), notes: bounded(artifact.notes, 3000) } : null,
      review: context.review ? { text: bounded(context.review.text, 8000), diff: bounded(context.review.diff, 4000) } : null,
    },
    questions: browser
      ? { evidence: noulQuestion("Does the recorded browser evidence prove every acceptance criterion passed?") }
      : { blocking: choiceQuestion("Does this review report a blocking defect that should stop the ticket?", ["none", "minor", "blocking"]) },
    config: jevConfig,
  });

  const profile = result.profile || jevConfig.profile;
  if (!result.ok) {
    return unavailable(profile, `Jev unavailable${result.status ? ` (HTTP ${result.status})` : ""}.`);
  }
  const answer = result.answers?.[browser ? "evidence" : "blocking"];
  const p = answer?.type === "noul" && browser ? probability(answer.noul) : null;
  const confidence = answer?.type === "choice" && !browser ? probability(answer.confidence) : null;
  const choice = browser ? (p === null ? null : p > 0.5 ? "sufficient" : "insufficient") : answer?.choice;
  const values = { choice, confidence, probability: p };
  const reject = (reason) => record(profile, { ok: false, skipped: false, reason, ...values });
  if (browser ? p === null : answer?.type !== "choice" || !["none", "minor", "blocking"].includes(choice)) {
    return reject("Jev returned an invalid answer; fail closed.");
  }
  if (browser && choice === "insufficient" && (required || config.gateOnInsufficientEvidence)) {
    return reject("Jev judged the browser evidence insufficient.");
  }
  if (!browser && choice === "blocking") return reject("Jev judged the review contains a blocking finding.");
  const score = browser ? p : confidence;
  const floor = probability(config.minConfidence) ?? 0.5;
  if (score === null && config.requireConfidence) return reject("Jev did not return the required confidence.");
  if (config.gateOnLowConfidence && score !== null && score < floor) {
    return reject(`Jev ${browser ? "evidence probability" : "confidence"} ${score.toFixed(2)} is below ${floor.toFixed(2)}.`);
  }
  return record(profile, { ok: true, skipped: false, ...values });
}
