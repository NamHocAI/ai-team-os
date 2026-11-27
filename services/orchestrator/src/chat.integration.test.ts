import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer, get } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { LocalRecordStore, ProposalStore } from './proposalStore.js';
import { createApp } from './server.js';
import type {
  ChatAction, ChatBoard, ChatThread, ChatUpdate, TeamBlueprint, WorkOrder,
} from '../../../packages/contracts/src/index.js';

type Send = <T = unknown>(path: string, body?: object, status?: number) => Promise<T>;

async function withApi(dir: string, run: (send: Send) => Promise<void>,
  orders = new LocalRecordStore<WorkOrder>(join(dir, 'orders.json')),
  chats = new LocalRecordStore<ChatThread>(join(dir, 'chat.json'))) {
  const server = createServer(createApp([], fetch, new ProposalStore(join(dir, 'teams.json')), orders, chats));
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const address = server.address();
    assert(address && typeof address !== 'string');
    await run(async (path, body, status = 200) => {
      const response = await fetch(`http://127.0.0.1:${address.port}/api${path}`, body === undefined ? {} : {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
      });
      assert.equal(response.status, status, path);
      return response.json();
    });
  } finally {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
}

test('Chat routes saved roles, gates a local handoff and restores the conversation from disk', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'ai-team-chat-'));
  let groupId = '';
  let directId = '';
  let sourceId = '';
  let targetId = '';
  try {
    await withApi(dir, async send => {
      const dev = await send<TeamBlueprint>('/proposals', { request: 'Dev · review code' });
      const noMatch = await send<TeamBlueprint>('/proposals', { request: 'Đội nhập liệu' });
      const direct = await send<ChatThread>('/chat/threads', { memberIds: [`${dev.id}:builder`] }, 201);
      const again = await send<ChatThread>('/chat/threads', { memberIds: [`${dev.id}:builder`] });
      assert.equal(again.id, direct.id);
      directId = direct.id;
      const group = await send<ChatThread>('/chat/threads', { title: 'Ra mắt', memberIds: ['coordinator'] }, 201);
      groupId = group.id;
      const route = 'Dev: Thêm bộ lọc.\nMarketing: Viết thông báo tính năng.';
      const msg = (id: string, text: string, action?: ChatAction, inputs: string[] = []) => ({
        id, text, inputs, action,
      });
      const groupPath = `/chat/threads/${groupId}/messages`;
      const blocked = await send<ChatUpdate>(groupPath, msg('blocked', route));
      const blockedOutcome = blocked.thread.messages[0].outcome;
      assert(blockedOutcome?.kind === 'blocked');
      assert.match(blockedOutcome.nextStep, /Marketing/);
      assert.equal(blocked.orders.length, 0);
      const marketing = await send<TeamBlueprint>('/chat/team-templates/marketing', {}, 201);
      await send('/simulations', { proposalId: marketing.id });
      const roster = await send<ChatBoard>('/chat');
      assert(roster.agents.some(agent => agent.teamId === noMatch.id));
      const manualGroup = await send<ChatThread>('/chat/threads', { title: 'Nhóm tự chọn',
        memberIds: [`${dev.id}:builder`, `${marketing.id}:planner`] }, 201);
      assert.equal(manualGroup.memberIds.length, 2);
      const directPath = `/chat/threads/${directId}/messages`;
      await send(directPath, msg('hello', 'Chào Dev'));
      await send(directPath, msg('assigned', 'Kiểm tra bộ lọc'));
      const assigned = await send<ChatUpdate>(`${directPath}/assigned/action`, {
        kind: 'assign', memberId: `${dev.id}:builder`, stepIndex: 2,
      });
      assert.equal(assigned.orders[0].chat?.assignee.teamId, dev.id);
      assert.equal(assigned.thread.messages.length, 2);
      await send(`${directPath}/assigned/action`, { kind: 'feedback', memberId: `${dev.id}:builder`, stepIndex: 2 }, 409);
      const feedback = await send<ChatUpdate>(directPath, msg('feedback', 'Thêm ca kiểm tra bộ lọc rỗng', {
        kind: 'feedback', memberId: `${dev.id}:builder`, stepIndex: 2,
      }));
      const feedbackOutcome = feedback.thread.messages[2].outcome;
      assert(feedbackOutcome?.kind === 'feedback');
      assert.equal(feedbackOutcome.version, 2);
      const version = await send<TeamBlueprint>(`/proposals/${dev.id}`);
      const history = version.steps[2].skillLearning;
      assert(history);
      assert.equal(history.activeVersion, 1);
      assert.equal(history.versions[1].feedback[0].message, 'Thêm ca kiểm tra bộ lọc rỗng');
      await send(`/proposals/${dev.id}/steps/2/skill-learning/apply`, { version: 2, expectedActiveVersion: 1 }, 409);
      const ready = msg('launch', route, { kind: 'coordinate' }, ['brief.md']);
      const launch = await send<ChatUpdate>(groupPath, ready);
      const repeated = await send<ChatUpdate>(groupPath, ready);
      assert.equal(repeated.orders.length, 2);
      assert.equal(repeated.thread.messages.length, 2);
      const source = launch.orders.find(order => !order.dependsOn);
      const target = launch.orders.find(order => order.dependsOn);
      assert(source && target);
      sourceId = source.id;
      targetId = target.id;
      assert.equal(target.dependsOn, source.id);
      assert.equal(source.chat?.assignee.teamId, dev.id);
      assert.equal(target.chat?.assignee.teamId, marketing.id);
      assert.equal(target.attempts[0].status, 'waiting_dependency');
      assert.equal(launch.thread.memberIds.length, 3);
      await send(`/work-orders/${target.id}/decision`, { revision: 1, stepIndex: 0, decision: 'approved' }, 409);
      await send(`${directPath}/hello/action`, { kind: 'supplement', orderId: source.id }, 409);
      const updated = await send<ChatUpdate>(groupPath, msg('add', 'Chỉ bật cho gói Pro', {
        kind: 'supplement', orderId: source.id,
      }, ['phan-quyen.md']));
      const updatedSource = updated.orders.find(order => order.id === source.id);
      assert(updatedSource);
      const approval = { revision: updatedSource.revision, stepIndex: 5, decision: 'approved' };
      await send(`/work-orders/${source.id}/decision`, approval, 400);
      await send(`/work-orders/${source.id}/decision`, { ...approval, result: 'Bản mẫu đã có bộ lọc cho gói Pro.' });
      await send(groupPath, msg('closed', 'Bổ sung sau khi duyệt', { kind: 'supplement', orderId: source.id }), 409);
      const after = await send<ChatBoard>('/chat');
      const delivered = after.orders.find(order => order.id === target.id);
      assert(delivered?.handoff);
      assert.equal(delivered.handoff.result, 'Bản mẫu đã có bộ lọc cho gói Pro.');
      assert.equal(delivered.handoff.request, 'Thêm bộ lọc.');
      assert.deepEqual(delivered.handoff.inputs, ['brief.md']);
      assert.deepEqual(delivered.handoff.additions[0].inputs, ['phan-quyen.md']);
      assert.equal(delivered.attempts[0].status, 'awaiting_approval');
    });
    await withApi(dir, async send => {
      const restored = await send<ChatBoard>('/chat');
      assert.equal(restored.threads.find(thread => thread.id === groupId)?.messages.length, 3);
      assert.equal(restored.threads.find(thread => thread.id === directId)?.messages[0].text, 'Chào Dev');
      assert.equal(restored.orders.find(order => order.id === targetId)?.handoff?.fromOrderId, sourceId);
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('Chat recovers the original action across a failed store write and server restart', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'ai-team-chat-recovery-'));
  const orders = new LocalRecordStore<WorkOrder>(join(dir, 'orders.json'));
  const threads = new LocalRecordStore<ChatThread>(join(dir, 'chat.json'));
  const saveOrders = orders.saveMany.bind(orders);
  const saveThreads = threads.saveMany.bind(threads);
  let failOrders = false;
  let failOutcome: 'work' | 'feedback' | 'supplement' | undefined;
  orders.saveMany = records => {
    if (failOrders) throw Error('Order store interrupted');
    saveOrders(records);
  };
  threads.saveMany = records => {
    if (failOutcome && records.some(thread => thread.messages.at(-1)?.outcome?.kind === failOutcome)) {
      throw Error('Chat outcome write interrupted');
    }
    saveThreads(records);
  };
  const action = { kind: 'coordinate' };
  const text = 'Dev: Thêm bộ lọc.\nMarketing: Viết thông báo.';
  let path = '';
  let directPath = '';
  let devId = '';
  try {
    await withApi(dir, async send => {
      const dev = await send<TeamBlueprint>('/chat/team-templates/dev', {}, 201);
      devId = dev.id;
      await send('/chat/team-templates/marketing', {}, 201);
      const thread = await send<ChatThread>('/chat/threads', { memberIds: ['coordinator'] }, 201);
      path = `/chat/threads/${thread.id}/messages`;
      failOrders = true;
      await send(path, { id: 'pending', text, action }, 500);
      failOrders = false;
      failOutcome = 'work';
      await send(path, { id: 'committed', text, action }, 500);
      failOutcome = undefined;
      const view = await send<ChatBoard>('/chat');
      const source = view.orders.find(order => !order.dependsOn);
      assert(source);
      failOutcome = 'supplement';
      await send(path, { id: 'addition', text: 'Bổ sung tiêu chí', action: { kind: 'supplement', orderId: source.id } }, 500);
      failOutcome = undefined;
      const direct = await send<ChatThread>('/chat/threads', { memberIds: [`${devId}:builder`] }, 201);
      directPath = `/chat/threads/${direct.id}/messages`;
      await send(directPath, { id: 'feedback', text: 'Thêm ca kiểm tra rỗng' });
      failOutcome = 'feedback';
      await send(`${directPath}/feedback/action`, { kind: 'feedback', memberId: `${devId}:builder`, stepIndex: 2 }, 500);
      const savedDirect = threads.get(direct.id);
      assert(savedDirect);
      // Older versions left the original note in place after this interrupted action.
      threads.save({ ...savedDirect, messages: [
        { ...savedDirect.messages[0], action: undefined, outcome: { kind: 'note', text: 'Đã nhận tin nhắn.' } },
        { messageId: 'old-orphan', text: 'Tin nhắn còn sót lại', inputs: [], at: savedDirect.updatedAt },
      ] });
    }, orders, threads);
    await withApi(dir, async send => {
      const restored = await send<ChatBoard>('/chat');
      const group = restored.threads.find(thread => thread.memberIds.includes('coordinator'));
      assert(group);
      const [pending, committed, addition] = group.messages;
      assert.deepEqual(pending.action, action);
      assert.equal(pending.routing?.devMemberId, `${devId}:builder`);
      assert.equal(pending.outcome, undefined);
      assert.equal(committed.outcome?.kind, 'work');
      assert.equal(addition.outcome?.kind, 'supplement');
      assert.equal(restored.orders.find(order => !order.dependsOn)?.additions?.length, 1);
      const direct = restored.threads.find(thread => thread.kind === 'direct');
      assert.equal(direct?.messages[0].outcome?.kind, 'feedback');
      assert.equal(direct?.messages[1].outcome?.kind, 'note');
      assert.equal(restored.orders.length, 2);
      await send(`${path}/pending/action`, { kind: 'assign', memberId: 'invalid', stepIndex: 2 }, 409);
      await send(`${path}/committed/action`, action);
      await send(`${directPath}/feedback/action`, { kind: 'feedback', memberId: `${devId}:reviewer`, stepIndex: 2 }, 409);
      await send(`${directPath}/feedback/action`, { kind: 'feedback', memberId: `${devId}:builder`, stepIndex: 2 });
      const proposal = await send<TeamBlueprint>(`/proposals/${devId}`);
      assert.equal(proposal.steps[2].skillLearning?.versions.length, 2);
      const replayed = await send<ChatUpdate>(`${path}/pending/action`, action);
      assert.equal(replayed.orders.length, 4);
      const repeated = await send<ChatUpdate>(`${path}/pending/action`, action);
      assert.equal(repeated.orders.length, 4);
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('coordination retains a shared intro and asks which qualified agent to use', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'ai-team-chat-routing-'));
  try {
    await withApi(dir, async send => {
      const dev = await send<TeamBlueprint>('/proposals', { request: 'Dev · code sản phẩm' });
      const otherDev = await send<TeamBlueprint>('/proposals', { request: 'Dev · code nền tảng' });
      const legal = await send<TeamBlueprint>('/proposals', { request: 'Review hợp đồng pháp lý' });
      assert.equal(legal.domain, 'general');
      await send('/chat/team-templates/marketing', {}, 201);
      const thread = await send<ChatThread>('/chat/threads', { title: 'Ra mắt', memberIds: ['coordinator'] }, 201);
      const path = `/chat/threads/${thread.id}/messages`;
      const malformed = await send<ChatUpdate>(path, { id: 'format', text: 'Dev: Chỉ có một phần' });
      const format = malformed.thread.messages[0].outcome;
      assert(format?.kind === 'blocked');
      assert.equal(format.reason, 'format');
      const waiting = await send<ChatUpdate>(path, { id: 'choose', text: 'Dành cho gói Pro\nDev: Thêm bộ lọc\nMarketing: Viết thông báo' });
      const blocked = waiting.thread.messages[1].outcome;
      assert(blocked?.kind === 'blocked');
      assert.equal(blocked.reason, 'choose_agent');
      assert.deepEqual(new Set(blocked.candidates?.dev), new Set([`${dev.id}:builder`, `${otherDev.id}:builder`]));
      assert.equal(waiting.orders.length, 0);
      const action = { kind: 'coordinate', devMemberId: `${dev.id}:builder` };
      const chosen = await send<ChatUpdate>(`${path}/choose/action`, action);
      const source = chosen.orders.find(order => !order.dependsOn);
      assert.equal(source?.chat?.assignee.teamId, dev.id);
      assert.equal(source?.attempts[0].request, 'Dành cho gói Pro\n\nThêm bộ lọc');
      await send(`${path}/choose/action`, { ...action, devMemberId: `${otherDev.id}:builder` }, 409);
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('loopback HTTP rejects a nonlocal Host before serving chat data', async () => {
  const server = createServer(createApp([]));
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const address = server.address();
    assert(address && typeof address !== 'string');
    const status = (host: string) => new Promise<number | undefined>((resolve, reject) => {
      get({ hostname: '127.0.0.1', port: address.port, path: '/api/chat', headers: { Host: host } }, response => {
        response.resume();
        resolve(response.statusCode);
      }).on('error', reject);
    });
    assert.equal(await status('unrelated.example'), 403);
    assert.equal(await status(`localhost:${address.port}`), 200);
  } finally {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});
