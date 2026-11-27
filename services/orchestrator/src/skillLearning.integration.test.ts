import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, unlink, rmdir } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import type { TeamBlueprint, SimulationResult } from '../../../packages/contracts/src/index.js';
import { createApp } from './server.js';
import { ProposalStore } from './proposalStore.js';

async function withApi(run: (send: (path: string, body?: object) => Promise<Response>) => Promise<void>, store?: ProposalStore) {
  const server = createServer(createApp([], fetch, store));
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('NO_ADDRESS');
    await run((path, body) => fetch(`http://127.0.0.1:${address.port}/api${path}`, body === undefined ? {} : {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    }));
  } finally {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
}

test('simulation feedback proposes a tested fix, applies it on opt-in and preserves rollback after restart', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'ai-team-os-learning-'));
  const file = join(directory, 'proposals.json');
  let id = '';
  try {
    await withApi(async send => {
      const response = await send('/proposals', { request: 'Edit video' });
      id = (await response.json() as TeamBlueprint).id;
      const path = `/proposals/${id}/steps/3/skill-learning`;
      assert.equal((await send(`${path}/settings`, { autoApply: true })).status, 200);

      const run = await (await send('/simulations', { proposalId: id })).json() as SimulationResult;
      assert.equal(run.events.length, 7);
      assert.equal(run.events[3].skillId, 'video.execute');
      assert.equal(run.events[3].skillVersion, 1);
      assert.deepEqual(run.skillUpdate, { stepIndex: 3, version: 2, applied: true });
      const saved = await (await send(`/proposals/${id}`)).json() as TeamBlueprint;
      const history = saved.steps[3].skillLearning!;
      assert.equal(history.activeVersion, 2);
      assert.equal(history.versions[1].evaluation?.kind, 'fixture');
      assert.deepEqual(history.versions[1].feedback.map(item => item.source), ['self_check', 'peer_review']);
      assert.equal(saved.steps[2].skillLearning, undefined);

      const rerun = await (await send('/simulations', { proposalId: id })).json() as SimulationResult;
      assert.equal(rerun.events[3].skillVersion, 2);
      assert.equal(rerun.skillUpdate, undefined);
    }, new ProposalStore(file));

    await withApi(async send => {
      const resumed = await (await send('/proposals/recent')).json() as TeamBlueprint;
      assert.equal(resumed.id, id);
      const path = `/proposals/${id}/steps/3/skill-learning`;
      assert.equal((await send(`${path}/restore`, { version: 1, expectedActiveVersion: 1 })).status, 409);
      const rolledBack = await send(`${path}/restore`, { version: 1, expectedActiveVersion: 2 });
      assert.equal(rolledBack.status, 200);
      const proposal = await rolledBack.json() as TeamBlueprint;
      assert.equal(proposal.steps[3].skillLearning?.activeVersion, 1);
      assert.equal(proposal.steps[3].skillLearning?.versions.length, 2);
      const run = await (await send('/simulations', { proposalId: id })).json() as SimulationResult;
      assert.equal(run.events[3].skillVersion, 1);
      assert.equal(run.skillUpdate, undefined);
    }, new ProposalStore(file));
  } finally {
    await unlink(file).catch(() => {});
    await rmdir(directory);
  }
});

test('chat feedback is idempotent and a fixture regression prevents activation', async () => {
  await withApi(async send => {
    const proposal = await (await send('/proposals', { request: 'Edit video' })).json() as TeamBlueprint;
    const path = `/proposals/${proposal.id}/steps/3/skill-learning`;
    const feedback = { message: 'Luôn đặt phụ đề ở dưới cùng.', requestId: 'feedback-regression' };
    const proposed = await send(`${path}/feedback`, feedback);
    assert.equal(proposed.status, 200);
    const current = await proposed.json() as TeamBlueprint;
    const history = current.steps[3].skillLearning!;
    assert.equal(history.activeVersion, 1);
    assert.equal(history.versions[1].feedback[0].source, 'user');
    const evaluation = history.versions[1].evaluation;
    assert.equal(evaluation?.kind, 'fixture');
    assert.ok(evaluation.cases.some(item => item.beforePassed && !item.afterPassed));
    const retry = await (await send(`${path}/feedback`, feedback)).json() as TeamBlueprint;
    assert.equal(retry.steps[3].skillLearning?.versions.length, 2);
    assert.equal((await send(`${path}/apply`, { version: 2, expectedActiveVersion: 1 })).status, 409);

    const usable = await send(`${path}/feedback`, { message: 'Lần sau để phụ đề thấp hơn.', requestId: 'feedback-fix' });
    const withFix = await usable.json() as TeamBlueprint;
    assert.equal(withFix.steps[3].skillLearning?.activeVersion, 1);
    const updated = await send(`${path}/apply`, { version: 3, expectedActiveVersion: 1 });
    assert.equal(updated.status, 200);
    assert.equal((await updated.json() as TeamBlueprint).steps[3].skillLearning?.activeVersion, 3);
  });
});

test('free text needs recorded manual verification before activation', async () => {
  await withApi(async send => {
    const proposal = await (await send('/proposals', { request: 'Edit video' })).json() as TeamBlueprint;
    const path = `/proposals/${proposal.id}/steps/3/skill-learning`;
    assert.equal((await send(`${path}/settings`, { autoApply: true })).status, 200);
    const message = 'Đừng để phụ đề thấp hơn.';
    const saved = await (await send(`${path}/feedback`, { requestId: 'free-text', message, source: 'peer_review' })).json() as TeamBlueprint;
    const history = saved.steps[3].skillLearning!;
    assert.equal(history.activeVersion, 1);
    assert.equal(history.versions[1].instruction, message);
    assert.equal(history.versions[1].evaluation, undefined);
    assert.equal(history.versions[1].feedback[0].source, 'user');
    assert.equal((await send(`${path}/apply`, { version: 2, expectedActiveVersion: 1 })).status, 409);
    const note = 'So sánh phụ đề trên bản dọc và ngang. Cả hai đều đạt.';
    const applied = await send(`${path}/apply`, { version: 2, expectedActiveVersion: 1, note });
    assert.equal(applied.status, 200);
    const updated = await applied.json() as TeamBlueprint;
    assert.equal(updated.steps[3].skillLearning?.activeVersion, 2);
    assert.deepEqual(updated.steps[3].skillLearning?.versions[1].evaluation, { kind: 'manual', note });
  });
});
