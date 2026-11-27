import type { WorkflowState, RunEvent } from '../../contracts/src/index.js';

const transitions: Record<WorkflowState, readonly WorkflowState[]> = {
  analyze: ['plan'],
  plan: ['execute', 'approve'],
  execute: ['verify'],
  verify: ['review'],
  review: ['approve', 'execute'],
  approve: ['execute'],
  publish: [],
};

export function transition(current: WorkflowState, next: WorkflowState): WorkflowState {
  if (next === 'publish') throw new Error('PUBLISH_DISABLED');
  if (!transitions[current]?.includes(next)) throw new Error('INVALID_TRANSITION');
  return next;
}

export interface EventStore {
  append(event: RunEvent): boolean;
  list(runId: string): readonly RunEvent[];
}

export class MemoryEventStore implements EventStore {
  private readonly events: RunEvent[] = [];
  private readonly ids = new Set<string>();

  append(event: RunEvent): boolean {
    if (this.ids.has(event.id)) return false;
    this.ids.add(event.id);
    this.events.push(Object.freeze({ ...event }));
    return true;
  }

  list(runId: string): readonly RunEvent[] {
    return this.events.filter(event => event.runId === runId);
  }
}

export class LeaseBook {
  private readonly leases = new Map<string, { owner: string; expiresAt: number; attempts: number }>();

  acquire(taskId: string, owner: string, now: number, ttlMs: number, retryCap = 2): boolean {
    const current = this.leases.get(taskId);
    if (current && current.expiresAt > now) return false;
    const attempts = (current?.attempts ?? 0) + 1;
    if (attempts > retryCap) return false;
    this.leases.set(taskId, { owner, expiresAt: now + ttlMs, attempts });
    return true;
  }

  release(taskId: string, owner: string): void {
    if (this.leases.get(taskId)?.owner === owner) this.leases.delete(taskId);
  }
}

export class IdempotencyBook<T> {
  private readonly completed = new Map<string, T>();
  private readonly inFlight = new Map<string, Promise<T>>();

  async run(key: string, operation: () => Promise<T>): Promise<T> {
    if (this.completed.has(key)) return this.completed.get(key)!;
    const current = this.inFlight.get(key);
    if (current) return current;
    const promise = operation().then(result => {
      this.completed.set(key, result);
      return result;
    }).finally(() => this.inFlight.delete(key));
    this.inFlight.set(key, promise);
    return promise;
  }
}
