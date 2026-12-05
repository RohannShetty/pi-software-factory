import { fileURLToPath } from "node:url";
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { configPaths, loadConfigFor, resetProjectConfig, roleEntries, saveProjectConfig } from "../../lib/config.js";
import { egoAvailable } from "../../lib/ego.js";
import { docsStatus, initProject } from "../../lib/init.js";
import { activeConstraints, CONSTRAINT_LIMIT } from "../../lib/constraints.js";
import { resolveJevConfig } from "../../lib/jev.js";
import { packageInfo, vendoredInfo } from "../../lib/package.js";
import { safeReadState } from "../../lib/state.js";
import { runProgram } from "../../lib/shell.js";
import { setFactoryWidget } from "./widget.js";

/** Keep the status line and widget in step with the persisted state. */
export function syncUi(ctx: ExtensionContext, state: any) {
  ctx.ui?.setStatus?.("factory", state ? `factory: ${state.stage}` : undefined);
  setFactoryWidget(ctx, state);
}

export function availableModelIds(ctx: ExtensionContext) {
  const models = ctx.modelRegistry?.getAvailable?.() || [];
  return models
    .map((model) => `${model.provider}/${model.id}`)
    .filter(Boolean)
    .sort();
}

export function doctorLines(ctx: ExtensionContext) {
  const config = loadConfigFor(ctx.cwd);
  const ego = egoAvailable({
    ...process.env,
    EGO_BROWSER_PATH: config.ego?.command || process.env.EGO_BROWSER_PATH,
  });
  const jev = resolveJevConfig(process.env, config.jev);
  const models = availableModelIds(ctx);
  const roles = roleEntries(config);
  const missing = roles.filter((entry) => !models.includes(entry.model));
  const loaded = safeReadState(ctx.cwd);
  const pkg = packageInfo();
  const vendor = vendoredInfo();
  const docs = docsStatus(ctx.cwd);

  const stateText = loaded.error
    ? `error — ${loaded.error}`
    : loaded.state
      ? `${loaded.state.stage}${loaded.state.tampered ? " (TAMPERED)" : ""}`
      : "none";

  return [
    `package: ${pkg.name || "pi-software-factory"} @ ${pkg.version || "unknown"}`,
    `state: ${stateText}`,
    `ego: ${ego.available ? `${ego.version} (${ego.source})` : `MISSING — ${ego.reason}`}`,
    `jev: ${jev.missing ? `MISSING (profile ${jev.profile})` : `${jev.profile} / ${jev.model}`}`,
    `models: ${models.length} available; ${missing.length} role(s) unavailable`,
    `docs: glossary ${docs.glossary ? "present" : "missing"}, ADR ${docs.adr ? "present" : "missing"}, project context ${docs.project ? "present" : "missing"}`,
    `constraints: ${activeConstraints(ctx.cwd).length}/${CONSTRAINT_LIMIT}`,
    `vendor: ${vendor ? `${vendor.commit.slice(0, 12)} (${vendor.commitDate?.slice(0, 10) || "unknown"})` : "MISSING"}`,
    ...(missing.length
      ? ["", "Role models not found in this session:", ...missing.map((entry) => `- ${entry.role}: ${entry.model}`)]
      : []),
    "",
    "Run /factory setup to fix the gaps.",
  ];
}

async function pickModel(ctx: ExtensionContext, role: string, current: string | null) {
  const ids = availableModelIds(ctx);
  if (ids.length === 0) {
    ctx.ui.notify("No models are available in this session. Run /login or /model first.", "warning");
    return null;
  }
  const choice = await ctx.ui.select(`Model for ${role} (current: ${current || "none"})`, ids);
  return choice || null;
}

export async function pickRoleLoop(ctx: ExtensionContext) {
  while (ctx.hasUI) {
    const config = loadConfigFor(ctx.cwd);
    const models = availableModelIds(ctx);
    const entries = roleEntries(config);
    const items = [
      ...entries.map((entry) => `${entry.role} — ${entry.model}${models.includes(entry.model) ? "" : " (unavailable)"}`),
      "Done",
    ];
    const selected = await ctx.ui.select("Factory role models", items);
    if (!selected || selected === "Done") return;
    const role = selected.split(" — ")[0];
    const current = entries.find((entry) => entry.role === role)?.model || null;
    const model = await pickModel(ctx, role, current);
    if (!model) continue;
    saveProjectConfig(ctx.cwd, { roles: { [role]: model } });
    ctx.ui.notify(`${role} → ${model} saved to .factory/config.json`, "info");
  }
}

async function setJevProfileMenu(ctx: ExtensionContext) {
  const config = loadConfigFor(ctx.cwd);
  const choice = await ctx.ui.select(`Jev profile (current: ${config.jev.profile})`, [
    "auto",
    "typesafe",
    "opencode-go",
  ]);
  if (!choice) return;
  saveProjectConfig(ctx.cwd, { jev: { profile: choice } });
  ctx.ui.notify(`Jev profile → ${choice}`, "info");
}

export async function settingsMenu(ctx: ExtensionContext) {
  while (ctx.hasUI) {
    const config = loadConfigFor(ctx.cwd);
    const choice = await ctx.ui.select("Factory settings", [
      `Jev profile: ${config.jev.profile}`,
      `Jev model: ${config.jev.model || "(provider default)"}`,
      `Jev gate: ${config.jev.enabled ? "on" : "off"}`,
      `Jev low-confidence gate: ${config.jev.gateOnLowConfidence ? "on" : "off"}`,
      `Jev confidence floor: ${Number(config.jev.minConfidence ?? 0.5).toFixed(2)}`,
      `Ego required for UI: ${config.ego.requireForUiChanges ? "yes" : "no"}`,
      `Ego command: ${config.ego.command || "(auto-detect)"}`,
      `Test timeout: ${config.limits.testTimeoutMs} ms`,
      "Role models",
      "Show effective config",
      "Reset project config",
      "Close",
    ]);

    if (!choice || choice === "Close") return;

    if (choice.startsWith("Jev profile")) {
      await setJevProfileMenu(ctx);
      continue;
    }

    if (choice.startsWith("Jev model")) {
      const value = await ctx.ui.input("Jev model", "Leave blank for the provider default");
      saveProjectConfig(ctx.cwd, { jev: { model: value?.trim() || null } });
      ctx.ui.notify(value?.trim() ? `Jev model → ${value.trim()}` : "Jev model → provider default", "info");
      continue;
    }

    if (choice.startsWith("Jev gate")) {
      saveProjectConfig(ctx.cwd, { jev: { enabled: !config.jev.enabled } });
      ctx.ui.notify(`Jev gate ${config.jev.enabled ? "off" : "on"}`, "info");
      continue;
    }

    if (choice.startsWith("Jev low-confidence")) {
      saveProjectConfig(ctx.cwd, { jev: { gateOnLowConfidence: !config.jev.gateOnLowConfidence } });
      ctx.ui.notify(`Jev low-confidence gate ${config.jev.gateOnLowConfidence ? "off" : "on"}`, "info");
      continue;
    }

    if (choice.startsWith("Jev confidence floor")) {
      const value = await ctx.ui.input("Minimum Jev confidence (0 to 1)", String(config.jev.minConfidence ?? 0.5));
      const parsed = Number(value);
      if (!Number.isFinite(parsed) || parsed < 0 || parsed > 1) {
        ctx.ui.notify("Confidence must be between 0 and 1.", "error");
        continue;
      }
      saveProjectConfig(ctx.cwd, { jev: { minConfidence: parsed } });
      ctx.ui.notify(`Jev confidence floor → ${parsed.toFixed(2)}`, "info");
      continue;
    }

    if (choice.startsWith("Ego required")) {
      saveProjectConfig(ctx.cwd, { ego: { requireForUiChanges: !config.ego.requireForUiChanges } });
      ctx.ui.notify(`Ego requirement ${config.ego.requireForUiChanges ? "off" : "on"}`, "info");
      continue;
    }

    if (choice.startsWith("Ego command")) {
      const value = await ctx.ui.input("ego-browser command or absolute path", config.ego.command || "");
      saveProjectConfig(ctx.cwd, { ego: { command: value?.trim() || null } });
      ctx.ui.notify(value?.trim() ? `Ego command → ${value.trim()}` : "Ego command → auto-detect", "info");
      continue;
    }

    if (choice.startsWith("Test timeout")) {
      const value = await ctx.ui.input("Test timeout in ms", String(config.limits.testTimeoutMs));
      const parsed = Number(value);
      if (!Number.isFinite(parsed) || parsed < 1000) {
        ctx.ui.notify("Timeout must be at least 1000 ms.", "error");
        continue;
      }
      saveProjectConfig(ctx.cwd, { limits: { testTimeoutMs: parsed } });
      ctx.ui.notify(`Test timeout → ${parsed} ms`, "info");
      continue;
    }

    if (choice === "Role models") {
      await pickRoleLoop(ctx);
      continue;
    }

    if (choice === "Show effective config") {
      ctx.ui.notify(JSON.stringify(config, null, 2), "info");
      ctx.ui.notify(`Config: ${configPaths(ctx.cwd).project}`, "info");
      continue;
    }

    if (choice === "Reset project config") {
      const ok = await ctx.ui.confirm("Reset project config", "Delete .factory/config.json and fall back to package defaults?");
      if (!ok) continue;
      resetProjectConfig(ctx.cwd);
      ctx.ui.notify("Project config removed.", "info");
    }
  }
}

export async function setupWizard(ctx: ExtensionContext) {
  const lines = doctorLines(ctx);
  if (!ctx.hasUI) {
    ctx.ui.notify(lines.join("\n"), "info");
    return;
  }
  ctx.ui.notify(lines[0] || "Factory setup", "info");
  const choice = await ctx.ui.select("Factory setup", [
    "Show checks",
    "Initialize project docs",
    "Pick role models",
    "Set Jev profile",
    "Open settings",
    "Close",
  ]);
  if (!choice || choice === "Close") return;
  if (choice === "Show checks") {
    ctx.ui.notify(lines.join("\n"), "info");
    return;
  }
  if (choice === "Initialize project docs") {
    const result = initProject(ctx.cwd);
    ctx.ui.notify(
      result.created.length ? `Created ${result.created.length} project doc(s).` : "Project docs already exist.",
      "info",
    );
    return;
  }
  if (choice === "Pick role models") return pickRoleLoop(ctx);
  if (choice === "Set Jev profile") return setJevProfileMenu(ctx);
  if (choice === "Open settings") return settingsMenu(ctx);
}

export async function updateVendoredSkills(ctx: ExtensionContext, tail: string) {
  const apply = tail.includes("--apply");
  if (apply) {
    if (!ctx.hasUI) {
      ctx.ui.notify("Refusing to overwrite vendored skills without an interactive confirmation.", "error");
      return;
    }
    const ok = await ctx.ui.confirm(
      "Update vendored skills",
      "Fetch Matt Pocock's upstream repo and overwrite the vendored skill directories?",
    );
    if (!ok) return;
  }
  const script = fileURLToPath(new URL("../../scripts/update-vendor.mjs", import.meta.url));
  const result = await runProgram(process.execPath, apply ? [script, "--apply"] : [script], ctx.cwd, 180000);
  const output = `${result.stdout}${result.stderr}`.trim();
  ctx.ui.notify(
    [
      result.exitCode === 0 ? "Vendored skills are current." : result.exitCode === 2 ? "Update available." : "Update check failed.",
      ...output.split("\n").slice(-4),
    ].join("\n"),
    result.exitCode === 0 ? "info" : "warning",
  );
}
