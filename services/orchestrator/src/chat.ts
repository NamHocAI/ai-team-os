import { createHash, randomUUID } from 'node:crypto';
import type { Express, NextFunction, Request, Response } from 'express';
import type {
  AgentMemory, AgentMemoryEntry, ChatAction, ChatAttachment, ChatActivity, ChatAgent, ChatBoard, ChatMessage, ChatOutcome, ChatThread,
  ChatUpdate, Playbook, PlaybookStage, ProviderName, TeamBlueprint, TeamFormation, WorkOrder,
} from '../../../packages/contracts/src/index.js';
import { getRoleSkills } from '../../../packages/skills/src/roleSkills.js';
import { compileTeamProposal, isCodeRequest } from './orchestrator.js';
import { LocalRecordStore, ProposalStore, replaceProposalStep } from './proposalStore.js';
import { SkillLearningError, updateSkillLearning } from './skillLearning.js';
import { fileSlug, isTeamRequest, templateBrain } from './teamFormation.js';
// Role labels from saved teams are stored in English; reuse the app's Vietnamese copy for agent messages.
import { translate } from '../../../apps/web/src/uiCopy.js';
import type { CoordinatorBrain } from './teamFormation.js';
import { createWorkOrder, readBrief, runChain, teamSummary } from './workOrders.js';
import { cleanAttachmentName, maxAttachmentsPerMessage } from './attachments.js';
import type { AttachmentStore } from './attachments.js';

const coordinator: ChatAgent = { id: 'coordinator', label: 'Điều phối viên', skills: [] };
const devSkill = 'code_review.execute';
const marketingSkill = 'marketing.draft';
const sectionLabel = /^[ \t]*(?:\d+[.)][ \t]*)?(dev|marketing)[ \t]*:[ \t]*/im;

function teamAgentId(teamId: string, roleId: string) {
  return `${teamId}:${roleId}`;
}

function agentRoster(teams: TeamBlueprint[]): ChatAgent[] {
  return [coordinator, ...teams.flatMap(team => team.roles.map((role): ChatAgent => ({
    id: teamAgentId(team.id, role.id),
    label: role.label,
    teamId: team.id,
    teamLabel: teamSummary(team).label,
    responsibility: role.responsibility,
    ...(role.rules?.length ? { rules: role.rules } : {}),
    routingRole: role.skillIds ? undefined
      : role.id === 'builder' && isCodeRequest(team.request) && team.steps.some(step => step.skillId === devSkill)
        ? 'dev' : role.id === 'planner' && team.steps.some(step => step.skillId === marketingSkill) ? 'marketing' : undefined,
    skills: getRoleSkills(team, role).sort((left, right) => Number(right.id === devSkill) - Number(left.id === devSkill)),
  })))];
}

class ChatError extends Error {
  constructor(readonly status: number, readonly code: string) { super(code); }
}

function parseCoordination(text: string) {
  const labels = Array.from(text.matchAll(new RegExp(sectionLabel, 'gim')));
  if (labels.length !== 2 || labels[0][1].toLowerCase() === labels[1][1].toLowerCase()) return;
  const context = text.slice(0, labels[0].index).trim();
  const first = text.slice(labels[0].index! + labels[0][0].length, labels[1].index).trim();
  const second = text.slice(labels[1].index! + labels[1][0].length).trim();
  if (!first || !second) return;
  const brief = labels[0][1].toLowerCase() === 'dev' ? { dev: first, marketing: second } : { dev: second, marketing: first };
  return context ? { dev: `${context}\n\n${brief.dev}`, marketing: `${context}\n\n${brief.marketing}` } : brief;
}

function validateAction(value: unknown): ChatAction {
  if (value && typeof value === 'object' && 'kind' in value) {
    if (value.kind === 'coordinate') {
      const { devMemberId, marketingMemberId } = value as Record<string, unknown>;
      if ((devMemberId !== undefined && typeof devMemberId !== 'string')
        || (marketingMemberId !== undefined && typeof marketingMemberId !== 'string')) throw new ChatError(400, 'INVALID_CHAT_ACTION');
      return { kind: value.kind, devMemberId, marketingMemberId };
    }
    if (value.kind === 'form_team' || value.kind === 'run_playbook') return { kind: value.kind };
    if (value.kind === 'supplement' && 'orderId' in value && typeof value.orderId === 'string') {
      return { kind: value.kind, orderId: value.orderId };
    }
    if ((value.kind === 'assign' || value.kind === 'feedback') &&
      'memberId' in value && typeof value.memberId === 'string' &&
      'stepIndex' in value && typeof value.stepIndex === 'number' && Number.isSafeInteger(value.stepIndex)) {
      return { kind: value.kind, memberId: value.memberId, stepIndex: value.stepIndex };
    }
  }
  throw new ChatError(400, 'INVALID_CHAT_ACTION');
}

function receivedMessage(thread: ChatThread, message?: ChatMessage): ChatOutcome {
  const pictures = message?.attachments?.length ?? 0;
  if (pictures && !message?.text) {
    const onlyImages = message!.attachments!.every(item => item.kind === 'image');
    const what = onlyImages ? `${pictures} ảnh` : `${pictures} tệp`;
    return { kind: 'note', text: `Đã nhận ${what}. Gửi kèm vài chữ mô tả khi muốn giao việc, bổ sung yêu cầu hoặc lập nhóm dựa trên ${onlyImages ? 'ảnh' : 'tệp'} này.` };
  }
  return { kind: 'note', text: thread.memberIds.includes(coordinator.id)
    ? 'Đã nhận tin nhắn. Dùng hai nhãn Dev: và Marketing: để điều phối liên đội, hoặc nhờ mình lập nhóm, ví dụ "Tạo nhóm marketing cho sản phẩm SaaS của tôi".'
    : 'Đã nhận tin nhắn. Bạn có thể giao việc hoặc góp ý skill từ nội dung này.' };
}

function isApplied(outcome: ChatOutcome | undefined) {
  return outcome?.kind === 'work' || outcome?.kind === 'feedback' || outcome?.kind === 'supplement' || outcome?.kind === 'team_formed';
}

function normalizeText(text: string) {
  return text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd');
}

function isRecallRequest(text: string) {
  return /\b(tiep tuc|lam tiep|dang do|con do|tien do|den dau|continue|resume)\b/.test(normalizeText(text));
}

function short(text: string, limit = 160) {
  const value = text.replace(/\s+/g, ' ').trim();
  return value.length > limit ? `${value.slice(0, limit - 1)}…` : value;
}

/** Message inputs plus its files, in the form work orders carry through every hand-off. */
function workInputs(message: ChatMessage) {
  return [...message.inputs, ...(message.attachments ?? []).map(item => `attachment:${item.id}:${item.kind} ${item.name}`)];
}

function defaultAction(thread: ChatThread, text: string): ChatAction | undefined {
  if (!thread.memberIds.includes(coordinator.id)) return;
  if (sectionLabel.test(text)) return { kind: 'coordinate' };
  if (isTeamRequest(text)) return { kind: 'form_team' };
}

function feedbackKey(threadId: string, messageId: string) {
  return createHash('sha256').update(`${threadId}:${messageId}`).digest('hex');
}

function formationIds(threadId: string, messageId: string) {
  const key = createHash('sha256').update(`${threadId}:${messageId}`).digest('hex').slice(0, 24);
  return { teamId: `team-${key}`, groupId: `group-${key}` };
}

const sameAction = (left: ChatAction, right: ChatAction) => JSON.stringify(left) === JSON.stringify(right);

type PreparedAction = ChatOutcome | { commit: () => ChatOutcome; routing?: ChatMessage['routing'] };

export function registerChat(app: Express, proposals: ProposalStore, orders: LocalRecordStore<WorkOrder>,
  threads: LocalRecordStore<ChatThread>, providers: ProviderName[], brain: CoordinatorBrain = templateBrain,
  attachments?: AttachmentStore) {
  const path = '/api/chat';
  const allAgents = () => agentRoster(proposals.all());
  const threadOrders = (threadId: string) => orders.all().filter(item => item.chat?.threadId === threadId);
  const agentLabel = (id: string | undefined, roster: ChatAgent[]) => translate(roster.find(agent => agent.id === id)?.label ?? 'đồng đội');

  function membersFor(thread: ChatThread, work: WorkOrder[]) {
    return [...new Set([...thread.memberIds, ...work.map(item => item.chat!.assignee.id)])];
  }

  function viewThread(thread: ChatThread, work: WorkOrder[]): ChatThread {
    const memberIds = membersFor(thread, work);
    const messages = thread.messages.map(message => {
      const outcome = outcomeFor(thread, message, work) ?? (!message.action && !message.author ? receivedMessage(thread, message) : undefined);
      if (outcome?.kind !== 'team_proposal') return { ...message, outcome };
      const { teamId } = formationIds(thread.id, message.messageId);
      const members = outcome.formation.members.map(member => member.newRole
        ? { ...member, newAgentId: teamAgentId(teamId, member.key) }
        : member);
      return { ...message, outcome: { ...outcome, formation: { ...outcome.formation, members } } };
    });
    return { ...thread, messages, memberIds, kind: memberIds.length > 1 ? 'group' : thread.kind,
      ...(thread.playbook ? { activity: activityFor(thread, work) } : {}) };
  }

  function stageRank(thread: ChatThread, order: WorkOrder) {
    const index = thread.playbook?.stages.findIndex(stage => stage.id === order.chat?.stageId) ?? -1;
    return index >= 0 ? index : Number(!!order.dependsOn);
  }

  /** Builds one work order per playbook stage, chained by dependsOn, and settles the simulated stages. */
  /** Readable names for brief inputs, turning file references into their file names. */
  function inputLines(inputs: string[]) {
    return inputs.map(input => {
      const file = input.match(/^attachment:[a-f0-9]{64}(?::\w+)? (.*)$/);
      return file ? `Tệp: ${file[1]}` : input;
    });
  }

  /**
   * The file an agent sends when its stage is done. The content is simulated; it is stored and served like
   * any file the user sends, so it can travel through hand-offs. Approval gates are the user's decision and get none.
   */
  function stageDeliverable(thread: ChatThread, stage: PlaybookStage, owner: ChatAgent, brief: { request: string; inputs: string[] },
    nextLabel: string): ChatAttachment | undefined {
    if (!attachments || stage.gate) return;
    const name = stage.deliverable?.name ?? `${fileSlug(stage.label)}.md`;
    const references = inputLines(brief.inputs);
    const body = stage.deliverable?.body !== undefined
      ? `\ufeff${stage.deliverable.body}\n`
      : [`# ${stage.label}`, '', `- Nhóm: ${thread.title}`, `- Người thực hiện: ${translate(owner.label)}`, `- Skill: ${stage.skillId}`, '',
        '## Brief', '', brief.request, ...(references.length ? ['', '## Tham chiếu', '', ...references.map(line => `- ${line}`)] : []), '',
        '## Kết quả (mô phỏng)', '', stage.simulatedResult, '', '## Bàn giao', '', `Chuyển cho: ${nextLabel}.`, '',
        '_Tệp do agent tạo trong chế độ mô phỏng. Nội dung là kết quả soạn sẵn, chưa phải sản phẩm thật._', ''].join('\n');
    return { ...attachments.put(Buffer.from(body, 'utf8')), name };
  }

  function prepareRun(thread: ChatThread, messageId: string, brief: { request: string; inputs: string[] }) {
    if (!thread.playbook) throw new ChatError(400, 'CHAT_PLAYBOOK_REQUIRED');
    const roster = allAgents();
    const created: WorkOrder[] = [];
    const stages = thread.playbook.stages;
    for (const [index, stage] of stages.entries()) {
      const team = proposals.get(stage.teamId);
      const owner = roster.find(agent => agent.id === stage.ownerId);
      if (!team?.steps[stage.stepIndex] || !owner) throw new ChatError(409, 'CHAT_PLAYBOOK_CHANGED');
      const previous = created.at(-1);
      const next = stages[index + 1];
      const deliverable = stageDeliverable(thread, stage, owner, brief, next ? agentLabel(next.ownerId, roster) : 'bạn duyệt');
      created.push(createWorkOrder(team, brief, `chat:${thread.id}:${messageId}:${stage.id}`, {
        chat: { threadId: thread.id, messageId, assignee: owner, skillId: stage.skillId, stageId: stage.id, stageLabel: stage.label,
          simulatedResult: stage.simulatedResult, ...(stage.needs?.length ? { needs: stage.needs } : {}),
          ...(deliverable ? { deliverable } : {}),
          reason: `${translate(owner.label)} phụ trách "${stage.label}" với skill ${stage.skillId} theo quy trình của nhóm.` },
        ...(previous ? { dependsOn: previous.id } : {}),
      }, { index: stage.stepIndex, label: stage.label, gate: Boolean(stage.gate) }));
    }
    const settled = runChain(orders.all(), created, new Date().toISOString());
    return created.map(order => settled.get(order.id) ?? order);
  }

  function activityFor(thread: ChatThread, work: WorkOrder[]): ChatActivity[] {
    const roster = allAgents();
    const events: (ChatActivity & { seq: number })[] = [];
    // Stages that settle in the same instant share a timestamp, so walk each run in stage order to keep ties readable.
    const runStart = new Map<string, string>();
    for (const order of work) {
      const run = order.chat?.messageId ?? '';
      const started = order.attempts[0].startedAt;
      if (!runStart.has(run) || started < runStart.get(run)!) runStart.set(run, started);
    }
    const ordered = [...work].sort((left, right) => {
      const leftRun = left.chat?.messageId ?? '';
      const rightRun = right.chat?.messageId ?? '';
      return (runStart.get(leftRun) ?? '').localeCompare(runStart.get(rightRun) ?? '') || leftRun.localeCompare(rightRun)
        || stageRank(thread, left) - stageRank(thread, right);
    });
    for (const order of ordered) {
      const chat = order.chat;
      if (!chat?.stageId || order.attempts[0].status === 'waiting_dependency') continue;
      const stage = chat.stageLabel ?? chat.skillId;
      const push = (kind: ChatActivity['kind'], at: string, text: string, suffix = '', files?: ChatAttachment[]) => events.push({
        id: `${order.id}:${kind}${suffix}`, at, author: chat.assignee.id, orderId: order.id, kind, text, seq: events.length,
        ...(files?.length ? { attachments: files } : {}),
      });
      push('started', order.attempts[0].startedAt, order.handoff
        ? order.handoff.fromAgent === chat.assignee.id
          ? `Xong phần trước, mình chuyển sang "${stage}".`
          : `Đã nhận bàn giao từ ${agentLabel(order.handoff.fromAgent, roster)}. Mình bắt đầu "${stage}".`
        : `Mình bắt đầu "${stage}".`);
      order.attempts.forEach((attempt, index) => {
        for (const item of attempt.requests ?? []) {
          if (item.providedAt) push('input_received', item.providedAt,
            `Đã nhận ${item.label}${item.sensitive ? ' (chỉ ghi nhận đã cung cấp, không lưu giá trị)' : ''}.`, `:${index}:${item.id}`);
        }
        attempt.decisions.forEach((decision, step) => {
          if (decision.decision === 'changes_requested') push('waiting_approval', decision.at,
            `Bạn yêu cầu sửa "${stage}": ${short(decision.note ?? '')}`, `:${index}:${step}`);
        });
      });
      const last = order.attempts.at(-1)!;
      const provided = (last.requests ?? []).map(item => item.providedAt).filter((at): at is string => Boolean(at)).sort().at(-1);
      if (last.status === 'waiting_input') {
        const pending = (last.requests ?? []).filter(item => !item.providedAt).map(item => item.label);
        push('waiting_input', last.startedAt, `Mình cần bạn cung cấp: ${pending.join(', ')}. Có thông tin là mình làm tiếp ngay.`);
      } else if (last.status === 'awaiting_approval') {
        push('waiting_approval', provided ?? last.startedAt, `"${stage}" đã sẵn sàng, đang chờ bạn duyệt.`, ':gate');
      } else if (last.status === 'completed') {
        const next = work.find(item => item.dependsOn === order.id);
        push('completed', last.decisions.at(-1)?.at ?? provided ?? last.startedAt, `Xong "${stage}": ${short(last.result ?? '', 220)}${next?.chat
          ? ` Chuyển cho ${agentLabel(next.chat.assignee.id, roster)} kèm brief, tham chiếu và kết quả.`
          : ' Đã hoàn tất quy trình, kết quả gửi lại cho bạn.'}`, '', chat.deliverable ? [chat.deliverable] : undefined);
      }
    }
    return events.sort((left, right) => left.at.localeCompare(right.at) || left.seq - right.seq).map(({ seq: _seq, ...event }) => event);
  }

  function memoryFor(agentId: string): AgentMemory {
    const roster = allAgents();
    const work = orders.all().filter(order => order.chat);
    const saved = threads.all();
    const titleOf = (id: string) => saved.find(thread => thread.id === id)?.title ?? 'hội thoại';
    const entries: AgentMemoryEntry[] = [];
    const open: string[] = [];
    for (const order of work.filter(item => item.chat!.assignee.id === agentId)) {
      const chat = order.chat!;
      const first = order.attempts[0];
      const last = order.attempts.at(-1)!;
      const what = chat.stageLabel ?? chat.skillId;
      const where = titleOf(chat.threadId);
      const link = { threadId: chat.threadId, orderId: order.id };
      if (last.status !== 'completed') open.push(order.id);
      if (first.status === 'waiting_dependency') {
        entries.push({ ...link, at: order.updatedAt, kind: 'waiting', text: `Chờ đồng đội bàn giao để làm "${what}" trong ${where}.` });
        continue;
      }
      entries.push({ ...link, at: first.startedAt, kind: 'assigned', text: `Nhận "${what}" trong ${where}: ${short(first.request)}` });
      if (order.handoff && order.handoff.fromAgent !== agentId) entries.push({ ...link, at: order.handoff.at, kind: 'handoff_received', agentId: order.handoff.fromAgent,
        text: `Nhận bàn giao từ ${agentLabel(order.handoff.fromAgent, roster)}${order.handoff.fromStage ? ` (${order.handoff.fromStage})` : ''}: ${short(order.handoff.result)}` });
      if (last.status === 'completed') {
        entries.push({ ...link, at: last.decisions.at(-1)?.at ?? last.startedAt, kind: 'completed',
          text: `Đã xong "${what}": ${short(last.result ?? 'đã duyệt')}${chat.deliverable ? ` Đã gửi tệp ${chat.deliverable.name}.` : ''}` });
      } else if (last.status === 'waiting_input') {
        const pending = (last.requests ?? []).filter(item => !item.providedAt).map(item => item.label);
        entries.push({ ...link, at: last.startedAt, kind: 'waiting', text: `Đang chờ bạn cung cấp ${pending.join(', ')} cho "${what}".` });
      } else if (last.status === 'awaiting_approval') {
        entries.push({ ...link, at: last.startedAt, kind: 'waiting', text: `"${what}" đang chờ bạn duyệt.` });
      } else {
        entries.push({ ...link, at: last.decisions.at(-1)?.at ?? last.startedAt, kind: 'waiting',
          text: `Bạn yêu cầu sửa "${what}": ${short(last.decisions.at(-1)?.note ?? '')}` });
      }
      for (const next of work.filter(item => item.dependsOn === order.id && item.handoff)) {
        entries.push({ ...link, at: next.handoff!.at, kind: 'handoff_sent', agentId: next.chat!.assignee.id,
          text: `Đã chuyển kết quả "${what}" cho ${agentLabel(next.chat!.assignee.id, roster)}.` });
      }
    }
    for (const thread of saved) {
      const shared = work.filter(order => order.chat!.threadId === thread.id);
      if (thread.kind !== 'group' || !membersFor(thread, shared).includes(agentId)) continue;
      const rules = thread.profiles?.[agentId]?.rules ?? roster.find(agent => agent.id === agentId)?.rules ?? [];
      entries.push({ threadId: thread.id, at: thread.messages[0]?.at ?? thread.updatedAt, kind: 'membership',
        text: `Thành viên ${thread.title}${rules.length ? `. Quy tắc trong nhóm: ${rules.join('; ')}` : ''}.` });
      for (const order of shared.filter(item => item.chat!.assignee.id !== agentId)) {
        const last = order.attempts.at(-1)!;
        if (last.status !== 'completed' || !last.result) continue;
        entries.push({ threadId: thread.id, orderId: order.id, agentId: order.chat!.assignee.id, kind: 'teammate',
          at: last.decisions.at(-1)?.at ?? last.startedAt,
          text: `${agentLabel(order.chat!.assignee.id, roster)} đã xong "${order.chat!.stageLabel ?? order.chat!.skillId}": ${short(last.result)}` });
      }
    }
    const agent = roster.find(item => item.id === agentId);
    const team = agent?.teamId ? proposals.get(agent.teamId) : undefined;
    for (const skill of team ? agent!.skills : []) {
      for (const version of team!.steps[skill.index]?.skillLearning?.versions ?? []) {
        for (const item of version.feedback.filter(entry => entry.source === 'user')) {
          entries.push({ at: version.createdAt, kind: 'feedback', text: `Góp ý cho ${skill.id} (bản ${version.version}): ${short(item.message)}` });
        }
      }
    }
    entries.sort((left, right) => right.at.localeCompare(left.at));
    return { agentId, open, entries: entries.slice(0, 60) };
  }

  function recallFor(agentId: string): ChatOutcome {
    const roster = allAgents();
    const memory = memoryFor(agentId);
    const all = orders.all();
    const saved = threads.all();
    const openOrders = memory.open.flatMap(id => all.filter(order => order.id === id));
    if (!openOrders.length) {
      const latest = memory.entries.find(entry => entry.kind === 'completed');
      return { kind: 'recall', orderIds: [], text: latest
        ? `Mình không còn việc nào đang dở. Việc gần nhất: ${latest.text}`
        : 'Mình chưa có việc nào đang dở. Bạn có thể giao việc mới cho mình.' };
    }
    const lines = ['Mình nhớ các việc đang dở:'];
    for (const order of openOrders) {
      const chat = order.chat!;
      const last = order.attempts.at(-1)!;
      const where = saved.find(thread => thread.id === chat.threadId)?.title ?? 'hội thoại';
      const previous = all.find(item => item.id === order.dependsOn);
      const state = last.status === 'waiting_dependency'
        ? `đang chờ ${agentLabel(previous?.chat?.assignee.id, roster)} bàn giao`
        : last.status === 'waiting_input'
          ? `cần bạn cung cấp ${(last.requests ?? []).filter(item => !item.providedAt).map(item => item.label).join(', ')}`
          : last.status === 'awaiting_approval' ? 'đang chờ bạn duyệt' : 'bạn đã yêu cầu sửa, mình chờ bản brief mới';
      lines.push(`• "${chat.stageLabel ?? chat.skillId}" trong ${where}: ${state}.`);
      const thread = saved.find(item => item.id === chat.threadId);
      const done = all.filter(item => item.chat?.threadId === chat.threadId && item.chat.messageId === chat.messageId
        && item.chat.assignee.id !== agentId && item.attempts.at(-1)?.status === 'completed')
        .sort((left, right) => (thread ? stageRank(thread, left) - stageRank(thread, right) : 0));
      if (done.length) lines.push(`  Đồng đội đã làm: ${done.map(item =>
        `${agentLabel(item.chat!.assignee.id, roster)} xong "${item.chat!.stageLabel ?? item.chat!.skillId}"`).join('; ')}.`);
      if (order.handoff) lines.push(order.handoff.fromAgent === agentId
        ? `  Phần trước của mình: ${short(order.handoff.result, 120)}`
        : `  Mình đã nhận từ ${agentLabel(order.handoff.fromAgent, roster)}: ${short(order.handoff.result, 120)}`);
    }
    return { kind: 'recall', text: lines.join('\n'), orderIds: openOrders.map(order => order.id) };
  }

  function view(thread: ChatThread): ChatUpdate {
    const work = threadOrders(thread.id);
    return { thread: viewThread(thread, work), orders: work };
  }

  function plan(thread: ChatThread, message: ChatMessage, roster: ChatAgent[], action: Extract<ChatAction, { kind: 'coordinate' }>): PreparedAction {
    if (!thread.memberIds.includes(coordinator.id)) throw new ChatError(400, 'CHAT_COORDINATOR_REQUIRED');
    const brief = parseCoordination(message.text);
    if (!brief) return { kind: 'blocked', reason: 'format',
      nextStep: 'Gửi yêu cầu có đúng một phần Dev: và một phần Marketing:. Đặt mỗi nhãn ở đầu dòng và viết yêu cầu sau nhãn.' };
    const candidates = (role: 'dev' | 'marketing', selectedId?: string) => {
      const qualified = roster.filter(agent => agent.routingRole === role);
      if (selectedId) {
        const selected = qualified.find(agent => agent.id === selectedId);
        if (!selected) throw new ChatError(400, 'CHAT_SKILL_NOT_FOUND');
        return [selected];
      }
      const members = qualified.filter(agent => thread.memberIds.includes(agent.id));
      return members.length ? members : qualified;
    };
    const devs = candidates('dev', message.routing?.devMemberId ?? action.devMemberId);
    const marketers = candidates('marketing', message.routing?.marketingMemberId ?? action.marketingMemberId);
    if (!devs.length || !marketers.length) {
      const missing: ('dev' | 'marketing')[] = [];
      if (!devs.length) missing.push('dev');
      if (!marketers.length) missing.push('marketing');
      const labels = missing.map(kind => kind === 'dev' ? `Dev (${devSkill})` : `Marketing (${marketingSkill})`);
      return { kind: 'blocked', reason: 'missing_skill', missing,
        nextStep: `Thiếu agent có skill ${labels.join(' và ')}. Lưu đội phù hợp rồi thử điều phối lại.` };
    }
    if (devs.length > 1 || marketers.length > 1) {
      return { kind: 'blocked', reason: 'choose_agent', nextStep: 'Có nhiều agent phù hợp. Chọn người nhận cho từng phần để tiếp tục.',
        candidates: { dev: devs.map(agent => agent.id), marketing: marketers.map(agent => agent.id) } };
    }
    const source = linkedOrder(thread, message, devs[0], devSkill, brief.dev);
    const target = linkedOrder(thread, message, marketers[0], marketingSkill, brief.marketing, source.id);
    return {
      routing: { devMemberId: devs[0].id, marketingMemberId: marketers[0].id },
      commit() {
        orders.saveMany([source, target]);
        return { kind: 'work', orderIds: [source.id, target.id] };
      },
    };
  }

  function linkedOrder(thread: ChatThread, message: ChatMessage, agent: ChatAgent, skillId: string, request: string, dependsOn?: string) {
    const team = proposals.get(agent.teamId!)!;
    // Use a namespace disjoint from caller-supplied work request IDs.
    const id = `chat:${thread.id}:${message.messageId}:${dependsOn ? 'next' : 'first'}`;
    return createWorkOrder(team, { request, inputs: workInputs(message) }, id, {
      chat: { threadId: thread.id, messageId: message.messageId, assignee: agent, skillId,
        reason: `Đội ${agent.teamLabel} có skill ${skillId} gắn với vai trò ${agent.label}.` },
      ...(dependsOn ? { dependsOn } : {}),
    });
  }

  function outcomeFor(thread: ChatThread, message: ChatMessage, work: WorkOrder[]): ChatOutcome | undefined {
    if (isApplied(message.outcome) || (message.action && message.outcome)) return message.outcome;
    const existing = work.filter(order => order.chat?.messageId === message.messageId);
    if (existing.length) {
      return { kind: 'work', orderIds: existing.sort((left, right) => stageRank(thread, left) - stageRank(thread, right)).map(order => order.id) };
    }
    const supplement = work.find(order => order.additions?.some(item => item.messageId === message.messageId));
    if (supplement) return { kind: 'supplement', orderId: supplement.id };
    if (!message.action || message.action.kind === 'feedback') {
      const feedbackId = feedbackKey(thread.id, message.messageId);
      for (const team of proposals.all()) {
        for (const [stepIndex, step] of team.steps.entries()) {
          const saved = step.skillLearning?.versions.find(version => version.feedback.some(item => item.requestId === feedbackId));
          if (saved) return { kind: 'feedback', teamId: team.id, stepIndex, skillId: step.skillId, version: saved.version };
        }
      }
    }
    return message.outcome;
  }

  function matchesOutcome(action: ChatAction, outcome: ChatOutcome, work: WorkOrder[]) {
    if (outcome.kind === 'team_formed' || outcome.kind === 'team_proposal') return action.kind === 'form_team';
    if (action.kind === 'run_playbook') {
      return outcome.kind === 'work' && work.some(order => order.id === outcome.orderIds[0] && order.chat?.stageId);
    }
    if (outcome.kind === 'supplement') return action.kind === 'supplement' && action.orderId === outcome.orderId;
    if (outcome.kind === 'feedback' && action.kind === 'feedback') {
      return action.stepIndex === outcome.stepIndex && allAgents().some(agent => agent.id === action.memberId &&
        agent.teamId === outcome.teamId && agent.skills.some(skill => skill.index === outcome.stepIndex));
    }
    if (outcome.kind !== 'work') return false;
    const source = work.find(order => order.id === outcome.orderIds[0]);
    const target = work.find(order => order.id === outcome.orderIds[1]);
    if (action.kind === 'coordinate') return Boolean(target &&
      (!action.devMemberId || source?.chat?.assignee.id === action.devMemberId) &&
      (!action.marketingMemberId || target.chat?.assignee.id === action.marketingMemberId));
    return action.kind === 'assign' && !target && source?.chat?.assignee.id === action.memberId &&
      source.steps[action.stepIndex]?.skillId === source.chat.skillId;
  }

  function prepareAction(thread: ChatThread, message: ChatMessage, action: ChatAction, work: WorkOrder[]): PreparedAction {
    const roster = allAgents();
    const membership = membersFor(thread, work);
    if (action.kind === 'coordinate') return plan({ ...thread, memberIds: membership }, message, roster, action);
    if (action.kind === 'form_team') {
      if (!membership.includes(coordinator.id)) throw new ChatError(400, 'CHAT_COORDINATOR_REQUIRED');
      const proposal = brain.proposeTeam(message.text, roster, membership);
      return 'blocked' in proposal ? { kind: 'blocked', reason: 'template', nextStep: proposal.blocked }
        : { kind: 'team_proposal', formation: proposal };
    }
    if (action.kind === 'run_playbook') {
      const created = prepareRun(thread, message.messageId, { request: message.text, inputs: workInputs(message) });
      return { commit() {
        orders.saveMany(created);
        return { kind: 'work', orderIds: created.map(order => order.id) };
      } };
    }
    if (action.kind === 'supplement') {
      const order = work.find(item => item.id === action.orderId);
      if (!order || order.attempts.at(-1)?.status === 'completed') throw new ChatError(409, 'CHAT_WORK_CLOSED');
      const { messageId, text, at } = message;
      const inputs = workInputs(message);
      return { commit() {
        orders.save({ ...order, additions: [...(order.additions ?? []), { messageId, text, inputs, at }],
          revision: order.revision + 1, updatedAt: new Date().toISOString() });
        return { kind: 'supplement', orderId: order.id };
      } };
    }
    const agent = roster.find(item => item.id === action.memberId && membership.includes(item.id));
    const skill = agent?.skills.find(item => item.index === action.stepIndex);
    const team = agent?.teamId && proposals.get(agent.teamId);
    if (!agent || !skill || !team) throw new ChatError(400, 'CHAT_SKILL_NOT_FOUND');
    if (action.kind === 'assign') {
      return { commit() {
        const order = orders.save(linkedOrder(thread, message, agent, skill.id, message.text));
        return { kind: 'work', orderIds: [order.id] };
      } };
    }
    const step = updateSkillLearning(team.steps[skill.index], 'feedback', {
      message: message.text, requestId: feedbackKey(thread.id, message.messageId),
    });
    const version = step.skillLearning!.versions.at(-1)!;
    return { commit() {
      proposals.save(replaceProposalStep(team, skill.index, step));
      return { kind: 'feedback', teamId: team.id, stepIndex: skill.index, skillId: skill.id, version: version.version };
    } };
  }

  function applyAction(thread: ChatThread, message: ChatMessage, action: ChatAction): ChatThread {
    const work = threadOrders(thread.id);
    const outcome = outcomeFor(thread, message, work);
    const pending = !!message.action && !message.outcome;
    if (outcome && isApplied(outcome)) {
      if (message.action ? !sameAction(message.action, action) : !matchesOutcome(action, outcome, work)) {
        throw new ChatError(409, 'CHAT_ACTION_CONFLICT');
      }
      return thread;
    }
    if (pending && !sameAction(message.action!, action)) throw new ChatError(409, 'CHAT_ACTION_CONFLICT');
    let prepared: PreparedAction;
    try {
      prepared = prepareAction(thread, message, action, work);
    } catch (error) {
      if (pending && (error instanceof ChatError || error instanceof SkillLearningError)) {
        saveMessage(thread, { ...message, action: undefined, routing: undefined, outcome: { kind: 'note', text:
          'Yêu cầu đang chờ chưa được thực hiện vì đích đã thay đổi. Bạn có thể chọn thao tác mới từ tin nhắn này.' } });
      }
      throw error;
    }
    if (!('commit' in prepared)) return saveMessage(thread, { ...message, action, routing: undefined, outcome: prepared });
    const journal = { ...message, action, routing: prepared.routing, outcome: undefined };
    const saved = pending && (!prepared.routing || message.routing) ? thread : saveMessage(thread, journal);
    return saveMessage(saved, { ...journal, outcome: prepared.commit() });
  }

  function readAttachments(value: unknown): NonNullable<ChatMessage['attachments']> {
    if (value === undefined) return [];
    if (!Array.isArray(value) || value.length > maxAttachmentsPerMessage) throw new ChatError(400, 'INVALID_CHAT_ATTACHMENTS');
    if (value.length && !attachments) throw new ChatError(503, 'CHAT_ATTACHMENTS_UNAVAILABLE');
    const seen = new Set<string>();
    return value.map(item => {
      const id = item && typeof item === 'object' && 'id' in item && typeof item.id === 'string' ? item.id : '';
      const stored = attachments!.describe(id);
      if (!stored || seen.has(id)) throw new ChatError(400, 'INVALID_CHAT_ATTACHMENTS');
      seen.add(id);
      return { ...stored, name: cleanAttachmentName(item.name) };
    });
  }

  function saveMessage(thread: ChatThread, message: ChatMessage) {
    const messages = thread.messages.some(item => item.messageId === message.messageId)
      ? thread.messages.map(item => item.messageId === message.messageId ? message : item) : [...thread.messages, message];
    return threads.save({ ...thread, messages, updatedAt: new Date().toISOString() });
  }

  app.use(path, (request, response, next) => {
    response.set('cache-control', 'no-store');
    if (request.method === 'POST' && !request.is('application/json')) throw new ChatError(415, 'INVALID_CHAT_CONTENT_TYPE');
    next();
  });
  app.get(path, (_request, response) => {
    const saved = threads.all();
    const work = orders.all().filter(order => order.chat);
    response.json({
      agents: allAgents(), orders: work, threads: saved.map(thread => viewThread(thread, work.filter(order => order.chat!.threadId === thread.id))),
    } satisfies ChatBoard);
  });
  app.post(`${path}/team-templates/:kind`, (request, response) => {
    const { kind } = request.params;
    if (kind !== 'dev' && kind !== 'marketing') throw new ChatError(404, 'CHAT_TEMPLATE_NOT_FOUND');
    const saved = proposals.all().find(team => kind === 'dev'
      ? isCodeRequest(team.request) && team.roles.some(role => role.id === 'builder') && team.steps.some(step => step.skillId === devSkill)
      : team.preset === 'marketing');
    if (saved) {
      response.json(saved);
      return;
    }
    const team = compileTeamProposal(kind === 'dev' ? 'Dev · triển khai code' : 'Marketing', providers);
    if (kind === 'marketing') {
      team.preset = 'marketing';
      team.roles[0] = { ...team.roles[0], label: 'Chuyên viên nội dung', responsibility: 'Soạn bản nháp từ brief và kết quả Dev' };
      team.steps.splice(2, 0, {
        state: 'execute', label: 'Soạn bản nháp nội dung', skillId: marketingSkill, location: 'local',
        localRequired: true, approvalRequired: false, skillSource: { kind: 'built_in', status: 'available' },
      }, {
        state: 'verify', label: 'Đối chiếu bản nháp với kết quả Dev', skillId: 'marketing.verify', location: 'local',
        localRequired: true, approvalRequired: false, skillSource: { kind: 'built_in', status: 'available' },
      }, {
        state: 'review', label: 'Rà soát thông tin trước khi duyệt', skillId: 'marketing.review', location: 'local',
        localRequired: true, approvalRequired: false, skillSource: { kind: 'built_in', status: 'available' },
      });
      team.steps[5] = { ...team.steps[5], label: 'Duyệt nội dung nội bộ', gate: 'MARKETING_DRAFT_APPROVAL' };
      team.estimatedUsage = { ...team.estimatedUsage, agentTurns: team.steps.length };
    }
    response.status(201).json(proposals.save(team));
  });
  app.post(`${path}/threads`, (request, response) => {
    const { memberIds, title: rawTitle } = request.body ?? {};
    const title = typeof rawTitle === 'string' ? rawTitle.trim() : '';
    const agents = allAgents();
    if ((rawTitle !== undefined && typeof rawTitle !== 'string') || title.length > 100 ||
      !Array.isArray(memberIds) || !memberIds.length || memberIds.length > 12 ||
      new Set(memberIds).size !== memberIds.length || memberIds.some(id => !agents.some(agent => agent.id === id)) ||
      (memberIds.length > 1 && !title) || (title && memberIds.length === 1 && memberIds[0] !== coordinator.id)) {
      throw new ChatError(400, 'INVALID_CHAT_MEMBERS');
    }
    if (!title) {
      const existing = threads.all().find(thread => thread.memberIds.length === 1 && thread.memberIds[0] === memberIds[0] && thread.kind === 'direct');
      if (existing) {
        response.json(view(existing).thread);
        return;
      }
    }
    const member = agents.find(agent => agent.id === memberIds[0])!;
    const thread: ChatThread = { id: randomUUID(), title: title || [member.label, member.teamLabel].filter(Boolean).join(' · '),
      kind: title ? 'group' : 'direct', memberIds, messages: [], updatedAt: new Date().toISOString() };
    response.status(201).json(threads.save(thread));
  });
  app.post(`${path}/threads/:id/members`, (request, response) => {
    const thread = threads.get(request.params.id);
    if (!thread) throw new ChatError(404, 'CHAT_THREAD_NOT_FOUND');
    const { memberIds } = request.body ?? {};
    const agents = allAgents();
    if (thread.kind !== 'group' || !Array.isArray(memberIds) || !memberIds.length || memberIds.length > 12 ||
      memberIds.some(id => typeof id !== 'string' || !agents.some(agent => agent.id === id))) {
      throw new ChatError(400, 'INVALID_CHAT_MEMBERS');
    }
    const current = membersFor(thread, threadOrders(thread.id));
    const added = [...new Set(memberIds as string[])].filter(id => !current.includes(id));
    if (current.length + added.length > 12) throw new ChatError(400, 'INVALID_CHAT_MEMBERS');
    // Retrying the same request is harmless: members already in the group are skipped.
    if (!added.length) {
      response.json(view(thread));
      return;
    }
    response.json(view(threads.save({ ...thread, memberIds: [...thread.memberIds, ...added], updatedAt: new Date().toISOString() })));
  });
  app.post(`${path}/threads/:id/messages`, (request, response) => {
    const thread = threads.get(request.params.id);
    if (!thread) throw new ChatError(404, 'CHAT_THREAD_NOT_FOUND');
    const body = request.body ?? {};
    const images = readAttachments(body.attachments);
    // A plain message may be just files; anything that becomes work still needs words.
    const imageOnly = images.length > 0 && typeof body.text === 'string' && !body.text.trim();
    const parsed = readBrief({ request: imageOnly ? '.' : body.text, inputs: body.inputs });
    const fields = parsed && (imageOnly ? { ...parsed, request: '' } : parsed);
    if (!fields || typeof body.id !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(body.id)) throw new ChatError(400, 'INVALID_CHAT_MESSAGE');
    const previous = thread.messages.find(item => item.messageId === body.id);
    if (previous && (previous.text !== fields.request || JSON.stringify(previous.inputs) !== JSON.stringify(fields.inputs)
      || JSON.stringify((previous.attachments ?? []).map(item => item.id)) !== JSON.stringify(images.map(item => item.id)))) {
      throw new ChatError(409, 'CHAT_MESSAGE_CONFLICT');
    }
    const message: ChatMessage = previous ?? { messageId: body.id, text: fields.request, inputs: fields.inputs, at: new Date().toISOString(),
      ...(images.length ? { attachments: images } : {}) };
    const action = body.action !== undefined ? validateAction(body.action) : defaultAction(thread, message.text);
    if (imageOnly && action) throw new ChatError(400, 'CHAT_TEXT_REQUIRED');
    if (previous?.outcome) {
      if (action && (previous.action ? !sameAction(previous.action, action)
        : !matchesOutcome(action, previous.outcome, threadOrders(thread.id)) &&
          !(action.kind === 'coordinate' && previous.outcome.kind === 'blocked'))) {
        throw new ChatError(409, 'CHAT_ACTION_CONFLICT');
      }
      response.json(view(thread));
      return;
    }
    if (action) {
      response.json(view(applyAction(thread, message, action)));
      return;
    }
    const solo = thread.kind === 'direct' && thread.memberIds.length === 1 && thread.memberIds[0] !== coordinator.id;
    const outcome = solo && isRecallRequest(message.text) ? recallFor(thread.memberIds[0]) : receivedMessage(thread, message);
    response.json(view(previous ? thread : saveMessage(thread, { ...message, outcome })));
  });
  app.post(`${path}/threads/:id/messages/:messageId/team`, (request, response) => {
    const thread = threads.get(request.params.id);
    const message = thread?.messages.find(item => item.messageId === request.params.messageId);
    if (!thread || !message) throw new ChatError(404, 'CHAT_MESSAGE_NOT_FOUND');
    const raw: unknown = request.body?.choices ?? {};
    if (!raw || typeof raw !== 'object' || Array.isArray(raw) || Object.values(raw).some(value => typeof value !== 'string')) {
      throw new ChatError(400, 'INVALID_TEAM_CHOICE');
    }
    const requested = raw as Record<string, string>;
    const formed = message.outcome;
    if (formed?.kind === 'team_formed') {
      if (Object.entries(requested).some(([key, value]) => formed.choices[key] !== value)) throw new ChatError(409, 'CHAT_TEAM_CHOICE_CONFLICT');
      const group = threads.get(formed.threadId);
      if (!group) throw new ChatError(404, 'CHAT_THREAD_NOT_FOUND');
      response.json(view(group));
      return;
    }
    if (formed?.kind !== 'team_proposal') throw new ChatError(409, 'CHAT_TEAM_PROPOSAL_REQUIRED');
    const formation = formed.formation;
    const roster = allAgents();
    const choices: Record<string, string> = {};
    for (const member of formation.members) {
      const choice = requested[member.key] ?? member.agentId ?? 'new';
      if (choice !== 'new' && !(member.candidates.includes(choice) && roster.some(agent => agent.id === choice))) {
        throw new ChatError(400, 'INVALID_TEAM_CHOICE');
      }
      choices[member.key] = choice;
    }
    if (Object.keys(requested).some(key => !(key in choices))) throw new ChatError(400, 'INVALID_TEAM_CHOICE');
    // Every id below is derived from the proposal message, so a retry or a second tab resumes the same team.
    const { teamId, groupId } = formationIds(thread.id, message.messageId);
    const newKeys = formation.members.filter(member => choices[member.key] === 'new').map(member => member.key).sort();
    let team = proposals.get(teamId);
    if (team && team.roles.map(role => role.id).sort().join() !== newKeys.join()) throw new ChatError(409, 'CHAT_TEAM_CHOICE_CONFLICT');
    if (!team) team = proposals.save(formationTeam(teamId, formation, choices));
    const group = threads.get(groupId) ?? threads.save(formationGroup(groupId, formation, team, choices, workInputs(message)));
    if (!orders.all().some(order => order.chat?.threadId === groupId && order.chat.messageId === 'kickoff')) {
      orders.saveMany(prepareRun(group, 'kickoff', { request: formation.goal, inputs: workInputs(message) }));
    }
    saveMessage(thread, { ...message, outcome: { kind: 'team_formed', threadId: groupId, teamId, choices } });
    response.json(view(group));
  });
  app.post(`${path}/threads/:id/members/:memberId/profile`, (request, response) => {
    const thread = threads.get(request.params.id);
    if (!thread) throw new ChatError(404, 'CHAT_THREAD_NOT_FOUND');
    const memberId = request.params.memberId;
    const agent = allAgents().find(item => item.id === memberId);
    if (thread.kind !== 'group' || !agent || !membersFor(thread, threadOrders(thread.id)).includes(memberId)) {
      throw new ChatError(404, 'CHAT_MEMBER_NOT_FOUND');
    }
    const { rules, skillIds } = request.body ?? {};
    const owned = new Set(agent.skills.map(skill => skill.id));
    if (!Array.isArray(rules) || rules.length > 10 || rules.some(rule => typeof rule !== 'string' || !rule.trim() || rule.length > 200)
      || !Array.isArray(skillIds) || new Set(skillIds).size !== skillIds.length
      || skillIds.some(id => typeof id !== 'string' || !owned.has(id))) {
      throw new ChatError(400, 'INVALID_MEMBER_PROFILE');
    }
    const profiles = { ...thread.profiles, [memberId]: { rules: rules.map((rule: string) => rule.trim()), skillIds: skillIds as string[] } };
    response.json(view(threads.save({ ...thread, profiles, updatedAt: new Date().toISOString() })));
  });
  app.get(`${path}/agents/:id/memory`, (request, response) => {
    if (!allAgents().some(agent => agent.id === request.params.id && agent.id !== coordinator.id)) throw new ChatError(404, 'CHAT_AGENT_NOT_FOUND');
    response.json(memoryFor(request.params.id));
  });

  function formationTeam(id: string, formation: TeamFormation, choices: Record<string, string>): TeamBlueprint {
    const provider = providers.includes('codex') ? 'codex' : providers.includes('claude') ? 'claude' : 'unassigned';
    return {
      id, request: formation.title, simulationOnly: true, strategy: 'build_review',
      domain: formation.template === 'video' ? 'video' : formation.template === 'dev' ? 'code_review' : 'general',
      reasonCodes: ['COORDINATOR_TEAM_FORMATION', provider === 'unassigned' ? 'NO_LOCAL_PROVIDER_AVAILABLE' : 'LOCAL_PROVIDER_AVAILABLE'],
      roles: formation.members.filter(member => choices[member.key] === 'new' && member.newRole).map(member => ({
        id: member.key, label: member.newRole!.label, provider, responsibility: member.newRole!.responsibility,
        skillIds: member.newRole!.skillIds, rules: member.newRole!.rules,
      })),
      rules: ['Mỗi thành viên làm theo quy tắc riêng trong nhóm', 'Nhóm dừng ở các cổng duyệt của bạn',
        'Xuất bản hoặc gửi ra ngoài công ty cần quyền riêng'],
      operatingGuide: ['Duyệt bản đề xuất nhóm trước khi tạo agent mới', 'Theo dõi bàn giao trong Chat',
        'Cung cấp thông tin khi agent yêu cầu', 'Duyệt ở các mốc chính'],
      steps: formation.stages.map(stage => ({
        state: stage.state, label: stage.label, skillId: stage.skillId, location: 'local' as const, localRequired: false,
        approvalRequired: Boolean(stage.gate), ...(stage.gate ? { gate: stage.id.toUpperCase() } : {}),
        skillSource: { kind: 'built_in' as const, status: 'available' as const },
      })),
      estimatedUsage: { agentTurns: formation.stages.length, maxAgents: formation.members.length, cost: 'local_or_plan_included',
        note: 'Estimate only; no provider invocation in simulation' },
    };
  }

  /** The coordinator's plan as a Markdown file attached to its first message in the new group. */
  function planFile(formation: TeamFormation, stages: PlaybookStage[], roster: ChatAgent[]): ChatAttachment {
    const rows = stages.map((stage, index) => `| ${index + 1} | ${stage.label} | ${agentLabel(stage.ownerId, roster)} | ${stage.skillId} | ${
      stage.gate ? 'Bạn duyệt' : stage.deliverable?.name ?? `${fileSlug(stage.label)}.md`}${stage.needs?.length ? ` · cần: ${stage.needs.map(need => need.label).join(', ')}` : ''} |`);
    const body = [`# Kế hoạch ${formation.title}`, '', `**Mục tiêu:** ${formation.goal}`, '', '## Giả định', '',
      ...formation.assumptions.map(item => `- ${item}`), '', '## Quy trình chuyển việc', '',
      '| # | Công đoạn | Người phụ trách | Skill | Đầu ra |', '|---|---|---|---|---|', ...rows, '',
      '_Kế hoạch do điều phối viên lập trong chế độ mô phỏng._', ''].join('\n');
    return { ...attachments!.put(Buffer.from(body, 'utf8')), name: `ke-hoach-${fileSlug(formation.title)}.md` };
  }

  function formationGroup(id: string, formation: TeamFormation, team: TeamBlueprint, choices: Record<string, string>, inputs: string[]): ChatThread {
    const roster = allAgents();
    const memberOf = new Map(formation.members.flatMap(member => member.stageIds.map(stageId => [stageId, member] as const)));
    const ownerOf = (key: string) => choices[key] === 'new' ? teamAgentId(team.id, key) : choices[key];
    const stages: PlaybookStage[] = formation.stages.map((stage, index) => {
      const member = memberOf.get(stage.id)!;
      const ownerId = ownerOf(member.key);
      const owner = roster.find(agent => agent.id === ownerId);
      const own = !stage.gate && owner?.teamId !== team.id ? owner?.skills.find(skill => skill.id === stage.skillId) : undefined;
      return {
        id: stage.id, label: stage.label, ownerId, skillId: stage.skillId, teamId: own ? owner!.teamId! : team.id,
        stepIndex: own ? own.index : index, simulatedResult: stage.simulatedResult,
        ...(stage.gate ? { gate: true } : {}), ...(stage.needs?.length ? { needs: stage.needs } : {}),
        ...(stage.deliverable ? { deliverable: stage.deliverable } : {}),
      };
    });
    const playbook: Playbook = { goal: formation.goal, template: formation.template, stages };
    const owners = [...new Set(stages.map(stage => stage.ownerId))];
    const profiles: ChatThread['profiles'] = {};
    for (const member of formation.members) {
      const ownerId = ownerOf(member.key);
      const current = profiles[ownerId] ?? { rules: [], skillIds: [] };
      const skills = stages.filter(stage => stage.ownerId === ownerId).map(stage => stage.skillId);
      profiles[ownerId] = { rules: [...new Set([...current.rules, ...(member.newRole?.rules ?? [])])],
        skillIds: [...new Set([...current.skillIds, ...skills])] };
    }
    const start = Date.now();
    const at = (step: number) => new Date(start + step).toISOString();
    const gates = stages.filter(stage => stage.gate).map(stage => stage.label);
    const needs = stages.flatMap(stage => stage.needs ?? []).map(need => need.label);
    const messages: ChatMessage[] = [{
      messageId: 'plan', author: coordinator.id, inputs: [], at: at(0),
      ...(attachments ? { attachments: [planFile(formation, stages, roster)] } : {}),
      text: [`Mình đã lập ${formation.title} cho mục tiêu: "${formation.goal}".`,
        `Quy trình: ${stages.map(stage => stage.label).join(' → ')}.`,
        gates.length ? `Nhóm dừng để bạn duyệt ở: ${gates.join(', ')}.` : '',
        needs.length ? `Có bước sẽ cần bạn cung cấp: ${needs.join(', ')}.` : '',
        `Giả định: ${formation.assumptions.join('; ')}.`].filter(Boolean).join('\n'),
    }];
    owners.forEach((ownerId, index) => {
      const owner = roster.find(agent => agent.id === ownerId);
      const mine = stages.filter(stage => stage.ownerId === ownerId);
      const lastIndex = stages.map(stage => stage.ownerId).lastIndexOf(ownerId);
      const nextOwner = stages.slice(lastIndex + 1).find(stage => stage.ownerId !== ownerId)?.ownerId;
      const rules = profiles[ownerId]?.rules ?? [];
      messages.push({
        messageId: `intro-${index + 1}`, author: ownerId, inputs: [], at: at(index + 1),
        text: [`Chào cả nhóm, mình là ${translate(owner?.label ?? 'thành viên mới')}${owner?.teamId === team.id ? ' (agent mới của nhóm)' : owner?.teamLabel ? ` từ đội ${owner.teamLabel}` : ''}.`,
          `Mình phụ trách: ${mine.map(stage => stage.label).join(', ')}.`,
          `Skill dùng trong nhóm: ${[...new Set(mine.map(stage => stage.skillId))].join(', ')}.`,
          rules.length ? `Quy tắc của mình: ${rules.join('; ')}.` : '',
          `Xong phần của mình, mình chuyển cho ${nextOwner ? agentLabel(nextOwner, roster) : 'bạn để duyệt'} kèm brief, tham chiếu và kết quả.`]
          .filter(Boolean).join(' '),
      });
    });
    messages.push({
      messageId: 'kickoff', author: coordinator.id, inputs, at: at(owners.length + 1),
      text: `Bắt đầu lượt đầu với brief: "${formation.goal}". Mỗi thành viên tự làm phần của mình rồi chuyển tiếp; nhóm dừng ở bước cần bạn.`,
    });
    return {
      id, title: formation.title, kind: 'group', memberIds: [coordinator.id, ...owners], messages, updatedAt: at(owners.length + 2),
      profiles, playbook,
    };
  }
  app.post(`${path}/threads/:id/messages/:messageId/action`, (request, response) => {
    const thread = threads.get(request.params.id);
    const message = thread?.messages.find(item => item.messageId === request.params.messageId);
    if (!thread || !message) throw new ChatError(404, 'CHAT_MESSAGE_NOT_FOUND');
    if (!message.text.trim()) throw new ChatError(400, 'CHAT_TEXT_REQUIRED');
    response.json(view(applyAction(thread, message, validateAction(request.body))));
  });
  app.use(path, (error: unknown, _request: Request, response: Response, next: NextFunction) => {
    if (!(error instanceof ChatError || error instanceof SkillLearningError)) {
      next(error);
      return;
    }
    response.status(error.status).json({ error: error.code });
  });
}
