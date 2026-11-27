import type {
  CaptionCase, CaptionPlacement, ProposalStep, SimulationResult, SkillEvaluation,
  SkillFeedback, SkillLearning, SkillSource, SkillVersion,
} from '../../../packages/contracts/src/index.js';

type Band = readonly [number, number];
const cases: { id: CaptionCase; face?: Band }[] = [
  { id: 'face_in_center', face: [0.39, 0.64] },
  { id: 'face_in_lower_band', face: [0.73, 0.87] },
  { id: 'no_face' },
];
const centered: Band = [0.48, 0.56];
const lower: Band = [0.77, 0.85];
const guidance: Record<CaptionPlacement, string> = {
  center: 'Place captions in the center band.',
  prefer_lower: 'Prefer the lower safe band for captions. Move captions above the subject when the lower band overlaps a face.',
  fixed_lower: 'Always place captions in the lower band.',
};

export class SkillLearningError extends Error {
  constructor(public readonly status: number, public readonly code: string) {
    super(code);
  }
}

export function changeSkillSource(step: ProposalStep, source: SkillSource): ProposalStep {
  const previous = step.skillSource;
  if (previous?.kind === source.kind) {
    if (source.kind === 'built_in') return step;
    if (source.kind === 'custom' && previous.kind === 'custom' && previous.description === source.description) return step;
    if (source.kind === 'github' && previous.kind === 'github' && previous.url === source.url
      && previous.githubSkill?.sha === source.githubSkill?.sha && previous.githubSkill?.url === source.githubSkill?.url) return step;
  }
  if (!step.skillLearning) return { ...step, skillSource: source };
  const current = step.skillLearning;
  const time = new Date().toISOString();
  const base: SkillVersion = {
    version: current.versions.length + 1, origin: source, feedback: [], createdAt: time, appliedAt: time,
  };
  return {
    ...step,
    skillSource: source,
    skillLearning: { ...current, activeVersion: base.version, versions: [...current.versions, base] },
  };
}

export function updateSkillLearning(step: ProposalStep, action: string, input: Record<string, unknown>): ProposalStep {
  const history = step.skillLearning ?? initialHistory(step);
  const active = getVersion(history, history.activeVersion)!;

  if (action === 'settings') {
    if (typeof input.autoApply !== 'boolean') throw new SkillLearningError(400, 'INVALID_SKILL_FEEDBACK');
    return { ...step, skillLearning: { ...history, autoApply: input.autoApply } };
  }
  if (action === 'feedback') {
    const message = shortText(input.message);
    const requestId = input.requestId;
    if (!message || typeof requestId !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(requestId)) {
      throw new SkillLearningError(400, 'INVALID_SKILL_FEEDBACK');
    }
    if (history.versions.some(version => version.feedback.some(item => item.requestId === requestId))) return step;
    const feedback: SkillFeedback[] = [{ source: 'user', message, requestId }];
    const placement = step.skillId === 'video.execute' ? extractPlacement(message) : undefined;
    return addVersion(step, history, active, feedback, placement);
  }
  if (action !== 'apply' && action !== 'restore') throw new SkillLearningError(404, 'UNKNOWN_SKILL_ACTION');
  if (input.expectedActiveVersion !== active.version) throw new SkillLearningError(409, 'SKILL_VERSION_CHANGED');
  const version = typeof input.version === 'number' && Number.isInteger(input.version) ? getVersion(history, input.version) : undefined;
  if (!version) throw new SkillLearningError(404, 'SKILL_VERSION_NOT_FOUND');

  if (action === 'restore') {
    if (!version.appliedAt) throw new SkillLearningError(409, 'SKILL_VERSION_NOT_APPLIED');
    const origin = getOrigin(history, version);
    return { ...step, skillSource: origin, skillLearning: { ...history, activeVersion: version.version } };
  }

  if (version.basedOn !== active.version || version.appliedAt) throw new SkillLearningError(409, 'SKILL_VERSION_CHANGED');
  let evaluation = version.evaluation;
  if (evaluation?.kind === 'fixture' && !passesFixtures(evaluation)) {
    throw new SkillLearningError(409, 'SKILL_EVALUATION_FAILED');
  }
  if (!evaluation) {
    const note = shortText(input.note);
    if (!note) throw new SkillLearningError(409, 'SKILL_VERIFICATION_REQUIRED');
    evaluation = { kind: 'manual', note };
  }
  const updated = { ...version, evaluation, appliedAt: new Date().toISOString() };
  return {
    ...step,
    skillLearning: {
      ...history,
      activeVersion: version.version,
      versions: history.versions.map(item => item.version === updated.version ? updated : item),
    },
  };
}

export function learnFromSimulation(step: ProposalStep): { step: ProposalStep; passed: boolean; version?: number } {
  const history = step.skillLearning ?? initialHistory(step);
  const active = getVersion(history, history.activeVersion)!;
  const placement = active.captionPlacement ?? 'center';
  const collision = cases.find(item => !passesCase(placement, item.face));
  if (!collision) return { step, passed: true };

  const alreadySuggested = history.versions.some(version => version.basedOn === active.version
    && version.captionPlacement === 'prefer_lower' && version.evaluation?.kind === 'fixture');
  if (alreadySuggested) return { step, passed: false };

  const feedback: SkillFeedback[] = [
    { source: 'self_check', message: 'CAPTIONS_OVERLAP_SUBJECT', caseId: collision.id },
    { source: 'peer_review', message: 'USE_CLEAR_CAPTION_BAND', caseId: collision.id },
  ];
  return { step: addVersion(step, history, active, feedback, 'prefer_lower'), passed: false, version: history.versions.length + 1 };
}

function initialHistory(step: ProposalStep): SkillLearning {
  const time = new Date().toISOString();
  return {
    activeVersion: 1, autoApply: false,
    versions: [{
      version: 1, origin: step.skillSource ?? { kind: 'built_in', status: 'available' },
      feedback: [], createdAt: time, appliedAt: time,
    }],
  };
}

function addVersion(step: ProposalStep, history: SkillLearning, active: SkillVersion, feedback: SkillFeedback[], placement?: CaptionPlacement): ProposalStep {
  const version = history.versions.length + 1;
  const time = new Date().toISOString();
  const evaluation = placement ? evaluate(active.captionPlacement ?? 'center', placement) : undefined;
  const applied = history.autoApply && evaluation !== undefined && passesFixtures(evaluation);
  const revision: SkillVersion = {
    version, basedOn: active.version, feedback, evaluation, createdAt: time,
    captionPlacement: placement ?? active.captionPlacement,
    instruction: placement ? guidance[placement] : feedback[0].message,
    appliedAt: applied ? time : undefined,
  };
  return {
    ...step,
    skillLearning: { ...history, activeVersion: applied ? version : active.version, versions: [...history.versions, revision] },
  };
}

function getVersion(history: SkillLearning, version: number) {
  return history.versions[version - 1];
}

function getOrigin(history: SkillLearning, version: SkillVersion): SkillSource | undefined {
  let current: SkillVersion | undefined = version;
  while (current?.basedOn !== undefined) current = getVersion(history, current.basedOn);
  return current?.origin;
}

function evaluate(before: CaptionPlacement, after: CaptionPlacement): Extract<SkillEvaluation, { kind: 'fixture' }> {
  return { kind: 'fixture', cases: cases.map(item => ({
    id: item.id,
    beforePassed: passesCase(before, item.face),
    afterPassed: passesCase(after, item.face),
  })) };
}

function passesFixtures(evaluation: Extract<SkillEvaluation, { kind: 'fixture' }>) {
  return evaluation.cases.every(item => item.afterPassed);
}

function overlaps(band: Band, face?: Band) {
  return face !== undefined && band[0] < face[1] && face[0] < band[1];
}

function passesCase(placement: CaptionPlacement, face?: Band) {
  const band = placement === 'center' || (placement === 'prefer_lower' && overlaps(lower, face)) ? centered : lower;
  return band[0] >= 0.1 && band[1] <= 0.9 && !overlaps(band, face);
}

function shortText(value: unknown) {
  if (typeof value === 'string' && value.length <= 1500) return value.trim();
}

function extractPlacement(text: string): CaptionPlacement | undefined {
  const normalized = text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
  if (!/\b(phu de|caption|subtitle)s?\b/.test(normalized)) return;
  if (/\b(khong|dung|tranh|not|never)\b.{0,32}\b(thap|duoi|giua|lower|bottom|center)\b/.test(normalized)) return;
  if (/\b(tranh|khong che|avoid|clear)\b.{0,24}\b(mat|face)\b/.test(normalized)) return 'prefer_lower';
  if (/\b(giua|trung tam|center)\b/.test(normalized)) return 'center';
  if (!/\b(thap|duoi|lower|bottom)\b/.test(normalized)) return;
  if (/\b(luon|co dinh|always|fixed)\b/.test(normalized)) return 'fixed_lower';
  return 'prefer_lower';
}
