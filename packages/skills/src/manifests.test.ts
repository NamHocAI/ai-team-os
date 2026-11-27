import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compileTeamProposal } from '../../../services/orchestrator/src/orchestrator.js';
import { getSkillManifest } from './manifests.js';

test('each proposal stage has a declarative procedural skill', () => {
  for (const request of ['Edit footage into video', 'Review diff before merge', 'Create a clinic intake workflow']) {
    const proposal = compileTeamProposal(request, ['codex']);
    for (const step of proposal.steps) {
      const manifest = getSkillManifest(step.skillId);
      assert.ok(manifest, step.skillId);
      assert.ok(manifest.rubric.length > 0);
      assert.ok(manifest.inputSchema && manifest.outputSchema);
    }
  }
});
