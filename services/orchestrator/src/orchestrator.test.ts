import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compileTeamProposal, simulateRun } from './orchestrator.js';

test('video request routes with reason codes and local approval gates', () => {
  const proposal = compileTeamProposal('Tạo hệ thống edit video tự động từ footage đến bản final.', ['codex']);
  assert.ok(['high_risk_council', 'build_review'].includes(proposal.strategy));
  assert.ok(proposal.reasonCodes.length > 0);
  assert.ok(proposal.roles.length <= 3);
  assert.ok(proposal.steps.some(s => s.localRequired && s.label.includes('footage')));
  assert.ok(proposal.steps.some(s => s.label.includes('storyboard') && s.state === 'approve'));
  assert.ok(proposal.steps.every(s => s.state !== 'publish'));
});

test('code review uses build plus review with no excess agent', () => {
  const proposal = compileTeamProposal('Review diff code trước khi merge.', ['codex']);
  assert.equal(proposal.strategy, 'build_review');
  assert.equal(proposal.roles.length, 2);
  assert.equal(proposal.steps.at(-1)?.state, 'approve');
  assert.ok(proposal.reasonCodes.includes('CODE_REVIEW_REQUEST'));
  const simulation = simulateRun(proposal);
  assert.equal(simulation.status, 'simulated');
  assert.ok(simulation.events.length > 0);
});
