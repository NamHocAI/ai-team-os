import type { AgentKind } from './components/AgentFace.js';
export type AppView = 'overview' | 'office' | 'create' | 'teams' | 'chat' | 'work' | 'approvals' | 'skills' | 'providers' | 'settings';

export type SystemStatus = 'active' | 'draft' | 'setup';
export type AgentStatus = 'working' | 'ready' | 'reviewing' | 'paused';
export type ApprovalStatus = 'pending' | 'approved' | 'changes_requested';

export interface DemoSystem {
  id: string;
  name: string;
  description: string;
  status: SystemStatus;
  domain: string;
  agents: number;
  runs: number;
  lastActivity: string;
}

export interface DemoAgent {
  id: string;
  systemId: string;
  name: string;
  initials: string;
  role: string;
  provider: string;
  model: string;
  status: AgentStatus;
  currentTask: string;
  skills: string[];
  permissions: string[];
  recentWork: string[];
  accent: string;
  kind: AgentKind;
}

export interface PipelineNode {
  id: string;
  label: string;
  owner: string;
  location: 'local' | 'cloud' | 'either';
  duration: string;
  status: 'done' | 'current' | 'waiting' | 'locked';
  approval?: boolean;
}

export interface DemoApproval {
  id: string;
  title: string;
  summary: string;
  createdBy: string;
  artifact: string;
  changes: string[];
  estimate: string;
  createdAt: string;
  type: string;
}
