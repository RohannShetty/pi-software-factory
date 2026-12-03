import { appendFileSync } from "node:fs";
import { join } from "node:path";

export const METRICS_PATH = ".factory/metrics.jsonl";

export function recordTerminalMetrics(cwd, state) {
  const evidence = state.evidence;
  const plan = Number(state.spec.planVersion || 1);
  const count = (list, field) => (list || []).filter((item) => Number(item[field] || 1) === plan).length;
  const recoveries = (evidence.recoveryAttempts || []).filter((item) => item.plan === plan);
  const row = {
    ticket: state.ticket.id,
    plan,
    stage: state.stage,
    risk: state.spec.risk,
    at: state.updatedAt,
    durationMs: Date.parse(state.updatedAt) - Date.parse(state.createdAt),
    fixAttempts: count(evidence.fixAttempts, "planVersion"),
    invalidRuns: count(evidence.invalidRuns, "plan"),
    verifyRejections: recoveries.filter((item) => item.stage === "VERIFY").length,
    reviewRejections: recoveries.filter((item) => item.stage === "REVIEW").length,
    reviewer: evidence.independentReview?.model || null,
  };
  appendFileSync(join(cwd, METRICS_PATH), `${JSON.stringify(row)}\n`, { encoding: "utf8", mode: 0o600 });
}
