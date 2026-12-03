import { readFileSync } from "node:fs";
import { join } from "node:path";
import { writeFileAtomicSync } from "./atomic-write.js";

export const CONSTRAINTS_PATH = "docs/factory/CONSTRAINTS.md";
export const CONSTRAINT_LIMIT = 30;
export const CONSTRAINTS_TEMPLATE = "# Constraints\n\nStanding rules confirmed with `/factory learn`. Maximum 30.\n";

export function normalizeConstraint(value) {
  const raw = String(value ?? "");
  if (/[\r\n\u2028\u2029]/u.test(raw)) throw new Error("A constraint must be a single line.");
  const text = raw.trim().replace(/\s+/g, " ");
  if (text.length > 160) throw new Error("A constraint must be 160 characters or fewer.");
  return text;
}

function readConstraints(cwd) {
  try {
    return readFileSync(join(cwd, CONSTRAINTS_PATH), "utf8");
  } catch (error) {
    if (error?.code === "ENOENT") return "";
    throw error;
  }
}

function parseRules(body) {
  const rules = new Map();
  for (const line of body.split(/\r?\n/)) {
    if (!line.startsWith("- ")) continue;
    try {
      const text = normalizeConstraint(line.slice(2));
      if (text && !rules.has(text.toLowerCase())) rules.set(text.toLowerCase(), text);
    } catch {
      // A manually edited invalid line is not an active rule.
    }
    if (rules.size >= CONSTRAINT_LIMIT) break;
  }
  return [...rules.values()];
}

export function activeConstraints(cwd) {
  return parseRules(readConstraints(cwd));
}

/** Call only after operator confirmation. */
export function addConstraint(cwd, value) {
  const text = normalizeConstraint(value);
  if (!text) throw new Error("No constraint was supplied.");
  const body = readConstraints(cwd) || CONSTRAINTS_TEMPLATE;
  const rules = parseRules(body);
  if (rules.some((rule) => rule.toLowerCase() === text.toLowerCase())) return "This constraint is already active.";
  if (rules.length >= CONSTRAINT_LIMIT) return `Constraints are full (${CONSTRAINT_LIMIT}/${CONSTRAINT_LIMIT}).`;
  writeFileAtomicSync(join(cwd, CONSTRAINTS_PATH), `${body.trimEnd()}\n\n- ${text}\n`);
  return "Constraint accepted.";
}
