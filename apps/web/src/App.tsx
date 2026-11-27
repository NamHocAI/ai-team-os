import { useEffect, useState } from 'react';
import type { WorkBoard, WorkOrder } from '../../../packages/contracts/src/index.js';
import { AppShell } from './components/AppShell.js';
import { OverviewScreen } from './screens/OverviewScreen.js';
import { OfficeScreen } from './screens/OfficeScreen.js';
import { CreateSystemScreen } from './screens/CreateSystemScreen.js';
import { TeamsScreen } from './screens/TeamsScreen.js';
import { ChatScreen } from './screens/ChatScreen.js';
import { WorkScreen } from './screens/WorkScreen.js';
import { ApprovalsScreen } from './screens/ApprovalsScreen.js';
import { SkillsScreen } from './screens/SkillsScreen.js';
import { ProvidersScreen } from './screens/ProvidersScreen.js';
import { SettingsScreen } from './screens/SettingsScreen.js';
import type { AppView, ApprovalStatus } from './types.js';
import { appCopy } from './uiCopy.js';
import { loadWorkBoard } from './screens/workApi.js';

export function App() {
  const [activeView, setActiveView] = useState<AppView>(() => window.location.hash === '#chat' ? 'chat' : 'overview');
  const [mobileOpen, setMobileOpen] = useState(false);
  const [workspace, setWorkspace] = useState<string>(appCopy.workspace);
  const [showApprovalBadge, setShowApprovalBadge] = useState(true);
  const [approvalStatuses, setApprovalStatuses] = useState<Record<string, ApprovalStatus>>({ storyboard: 'pending', 'draft-review': 'pending' });
  const [workBoard, setWorkBoard] = useState<WorkBoard | null>(null);
  const [workLoading, setWorkLoading] = useState(true);
  const [workError, setWorkError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [workSelection, setWorkSelection] = useState<{ teamId?: string; orderId?: string }>({});
  const [chatTeam, setChatTeam] = useState<string>();
  const [skillTarget, setSkillTarget] = useState<{ teamId: string; stepIndex: number }>();
  const pending = workBoard?.orders.filter(order => order.attempts.at(-1)?.status === 'awaiting_approval') ?? [];

  useEffect(() => {
    const controller = new AbortController();
    setWorkLoading(true);
    setWorkError('');
    loadWorkBoard(controller.signal).then(board => {
      if (!controller.signal.aborted) setWorkBoard(board);
    }).catch(() => {
      if (!controller.signal.aborted) setWorkError('Không thể tải đội và công việc.');
    }).finally(() => {
      if (!controller.signal.aborted) setWorkLoading(false);
    });
    return () => controller.abort();
  }, [activeView, refresh]);

  function selectView(view: AppView) {
    if (view === 'chat' || window.location.hash === '#chat') {
      const { pathname, search } = window.location;
      window.history.replaceState(null, '', `${pathname}${search}${view === 'chat' ? '#chat' : ''}`);
    }
    setActiveView(view);
  }

  function navigate(view: AppView) {
    if (view === 'work') setWorkSelection({});
    if (view === 'chat') setChatTeam(undefined);
    if (view === 'create') setSkillTarget(undefined);
    selectView(view);
  }

  function showWork(selection: { teamId?: string; orderId?: string }) {
    if (selection.teamId && !workBoard?.teams.some(team => team.id === selection.teamId)) setWorkLoading(true);
    setWorkSelection(selection);
    selectView('work');
  }

  function openTeamChat(teamId: string) {
    setChatTeam(teamId);
    selectView('chat');
  }

  function openSkill(teamId: string, stepIndex: number) {
    setSkillTarget({ teamId, stepIndex });
    selectView('create');
  }

  function recordWork(order: WorkOrder) {
    setWorkBoard(board => board && ({ ...board, orders: [order, ...board.orders.filter(item => item.id !== order.id)] }));
    if (order.chat && order.attempts.at(-1)?.status === 'completed') setRefresh(value => value + 1);
  }

  const screen = {
    overview: <OverviewScreen onNavigate={navigate} pendingWork={pending[0]} pendingCount={pending.length}
      openWorkCount={workBoard?.orders.filter(order => order.attempts.at(-1)?.status !== 'completed').length ?? 0} />,
    office: <OfficeScreen onNavigate={navigate} />,
    create: <CreateSystemScreen key={skillTarget ? `${skillTarget.teamId}:${skillTarget.stepIndex}` : 'create'}
      skillTarget={skillTarget} onAssign={id => showWork({ teamId: id })} />,
    teams: <TeamsScreen teams={workBoard?.teams ?? []} loading={workLoading} loadError={workError}
      onCreate={() => navigate('create')} onAssign={id => showWork({ teamId: id })} onChat={openTeamChat}
      onRefresh={() => setRefresh(value => value + 1)} />,
    chat: <ChatScreen key={chatTeam ?? 'chat'} preferredTeam={chatTeam} onOpenWork={order => showWork({ teamId: order.team.id, orderId: order.id })}
      onOpenSkill={openSkill} onWorkChanged={() => setRefresh(value => value + 1)} />,
    work: <WorkScreen board={workBoard} loading={workLoading} loadError={workError} {...workSelection}
      onStored={recordWork} onRefresh={() => setRefresh(value => value + 1)} onCreateTeam={() => navigate('create')} />,
    approvals: <ApprovalsScreen pending={pending} loading={workLoading} loadError={workError}
      statuses={approvalStatuses} onDecision={(id, status) => setApprovalStatuses(current => ({ ...current, [id]: status }))}
      onOpenOrder={order => showWork({ teamId: order.team.id, orderId: order.id })} />,
    skills: <SkillsScreen />,
    providers: <ProvidersScreen />,
    settings: <SettingsScreen workspace={workspace} showApprovalBadge={showApprovalBadge} onSaveWorkspace={setWorkspace} onToggleApprovalBadge={setShowApprovalBadge} />,
  }[activeView];

  return <AppShell activeView={activeView} approvalCount={pending.length} workspace={workspace} showApprovalBadge={showApprovalBadge} mobileOpen={mobileOpen} onNavigate={navigate} onToggleMobile={() => setMobileOpen(open => !open)}>{screen}</AppShell>;
}
