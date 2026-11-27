import { randomUUID } from 'node:crypto';
import type { Express, Request, Response } from 'express';
import type { TeamBlueprint, WorkAttempt, WorkBoard, WorkHandoff, WorkOrder, WorkStep, WorkTeam } from '../../../packages/contracts/src/index.js';
import type { LocalRecordStore, ProposalStore } from './proposalStore.js';

export function registerWorkOrders(app: Express, proposals: ProposalStore, orders: LocalRecordStore<WorkOrder>) {
  const path = '/api/work-orders';
  app.use(path, (_request, response, next) => {
    response.set('cache-control', 'no-store');
    next();
  });
  app.get(path, (_request, response) => {
    response.json({ teams: proposals.all().map(teamSummary), orders: orders.all() } satisfies WorkBoard);
  });
  app.post(path, (request, response) => {
    const body = request.body ?? {};
    const brief = readBrief(body);
    const { requestId, proposalId } = body;
    if (!brief || typeof proposalId !== 'string' || typeof requestId !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(requestId)) {
      response.status(400).json({ error: 'INVALID_WORK_REQUEST' });
      return;
    }
    const proposal = proposals.get(proposalId);
    if (!proposal) {
      response.status(404).json({ error: 'WORK_TEAM_NOT_FOUND' });
      return;
    }
    const duplicate = orders.all().find(order => order.requestId === requestId);
    if (duplicate) {
      const original = duplicate.attempts[0];
      if (duplicate.team.id !== proposalId || original.request !== brief.request || JSON.stringify(original.inputs) !== JSON.stringify(brief.inputs)) {
        response.status(409).json({ error: 'WORK_REQUEST_CONFLICT' });
        return;
      }
      response.json(duplicate);
      return;
    }
    const order = createWorkOrder(proposal, brief, requestId);
    response.status(201).json(orders.save(order));
  });

  app.post(`${path}/:id/decision`, (request, response) => {
    const order = findCurrentOrder(request, response, orders);
    if (!order) return;
    const current = order.attempts.at(-1)!;
    const { decision, stepIndex, note: rawNote, result: rawResult } = request.body;
    if (stepIndex !== current.cursor || current.status !== 'awaiting_approval') {
      response.status(409).json({ error: 'WORK_GATE_CHANGED' });
      return;
    }
    const note = typeof rawNote === 'string' ? rawNote.trim() : '';
    if ((decision !== 'approved' && decision !== 'changes_requested') || (rawNote !== undefined && typeof rawNote !== 'string')
      || note.length > 1500 || (decision === 'changes_requested' && !note)) {
      response.status(400).json({ error: 'INVALID_WORK_DECISION' });
      return;
    }
    const at = new Date().toISOString();
    const progress = decision === 'approved' ? advance(order.steps, current.cursor + 1) : { status: 'changes_requested' as const };
    const finishing = progress.status === 'completed';
    const dependents = finishing ? orders.all().filter(item => item.dependsOn === order.id &&
      item.attempts[0].status === 'waiting_dependency') : [];
    const result = typeof rawResult === 'string' ? rawResult.trim() : '';
    if ((rawResult !== undefined && (!order.chat || !finishing || typeof rawResult !== 'string' || result.length > 6000))
      || (dependents.length > 0 && !result && !order.chat?.simulatedResult)) {
      response.status(400).json({ error: 'WORK_RESULT_REQUIRED' });
      return;
    }
    const next: WorkAttempt = {
      ...current,
      ...progress, ...(result ? { result } : {}),
      decisions: [...current.decisions, { stepIndex, decision, note: note || undefined, at }],
    };
    const updated = {
      ...order, attempts: [...order.attempts.slice(0, -1), next], revision: order.revision + 1, updatedAt: at,
    };
    const changed = runChain(orders.all(), [updated], at);
    orders.saveMany([...changed.values()]);
    response.json(changed.get(updated.id));
  });

  app.post(`${path}/:id/inputs`, (request, response) => {
    const order = findCurrentOrder(request, response, orders);
    if (!order) return;
    const current = order.attempts.at(-1)!;
    if (current.status !== 'waiting_input' || !current.requests?.length) {
      response.status(409).json({ error: 'WORK_GATE_CHANGED' });
      return;
    }
    const values: unknown = request.body?.values;
    const pending = current.requests.filter(item => !item.providedAt);
    const accepted = new Map<string, string>();
    if (values && typeof values === 'object' && !Array.isArray(values)) {
      for (const [id, raw] of Object.entries(values)) {
        const target = pending.find(item => item.id === id);
        if (!target || typeof raw !== 'string') continue;
        const value = raw.trim();
        if (!value || value.length > 1000 || /[\u0000-\u001f]/.test(value)) continue;
        accepted.set(id, value);
      }
    }
    if (!accepted.size) {
      response.status(400).json({ error: 'INVALID_WORK_INPUT' });
      return;
    }
    const at = new Date().toISOString();
    // A sensitive value is checked and then dropped. Only the time it was provided is kept.
    const requests = current.requests.map(item => {
      const value = accepted.get(item.id);
      if (value === undefined) return item;
      return item.sensitive ? { ...item, providedAt: at } : { ...item, providedAt: at, value };
    });
    const inputs = [...current.inputs, ...requests.filter(item => accepted.has(item.id) && !item.sensitive)
      .map(item => `${item.label}: ${item.value}`)];
    const ready = requests.every(item => item.providedAt);
    const next: WorkAttempt = { ...current, requests, inputs, ...(ready ? advance(order.steps, 0) : {}) };
    const updated = { ...order, attempts: [...order.attempts.slice(0, -1), next], revision: order.revision + 1, updatedAt: at };
    const changed = runChain(orders.all(), [updated], at);
    orders.saveMany([...changed.values()]);
    response.json(changed.get(updated.id));
  });

  app.post(`${path}/:id/retry`, (request, response) => {
    const order = findCurrentOrder(request, response, orders);
    if (!order) return;
    if (order.attempts.at(-1)?.status !== 'changes_requested') {
      response.status(409).json({ error: 'WORK_GATE_CHANGED' });
      return;
    }
    const brief = readBrief(request.body);
    if (!brief) {
      response.status(400).json({ error: 'INVALID_WORK_REQUEST' });
      return;
    }
    const at = new Date().toISOString();
    response.json(orders.save({
      ...order, attempts: [...order.attempts, startAttempt(order.steps, brief, at)],
      revision: order.revision + 1, updatedAt: at,
    }));
  });
}

function findCurrentOrder(request: Request<{ id: string }>, response: Response, orders: LocalRecordStore<WorkOrder>) {
  const order = orders.get(request.params.id);
  if (!order) {
    response.status(404).json({ error: 'WORK_NOT_FOUND' });
    return;
  }
  if (request.body?.revision !== order.revision) {
    response.status(409).json({ error: 'WORK_GATE_CHANGED' });
    return;
  }
  return order;
}

export function teamSummary(proposal: TeamBlueprint): WorkTeam {
  return {
    id: proposal.id, domain: proposal.domain,
    label: proposal.request.split(/\r?\n/, 1)[0].slice(0, 100), preset: proposal.preset,
  };
}

export function readBrief(body: { request?: unknown; inputs?: unknown }) {
  if (typeof body.request !== 'string' || body.request.length > 4000 || !body.request.trim()) return;
  const inputs = body.inputs ?? [];
  if (!Array.isArray(inputs) || inputs.length > 8
    || inputs.some(value => typeof value !== 'string' || !value.trim() || value.length > 1000 || /[\u0000-\u001f]/.test(value))) return;
  return { request: body.request.trim(), inputs: inputs.map(input => input.trim()) };
}

export function createWorkOrder(proposal: TeamBlueprint, brief: Pick<WorkAttempt, 'request' | 'inputs'>, requestId: string,
  links: Pick<WorkOrder, 'chat' | 'dependsOn'> = {}, onlyStep?: { index: number; label: string; gate: boolean }): WorkOrder {
  const at = new Date().toISOString();
  const steps: WorkStep[] = proposal.steps.flatMap((step, index) => onlyStep && onlyStep.index !== index ? [] : [{
    label: onlyStep?.label ?? step.label, skillId: step.skillId, skillVersion: step.skillLearning?.activeVersion ?? 1,
    approvalRequired: onlyStep ? onlyStep.gate : step.approvalRequired,
  }]);
  const draft: WorkOrder = {
    id: randomUUID(), requestId, team: teamSummary(proposal), simulationOnly: true,
    steps, attempts: [], revision: 1, updatedAt: at, ...links,
  };
  const attempt = links.dependsOn
    ? { ...startAttempt(steps, brief, at), status: 'waiting_dependency' as const, cursor: 0 }
    : beginAttempt(draft, brief, at);
  return { ...draft, attempts: [attempt] };
}

function activateDependent(order: WorkOrder, source: WorkOrder, finished: WorkAttempt, result: string, at: string): WorkOrder {
  const handoff: WorkHandoff = {
    fromOrderId: source.id, request: finished.request, inputs: finished.inputs,
    additions: source.additions ?? [], result, at,
    ...(source.chat ? { fromAgent: source.chat.assignee.id } : {}),
    ...(source.chat?.stageLabel ? { fromStage: source.chat.stageLabel } : {}),
    ...(source.handoff ? { earlier: [...(source.handoff.earlier ?? []), { ...source.handoff, earlier: undefined }] } : {}),
    ...(source.chat?.deliverable ? { deliverables: [`attachment:${source.chat.deliverable.id}:${source.chat.deliverable.kind} ${source.chat.deliverable.name}`] } : {}),
  };
  return {
    ...order, handoff, attempts: [beginAttempt(order, order.attempts[0], at)],
    revision: order.revision + 1, updatedAt: at,
  };
}

/** Starts an attempt, pausing first for any information the stage needs from the user. */
function beginAttempt(order: WorkOrder, brief: Pick<WorkAttempt, 'request' | 'inputs'>, at: string): WorkAttempt {
  const needs = order.chat?.needs ?? [];
  if (!needs.length) return startAttempt(order.steps, brief, at);
  return { request: brief.request, inputs: brief.inputs, cursor: 0, status: 'waiting_input', decisions: [], startedAt: at,
    requests: needs.map(need => ({ ...need })) };
}

/**
 * Settles a chain of simulated stage orders. A stage that finishes without a gate records its simulated
 * result and hands off at once; the chain stops at the next approval gate or information request.
 * Returns every order that changed, keyed by id, so the caller can save them in one write.
 */
export function runChain(all: WorkOrder[], changed: WorkOrder[], at: string): Map<string, WorkOrder> {
  const updates = new Map(changed.map(order => [order.id, order]));
  const queue = [...changed];
  const current = (order: WorkOrder) => updates.get(order.id) ?? order;
  while (queue.length) {
    let order = current(queue.shift()!);
    let attempt = order.attempts.at(-1)!;
    if (attempt.status !== 'completed') continue;
    if (!attempt.result && order.chat?.simulatedResult) {
      attempt = { ...attempt, result: `[Mô phỏng] ${order.chat.simulatedResult}` };
      order = { ...order, attempts: [...order.attempts.slice(0, -1), attempt] };
      updates.set(order.id, order);
    }
    if (!attempt.result) continue;
    const pool = [...new Map([...all, ...updates.values()].map(item => [item.id, current(item)])).values()];
    for (const dependent of pool.filter(item => item.dependsOn === order.id && item.attempts[0].status === 'waiting_dependency')) {
      const activated = activateDependent(dependent, order, attempt, attempt.result, at);
      updates.set(activated.id, activated);
      queue.push(activated);
    }
  }
  return updates;
}

function startAttempt(steps: WorkStep[], brief: Pick<WorkAttempt, 'request' | 'inputs'>, at: string): WorkAttempt {
  return { request: brief.request, inputs: brief.inputs, ...advance(steps, 0), decisions: [], startedAt: at };
}

function advance(steps: WorkStep[], from: number): Pick<WorkAttempt, 'cursor' | 'status'> {
  const nextGate = steps.findIndex((step, index) => index >= from && step.approvalRequired);
  return nextGate === -1 ? { cursor: steps.length, status: 'completed' } : { cursor: nextGate, status: 'awaiting_approval' };
}
