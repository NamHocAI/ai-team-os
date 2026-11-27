import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, unlink, rmdir } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import type { TeamBlueprint, WorkBoard, WorkOrder } from '../../../packages/contracts/src/index.js';
import { createApp } from './server.js';
import { LocalRecordStore } from './proposalStore.js';

async function withApi(store: LocalRecordStore<WorkOrder>, run: (send: (path: string, body?: object) => Promise<Response>) => Promise<void>) {
  const server = createServer(createApp([], fetch, undefined, store));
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

test('a real assignment uses a saved team, waits for each gate and preserves submitted inputs and decisions', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'ai-team-os-work-'));
  const file = join(directory, 'work-orders.json');
  let id = '';
  try {
    await withApi(new LocalRecordStore(file), async send => {
      const empty = await (await send('/work-orders')).json() as WorkBoard;
      assert.deepEqual(empty, { teams: [], orders: [] });
      const team = await (await send('/proposals', { request: 'Dựng video bán hàng' })).json() as TeamBlueprint;
      const fields = {
        proposalId: team.id, request: 'Dựng bản dọc 45 giây cho bộ sưu tập mới.',
        inputs: ['C:\\Media\\clip-01.mp4', 'https://example.test/brief'], requestId: 'assignment-1',
      };
      assert.equal((await send('/work-orders', { ...fields, proposalId: 'missing-team' })).status, 404);
      assert.equal((await send('/work-orders', { ...fields, request: ' ' })).status, 400);
      const created = await send('/work-orders', fields);
      assert.equal(created.status, 201);
      const order = await created.json() as WorkOrder;
      id = order.id;
      assert.equal(order.steps.length, 7);
      assert.equal(order.attempts[0].request, fields.request);
      assert.deepEqual(order.attempts[0].inputs, fields.inputs);
      assert.equal(order.attempts[0].cursor, 2);
      assert.equal(order.attempts[0].status, 'awaiting_approval');
      assert.equal((await (await send('/work-orders', fields)).json() as WorkOrder).id, id);
      assert.equal((await send('/work-orders', { ...fields, request: 'Khác' })).status, 409);
      assert.equal((await send(`/work-orders/${id}/decision`, { revision: 1, stepIndex: 6, decision: 'approved' })).status, 409);
      assert.equal((await send(`/work-orders/${id}/decision`, { revision: 1, stepIndex: 2, decision: 'changes_requested' })).status, 400);
      const rejected = await send(`/work-orders/${id}/decision`, {
        revision: 1, stepIndex: 2, decision: 'changes_requested', note: 'Đổi câu mở đầu.',
      });
      assert.equal(rejected.status, 200);
      assert.equal((await rejected.json() as WorkOrder).attempts[0].status, 'changes_requested');
      assert.equal((await send(`/work-orders/${id}/decision`, { revision: 1, stepIndex: 2, decision: 'approved' })).status, 409);
      const retry = await send(`/work-orders/${id}/retry`, { revision: 2, request: 'Dựng bản dọc với câu mở đầu mới.', inputs: fields.inputs });
      assert.equal(retry.status, 200);
      assert.equal((await retry.json() as WorkOrder).attempts.length, 2);
      const firstGate = await send(`/work-orders/${id}/decision`, { revision: 3, stepIndex: 2, decision: 'approved' });
      assert.equal(firstGate.status, 200);
      const afterStoryboard = await firstGate.json() as WorkOrder;
      assert.equal(afterStoryboard.attempts[1].cursor, 6);
      assert.equal(afterStoryboard.attempts[1].status, 'awaiting_approval');
      const lastGate = await send(`/work-orders/${id}/decision`, { revision: 4, stepIndex: 6, decision: 'approved' });
      assert.equal(lastGate.status, 200);
      const completed = await lastGate.json() as WorkOrder;
      assert.equal(completed.attempts[1].status, 'completed');
      assert.equal(completed.attempts[1].cursor, 7);
    });

    await withApi(new LocalRecordStore(file), async send => {
      const board = await (await send('/work-orders')).json() as WorkBoard;
      assert.equal(board.orders.length, 1);
      assert.equal(board.orders[0].id, id);
      assert.equal(board.orders[0].attempts[0].decisions[0].note, 'Đổi câu mở đầu.');
      assert.equal(board.orders[0].attempts[1].status, 'completed');
      assert.equal(board.orders[0].steps[3].skillId, 'video.execute');
    });
  } finally {
    await unlink(file).catch(() => {});
    await rmdir(directory);
  }
});

test('Video Studio can be activated once and accepts work from the team list', async () => {
  await withApi(new LocalRecordStore(), async send => {
    const setup = await send('/proposals/templates/video-studio', {});
    assert.equal(setup.status, 201);
    const studio = await setup.json() as TeamBlueprint;
    assert.equal(studio.domain, 'video');
    assert.equal(studio.steps.length, 7);
    const repeated = await send('/proposals/templates/video-studio', {});
    assert.equal(repeated.status, 200);
    assert.equal((await repeated.json() as TeamBlueprint).id, studio.id);
    const board = await (await send('/work-orders')).json() as WorkBoard;
    assert.deepEqual(board.teams, [{ id: studio.id, domain: 'video', label: 'Video Studio', preset: 'video_studio' }]);
    const assigned = await send('/work-orders', { proposalId: studio.id, request: 'Edit a short video', requestId: 'video-team-job' });
    assert.equal(assigned.status, 201);
    assert.equal((await assigned.json() as WorkOrder).team.id, studio.id);
  });
});
