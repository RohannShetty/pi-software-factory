import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createState, writeState, readState } from '../lib/state.js';

const host = join(process.env.USERPROFILE || process.env.HOME, '.pi/agent/install/releases/1.7.0/node_modules');
const { createJiti } = await import(pathToFileURL(join(host, 'jiti/lib/jiti.mjs')).href);
const { executeFactoryState } = await createJiti(import.meta.url).import('../extensions/factory/state-tool.ts');

for (const [stage, action] of [['VERIFY', 'record_verify'], ['REVIEW', 'record_review']]) {
  test(`${action} rejection returns to FIX three times then blocks`, async t => {
    const cwd = mkdtempSync(join(tmpdir(), 'factory-reject-'));
    t.after(() => rmSync(cwd, { recursive: true, force: true }));
    writeFileSync(join(cwd, 'failed.test.js'), 'throw Error("failed verification")');
    let state = createState('exercise rejection');
    state.spec.verifyCommand = 'node --test failed.test.js';
    for (let n = 1; n <= 4; n++) {
      state.stage = stage;
      state.evidence.greenTest = { status: 'passed' };
      writeState(cwd, state);
      await executeFactoryState({ action }, { cwd });
      state = readState(cwd);
      assert.equal(state.stage, n < 4 ? 'FIX' : 'BLOCKED');
      assert.equal(state.evidence.greenTest, null);
      assert.equal(state.evidence.recoveryAttempts.length, n);
      assert.ok(state.evidence.recoveryAttempts.at(-1).reason);
    }
  });
}
