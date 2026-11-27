import type { ChatAgent, TeamBlueprint, TeamRole, WorkflowState } from '../../contracts/src/index.js';

const roleStages: Record<string, readonly WorkflowState[]> = {
  planner: ['analyze', 'plan'],
  builder: ['execute'],
  reviewer: ['verify', 'review'],
};

export function getRoleSkills(team: TeamBlueprint, role: TeamRole): ChatAgent['skills'] {
  const builderAlsoPlans = role.id === 'builder' && !team.roles.some(member => member.id === 'planner');
  return team.steps.flatMap((step, index) => {
    const owned = role.skillIds ? role.skillIds.includes(step.skillId) : step.skillId === 'marketing.draft'
      ? role.id === 'planner'
      : roleStages[role.id]?.includes(step.state) || (builderAlsoPlans && roleStages.planner.includes(step.state));
    return owned ? [{ index, id: step.skillId, label: step.label }] : [];
  });
}
