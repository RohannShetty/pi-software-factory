import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createJiti } from 'jiti';
import { currentHead } from '../lib/git-helpers.js';
import { createState, writeState, readState } from '../lib/state.js';

process.env.FACTORY_SECRET_FILE = join(mkdtempSync(join(tmpdir(), 'factory-test-secret-')), 'secret');

const jiti = createJiti(import.meta.url);
const { executeFactoryState } = await jiti.import('../extensions/factory/state-tool.ts');
const { handleFactoryCommand } = await jiti.import('../extensions/factory/actions.ts');

function project(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'factory-reject-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  return cwd;
}

function contextFor(cwd) {
  return { cwd, hasUI: false, isIdle: () => true, ui: { notify() {}, setStatus() {}, setWidget() {} } };
}

function failingProject(t) {
  const cwd = project(t);
  writeFileSync(join(cwd, 'failed.test.js'), 'throw Error("failed verification")');
  return cwd;
}

function failReview(cwd, followUps = '## Follow-ups\nNone', verdict = 'FAIL') {
  mkdirSync(join(cwd, '.factory'), { recursive: true });
  writeFileSync(
    join(cwd, '.factory', 'review.md'),
    [
      '## Standards',
      'The change hardcodes the timeout instead of reading the config value, which breaks the documented config contract.',
      '',
      '## Spec',
      'Acceptance criterion two is unmet: the retry path never records why the retry failed, so failures stay invisible.',
      '',
      followUps,
      '',
      `Verdict: ${verdict}`,
    ].join('\n'),
  );
}

function verifiedFixture(t) {
  const cwd = project(t);
  const git = (...args) => execFileSync('git', args, { cwd, stdio: 'ignore' });
  git('init', '-q');
  git('config', 'user.name', 'Factory Fixture');
  git('config', 'user.email', 'factory-fixture@example.invalid');
  writeFileSync(join(cwd, 'source.js'), 'exports.value = 1;');
  git('add', 'source.js');
  git('commit', '-qm', 'initial fixture');
  const state = createState('check evidence drift');
  state.stage = 'VERIFY';
  state.spec.baseSha = currentHead(cwd);
  state.evidence.greenTest = { status: 'passed' };
  writeState(cwd, state);
  writeFileSync(join(cwd, 'source.js'), 'exports.value = 2;');
  return cwd;
}

test('a changed source file after verification cannot reach review or DONE', async t => {
  const previous = process.env.FACTORY_JEV_DISABLED;
  process.env.FACTORY_JEV_DISABLED = '1';
  t.after(() => {
    if (previous === undefined) delete process.env.FACTORY_JEV_DISABLED;
    else process.env.FACTORY_JEV_DISABLED = previous;
  });
  for (const action of ['record_review', 'record_retro']) {
    const cwd = verifiedFixture(t);
    await executeFactoryState({ action: 'record_verify' }, contextFor(cwd));
    failReview(cwd, '## Follow-ups\nNone', 'PASS');
    if (action === 'record_retro') {
      await executeFactoryState({ action: 'record_review' }, contextFor(cwd));
      assert.equal(readState(cwd).stage, 'RETRO');
      writeFileSync(join(cwd, '.factory', 'retro.md'), '# Retro\n\nRoot cause: The test fixture changed after evidence was captured. A later edit invalidates the result.\n\nPrevention: Compare source fingerprints at every gate before closing a ticket.');
    }
    writeFileSync(join(cwd, 'source.js'), 'exports.value = 3;');
    const answer = await executeFactoryState({ action }, contextFor(cwd));
    assert.equal(readState(cwd).stage, 'FIX', action);
    assert.match(answer.content[0].text, /changed since verification/i);
  }
});

test('an explicitly declared UI change cannot bypass browser evidence', async t => {
  const cwd = project(t);
  const state = createState('explicit UI');
  state.stage = 'VERIFY';
  state.spec.ui = true;
  state.evidence.greenTest = { status: 'passed' };
  writeState(cwd, state);
  writeFileSync(join(cwd, '.factory', 'config.json'), JSON.stringify({ ego: { requireForUiChanges: false } }));
  const result = await executeFactoryState({ action: 'record_verify' }, contextFor(cwd));
  assert.equal(readState(cwd).stage, 'VERIFY');
  assert.match(result.content[0].text, /record_browser/);
});

test('a failing verification recovers to FIX then blocks without a synthetic FIX', async t => {
  const cwd = failingProject(t);
  let state = createState('exercise rejection');
  state.spec.verifyCommand = 'node --test failed.test.js';
  for (let n = 1; n <= 4; n++) {
    state.stage = 'VERIFY';
    state.evidence.greenTest = { status: 'passed' };
    writeState(cwd, state);
    await executeFactoryState({ action: 'record_verify' }, contextFor(cwd));
    state = readState(cwd);
    assert.equal(state.stage, n < 4 ? 'FIX' : 'BLOCKED');
    assert.equal(state.evidence.greenTest, null);
    assert.equal(state.evidence.recoveryAttempts.length, n);
    assert.ok(state.evidence.recoveryAttempts.at(-1).reason);
  }
  assert.equal(state.history.filter((entry) => entry.stage === 'FIX').length, 3);
});

test('false-red and zero-test runs share a per-plan invalid-run budget without unlocking evidence', async t => {
  const cwd = project(t);
  mkdirSync(join(cwd, '.factory'));
  writeFileSync(join(cwd, '.factory', 'config.json'), JSON.stringify({ limits: { maxInvalidRuns: 2 } }));
  writeFileSync(join(cwd, 'pass.test.js'), 'require("node:test")("runs", () => {});');
  const state = createState('invalid runs');
  state.stage = 'RED_TEST';
  state.spec.testCommand = 'node --test pass.test.js';
  writeState(cwd, state);

  await executeFactoryState({ action: 'run_test' }, contextFor(cwd));
  const next = readState(cwd);
  assert.equal(next.stage, 'RED_TEST');
  assert.equal(next.evidence.redTest, null);
  assert.equal(next.evidence.invalidRuns.length, 1);

  next.stage = 'FIX';
  next.spec.testCommand = 'node --test "nonexistent-*.test.js"';
  writeState(cwd, next);
  await executeFactoryState({ action: 'run_test' }, contextFor(cwd));
  const blocked = readState(cwd);
  assert.equal(blocked.stage, 'BLOCKED');
  assert.equal(blocked.evidence.greenTest, null);
  assert.equal(blocked.evidence.invalidRuns.length, 2);

  await handleFactoryCommand('/factory replan', contextFor(cwd));
  const replanned = readState(cwd);
  replanned.stage = 'FIX';
  replanned.spec.testCommand = next.spec.testCommand;
  writeState(cwd, replanned);
  await executeFactoryState({ action: 'run_test' }, contextFor(cwd));
  assert.equal(readState(cwd).stage, 'FIX');
  assert.equal(readState(cwd).evidence.invalidRuns.length, 3);
  assert.equal(readState(cwd).evidence.invalidRuns.at(-1).plan, 2);
});

test('verification rejects missing Git evidence for a recorded baseline', async t => {
  const cwd = project(t);
  writeFileSync(join(cwd, 'pass.test.js'), 'require("node:test")("runs", () => {});');
  const state = createState('missing Git evidence');
  state.stage = 'VERIFY';
  state.spec.baseSha = 'missing-baseline';
  state.spec.verifyCommand = 'node --test pass.test.js';
  state.evidence.greenTest = { status: 'passed' };
  writeState(cwd, state);
  const result = await executeFactoryState({ action: 'record_verify' }, contextFor(cwd));
  assert.equal(readState(cwd).stage, 'FIX');
  assert.match(result.content[0].text, /Git evidence/);
});

test('invalid recovery configuration cannot disable the budget', async t => {
  const cwd = failingProject(t);
  mkdirSync(join(cwd, '.factory'));
  writeFileSync(join(cwd, '.factory', 'config.json'), JSON.stringify({ limits: { maxRecoveries: 'invalid' } }));
  let state = createState('invalid recovery configuration');
  state.spec.verifyCommand = 'node --test failed.test.js';
  for (let n = 0; n < 4; n++) {
    state.stage = 'VERIFY';
    state.evidence.greenTest = { status: 'passed' };
    writeState(cwd, state);
    await executeFactoryState({ action: 'record_verify' }, contextFor(cwd));
    state = readState(cwd);
  }
  assert.equal(state.stage, 'BLOCKED');
});

test('maxRecoveries comes from project config', async t => {
  const cwd = failingProject(t);
  mkdirSync(join(cwd, '.factory'), { recursive: true });
  writeFileSync(join(cwd, '.factory', 'config.json'), JSON.stringify({ limits: { maxRecoveries: 1 } }));
  let state = createState('budget');
  state.spec.verifyCommand = 'node --test failed.test.js';
  for (let n = 1; n <= 2; n++) {
    state.stage = 'VERIFY';
    state.evidence.greenTest = { status: 'passed' };
    writeState(cwd, state);
    await executeFactoryState({ action: 'record_verify' }, contextFor(cwd));
    state = readState(cwd);
    assert.equal(state.stage, n === 1 ? 'FIX' : 'BLOCKED');
  }
  assert.equal(state.evidence.recoveryAttempts.length, 2);
});

test('a malformed review artifact stays in REVIEW and keeps green evidence', async t => {
  const cwd = project(t);
  const state = createState('artifact review');
  state.stage = 'REVIEW';
  state.evidence.greenTest = { status: 'passed' };
  writeState(cwd, state);
  const reply = await executeFactoryState({ action: 'record_review', path: '.factory/review.md' }, contextFor(cwd));
  const after = readState(cwd);
  assert.equal(after.stage, 'REVIEW');
  assert.equal(after.evidence.greenTest.status, 'passed');
  assert.equal(after.evidence.recoveryAttempts, undefined);
  assert.equal(after.evidence.artifactErrors.length, 1);
  assert.match(reply.content[0].text, /Review/);
});

test('an explicit FAIL review reopens FIX and clears green evidence', async t => {
  const cwd = project(t);
  const state = createState('fail review');
  state.stage = 'REVIEW';
  state.evidence.greenTest = { status: 'passed' };
  writeState(cwd, state);
  failReview(cwd);
  const reply = await executeFactoryState({ action: 'record_review', path: '.factory/review.md' }, contextFor(cwd));
  const after = readState(cwd);
  assert.equal(after.stage, 'FIX');
  assert.equal(after.evidence.greenTest, null);
  assert.equal(after.evidence.recoveryAttempts.length, 1);
  assert.match(after.evidence.recoveryAttempts[0].reason, /FAIL/);
  assert.equal(after.evidence.artifactErrors, undefined);
  assert.equal(after.evidence.review, null);
  assert.match(reply.content[0].text, /FAIL/);
});

test('a repeated FAIL review exhausts the recovery budget into BLOCKED', async t => {
  const cwd = project(t);
  let state = createState('fail review budget');
  for (let n = 1; n <= 4; n++) {
    state.stage = 'REVIEW';
    state.evidence.greenTest = { status: 'passed' };
    writeState(cwd, state);
    failReview(cwd);
    await executeFactoryState({ action: 'record_review', path: '.factory/review.md' }, contextFor(cwd));
    state = readState(cwd);
    assert.equal(state.stage, n < 4 ? 'FIX' : 'BLOCKED');
    assert.equal(state.evidence.greenTest, null);
    assert.equal(state.evidence.recoveryAttempts.length, n);
  }
});


test('a stale FAIL review is rejected before it consumes a recovery attempt', async t => {
  const cwd = project(t);
  const state = createState('stale fail review');
  state.stage = 'REVIEW';
  state.history = [{ stage: 'REVIEW', at: '2000-01-01T00:00:00.000Z' }];
  state.evidence.greenTest = { status: 'passed' };
  writeState(cwd, state);
  failReview(cwd);
  utimesSync(join(cwd, '.factory', 'review.md'), new Date(0), new Date(0));
  const reply = await executeFactoryState({ action: 'record_review', path: '.factory/review.md' }, contextFor(cwd));
  const after = readState(cwd);
  assert.equal(after.stage, 'REVIEW');
  assert.equal(after.evidence.greenTest.status, 'passed');
  assert.equal(after.evidence.recoveryAttempts, undefined);
  assert.equal(after.evidence.artifactErrors.length, 1);
  assert.match(reply.content[0].text, /predates/);
});

test('a malformed FAIL review stays retryable in REVIEW and keeps green evidence', async t => {
  const cwd = project(t);
  const state = createState('malformed fail review');
  state.stage = 'REVIEW';
  state.evidence.greenTest = { status: 'passed' };
  writeState(cwd, state);
  failReview(cwd, '## Notes\nNo follow-ups section here.');
  let reply = await executeFactoryState({ action: 'record_review', path: '.factory/review.md' }, contextFor(cwd));
  let after = readState(cwd);
  assert.equal(after.stage, 'REVIEW');
  assert.equal(after.evidence.greenTest.status, 'passed');
  assert.equal(after.evidence.recoveryAttempts, undefined);
  assert.equal(after.evidence.artifactErrors.length, 1);
  assert.match(after.evidence.artifactErrors[0].reason, /Follow-ups/);
  assert.match(reply.content[0].text, /Follow-ups/);

  writeFileSync(join(cwd, '.factory', 'review.md'), '## Standards\nfine\n\n## Spec\nfine\n\nVerdict: FAIL\n');
  reply = await executeFactoryState({ action: 'record_review', path: '.factory/review.md' }, contextFor(cwd));
  after = readState(cwd);
  assert.equal(after.stage, 'REVIEW');
  assert.equal(after.evidence.greenTest.status, 'passed');
  assert.equal(after.evidence.recoveryAttempts, undefined);
  assert.equal(after.evidence.artifactErrors.length, 2);
  assert.match(after.evidence.artifactErrors[1].reason, /too short/);
  assert.match(reply.content[0].text, /too short/);
});

test('missing browser evidence stays in VERIFY and keeps green evidence', async t => {
  const cwd = project(t);
  const state = createState('artifact browser');
  state.stage = 'VERIFY';
  state.evidence.greenTest = { status: 'passed' };
  writeState(cwd, state);
  const reply = await executeFactoryState(
    { action: 'record_browser', url: 'http://localhost:3000', screenshot: 'missing.png' },
    contextFor(cwd),
  );
  const after = readState(cwd);
  assert.equal(after.stage, 'VERIFY');
  assert.equal(after.evidence.greenTest.status, 'passed');
  assert.equal(after.evidence.artifactErrors.length, 1);
  assert.match(reply.content[0].text, /Screenshot not found/);
});

test('replan preserves risk, clears approvals, and keeps attempt history', async t => {
  const cwd = project(t);
  const state = createState('replan risk');
  state.stage = 'BLOCKED';
  state.spec.risk = 'irreversible';
  state.spec.acceptance = ['migrate the table'];
  state.spec.planVersion = 1;
  state.evidence.humanApprovals = [{ at: 'then', by: 'human', note: 'v1', planVersion: 1, specDigest: 'old' }];
  state.evidence.recoveryAttempts = [{ plan: 1, stage: 'VERIFY', at: 'then', reason: 'verification failed' }];
  state.history.push({ stage: 'BLOCKED', at: 'then', note: 'blocked' });
  writeState(cwd, state);
  await handleFactoryCommand('/factory replan', contextFor(cwd));
  const next = readState(cwd);
  assert.equal(next.stage, 'SPEC');
  assert.equal(next.spec.risk, 'irreversible');
  assert.equal(next.spec.planVersion, 2);
  assert.equal(next.evidence.humanApprovals.length, 0);
  assert.equal(next.evidence.recoveryAttempts.length, 1);
});

test('an approval from an older plan does not unlock verification', async t => {
  const cwd = project(t);
  const state = createState('stale approval');
  state.stage = 'VERIFY';
  state.spec.risk = 'irreversible';
  state.spec.planVersion = 2;
  state.spec.testCommand = 'node --test failed.test.js';
  state.evidence.greenTest = { status: 'passed' };
  state.evidence.humanApprovals = [{ at: 'then', by: 'human', note: 'v1', planVersion: 1, specDigest: 'old' }];
  writeState(cwd, state);
  const reply = await executeFactoryState({ action: 'record_verify' }, contextFor(cwd));
  assert.equal(readState(cwd).stage, 'VERIFY');
  assert.match(reply.content[0].text, /approval/i);
});
