import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { isAbsolute, relative, resolve, dirname } from 'node:path';
import type { JobEnvelope, PolicyDecision, StructuredOperation } from '../../contracts/src/index.js';

type TicketBody = Omit<JobEnvelope, 'signature'>;
const fields: (keyof TicketBody)[] = ['deviceId', 'workspaceId', 'runId', 'taskId', 'tool', 'action', 'payloadHash', 'artifactHash', 'maxBudget', 'expiresAt', 'nonce', 'idempotencyKey'];

function sign(secret: string, body: TicketBody): string {
  return createHmac('sha256', secret).update(JSON.stringify(fields.map(key => body[key]))).digest('hex');
}

function stable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, entry]) => [key, stable(entry)]));
  return value;
}

export function hashOperation(operation: StructuredOperation): string {
  return createHash('sha256').update(JSON.stringify(stable(operation))).digest('hex');
}

export function createEnvelope(secret: string, body: TicketBody): JobEnvelope {
  return { ...body, signature: sign(secret, body) };
}

export class LocalPolicyEngine {
  private readonly nonces = new Set<string>();
  private readonly root: string;

  constructor(private readonly config: { secret: string; workspaceId: string; root: string; tools: Record<string, readonly string[]> }) {
    this.root = realpathSync(config.root);
  }

  authorize(ticket: JobEnvelope, operation: StructuredOperation, now = Date.now()): PolicyDecision {
    const reject = (reasonCode: string): PolicyDecision => ({ allowed: false, reasonCode });
    if (ticket.workspaceId !== this.config.workspaceId) return reject('WORKSPACE_MISMATCH');
    if (!ticket.deviceId || !ticket.runId || !ticket.taskId || !ticket.nonce || !ticket.idempotencyKey) return reject('INVALID_ENVELOPE');
    if (!ticket.signature || !/^[a-f0-9]{64}$/.test(ticket.signature)) return reject('BAD_SIGNATURE');
    const expected = Buffer.from(sign(this.config.secret, ticket), 'hex');
    if (!timingSafeEqual(expected, Buffer.from(ticket.signature, 'hex'))) return reject('BAD_SIGNATURE');
    if (!Number.isFinite(ticket.expiresAt) || ticket.expiresAt <= now) return reject('EXPIRED');
    if (ticket.expiresAt - now > 300_000) return reject('TTL_TOO_LONG');
    if (ticket.tool !== operation.tool || ticket.action !== operation.action) return reject('OPERATION_MISMATCH');
    if (ticket.payloadHash !== hashOperation(operation)) return reject('PAYLOAD_MISMATCH');
    if (!this.config.tools[operation.tool]?.includes(operation.action)) return reject('TOOL_DENIED');
    if (!Number.isFinite(ticket.maxBudget) || ticket.maxBudget < 0) return reject('BUDGET_INVALID');
    if (ticket.artifactHash && !/^[a-f0-9]{64}$/.test(ticket.artifactHash)) return reject('ARTIFACT_HASH_INVALID');
    let canonicalPath: string | undefined;
    if (operation.path !== undefined) {
      if (!isAbsolute(operation.path)) return reject('PATH_NOT_ABSOLUTE');
      const candidate = resolve(operation.path);
      try {
        canonicalPath = realpathSync(candidate);
      } catch {
        try { canonicalPath = resolve(realpathSync(dirname(candidate)), candidate.split(/[\\/]/).at(-1)!); }
        catch { return reject('PATH_INVALID'); }
      }
      const rel = relative(this.root, canonicalPath);
      if (rel === '..' || rel.startsWith('..\\') || rel.startsWith('../') || isAbsolute(rel)) return reject('WORKSPACE_ESCAPE');
    }
    if (this.nonces.has(ticket.nonce)) return reject('REPLAY_NONCE');
    this.nonces.add(ticket.nonce);
    return { allowed: true, reasonCode: 'ALLOW', canonicalPath };
  }
}
