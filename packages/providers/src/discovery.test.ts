import { test } from 'node:test';
import assert from 'node:assert/strict';
import { discoverProvider } from './discovery.js';

test('provider probe reports available, unavailable and timeout', async () => {
  const available = await discoverProvider('codex', async () => ({ stdout: 'codex 1.2.3' }));
  assert.equal(available.status, 'available');
  assert.equal(available.version, 'codex 1.2.3');
  const unavailable = await discoverProvider('claude', async () => { throw new Error('ENOENT'); });
  assert.equal(unavailable.status, 'unavailable');
  const timeout = await discoverProvider('codex', async () => { throw new Error('PROBE_TIMEOUT'); });
  assert.equal(timeout.status, 'timeout');
});
