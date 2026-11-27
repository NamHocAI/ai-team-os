import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createEnvelope, hashOperation, LocalPolicyEngine } from './policy.js';

test('signed ticket rejects tamper, expiry and nonce replay', () => {
  const root = mkdtempSync(join(tmpdir(), 'atos-policy-'));
  const engine = new LocalPolicyEngine({ secret: 'fixture-secret', workspaceId: 'fixture', root, tools: { file: ['read'] } });
  const operation = { tool: 'file', action: 'read', path: root };
  const ticket = createEnvelope('fixture-secret', { deviceId: 'device', workspaceId: 'fixture', runId: 'run', taskId: 'task', tool: 'file', action: 'read', payloadHash: hashOperation(operation), artifactHash: '', maxBudget: 1, expiresAt: Date.now() + 60_000, nonce: 'nonce-1', idempotencyKey: 'key-1' });
  assert.equal(engine.authorize(ticket, operation).allowed, true);
  assert.equal(engine.authorize(ticket, operation).reasonCode, 'REPLAY_NONCE');
  assert.equal(engine.authorize({ ...ticket, maxBudget: 100 }, operation).reasonCode, 'BAD_SIGNATURE');
  assert.equal(engine.authorize(createEnvelope('fixture-secret', { ...ticket, nonce: 'nonce-3' }), { ...operation, input: { changed: true } }).reasonCode, 'PAYLOAD_MISMATCH');
  const expired = createEnvelope('fixture-secret', { ...ticket, nonce: 'nonce-2', expiresAt: Date.now() - 1 });
  assert.equal(engine.authorize(expired, operation).reasonCode, 'EXPIRED');
});

test('workspace path checks block traversal and outside paths', () => {
  const root = mkdtempSync(join(tmpdir(), 'atos-path-'));
  const inside = join(root, 'in');
  mkdirSync(inside);
  writeFileSync(join(inside, 'sample.txt'), 'fixture');
  const engine = new LocalPolicyEngine({ secret: 'x', workspaceId: 'fixture', root, tools: { file: ['read'] } });
  const make = (nonce: string, operation: { tool: string; action: string; path: string }) => createEnvelope('x', { deviceId: 'd', workspaceId: 'fixture', runId: 'r', taskId: 't', tool: 'file', action: 'read', payloadHash: hashOperation(operation), artifactHash: '', maxBudget: 0, expiresAt: Date.now() + 1000, nonce, idempotencyKey: nonce });
  const insideOperation = { tool: 'file', action: 'read', path: join(inside, 'sample.txt') };
  const traversal = { tool: 'file', action: 'read', path: join(root, '..', 'outside.txt') };
  const outside = { tool: 'file', action: 'read', path: tmpdir() };
  assert.equal(engine.authorize(make('ok', insideOperation), insideOperation).allowed, true);
  assert.equal(engine.authorize(make('traversal', traversal), traversal).reasonCode, 'WORKSPACE_ESCAPE');
  assert.equal(engine.authorize(make('outside', outside), outside).reasonCode, 'WORKSPACE_ESCAPE');
  assert.equal(engine.authorize(make('tool', insideOperation), { ...insideOperation, tool: 'shell', action: 'run' }).reasonCode, 'OPERATION_MISMATCH');
});
