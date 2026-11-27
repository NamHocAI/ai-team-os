import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { AttachmentStore } from './attachments.js';
import { LocalRecordStore, ProposalStore } from './proposalStore.js';
import { createApp } from './server.js';
import type { AgentMemory, ChatBoard, ChatThread, ChatUpdate, WorkOrder } from '../../../packages/contracts/src/index.js';

test('agents send their stage results as files that travel with each hand-off', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'ai-team-agent-files-'));
  const boot = async () => {
    const server = createServer(createApp([], fetch, new ProposalStore(join(dir, 'teams.json')),
      new LocalRecordStore<WorkOrder>(join(dir, 'orders.json')), new LocalRecordStore<ChatThread>(join(dir, 'chat.json')),
      new AttachmentStore(join(dir, 'uploads'))));
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    assert(address && typeof address !== 'string');
    const base = `http://127.0.0.1:${address.port}/api`;
    const send = async <T>(path: string, body?: object, status = 200) => {
      const response = await fetch(base + path, body === undefined ? {} : {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
      });
      assert.equal(response.status, status, `${path} ${await response.clone().text()}`);
      return await response.json() as T;
    };
    const file = async (id: string) => (await fetch(`${base}/chat/attachments/${id}`)).text();
    let closed = false;
    const close = () => closed ? Promise.resolve() : new Promise<void>(resolve => { closed = true; server.closeAllConnections(); server.close(() => resolve()); });
    return { base, send, file, close };
  };
  let api: Awaited<ReturnType<typeof boot>> | undefined;
  try {
    api = await boot();
    const coordinator = await api.send<ChatThread>('/chat/threads', { memberIds: ['coordinator'] }, 201);
    const path = `/chat/threads/${coordinator.id}/messages`;
    await api.send(path, { id: 'm1', text: 'Tạo 1 nhóm mkt cho ứng dụng đặt lịch', inputs: [] });
    const group = (await api.send<ChatUpdate>(`${path}/m1/team`, {})).thread;

    const plan = group.messages.find(message => message.messageId === 'plan')!;
    assert.equal(plan.attachments?.length, 1, 'the coordinator sends its plan as a file');
    assert.match(plan.attachments![0].name, /^ke-hoach-.*\.md$/);
    assert.match(await api.file(plan.attachments![0].id), /Quy trình chuyển việc[\s\S]*lich-dang-4-tuan\.csv/);

    const byStage = (orders: WorkOrder[], id: string) => orders.find(order => order.chat?.threadId === group.id && order.chat.stageId === id)!;
    let orders = (await api.send<ChatBoard>('/chat')).orders;
    const research = byStage(orders, 'research');
    assert.equal(research.chat?.deliverable?.name, 'nghien-cuu-khach-hang-va-doi-thu.md');
    assert.equal(research.chat?.deliverable?.kind, 'file');
    const report = await api.file(research.chat!.deliverable!.id);
    assert.match(report, /Tạo 1 nhóm mkt cho ứng dụng đặt lịch/);
    assert.match(report, /Kết quả \(mô phỏng\)[\s\S]*Chân dung 3 nhóm khách hàng/);
    assert.match(report, /Chuyển cho: Chiến lược thương hiệu/);
    assert.equal(byStage(orders, 'plan_approval').chat?.deliverable, undefined, 'approval gates are the user\'s and send no file');
    const positioning = byStage(orders, 'positioning');
    assert.deepEqual(positioning.handoff?.deliverables,
      [`attachment:${research.chat!.deliverable!.id}:file nghien-cuu-khach-hang-va-doi-thu.md`]);

    const view = (await api.send<ChatBoard>('/chat')).threads.find(thread => thread.id === group.id)!;
    const finished = view.activity?.find(item => item.orderId === research.id && item.kind === 'completed');
    assert.equal(finished?.attachments?.[0].id, research.chat!.deliverable!.id, 'the agent posts its file when it finishes');

    const gate = byStage(orders, 'plan_approval');
    await api.send(`/work-orders/${gate.id}/decision`, { revision: gate.revision, stepIndex: 0, decision: 'approved' });
    orders = (await api.send<ChatBoard>('/chat')).orders;
    const channel = byStage(orders, 'channel');
    assert.equal(channel.chat?.deliverable?.name, 'lich-dang-4-tuan.csv');
    const csv = Buffer.from(await (await fetch(`${api.base}/chat/attachments/${channel.chat!.deliverable!.id}`)).arrayBuffer());
    // Excel needs the UTF-8 byte-order mark to read Vietnamese text in a CSV.
    assert.deepEqual([...csv.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
    assert.match(csv.subarray(3).toString('utf8'), /^tuan,kenh,noi dung/);
    await api.send(`/work-orders/${channel.id}/inputs`, { revision: channel.revision, values: { product_url: 'https://example.test', ads_account: 'secret' } });
    orders = (await api.send<ChatBoard>('/chat')).orders;
    const review = byStage(orders, 'review');
    assert.deepEqual(review.handoff?.deliverables, [`attachment:${channel.chat!.deliverable!.id}:file lich-dang-4-tuan.csv`]);
    assert.ok(review.handoff?.earlier?.some(item => item.deliverables?.[0]?.includes('nghien-cuu-khach-hang-va-doi-thu.md')),
      'later agents still see the earlier files');

    const memory = await api.send<AgentMemory>(`/chat/agents/${encodeURIComponent(research.chat!.assignee.id)}/memory`);
    assert.ok(memory.entries.some(entry => entry.text.includes('Đã gửi tệp nghien-cuu-khach-hang-va-doi-thu.md')));

    await api.close();
    api = await boot();
    assert.match(await api.file(research.chat!.deliverable!.id), /Chân dung 3 nhóm khách hàng/);
  } finally {
    await api?.close();
    await rm(dir, { recursive: true, force: true });
  }
});
