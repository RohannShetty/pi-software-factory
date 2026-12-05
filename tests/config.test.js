import test, { after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  DEFAULT_CONFIG,
  loadConfigFor,
  resetProjectConfig,
  roleEntries,
  roleModel,
  saveProjectConfig,
} from "../lib/config.js";

const originalAgentDir = process.env.PI_CODING_AGENT_DIR;
const isolatedAgentDir = mkdtempSync(join(tmpdir(), "factory-config-agent-"));
process.env.PI_CODING_AGENT_DIR = isolatedAgentDir;
after(() => {
  if (originalAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
  else process.env.PI_CODING_AGENT_DIR = originalAgentDir;
  rmSync(isolatedAgentDir, { recursive: true, force: true });
});

function temp() {
  return mkdtempSync(join(tmpdir(), "factory-config-"));
}

test("project config overrides package defaults", () => {
  const cwd = temp();
  try {
    assert.equal(roleModel(loadConfigFor(cwd), "worker"), DEFAULT_CONFIG.roles.worker);
    saveProjectConfig(cwd, { roles: { worker: "test/provider-model" }, jev: { profile: "typesafe" } });
    const config = loadConfigFor(cwd);
    assert.equal(roleModel(config, "worker"), "test/provider-model");
    assert.equal(config.jev.profile, "typesafe");
    const saved = JSON.parse(readFileSync(join(cwd, ".factory", "config.json"), "utf8"));
    assert.equal(saved.roles.worker, "test/provider-model");
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("project config merges partial role edits", () => {
  const cwd = temp();
  try {
    saveProjectConfig(cwd, { roles: { worker: "a/one" } });
    saveProjectConfig(cwd, { roles: { reviewer: "b/two" } });
    const config = loadConfigFor(cwd);
    assert.equal(roleModel(config, "worker"), "a/one");
    assert.equal(roleModel(config, "reviewer"), "b/two");
    assert.equal(roleEntries(config).length, 6);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("reset removes only the project config", () => {
  const cwd = temp();
  try {
    saveProjectConfig(cwd, { jev: { enabled: false } });
    resetProjectConfig(cwd);
    assert.equal(loadConfigFor(cwd).jev.enabled, DEFAULT_CONFIG.jev.enabled);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
