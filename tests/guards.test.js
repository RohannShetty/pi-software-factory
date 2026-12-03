import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { createJiti } from 'jiti';
import { checkEditAllowed } from '../lib/gates.js';
import { createState, readState, writeState } from '../lib/state.js';

// A custom signing-secret location must be protected, not only the default one.
const SECRET_DIR = mkdtempSync(join(tmpdir(), 'factory-secret-'));
const SECRET_FILE = join(SECRET_DIR, 'override-secret');
process.env.FACTORY_SECRET_FILE = SECRET_FILE;
after(() => {
  delete process.env.FACTORY_SECRET_FILE;
  rmSync(SECRET_DIR, { recursive: true, force: true });
});

const jiti = createJiti(import.meta.url);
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

test('an irreversible plan needs a complete spec before asking for approval', async t => {
  const ctx = fixture(t);
  const state = readState(ctx.cwd);
  state.stage = 'SPEC';
  state.spec.risk = 'irreversible';
  state.spec.planVersion = 2;
  writeState(ctx.cwd, state);
  ctx.hasUI = true;
  ctx.isIdle = () => true;
  ctx.ui.confirm = async () => assert.fail('approval requested for an empty replan');
  await command.handler('approve', ctx);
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

test('the resolved FACTORY_SECRET_FILE is denied in edit and both shell hooks', async t => {
  const ctx = fixture(t);
  for (const filePath of [SECRET_FILE, SECRET_FILE.replace(/\\/g, '/')]) {
    assert.equal(checkEditAllowed({ stage: 'FIX' }, filePath, ctx.cwd).allow, false, `edit ${filePath}`);
  }
  for (const spelling of [SECRET_FILE, SECRET_FILE.replace(/\\/g, '/'), `"${SECRET_FILE.replace(/\\/g, '/')}"`]) {
    for (const toolName of ['bash', 'powershell']) {
      const verdict = await hooks.tool_call({ toolName, input: { command: `Get-Content ${spelling}` } }, ctx);
      assert.equal(verdict?.block, true, `${toolName} ${spelling}`);
    }
  }
});

test('relative and quoted harness paths are still blocked in shell hooks', async t => {
  const ctx = fixture(t);
  for (const commandLine of [
    'cat .factory/state.json',
    'cat ./.factory/state.json',
    'cat .factory//state.json',
    'cat .factory\\config.json',
    "cat './.factory/config.json'",
    'cat .factory/state.json.bak-1700000000000',
  ]) {
    const verdict = await hooks.tool_call({ toolName: 'bash', input: { command: commandLine } }, ctx);
    assert.equal(verdict?.block, true, commandLine);
  }
  const allowed = await hooks.tool_call({ toolName: 'bash', input: { command: 'cat .factory/review.md' } }, ctx);
  assert.notEqual(allowed?.block, true, 'ordinary artifacts stay readable');
});

test('direct read of harness state, config, and secret is blocked', async t => {
  const ctx = fixture(t);
  for (const file of [
    join(ctx.cwd, '.factory', 'state.json'),
    join(ctx.cwd, '.factory', 'config.json'),
    SECRET_FILE,
  ]) {
    const verdict = await hooks.tool_call({ toolName: 'read', input: { path: file } }, ctx);
    assert.equal(verdict?.block, true, file);
  }
  const ordinary = await hooks.tool_call({ toolName: 'read', input: { path: join(ctx.cwd, 'src', 'app.js') } }, ctx);
  assert.notEqual(ordinary?.block, true, 'ordinary reads keep working');
});
