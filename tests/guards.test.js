import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { checkEditAllowed } from '../lib/gates.js';
import { createState, readState, writeState } from '../lib/state.js';

const host = join(homedir(), '.pi/agent/install/releases/1.7.0/node_modules');
const { createJiti } = await import(pathToFileURL(join(host, 'jiti/lib/jiti.mjs')).href);
const jiti = createJiti(import.meta.url, { alias: {
  '@earendil-works/pi-coding-agent': join(host, '@earendil-works/pi-coding-agent/dist/index.js'),
  typebox: join(host, 'typebox/build/index.mjs'),
} });
const { default: register } = await jiti.import('../extensions/factory/index.ts');
const hooks = {}; let tool; let command;
register({ registerTool(t) { tool = t; }, registerCommand(_, c) { command = c; }, on(name, fn) { hooks[name] = fn; } });
function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'factory-guard-'));
  t.after(() => rmSync(cwd, {recursive:true, force:true}));
  writeState(cwd, createState('guard fixture'));
  return {cwd, hasUI:false, ui:{ notify(){}, setStatus(){}, setWidget(){} }};
}
test('reset is not an agent action; headless reset preserves the ticket', async t => {
  const ctx = fixture(t);
  assert.ok(!tool.parameters.properties.action.enum.includes('reset'));
  const reply = await tool.execute('', { action:'reset' }, null, null, ctx);
  assert.match(reply.content[0].text, /unknown/i);
  await command.handler('reset', ctx);
  assert.equal(readState(ctx.cwd).stage, 'TRIAGE');
});
test('SPEC cannot downgrade irreversible risk', async t => {
  const ctx = fixture(t);
  const spec = {action:'set_spec', acceptance:['pass'], testCommand:'node --test one.test.js', verifyCommand:'npm test'};
  for (const risk of ['irreversible','contained']) await tool.execute('', {...spec,risk}, null,null,ctx);
  assert.equal(readState(ctx.cwd).spec.risk, 'irreversible');
  assert.equal(readState(ctx.cwd).stage, 'SPEC');
});
test('protected global paths are denied in FIX and in each shell hook', async () => {
  for (const file of ['config.json','secret']) {
    const path = join(homedir(), '.pi','agent','factory',file);
    assert.equal(checkEditAllowed({stage:'FIX'}, path).allow, false);
    for (const toolName of ['powershell','bash']) {
      assert.equal((await hooks.tool_call({ toolName, input:{command:path} }, {}))?.block, true);
    }
  }
});
