import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ChatAgent, ChatBoard, ChatThread, ChatUpdate, TeamBlueprint, WorkOrder } from '../../../../packages/contracts/src/index.js';
import { ProposalStore } from '../../../../services/orchestrator/src/proposalStore.js';
import { createApp } from '../../../../services/orchestrator/src/server.js';
import { AgentFace } from '../components/AgentFace.js';
import { demoAgents } from '../mockData.js';
import { Conversation, ThreadAvatar, ThreadDetails } from './ChatScreen.js';
import { ChatTeamProposal } from './ChatTeamProposal.js';
import { ProposedTeamCards } from './CreateSystemScreen.js';
import { OfficeScreen } from './OfficeScreen.js';
import { OverviewScreen } from './OverviewScreen.js';
import { DemoTeamRoster, TeamsScreen } from './TeamsScreen.js';
import type { DemoAgent } from '../types.js';

const svgPattern = /<svg\b[^>]*>[\s\S]*?<\/svg>/;
const svgListPattern = new RegExp(svgPattern.source, 'g');
const buttons = /<button\b[^>]*>[\s\S]*?<\/button>/g;
const handoffNodes = /<div class="handoff-node\b[^"]*">[\s\S]*?<\/div>/g;
const teamProfile = /<div class="agent-profile\b[^"]*">[\s\S]*?<\/div>/;
const noop = () => {};
const asyncNoop = async () => {};

function renderMemberPanel(thread: ChatThread, agents: ChatAgent[], orders: WorkOrder[]) {
  return renderToStaticMarkup(createElement(ThreadDetails, {
    thread, agents, orders, autoFocus: false, overlay: false, memoryVersion: '',
    onClose: noop, onOpenWork: noop, onAddMembers: asyncNoop, onSaveProfile: asyncNoop,
  }));
}

function memberPortraits(details: string) {
  const memberList = details.match(/<ul class="chat-member-list">[\s\S]*?<\/ul>/)?.[0];
  assert.ok(memberList, 'Thiếu danh sách thành viên');
  return memberList.match(svgListPattern) ?? [];
}

function referenceSvg(agent: DemoAgent) {
  const reference = renderToStaticMarkup(createElement(AgentFace, { agent: { id: agent.id }, kind: agent.kind }));
  const svg = reference.match(svgPattern)?.[0];
  assert.ok(svg, `Thiếu SVG chuẩn của ${agent.name}`);
  return svg;
}

test('demo agents retain the same complete SVG portrait across screens', () => {
  const overview = renderToStaticMarkup(createElement(OverviewScreen, {
    onNavigate: noop, pendingCount: 0, openWorkCount: 0,
  }));
  const office = renderToStaticMarkup(createElement(OfficeScreen, { onNavigate: noop }));
  const teams = renderToStaticMarkup(createElement(TeamsScreen, {
    teams: [], loading: false, loadError: '', onCreate: noop, onAssign: noop, onChat: noop, onRefresh: noop,
  }));
  const videoAgents = demoAgents.filter(item => item.systemId === 'video-studio');
  assert.ok(videoAgents.length, 'Thiếu đội hình Video Studio để đối chiếu');
  const profile = teams.match(teamProfile)?.[0];
  assert.ok(profile, 'Thiếu khung hồ sơ agent ở Đội ngũ');
  const profileAgent = videoAgents.find(agent => profile.includes(`<h2>${agent.name}</h2>`));
  assert.ok(profileAgent, 'Khung hồ sơ phải hiển thị một agent Video Studio');
  const surfaces = [
    { label: 'Tổng quan', cards: overview.match(buttons) ?? [] },
    { label: 'Văn phòng', cards: office.match(buttons) ?? [] },
    { label: 'Bàn giao', cards: office.match(handoffNodes) ?? [] },
    { label: 'Đội ngũ', cards: teams.match(buttons) ?? [] },
  ];

  for (const agent of videoAgents) {
    const expected = referenceSvg(agent);

    for (const { label, cards } of surfaces) {
      const portraits = cards.filter(card => card.includes(`>${agent.name}</`));
      assert.ok(portraits.length, `Thiếu thẻ agent ${agent.name} ở ${label}`);
      for (const portrait of portraits) {
        assert.equal(portrait.match(svgPattern)?.[0], expected, `Avatar của ${agent.name} bị lệch ở ${label}`);
      }
    }
    if (profileAgent.id === agent.id) {
      assert.equal(profile.match(svgPattern)?.[0], expected, `Avatar của ${agent.name} bị lệch ở Hồ sơ Đội ngũ`);
    }
  }
});

test('Code Review renders the correct portrait on each roster card and selected profile', () => {
  for (const agentId of ['code-builder', 'code-reviewer']) {
    const agent = demoAgents.find(item => item.id === agentId);
    assert.ok(agent, `Thiếu agent minh họa ${agentId}`);
    const roster = renderToStaticMarkup(createElement(DemoTeamRoster, {
      systemId: 'code-review', agentId, onSelectSystem: noop, onSelectAgent: noop, onCreate: noop,
    }));
    const expected = referenceSvg(agent);

    const card = (roster.match(buttons) ?? []).find(button => button.includes(`<h3>${agent.name}</h3>`));
    assert.ok(card, `Thiếu thẻ ${agent.name} trong đội Code Review`);
    assert.equal(card.match(svgPattern)?.[0], expected, `Avatar trên thẻ Code Review của ${agent.name} bị lệch`);

    const profile = roster.match(teamProfile)?.[0];
    assert.ok(profile, 'Thiếu khung hồ sơ của đội Code Review');
    assert.ok(profile.includes(`<h2>${agent.name}</h2>`), `Hồ sơ chưa chọn đúng ${agent.name}`);
    assert.equal(profile.match(svgPattern)?.[0], expected, `Avatar trong hồ sơ Code Review của ${agent.name} bị lệch`);
  }
});

async function startAvatarApi(t: TestContext) {
  const proposals = new ProposalStore();
  const server = createServer(createApp([], fetch, proposals)).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const origin = `http://127.0.0.1:${address.port}`;

  async function requestJson<T>(path: string, body?: object, status = 200): Promise<T> {
    const response = await fetch(`${origin}/api${path}`, body === undefined ? {} : {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    });
    assert.equal(response.status, status, path);
    return response.json();
  }

  return { proposals, requestJson };
}

test('saved agents have matching complete SVG portraits in direct Chat and Create System', async t => {
  const { proposals, requestJson } = await startAvatarApi(t);
  const dev = await requestJson<TeamBlueprint>('/proposals', { request: 'Review code trước khi merge' });
  const video = await requestJson<TeamBlueprint>('/proposals', { request: 'Dựng video từ footage' });
  const marketing = await requestJson<TeamBlueprint>('/chat/team-templates/marketing', {}, 201);
  const explicitSkills = proposals.save({
    ...marketing, id: 'explicit-marketing-skills',
    roles: [{ ...marketing.roles[0], id: 'content-specialist', skillIds: ['marketing.draft'] }],
  });
  const cases = [
    { proposal: dev, kinds: ['builder', 'reviewer'] },
    { proposal: video, kinds: ['planner', 'editor', 'reviewer'] },
    { proposal: marketing, kinds: ['writer', 'reviewer'] },
    { proposal: explicitSkills, kinds: ['writer'] },
  ];
  const threadsByAgent = new Map<string, string>();
  for (const { proposal } of cases) {
    for (const role of proposal.roles) {
      const id = `${proposal.id}:${role.id}`;
      const thread = await requestJson<ChatThread>('/chat/threads', { memberIds: [id] }, 201);
      threadsByAgent.set(id, thread.id);
    }
  }
  const board = await requestJson<ChatBoard>('/chat');

  for (const { proposal, kinds } of cases) {
    const createMarkup = renderToStaticMarkup(createElement(ProposedTeamCards, { proposal }));
    const cards = createMarkup.match(/<article>[\s\S]*?<\/article>/g) ?? [];
    assert.equal(cards.length, kinds.length, proposal.request);
    for (const [index, role] of proposal.roles.entries()) {
      const id = `${proposal.id}:${role.id}`;
      const thread = board.threads.find(item => item.id === threadsByAgent.get(id));
      assert.ok(thread, `Thiếu chat riêng cho ${role.label} của đội ${proposal.request}`);

      const createSvg = cards[index].match(svgPattern)?.[0];
      assert.ok(createSvg?.includes(`data-agent-id="${id}"`), `Sai ID trên thẻ ${role.label}`);
      assert.ok(cards[index].includes(`data-kind="${kinds[index]}"`), `Sai vai trò avatar trên thẻ ${role.label}`);
      const chatMarkup = renderToStaticMarkup(createElement(ThreadAvatar, { thread, agents: board.agents, size: 'small' }));
      assert.ok(chatMarkup.includes(`data-kind="${kinds[index]}"`), `Sai vai trò avatar trong chat riêng của ${role.label}`);
      assert.equal(chatMarkup.match(svgPattern)?.[0], createSvg, `Avatar lệch giữa Chat và Tạo hệ thống cho ${role.label}`);
    }
  }
});

test('group Chat renders the correct avatars in the cluster, member list and agent timeline', async t => {
  const { requestJson } = await startAvatarApi(t);
  await requestJson<TeamBlueprint>('/chat/team-templates/marketing', {}, 201);
  const coordinator = await requestJson<ChatThread>('/chat/threads', { memberIds: ['coordinator'] }, 201);
  const path = `/chat/threads/${coordinator.id}/messages`;
  await requestJson<ChatUpdate>(path, { id: 'form-avatar-team', text: 'Tạo 1 nhóm mkt cho sản phẩm SaaS' });
  const formation = await requestJson<ChatUpdate>(`${path}/form-avatar-team/team`, {});
  const { agents, threads, orders: allOrders } = await requestJson<ChatBoard>('/chat');
  const thread = threads.find(item => item.id === formation.thread.id);
  assert.ok(thread?.kind === 'group');

  function agentById(id: string) {
    const agent = agents.find(item => item.id === id);
    assert.ok(agent, `Thiếu agent ${id} trong roster từ API`);
    return agent;
  }

  function groupSvg(agent: ChatAgent, size: 'mini' | 'small') {
    const svg = renderToStaticMarkup(createElement(AgentFace, { agent, size })).match(svgPattern)?.[0];
    assert.ok(svg, `Thiếu SVG chuẩn của agent ${agent.id}`);
    return svg;
  }

  const members = thread.memberIds.map(agentById);
  const workers = members.filter(agent => agent.id !== 'coordinator');
  assert.ok(workers.length > 3, 'Cụm avatar cần kiểm tra giới hạn ba agent');
  const orders = allOrders.filter(order => order.chat?.threadId === thread.id);
  const details = renderMemberPanel(thread, agents, orders);
  const conversation = renderToStaticMarkup(createElement(Conversation, {
    thread, agents, orders, allOrders, threads, heading: { current: null }, infoButton: { current: null },
    detailsOpen: true, refreshing: false, savingTeam: false, onToggleDetails: noop, onInbox: noop, onRefresh: noop,
    onOpenWork: noop, onOpenSkill: noop, onOpenThread: noop, onUpdate: asyncNoop, onSaveTeam: asyncNoop,
    onApproveTeam: asyncNoop, onSubmitInputs: asyncNoop,
  }));

  const expectedCluster = workers.slice(0, 3).map(agent => groupSvg(agent, 'mini'));
  for (const [title, markup] of [['chat-details-title', details], ['chat-active-title', conversation]]) {
    const endOfHeader = markup.indexOf(`<h2 id="${title}"`);
    assert.ok(endOfHeader > 0, `Thiếu tiêu đề ${title}`);
    const header = markup.slice(0, endOfHeader);
    assert.match(header, /class="chat-avatar-cluster\b/);
    assert.deepEqual(header.match(svgListPattern), expectedCluster, `Cụm avatar bị lệch ở ${title}`);
  }

  assert.deepEqual(memberPortraits(details), members.map(agent => groupSvg(agent, 'small')),
    'Avatar trong danh sách thành viên bị lệch');

  const messages = thread.messages.filter(item => item.author);
  const activity = thread.activity ?? [];
  assert.ok(messages.length && activity.length, 'Cần có lời giới thiệu và hoạt động của agent để đối chiếu');
  const rows = conversation.match(/<li class="chat-entry">[\s\S]*?<\/li>/g) ?? [];
  for (const { items, marker } of [
    { items: messages, marker: 'chat-agent-message' },
    { items: activity, marker: 'chat-activity' },
  ]) {
    const authoredRows = rows.filter(row => row.includes(`chat-response ${marker}`));
    assert.equal(authoredRows.length, items.length, `Thiếu mục trong nhóm ${marker}`);
    for (const { author, text } of items) {
      assert.ok(author);
      const paragraph = renderToStaticMarkup(createElement('p', null, text));
      const rowIndex = authoredRows.findIndex(item => item.includes(paragraph));
      assert.ok(rowIndex >= 0, `Thiếu nội dung của agent ${author}`);
      const [row] = authoredRows.splice(rowIndex, 1);
      assert.equal(row.match(svgPattern)?.[0], groupSvg(agentById(author), 'small'), `Avatar của ${author} bị lệch ở ${marker}`);
    }
  }
});

test('team proposal portraits match the formed group for both new and reused agents', async t => {
  const { requestJson } = await startAvatarApi(t);
  const marketing = await requestJson<TeamBlueprint>('/chat/team-templates/marketing', {}, 201);
  const coordinator = await requestJson<ChatThread>('/chat/threads', { memberIds: ['coordinator'] }, 201);
  const path = `/chat/threads/${coordinator.id}/messages`;
  const asked = await requestJson<ChatUpdate>(path, { id: 'preview-avatar-team', text: 'Tạo 1 nhóm mkt cho sản phẩm SaaS' });
  const outcome = asked.thread.messages.find(item => item.messageId === 'preview-avatar-team')?.outcome;
  assert.ok(outcome?.kind === 'team_proposal');
  assert.equal(outcome.formation.members.find(member => member.key === 'writer')?.agentId, `${marketing.id}:planner`);
  assert.ok(outcome.formation.members.some(member => !member.agentId), 'Cần ít nhất một agent mới');

  const pending = await requestJson<ChatBoard>('/chat');
  const reopened = pending.threads.find(item => item.id === coordinator.id)?.messages
    .find(item => item.messageId === 'preview-avatar-team')?.outcome;
  assert.deepEqual(reopened, outcome, 'Đề xuất đọc lại phải giữ nguyên dữ liệu avatar');
  for (const member of outcome.formation.members) {
    if (!member.newRole) continue;
    assert.ok(member.newAgentId, `Thiếu ID xem trước cho lựa chọn tạo mới ${member.key}`);
    assert.ok(!pending.agents.some(agent => agent.id === member.newAgentId), 'Agent mới chỉ được lưu sau khi duyệt');
  }
  const preview = renderToStaticMarkup(createElement(ChatTeamProposal, {
    formation: outcome.formation, agents: pending.agents, busy: false, onApprove: asyncNoop,
  })).match(svgListPattern) ?? [];
  assert.equal(preview.length, outcome.formation.members.length);

  const formed = await requestJson<ChatUpdate>(`${path}/preview-avatar-team/team`, {});
  const board = await requestJson<ChatBoard>('/chat');
  const actual = memberPortraits(renderMemberPanel(formed.thread, board.agents, formed.orders));
  const playbook = formed.thread.playbook;
  assert.ok(playbook);
  for (const [index, member] of outcome.formation.members.entries()) {
    const ownerId: string | undefined = playbook.stages.find(stage => stage.id === member.stageIds[0])?.ownerId;
    assert.ok(ownerId, `Thiếu agent đã được gán cho ${member.key}`);
    assert.equal(ownerId, member.agentId ?? member.newAgentId, `Sai ID agent sau khi duyệt ${member.key}`);
    const svg: string | undefined = actual.find(portrait => portrait.includes(`data-agent-id="${ownerId}"`));
    assert.ok(svg, `Thiếu avatar của ${ownerId} trong nhóm`);
    assert.equal(preview[index], svg, `Avatar của ${member.key} thay đổi sau khi duyệt đề xuất`);
  }
});
