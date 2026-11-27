import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { LocalRecordStore, ProposalStore } from './proposalStore.js';
import { createApp } from './server.js';
import { detectTemplate, isTeamRequest, subjectOf, templateBrain } from './teamFormation.js';
import type {
  AgentMemory, ChatBoard, ChatThread, ChatUpdate, TeamBlueprint, WorkOrder,
} from '../../../packages/contracts/src/index.js';

class FlakyStore<T extends { id: string }> extends LocalRecordStore<T> {
  failNext = false;
  override saveMany(records: T[]) {
    if (this.failNext) {
      this.failNext = false;
      throw new Error('SIMULATED_DISK_FAILURE');
    }
    super.saveMany(records);
  }
}

test('the coordinator recognises team requests and the three templates', () => {
  assert.ok(isTeamRequest('Tạo 1 nhóm mkt cho sản phẩm SaaS của tôi'));
  assert.ok(isTeamRequest('Lập đội dựng video cho kênh'));
  assert.ok(!isTeamRequest('Chào bạn'));
  assert.equal(detectTemplate('Tạo 1 nhóm mkt cho sản phẩm SaaS của tôi'), 'marketing');
  assert.equal(detectTemplate('Lập nhóm dev làm tính năng thanh toán'), 'dev');
  assert.equal(detectTemplate('Tạo nhóm dựng video ngắn'), 'video');
  assert.equal(detectTemplate('Tạo nhóm kế toán'), undefined);
});

test('a coordinator forms a team, runs the chain, waits for input and keeps memory across restarts', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'ai-team-formation-'));
  let threadsStore!: FlakyStore<ChatThread>;
  let ordersStore!: FlakyStore<WorkOrder>;
  const boot = async () => {
    threadsStore = new FlakyStore<ChatThread>(join(dir, 'chat.json'));
    ordersStore = new FlakyStore<WorkOrder>(join(dir, 'orders.json'));
    const server = createServer(createApp([], fetch, new ProposalStore(join(dir, 'teams.json')), ordersStore, threadsStore));
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    assert(address && typeof address !== 'string');
    const send = async <T>(path: string, body?: object, status = 200) => {
      const response = await fetch(`http://127.0.0.1:${address.port}/api${path}`, body === undefined ? {} : {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
      });
      assert.equal(response.status, status, `${path} ${await response.clone().text()}`);
      return await response.json() as T;
    };
    return { send, close: () => new Promise<void>(resolve => server.close(() => resolve())) };
  };
  try {
    let api = await boot();
    const writer = await api.send<TeamBlueprint>('/chat/team-templates/marketing', {}, 201);
    const coordinator = await api.send<ChatThread>('/chat/threads', { memberIds: ['coordinator'] }, 201);
    const path = `/chat/threads/${coordinator.id}/messages`;

    const unknown = await api.send<ChatUpdate>(path, { id: 'm0', text: 'Tạo nhóm kế toán cho công ty', inputs: [] });
    assert.equal(unknown.thread.messages[0].outcome?.kind, 'blocked');

    const asked = await api.send<ChatUpdate>(path, { id: 'm1', text: 'Tạo 1 nhóm mkt cho sản phẩm SaaS của tôi', inputs: ['brief.md'] });
    const proposal = asked.thread.messages.find(message => message.messageId === 'm1')!.outcome;
    assert(proposal?.kind === 'team_proposal');
    const formation = proposal.formation;
    assert.equal(formation.template, 'marketing');
    assert.equal(formation.stages.length, 7);
    const writerMember = formation.members.find(member => member.key === 'writer')!;
    assert.equal(writerMember.agentId, `${writer.id}:planner`, 'an existing agent with marketing.draft is reused');
    assert.ok(formation.members.filter(member => !member.agentId).length >= 3, 'missing roles become new agents');
    assert.equal((await api.send<ChatBoard>('/chat')).threads.length, 1, 'nothing is created before approval');

    // An interrupted write between the team, the group and the work orders resumes on retry.
    ordersStore.failNext = true;
    await api.send(`${path}/m1/team`, {}, 500);
    const formed = await api.send<ChatUpdate>(`${path}/m1/team`, {});
    const again = await api.send<ChatUpdate>(`${path}/m1/team`, {});
    assert.equal(again.thread.id, formed.thread.id);
    await api.send(`${path}/m1/team`, { choices: { writer: 'new' } }, 409);
    const group = formed.thread;
    assert.equal(group.kind, 'group');
    assert.ok(group.playbook);
    assert.ok(group.messages.filter(message => message.author && message.messageId.startsWith('intro-')).length >= 4);
    assert.ok(group.profiles?.[`${writer.id}:planner`]?.rules.length);
    const board = await api.send<ChatBoard>('/chat');
    const run = board.orders.filter(order => order.chat?.threadId === group.id);
    assert.equal(run.length, 7, 'no duplicate orders after the retry');
    const byStage = (orders: WorkOrder[], id: string) => orders.find(order => order.chat?.stageId === id)!;
    assert.match(byStage(run, 'research').attempts[0].result ?? '', /^\[Mô phỏng\]/);
    assert.equal(byStage(run, 'positioning').attempts[0].status, 'completed');
    const planGate = byStage(run, 'plan_approval');
    assert.equal(planGate.attempts[0].status, 'awaiting_approval');
    assert.equal(byStage(run, 'draft').attempts[0].status, 'waiting_dependency');
    assert.ok(formed.thread.activity?.some(item => item.kind === 'waiting_approval'));

    await api.send(`/work-orders/${planGate.id}/decision`, { revision: planGate.revision, stepIndex: 0, decision: 'approved' });
    let orders = (await api.send<ChatBoard>('/chat')).orders.filter(order => order.chat?.threadId === group.id);
    const channel = byStage(orders, 'channel');
    assert.equal(byStage(orders, 'draft').attempts[0].status, 'completed');
    assert.equal(channel.attempts[0].status, 'waiting_input');
    assert.equal(channel.handoff?.earlier?.length, 3, 'the channel agent sees research, positioning and plan approval');

    const secret = 'super-secret-ads-password-123';
    await api.send(`/work-orders/${channel.id}/inputs`, { revision: channel.revision, values: { nothing: 'x' } }, 400);
    const partial = await api.send<WorkOrder>(`/work-orders/${channel.id}/inputs`, { revision: channel.revision, values: { product_url: 'https://example.test' } });
    assert.equal(partial.attempts[0].status, 'waiting_input');
    await api.send(`/work-orders/${channel.id}/inputs`, { revision: partial.revision, values: { ads_account: secret } });
    orders = (await api.send<ChatBoard>('/chat')).orders.filter(order => order.chat?.threadId === group.id);
    const finalGate = byStage(orders, 'final_approval');
    assert.equal(byStage(orders, 'review').attempts[0].status, 'completed');
    assert.equal(finalGate.attempts[0].status, 'awaiting_approval');
    const files = (await Promise.all(['orders.json', 'chat.json', 'teams.json'].map(name => readFile(join(dir, name), 'utf8')))).join('');
    assert.ok(!files.includes(secret), 'a sensitive value never reaches disk');
    assert.ok(files.includes('https://example.test'));

    const channelAgent = channel.chat!.assignee.id;
    const memory = await api.send<AgentMemory>(`/chat/agents/${encodeURIComponent(channelAgent)}/memory`);
    assert.ok(memory.entries.some(entry => entry.kind === 'completed'));
    assert.ok(memory.entries.some(entry => entry.kind === 'teammate'));
    assert.ok(memory.entries.some(entry => entry.kind === 'membership'));

    const reviewer = finalGate.chat!.assignee.id;
    await api.send(`/chat/threads/${group.id}/members/${encodeURIComponent(reviewer)}/profile`, { rules: ['Luôn ghi nguồn'], skillIds: ['nope'] }, 400);
    const profiled = await api.send<ChatUpdate>(`/chat/threads/${group.id}/members/${encodeURIComponent(reviewer)}/profile`,
      { rules: ['Luôn ghi nguồn'], skillIds: [] });
    assert.deepEqual(profiled.thread.profiles?.[reviewer]?.rules, ['Luôn ghi nguồn']);

    await api.close();
    api = await boot();
    const restored = await api.send<ChatBoard>('/chat');
    assert.equal(restored.orders.filter(order => order.chat?.threadId === group.id).length, 7);
    const direct = await api.send<ChatThread>('/chat/threads', { memberIds: [reviewer] }, 201);
    const recall = await api.send<ChatUpdate>(`/chat/threads/${direct.id}/messages`, { id: 'r1', text: 'Tiếp tục việc trong nhóm đang dở nhé', inputs: [] });
    const recalled = recall.thread.messages[0].outcome;
    assert(recalled?.kind === 'recall');
    assert.deepEqual(recalled.orderIds, [finalGate.id]);
    assert.match(recalled.text, /Duyệt bản cuối/);
    assert.match(recalled.text, /Đồng đội đã làm/);
    await api.close();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('team titles keep what the team is for and drop the "create a team" wording', () => {
  const cases: [string, string][] = [
    ['Tạo 1 nhóm mkt cho sản phẩm SaaS của tôi', 'Sản phẩm SaaS của tôi'],
    ['Lập nhóm dev làm tính năng thanh toán', 'Tính năng thanh toán'],
    ['Tạo nhóm dựng video ngắn cho kênh', 'Dựng video ngắn cho kênh'],
    ['Hãy tạo cho tôi một nhóm marketing cho ứng dụng đặt lịch.', 'Ứng dụng đặt lịch'],
    ['Lập đội ngũ video về du lịch Đà Lạt', 'Du lịch Đà Lạt'],
    ['Thành lập nhóm mkt để ra mắt app mới!', 'Ra mắt app mới'],
    ['Nhóm dev cho tính năng chat', 'Tính năng chat'],
    ['Create a dev team for the billing page', 'The billing page'],
    ['Tạo nhóm marketing', ''],
  ];
  for (const [goal, subject] of cases) assert.equal(subjectOf(goal), subject, goal);

  const named = templateBrain.proposeTeam('Lập nhóm dev làm tính năng thanh toán', [], []);
  assert(!('blocked' in named));
  assert.equal(named.title, 'Nhóm Dev · Tính năng thanh toán');
  const bare = templateBrain.proposeTeam('Tạo nhóm marketing', [], []);
  assert(!('blocked' in bare));
  assert.equal(bare.title, 'Nhóm Marketing');
  assert.ok(bare.assumptions.some(item => item.includes('cần bạn bổ sung')));
});
