import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createEnvelope, hashOperation, LocalPolicyEngine } from '../../../packages/policy/src/policy.js';
import { FixtureRunner } from './runner.js';

test('reconnect returns same artifact without duplicate operation or event', async () => {
  const root = mkdtempSync(join(tmpdir(), 'atos-runner-'));
  const runner = new FixtureRunner(new LocalPolicyEngine({ secret: 'x', workspaceId: 'fixture', root, tools: { fixture: ['simulate'] } }));
  const operation = { tool: 'fixture', action: 'simulate', path: root };
  const ticket = createEnvelope('x', { deviceId: 'device', workspaceId: 'fixture', runId: 'run', taskId: 'task', tool: 'fixture', action: 'simulate', payloadHash: hashOperation(operation), artifactHash: '', maxBudget: 0, expiresAt: Date.now() + 60_000, nonce: 'n', idempotencyKey: 'same-task' });
  await assert.rejects(runner.execute(ticket, operation, true), /SIMULATED_DISCONNECT/);
  const afterReconnect = await runner.execute(ticket, operation);
  assert.equal(afterReconnect.artifactHash.length, 64);
  assert.equal(runner.executions, 1);
  assert.equal(runner.events.list('run').length, 2);
});
