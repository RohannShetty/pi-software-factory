import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { CONSTRAINTS_PATH, CONSTRAINTS_TEMPLATE } from "./constraints.js";

function readPackage(cwd) {
  const path = join(cwd, "package.json");
  if (!existsSync(path)) return {};
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return {};
  }
}

function readText(cwd, name) {
  const path = join(cwd, name);
  if (!existsSync(path)) return "";
  try {
    return readFileSync(path, "utf8");
  } catch {
    return "";
  }
}

function detectTestCommand(cwd, pkg) {
  if (pkg?.scripts?.test) return pkg.scripts.test;

  const pyproject = readText(cwd, "pyproject.toml");
  if (pyproject) {
    if (existsSync(join(cwd, "uv.lock")) || /\buv\b/.test(pyproject)) {
      return "uv run pytest tests/ -q";
    }
    if (/pytest/i.test(pyproject)) return "pytest";
    if (/unittest/i.test(pyproject)) return "python -m unittest";
    return "python -m pytest";
  }
  if (existsSync(join(cwd, "pytest.ini")) || existsSync(join(cwd, "tox.ini"))) {
    return "pytest";
  }
  if (existsSync(join(cwd, "go.mod"))) return "go test ./...";
  if (existsSync(join(cwd, "Cargo.toml"))) return "cargo test";
  if (existsSync(join(cwd, "deno.json")) || existsSync(join(cwd, "deno.jsonc"))) return "deno test";
  if (existsSync(join(cwd, "composer.json"))) return "composer test";
  const makefile = readText(cwd, "Makefile");
  if (/^test\s*:/m.test(makefile)) return "make test";
  return "";
}

function listDirs(cwd, names) {
  return names.filter((name) => existsSync(join(cwd, name)));
}

const GLOSSARY = `# Glossary

Shared language for this repository. One term per entry, written the way the
team says it, not the way a generic tutorial says it.

## Terms

<!-- Add the project's domain terms here. Example:
**Cart** — the set of line items a user intends to buy.
**Line total** — price × quantity for one item. Never the unit price alone.
-->

## Rules

- Prefer these terms in code, tests, tickets, and reviews.
- Add a term when it removes ambiguity, not to decorate.
- If a term changes meaning, update this file in the same change.
`;

const ADR = `# 0001 — Record architecture decisions

- Status: Accepted
- Date: ${new Date().toISOString().slice(0, 10)}

## Context

This repository needs a durable record of decisions that are expensive to
reverse: data ownership, public interfaces, module seams, auth, money, and
anything a future agent could misread from the code alone.

## Decision

We record architecture decisions as ADRs in \`docs/adr/\`. Each ADR states the
context, the decision, and the consequences. Superseded decisions are marked,
not deleted.

## Consequences

- Future work reads the ADRs before changing a seam.
- A review can cite an ADR instead of re-litigating the same trade-off.
- Agents get context that is not obvious from the current code.
`;

function projectDoc(cwd, pkg) {
  const testCommand = detectTestCommand(cwd, pkg) || "(not detected — set it in /factory settings or the ticket spec)";
  const sourceDirs = listDirs(cwd, ["src", "app", "lib", "packages", "services", "frontend", "backend", "cmd", "internal"]);
  const uiDirs = listDirs(cwd, ["frontend", "web", "public", "app", "pages", "src/components", "src/routes"]);
  return `# Project factory context

This file is read by the factory loop. Keep it short and current.

## Test command

\`${testCommand}\`

## Source roots

${sourceDirs.length ? sourceDirs.map((dir) => `- \`${dir}/\``).join("\n") : "- (none detected)"}

## UI surfaces

${uiDirs.length ? uiDirs.map((dir) => `- \`${dir}/\``).join("\n") : "- (none detected)"}

## Seams to test

<!-- List the public interfaces the tests should exercise. -->

## Domain language

See \`GLOSSARY.md\`.

## Decisions

See \`docs/adr/\`.
`;
}

export function docsStatus(cwd) {
  return {
    glossary: existsSync(join(cwd, "GLOSSARY.md")),
    adr: existsSync(join(cwd, "docs", "adr")),
    project: existsSync(join(cwd, "docs", "factory", "PROJECT.md")),
  };
}

export function initProject(cwd) {
  const pkg = readPackage(cwd);
  const created = [];
  const existing = [];

  const write = (relative, content) => {
    const path = join(cwd, relative);
    if (existsSync(path)) {
      existing.push(relative);
      return;
    }
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content, "utf8");
    created.push(relative);
  };

  write("GLOSSARY.md", GLOSSARY);
  write("docs/adr/0001-record-architecture-decisions.md", ADR);
  write("docs/factory/PROJECT.md", projectDoc(cwd, pkg));
  write(CONSTRAINTS_PATH, CONSTRAINTS_TEMPLATE);

  return {
    created,
    existing,
    context: {
      testCommand: detectTestCommand(cwd, pkg),
      sourceDirs: listDirs(cwd, ["src", "app", "lib", "packages", "services", "frontend", "backend", "cmd", "internal"]),
      uiDirs: listDirs(cwd, ["frontend", "web", "public", "app", "pages", "src/components", "src/routes"]),
    },
  };
}
