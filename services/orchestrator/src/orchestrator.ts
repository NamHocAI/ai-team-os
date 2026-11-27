import { randomUUID } from 'node:crypto';
import type { ProviderName, ProposalStep, SimulationResult, TeamBlueprint } from '../../../packages/contracts/src/index.js';
import { transition } from '../../../packages/workflow/src/workflow.js';

const step = (domain: TeamBlueprint['domain'], state: ProposalStep['state'], label: string, localRequired = false, approvalRequired = false, gate?: string): ProposalStep => ({
  state, label, skillId: `${domain}.${state}`, localRequired, approvalRequired, gate, location: localRequired ? 'local' : 'either',
  skillSource: { kind: 'built_in', status: 'available' },
});

export function isCodeRequest(request: string) {
  return /\b(?:code|diff|merge|pull request|feature|dev|repository)\b|tính năng|mã nguồn|lập trình/i.test(request);
}

export function compileTeamProposal(request: string, availableProviders: ProviderName[]): TeamBlueprint {
  const trimmed = request.trim().slice(0, 4000);
  if (!trimmed) throw new Error('EMPTY_REQUEST');
  const video = /video|footage|edit|dựng phim|biên tập/i.test(trimmed);
  const code = !video && isCodeRequest(trimmed);
  const domain: TeamBlueprint['domain'] = video ? 'video' : code ? 'code_review' : 'general';
  const provider = availableProviders.includes('codex') ? 'codex' : availableProviders.includes('claude') ? 'claude' : 'unassigned';
  const reasonCodes = [video ? 'VIDEO_ASSET_WORKFLOW' : code ? 'CODE_REVIEW_REQUEST' : 'GENERAL_REQUEST_REQUIRES_DOMAIN_REVIEW'];
  if (provider === 'unassigned') reasonCodes.push('NO_LOCAL_PROVIDER_AVAILABLE');
  else reasonCodes.push('LOCAL_PROVIDER_AVAILABLE');

  if (video) {
    reasonCodes.push('HUMAN_APPROVAL_FOR_STORYBOARD_AND_FINAL');
    return {
      id: randomUUID(), request: trimmed, domain, strategy: 'high_risk_council', reasonCodes, simulationOnly: true,
      roles: [
        { id: 'planner', label: 'Workflow planner', provider, responsibility: 'Break down production steps and draft storyboard' },
        { id: 'builder', label: 'Draft operator', provider, responsibility: 'Propose local footage operations' },
        { id: 'reviewer', label: 'Quality reviewer', provider, responsibility: 'Check artifacts against rubric and evidence' },
      ],
      rules: ['Raw footage stays local', 'Storyboard approval before draft', 'Final approval after independent review', 'Publishing is disabled'],
      operatingGuide: ['Choose a local footage workspace and confirm asset permissions', 'Review storyboard before any draft operation', 'Retain verification evidence and reviewer findings', 'Approve final output explicitly; publishing remains disabled'],
      steps: [step(domain, 'analyze', 'Analyze video request'), step(domain, 'plan', 'Plan storyboard and production'), step(domain, 'approve', 'Approve storyboard', false, true, 'STORYBOARD_APPROVAL'), step(domain, 'execute', 'Simulate footage draft', true), step(domain, 'verify', 'Verify draft artifacts', true), step(domain, 'review', 'Review visual and technical quality'), step(domain, 'approve', 'Approve final', false, true, 'FINAL_APPROVAL')],
      estimatedUsage: { agentTurns: 7, maxAgents: 3, cost: 'local_or_plan_included', note: 'Estimate only; no provider invocation in simulation' },
    };
  }

  if (code) {
    reasonCodes.push('FEATURE_BRANCH_TEST_REVIEW_BEFORE_MERGE');
    return {
      id: randomUUID(), request: trimmed, domain, strategy: 'build_review', reasonCodes, simulationOnly: true,
      roles: [
        { id: 'builder', label: 'Code builder', provider, responsibility: 'Work on one feature branch and provide test evidence' },
        { id: 'reviewer', label: 'Independent reviewer', provider, responsibility: 'Review diff, tests and merge readiness' },
      ],
      rules: ['One feature per branch', 'Tests and typecheck must pass', 'Independent review before merge', 'Merge requires human approval; simulation never merges'],
      operatingGuide: ['Choose the repository and isolate one feature branch', 'Define acceptance tests before implementation', 'Run tests, typecheck and build on the branch', 'Review findings and request explicit approval before merge'],
      steps: [step(domain, 'analyze', 'Analyze diff and scope'), step(domain, 'plan', 'Plan feature branch and checks'), step(domain, 'execute', 'Simulate branch work', true), step(domain, 'verify', 'Verify tests and typecheck', true), step(domain, 'review', 'Review diff and evidence'), step(domain, 'approve', 'Approve merge readiness', false, true, 'MERGE_APPROVAL')],
      estimatedUsage: { agentTurns: 6, maxAgents: 2, cost: 'local_or_plan_included', note: 'Estimate only; no provider invocation in simulation' },
    };
  }

  return {
    id: randomUUID(), request: trimmed, domain, strategy: 'build_review', reasonCodes, simulationOnly: true,
    roles: [
      { id: 'planner', label: 'Domain planner', provider, responsibility: 'Define scope and domain specific acceptance criteria' },
      { id: 'reviewer', label: 'Domain reviewer', provider, responsibility: 'Check expertise, evidence and risk before execution' },
    ],
    rules: ['Identify domain, stakeholders and failure impact', 'Require domain specific evidence and human approval', 'No real operation until domain rules are approved'],
    operatingGuide: ['Describe the real workflow, inputs and outcomes', 'Validate every stage with a domain expert', 'Configure provider, workspace and tool permissions', 'Run a fixture evaluation before enabling real operations'],
    steps: [step(domain, 'analyze', 'Analyze domain and risk'), step(domain, 'plan', 'Draft domain workflow and acceptance criteria'), step(domain, 'approve', 'Approve domain rules', false, true, 'DOMAIN_APPROVAL')],
    estimatedUsage: { agentTurns: 3, maxAgents: 2, cost: 'local_or_plan_included', note: 'Planning estimate only; execution is gated' },
  };
}

export function simulateRun(proposal: TeamBlueprint): SimulationResult {
  const first = proposal.steps[0];
  if (first?.state !== 'analyze') throw new Error('INVALID_INITIAL_STATE');
  let state: ProposalStep['state'] = first.state;
  const events: SimulationResult['events'] = [{
    state, label: first.label, skillId: first.skillId, skillVersion: first.skillLearning?.activeVersion ?? 1, reasonCode: 'SIMULATION_ONLY',
  }];
  for (const next of proposal.steps.slice(1)) {
    state = transition(state, next.state);
    events.push({
      state, label: next.label, skillId: next.skillId, skillVersion: next.skillLearning?.activeVersion ?? 1,
      reasonCode: next.approvalRequired ? 'HUMAN_GATE_SIMULATED' : 'SIMULATION_ONLY',
    });
  }
  return { status: 'simulated', events };
}
