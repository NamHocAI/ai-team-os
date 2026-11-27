import { test } from 'node:test';
import assert from 'node:assert/strict';
import { transition } from './workflow.js';

test('workflow advances only through declared transitions', () => {
  assert.equal(transition('analyze', 'plan'), 'plan');
  assert.equal(transition('review', 'approve'), 'approve');
  assert.throws(() => transition('analyze', 'execute'), /INVALID_TRANSITION/);
  assert.throws(() => transition('approve', 'publish'), /PUBLISH_DISABLED/);
});
