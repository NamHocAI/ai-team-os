export type ExecutionStrategy = 'solo' | 'build_review' | 'high_risk_council';
export type WorkflowState = 'analyze' | 'plan' | 'execute' | 'verify' | 'review' | 'approve' | 'publish';
export type ProviderName = 'codex' | 'claude';

export interface StructuredOperation {
  tool: string;
  action: string;
  path?: string;
  input?: Record<string, unknown>;
}

export interface JobEnvelope {
  deviceId: string;
  workspaceId: string;
  runId: string;
  taskId: string;
  tool: string;
  action: string;
  payloadHash: string;
  artifactHash: string;
  maxBudget: number;
  expiresAt: number;
  nonce: string;
  idempotencyKey: string;
  signature: string;
}

export interface PolicyDecision {
  allowed: boolean;
  reasonCode: string;
  canonicalPath?: string;
}

export interface RunEvent {
  id: string;
  runId: string;
  taskId: string;
  kind: 'task_started' | 'artifact_recorded' | 'task_completed' | 'task_failed';
  at: number;
  artifactHash?: string;
}

export interface TeamRole {
  id: string;
  label: string;
  provider: ProviderName | 'unassigned';
  responsibility: string;
  /** Explicit step ownership. When absent, ownership follows the planner/builder/reviewer stage mapping. */
  skillIds?: string[];
  rules?: string[];
}

export interface ProposalBrief {
  input: string;
  output: string;
  approval: string;
}

export type SkillSourceInput =
  | { kind: 'built_in' }
  | { kind: 'custom'; description: string }
  | { kind: 'github'; url?: string };

export type SkillSourceKind = SkillSourceInput['kind'];

export interface GitHubSkillCandidate {
  id: string;
  repository: string;
  path: string;
  sha: string;
  url: string;
}

export interface GitHubSkillPreview extends GitHubSkillCandidate {
  name: string;
  description: string;
  content: string;
}

export type SkillSource =
  | { kind: 'built_in'; status: 'available' }
  | { kind: 'custom'; status: 'pending_review'; description: string }
  | { kind: 'github'; status: 'pending_review'; url?: string; githubSkill?: GitHubSkillPreview };

export type CaptionPlacement = 'center' | 'prefer_lower' | 'fixed_lower';
export type CaptionCase = 'face_in_center' | 'face_in_lower_band' | 'no_face';

export interface SkillFeedback {
  source: 'user' | 'self_check' | 'peer_review';
  message: string;
  caseId?: CaptionCase;
  requestId?: string;
}

export type SkillEvaluation =
  | { kind: 'fixture'; cases: { id: CaptionCase; beforePassed: boolean; afterPassed: boolean }[] }
  | { kind: 'manual'; note: string };

export interface SkillVersion {
  version: number;
  basedOn?: number;
  origin?: SkillSource;
  feedback: SkillFeedback[];
  instruction?: string;
  captionPlacement?: CaptionPlacement;
  evaluation?: SkillEvaluation;
  createdAt: string;
  appliedAt?: string;
}

export interface SkillLearning {
  activeVersion: number;
  autoApply: boolean;
  versions: SkillVersion[];
}

export interface ProposalStep {
  state: WorkflowState;
  label: string;
  skillId: string;
  skillSource?: SkillSource;
  skillLearning?: SkillLearning;
  location: 'local' | 'cloud' | 'either';
  localRequired: boolean;
  approvalRequired: boolean;
  gate?: string;
}

export interface TeamBlueprint {
  id: string;
  request: string;
  preset?: 'video_studio' | 'marketing';
  brief?: ProposalBrief;
  domain: 'video' | 'code_review' | 'general';
  strategy: ExecutionStrategy;
  roles: TeamRole[];
  reasonCodes: string[];
  rules: string[];
  operatingGuide: string[];
  steps: ProposalStep[];
  estimatedUsage: { agentTurns: number; maxAgents: number; cost: 'local_or_plan_included'; note: string };
  simulationOnly: true;
}

export interface SimulationResult {
  status: 'simulated';
  events: { state: WorkflowState; label: string; reasonCode: string; skillId: string; skillVersion?: number }[];
  skillUpdate?: { stepIndex: number; version: number; applied: boolean };
  captionCheck?: { stepIndex: number; passed: boolean };
}

export type WorkStatus = 'waiting_dependency' | 'waiting_input' | 'awaiting_approval' | 'changes_requested' | 'completed';
export type WorkDecisionKind = 'approved' | 'changes_requested';

export interface WorkTeam {
  id: string;
  domain: TeamBlueprint['domain'];
  label: string;
  preset?: TeamBlueprint['preset'];
}

export interface WorkStep {
  label: string;
  skillId: string;
  skillVersion: number;
  approvalRequired: boolean;
}

export interface WorkDecision {
  stepIndex: number;
  decision: WorkDecisionKind;
  note?: string;
  at: string;
}

export interface WorkAttempt {
  request: string;
  inputs: string[];
  cursor: number;
  status: WorkStatus;
  decisions: WorkDecision[];
  startedAt: string;
  result?: string;
  /** Information an agent asked the user for. Sensitive values are never stored: only providedAt is kept. */
  requests?: InputRequest[];
}

export interface InputNeed {
  id: string;
  label: string;
  hint: string;
  sensitive: boolean;
}

export interface InputRequest extends InputNeed {
  providedAt?: string;
  value?: string;
}

export interface WorkOrder {
  id: string;
  requestId: string;
  team: WorkTeam;
  simulationOnly: true;
  steps: WorkStep[];
  attempts: WorkAttempt[];
  revision: number;
  updatedAt: string;
  chat?: { threadId: string; messageId: string; assignee: ChatAgent; skillId: string; reason: string;
    stageId?: string; stageLabel?: string; simulatedResult?: string; needs?: InputNeed[];
    /** File the assignee hands on when this stage finishes. */
    deliverable?: ChatAttachment };
  dependsOn?: string;
  additions?: ChatWorkAddition[];
  handoff?: WorkHandoff;
}

export interface ChatWorkAddition {
  messageId: string;
  text: string;
  inputs: string[];
  at: string;
}

export interface WorkHandoff {
  fromOrderId: string;
  request: string;
  inputs: string[];
  additions: ChatWorkAddition[];
  result: string;
  at: string;
  /** Earlier hand-offs in the same chain, oldest first, so later agents see what teammates did. */
  earlier?: WorkHandoff[];
  /** Files the previous agent produced, as "attachment:<id>:<kind> <name>" references. */
  deliverables?: string[];
  fromAgent?: string;
  fromStage?: string;
}

export interface ChatAgent {
  id: string;
  label: string;
  teamId?: string;
  teamLabel?: string;
  routingRole?: 'dev' | 'marketing';
  responsibility?: string;
  rules?: string[];
  skills: { index: number; id: string; label: string }[];
}

export type TeamTemplate = 'marketing' | 'dev' | 'video';

export interface FormationStage {
  id: string;
  label: string;
  skillId: string;
  state: WorkflowState;
  gate?: boolean;
  needs?: InputNeed[];
  simulatedResult: string;
  /** File the agent sends when the stage is done. A body replaces the generated Markdown report. */
  deliverable?: StageDeliverable;
}

export interface StageDeliverable {
  name: string;
  body?: string;
}

export interface FormationRole {
  label: string;
  responsibility: string;
  skillIds: string[];
  rules: string[];
}

export interface FormationMember {
  key: string;
  /** Existing saved agent chosen for these stages. */
  agentId?: string;
  /** Saved agents that could also take these stages. */
  candidates: string[];
  /** Agent to create when no saved agent fits, or when the user chooses a new one. */
  newRole?: FormationRole;
  /** Agent id reserved for the new-role option, derived when the proposal is returned. */
  newAgentId?: string;
  reason: string;
  stageIds: string[];
}

export interface TeamFormation {
  goal: string;
  template: TeamTemplate;
  title: string;
  assumptions: string[];
  stages: FormationStage[];
  members: FormationMember[];
}

export interface PlaybookStage {
  id: string;
  label: string;
  ownerId: string;
  skillId: string;
  teamId: string;
  stepIndex: number;
  gate?: boolean;
  needs?: InputNeed[];
  simulatedResult: string;
  deliverable?: StageDeliverable;
}

export interface Playbook {
  goal: string;
  template: TeamTemplate;
  stages: PlaybookStage[];
}

export interface MemberProfile {
  rules: string[];
  skillIds: string[];
}

export interface ChatActivity {
  id: string;
  at: string;
  author: string;
  orderId: string;
  kind: 'started' | 'handoff' | 'waiting_approval' | 'waiting_input' | 'input_received' | 'completed';
  text: string;
  /** Files the agent sends with this event, such as its result when a stage finishes. */
  attachments?: ChatAttachment[];
}

export interface AgentMemoryEntry {
  at: string;
  kind: 'assigned' | 'completed' | 'handoff_received' | 'handoff_sent' | 'waiting' | 'feedback' | 'membership' | 'teammate';
  text: string;
  threadId?: string;
  orderId?: string;
  agentId?: string;
}

export interface AgentMemory {
  agentId: string;
  open: string[];
  entries: AgentMemoryEntry[];
}

export type ChatAction =
  | { kind: 'coordinate'; devMemberId?: string; marketingMemberId?: string }
  | { kind: 'assign' | 'feedback'; memberId: string; stepIndex: number }
  | { kind: 'supplement'; orderId: string }
  | { kind: 'form_team' }
  | { kind: 'run_playbook' };

export type ChatOutcome =
  | { kind: 'note'; text: string }
  | { kind: 'blocked'; nextStep: string; reason?: 'format' | 'missing_skill' | 'choose_agent' | 'template';
      missing?: ('dev' | 'marketing')[]; candidates?: { dev?: string[]; marketing?: string[] } }
  | { kind: 'work'; orderIds: string[] }
  | { kind: 'supplement'; orderId: string }
  | { kind: 'feedback'; teamId: string; stepIndex: number; skillId: string; version: number }
  | { kind: 'team_proposal'; formation: TeamFormation }
  | { kind: 'team_formed'; threadId: string; teamId?: string; choices: Record<string, string> }
  | { kind: 'recall'; text: string; orderIds: string[] };

export interface ChatAttachment {
  /** SHA-256 of the file bytes. */
  id: string;
  name: string;
  type: string;
  size: number;
  /** Images and videos verified by their signature are previewed; everything else is a download. */
  kind: 'image' | 'video' | 'file';
}

export interface ChatMessage extends ChatWorkAddition {
  /** Files sent with the message. They also travel into work as "attachment:<id>:<kind> <name>" inputs. */
  attachments?: ChatAttachment[];
  /** Agent id for messages written by an agent. Absent for messages the user sent. */
  author?: string;
  action?: ChatAction;
  routing?: { devMemberId: string; marketingMemberId: string };
  outcome?: ChatOutcome;
}

export interface ChatThread {
  id: string;
  title: string;
  kind: 'direct' | 'group';
  memberIds: string[];
  messages: ChatMessage[];
  updatedAt: string;
  profiles?: Record<string, MemberProfile>;
  playbook?: Playbook;
  /** Derived by the server from the thread's work orders. Never stored. */
  activity?: ChatActivity[];
}

export interface ChatBoard {
  agents: ChatAgent[];
  threads: ChatThread[];
  orders: WorkOrder[];
}

export interface ChatUpdate {
  thread: ChatThread;
  orders: WorkOrder[];
}

export interface WorkBoard {
  teams: WorkTeam[];
  orders: WorkOrder[];
}

export interface SkillManifest {
  id: string;
  domain: TeamBlueprint['domain'];
  stage: WorkflowState;
  instruction: string;
  inputSchema: string;
  outputSchema: string;
  rubric: string[];
  toolAllowlist: string[];
  eval: string;
  provenance: string;
}
