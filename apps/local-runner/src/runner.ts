import { createHash } from 'node:crypto';
import type { JobEnvelope, RunEvent, StructuredOperation } from '../../../packages/contracts/src/index.js';
import { LocalPolicyEngine } from '../../../packages/policy/src/policy.js';
import { IdempotencyBook, LeaseBook, MemoryEventStore } from '../../../packages/workflow/src/workflow.js';

export class FixtureRunner {
  readonly events = new MemoryEventStore();
  readonly leases = new LeaseBook();
  readonly idempotency = new IdempotencyBook<{ artifactHash: string }>();
  executions = 0;
  private readonly completedTickets = new Map<string, string>();

  constructor(private readonly policy: LocalPolicyEngine) {}

  async execute(ticket: JobEnvelope, operation: StructuredOperation, simulateDisconnect = false): Promise<{ artifactHash: string }> {
    const decision = this.policy.authorize(ticket, operation);
    if (!decision.allowed) {
      if (decision.reasonCode === 'REPLAY_NONCE' && this.completedTickets.get(ticket.idempotencyKey) === ticket.signature) {
        return this.idempotency.run(ticket.idempotencyKey, async () => { throw new Error('MISSING_COMPLETED_RESULT'); });
      }
      throw new Error(decision.reasonCode);
    }
    if (this.completedTickets.has(ticket.idempotencyKey)) throw new Error('IDEMPOTENCY_CONFLICT');
    const result = await this.idempotency.run(ticket.idempotencyKey, async () => {
      if (!this.leases.acquire(ticket.taskId, ticket.deviceId, Date.now(), 30_000)) throw new Error('LEASE_DENIED');
      this.executions += 1;
      const artifactHash = createHash('sha256').update(JSON.stringify({ taskId: ticket.taskId, operation })).digest('hex');
      if (ticket.artifactHash && ticket.artifactHash !== artifactHash) throw new Error('ARTIFACT_MISMATCH');
      const event: RunEvent = { id: `${ticket.taskId}:artifact`, runId: ticket.runId, taskId: ticket.taskId, kind: 'artifact_recorded', at: Date.now(), artifactHash };
      this.events.append(event);
      this.events.append({ ...event, id: `${ticket.taskId}:completed`, kind: 'task_completed' });
      return { artifactHash };
    });
    this.completedTickets.set(ticket.idempotencyKey, ticket.signature);
    if (simulateDisconnect) throw new Error('SIMULATED_DISCONNECT');
    return result;
  }
}
