import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { LocalRecordStore, ProposalStore } from './proposalStore.js';
import { createApp } from './server.js';
import type { ChatBoard, ChatThread, ChatUpdate, TeamBlueprint, WorkOrder } from '../../../packages/contracts/src/index.js';

test('a saved group accepts new members once and keeps them after restart', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'ai-team-chat-members-'));
  const boot = async () => {
    const server = createServer(createApp([], fetch, new ProposalStore(join(dir, 'teams.json')),
      new LocalRecordStore<WorkOrder>(join(dir, 'orders.json')), new LocalRecordStore<ChatThread>(join(dir, 'chat.json'))));
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    assert(address && typeof address !== 'string');
    const send = async <T>(path: string, body?: object, status = 200) => {
      const response = await fetch(`http://127.0.0.1:${address.port}/api${path}`, body === undefined ? {} : {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
      });
      assert.equal(response.status, status, path);
      return await response.json() as T;
    };
    return { send, close: () => new Promise<void>(resolve => server.close(() => resolve())) };
  };
  try {
    let api = await boot();
    const dev = await api.send<TeamBlueprint>('/proposals', { request: 'Dev · review code' });
    const builder = `${dev.id}:builder`;
    const reviewer = `${dev.id}:reviewer`;
    const group = await api.send<ChatThread>('/chat/threads', { title: 'Nhóm', memberIds: ['coordinator'] }, 201);
    const direct = await api.send<ChatThread>('/chat/threads', { memberIds: [builder] }, 201);

    const added = await api.send<ChatUpdate>(`/chat/threads/${group.id}/members`, { memberIds: [builder, reviewer] });
    assert.deepEqual(added.thread.memberIds, ['coordinator', builder, reviewer]);
    const again = await api.send<ChatUpdate>(`/chat/threads/${group.id}/members`, { memberIds: [builder] });
    assert.equal(again.thread.memberIds.length, 3);

    await api.send(`/chat/threads/${direct.id}/members`, { memberIds: [reviewer] }, 400);
    await api.send(`/chat/threads/${group.id}/members`, { memberIds: ['missing'] }, 400);
    await api.send(`/chat/threads/${group.id}/members`, { memberIds: [] }, 400);
    await api.send('/chat/threads/missing/members', { memberIds: [builder] }, 404);

    await api.close();
    api = await boot();
    const board = await api.send<ChatBoard>('/chat');
    assert.deepEqual(board.threads.find(thread => thread.id === group.id)?.memberIds, ['coordinator', builder, reviewer]);
    await api.close();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
