import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createJiti } from 'jiti';
import { checkEditAllowed, isProtectedPath, normalizeToolPath, searchTouchesProtected, shellTouchesProtected } from '../lib/gates.js';
import { secretPath } from '../lib/state.js';
import { createState, readState, statePath, writeState } from '../lib/state.js';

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

test('a wide spec compares canonical test commands', async t => {
  const ctx = fixture(t);
  const reply = await tool.execute('', { action:'set_spec', acceptance:['run the suite'], risk:'wide',
    testCommand:'npm test', verifyCommand:'npm test ' }, null, null, ctx);
  assert.match(reply.content[0].text, /same targeted command/);
  assert.equal(readState(ctx.cwd).stage, 'TRIAGE');
});

test('start cannot replace corrupt terminal state', async t => {
  const ctx = fixture(t);
  const corrupted = { ...createState('unreadable ticket'), stage: 'DONE', sig: 'invalid-signature-fixture' };
  writeFileSync(statePath(ctx.cwd), JSON.stringify(corrupted));
  const reply = await tool.execute('', { action:'start', title:'new ticket' }, null, null, ctx);
  assert.match(reply.content[0].text, /integrity check/);
  assert.equal(readState(ctx.cwd).tampered, true);
});

test('mutating commands refuse corrupt state before asking for confirmation', async t => {
  const ctx = fixture(t);
  ctx.hasUI = true;
  ctx.isIdle = () => true;
  ctx.ui.confirm = async () => assert.fail('must reject before confirming');
  for (const [stage, sub] of [['TRIAGE', 'fix'], ['BLOCKED', 'replan'], ['SPEC', 'approve']]) {
    const fixtureState = createState('corrupt fixture');
    fixtureState.stage = stage;
    fixtureState.spec.risk = 'irreversible';
    if (stage === 'SPEC') Object.assign(fixtureState.spec, {
      acceptance: ['existing spec'], testCommand: 'node --test test/example.test.js', verifyCommand: 'npm test',
    });
    writeFileSync(statePath(ctx.cwd), JSON.stringify({ ...fixtureState, sig: 'invalid-fixture-signature' }));
    await command.handler(sub, ctx);
    const rejected = readState(ctx.cwd);
    assert.equal(rejected.tampered, true);
    assert.equal(rejected.stage, stage);
  }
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
  const relativeSecret = relative(ctx.cwd, SECRET_FILE).split('\\').join('/');
  for (const filePath of [SECRET_FILE, SECRET_FILE.replace(/\\/g, '/'), relativeSecret]) {
    assert.equal(checkEditAllowed({ stage: 'FIX' }, filePath, ctx.cwd).allow, false, `edit ${filePath}`);
  }
  for (const spelling of [SECRET_FILE, SECRET_FILE.replace(/\\/g, '/'), `"${SECRET_FILE.replace(/\\/g, '/')}"`, relativeSecret]) {
    for (const toolName of ['bash', 'powershell']) {
      const verdict = await hooks.tool_call({ toolName, input: { command: `Get-Content ${spelling}` } }, ctx);
      assert.equal(verdict?.block, true, `${toolName} ${spelling}`);
    }
  }
});

test('Pi-style path spellings cannot bypass protected paths', async t => {
  const ctx = fixture(t);
  const secret = join(homedir(), '.pi', 'agent', 'factory', 'secret');
  const spellings = [
    secret,
    '@' + join(ctx.cwd, '.factory', 'state.json'),
    '~/.pi/agent/factory/secret',
    pathToFileURL(secret).href,
    ...(process.platform === 'win32' ? [`/${secret.replace(/^([A-Za-z]):/, '$1').replace(/\\/g, '/')}`] : []),
  ];
  for (const spelling of spellings) {
    assert.equal(isProtectedPath(spelling, ctx.cwd), true, `protected ${spelling}`);
    assert.equal(checkEditAllowed({ stage: 'FIX' }, spelling, ctx.cwd).allow, false, `edit ${spelling}`);
    const read = await hooks.tool_call({ toolName: 'read', input: { file_path: spelling } }, ctx);
    assert.equal(read?.block, true, `read ${spelling}`);
    const grep = await hooks.tool_call({ toolName: 'grep', input: { path: spelling } }, ctx);
    assert.equal(grep?.block, true, `grep ${spelling}`);
  }
  assert.equal(normalizeToolPath('@.factory/state.json', ctx.cwd), join(ctx.cwd, '.factory', 'state.json'));

  for (const searchPath of [ctx.cwd, join(ctx.cwd, '.factory'), join(ctx.cwd, '.factory', 'tickets')]) {
    const grep = await hooks.tool_call({ toolName: 'grep', input: { path: searchPath } }, ctx);
    assert.equal(grep?.block, true, `grep ${searchPath}`);
  }
  const grepSource = await hooks.tool_call({ toolName: 'grep', input: { path: join(ctx.cwd, 'src') } }, ctx);
  assert.notEqual(grepSource?.block, true, 'source-directory grep stays available');
  const customParent = await hooks.tool_call({ toolName: 'grep', input: { path: dirname(SECRET_FILE) } }, ctx);
  assert.equal(customParent?.block, true, 'custom-secret parent directory is blocked');
  assert.equal(searchTouchesProtected(`${SECRET_FILE}.bak`, ctx.cwd), true, 'custom secret backup is blocked');
  assert.equal(searchTouchesProtected(`${SECRET_FILE}.tmp`, ctx.cwd), true, 'custom secret temp is blocked');
  if (process.platform === 'win32') {
    const driveRoot = /^([A-Za-z]):/.exec(ctx.cwd)?.[1] + ':' + String.fromCharCode(92);
    assert.equal(searchTouchesProtected(driveRoot, ctx.cwd), true, 'drive root cannot search protected ancestors');
  }
});

test('shell spellings with dot segments and globs are blocked', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'factory-shell-'));
  try {
    for (const command of [
      'cat .factory/./state.json',
      'cat .factory/state*.json',
      'cat ~/.pi/agent/factory/secret',
      'cat @.factory/state.json',
      'Get-Content ./audit-*/signing-key',
      'Get-Content ./audit-secrets/[s]igning-key',
      'Get-Content ./audit-secrets/signing-*.bak',
      'rg . ./audit-secrets',
      ' rg . ./audit-secrets',
      '	rg . ./audit-secrets',
      'echo ok\nrg . ./audit-secrets',
      'Get-ChildItem ./audit-secrets',
      'dir -rec ./audit-secrets | Get-Content',
      'dir -Depth 2 ./audit-secrets | Get-Content',
      'dir ./audit-secrets | Get-Content',
      'dir -Path:./audit-secrets -File | Get-Content',
      'dir -LiteralPath:./audit-secrets -File | Get-Content',
      'dir -File | Get-Content',
      'dir "./protected parent" | Get-Content',
      'dir -Recurse ./audit-secrets | Get-Content',
      'dir -r ./audit-secrets | Get-Content',
      'dir -s ./audit-secrets',
      'dir -de 2 ./audit-secrets',
      '& "dir" ./audit-secrets | Get-Content',
      'Microsoft.PowerShell.Management\\Get-ChildItem ./audit-secrets | Get-Content',
      'if ($true) { dir ./audit-secrets | Get-Content }',
      'ls -Recurse ./audit-secrets',
      'ls -R ./audit-secrets',
      'find .',
      `cat ${pathToFileURL(join(cwd, '.factory', 'config.json')).href}`,
    ]) {
      assert.equal(shellTouchesProtected(command, cwd), true, command);
    }
    assert.equal(shellTouchesProtected('cat README.md', cwd), false);
    assert.equal(shellTouchesProtected('ls -Force .', cwd), false);
    assert.equal(shellTouchesProtected('ls -d .', cwd, 'bash'), false);
    assert.equal(shellTouchesProtected('ls -Filter README.md', cwd, 'powershell'), false);
    assert.equal(shellTouchesProtected('ls -r ./protected-parent', cwd, 'bash'), false);
    assert.equal(shellTouchesProtected('echo find', cwd), false);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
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
  for (const commandLine of [
    'ls -s ./protected-parent',
    'dir -de 2 ./protected-parent',
    'dir ./protected-parent | Get-Content',
    'dir -Path:./protected-parent -File | Get-Content',
    'dir -LiteralPath:./protected-parent -File | Get-Content',
    'dir -File | Get-Content',
    'dir "./protected parent" | Get-Content',
  ]) {
    const verdict = await hooks.tool_call({ toolName: 'powershell', input: { command: commandLine } }, ctx);
    assert.equal(verdict?.block, true, commandLine);
  }
  const allowed = await hooks.tool_call({ toolName: 'bash', input: { command: 'cat README.md' } }, ctx);
  assert.notEqual(allowed?.block, true, 'ordinary files stay readable');
  const listAllowed = await hooks.tool_call({ toolName: 'bash', input: { command: 'ls -d .' } }, ctx);
  assert.notEqual(listAllowed?.block, true, 'ls -d remains usable');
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

test('a relative FACTORY_SECRET_FILE resolves to one absolute path', () => {
  const original = process.env.FACTORY_SECRET_FILE;
  process.env.FACTORY_SECRET_FILE = 'audit-secrets/signing-key';
  try {
    assert.equal(secretPath(), resolve('audit-secrets/signing-key'));
  } finally {
    if (original === undefined) delete process.env.FACTORY_SECRET_FILE;
    else process.env.FACTORY_SECRET_FILE = original;
  }
});
