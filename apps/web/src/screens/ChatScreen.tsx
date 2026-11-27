import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, FormEvent, KeyboardEvent, RefObject } from 'react';
import type {
  ChatAction, ChatActivity, ChatAgent, ChatBoard, ChatMessage, ChatThread, ChatUpdate, WorkOrder,
} from '../../../../packages/contracts/src/index.js';
import { StatusPill } from '../components/Ui.js';
import { AgentFace, agentColor, agentKindLabel } from '../components/AgentFace.js';
import { translate } from '../uiCopy.js';
import { ChatRequestError, chatRequest, uploadAttachment } from './chatApi.js';
import { ChatAttachments, maxFileBytes, maxFiles, PendingFiles } from './ChatAttachments.js';
import type { PendingFile } from './ChatAttachments.js';
import { ChatInputRequest } from './ChatInputRequest.js';
import { ChatMemberProfile, ChatMemory } from './ChatMemory.js';
import { ChatTeamProposal } from './ChatTeamProposal.js';
import { HandoffContext, InputReferences, WorkAdditions } from './WorkContext.js';
import { parseWorkInputs, saveWorkOrder, WorkRequestError, workStatusLabels, workStatusTones } from './workApi.js';

const example = 'Dev: Thêm bộ lọc trạng thái trên trang Công việc.\nMarketing: Soạn bản nháp giới thiệu bộ lọc cho người dùng.';
const localNote = 'Hội thoại và bàn giao được lưu trên máy. Gửi ra ngoài công ty và xuất bản cần quyền riêng.';
const wideQuery = '(min-width: 1181px)';

type ChatProps = {
  preferredTeam?: string;
  onOpenWork: (order: WorkOrder) => void;
  onOpenSkill: (teamId: string, stepIndex: number) => void;
  onWorkChanged: () => void;
};
type AvatarSize = 'small' | 'medium' | 'large';
type PanelState = 'auto' | 'open' | 'closed';

function agentName(agent: ChatAgent) {
  return [translate(agent.label), agent.teamLabel].filter(Boolean).join(' · ');
}

function threadTitle(thread: ChatThread, agents: ChatAgent[]) {
  const agent = thread.kind === 'direct' && agents.find(item => item.id === thread.memberIds[0]);
  return agent ? agentName(agent) : thread.title;
}

function threadMembers(thread: ChatThread, agents: ChatAgent[]) {
  return thread.memberIds.flatMap(id => agents.filter(agent => agent.id === id));
}

function timeLabel(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toDateString() === new Date().toDateString()
    ? date.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })
    : date.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' });
}

function threadPreview(thread: ChatThread, agents: ChatAgent[]) {
  const last = thread.messages.at(-1);
  const speaker = last?.author ? translate(agents.find(agent => agent.id === last.author)?.label ?? 'Agent') : 'Bạn';
  if (last && !last.text && last.attachments?.length) {
    const count = last.attachments.length;
    return `${speaker}: ${last.attachments.every(item => item.kind === 'image') ? `📷 ${count} ảnh` : `📎 ${count} tệp`}`;
  }
  if (last) return `${speaker}: ${last.text.replace(/\s+/g, ' ')}`;
  return thread.kind === 'group' ? `${thread.memberIds.length} agent` : 'Chat riêng';
}

function storedThreadId() {
  return window.sessionStorage.getItem('ai-team-os.chat.active') ?? '';
}

function chatError(cause: unknown) {
  return cause instanceof TypeError ? 'Không thể kết nối bộ điều phối trên máy.'
    : cause instanceof Error ? cause.message : 'Không thể cập nhật Chat.';
}

function useMedia(query: string) {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const media = window.matchMedia(query);
    const sync = () => setMatches(media.matches);
    sync();
    media.addEventListener('change', sync);
    return () => media.removeEventListener('change', sync);
  }, [query]);
  return matches;
}

export function ThreadAvatar({ thread, agents, size }: { thread: ChatThread; agents: ChatAgent[]; size: AvatarSize }) {
  const members = threadMembers(thread, agents);
  if (members.length < 2) {
    const agent = members[0];
    return <span className={`chat-avatar ${size}`} aria-hidden="true">
      <AgentFace agent={agent} fallbackId={thread.id} size={size} />
    </span>;
  }
  // Show the working members first so each group's cluster looks like its own team.
  const workers = members.filter(agent => agent.id !== 'coordinator');
  const shown = (workers.length >= 2 ? workers : members).slice(0, 3);
  return <span className={`chat-avatar-cluster ${size} count-${shown.length}`} aria-hidden="true">
    {shown.map(agent => <AgentFace key={agent.id} agent={agent} size="mini" />)}
  </span>;
}

export function ChatScreen({ preferredTeam, onOpenWork, onOpenSkill, onWorkChanged }: ChatProps) {
  const [board, setBoard] = useState<ChatBoard | null>(null);
  const [selectedId, setSelectedId] = useState(storedThreadId);
  const [showInbox, setShowInbox] = useState(false);
  const [creating, setCreating] = useState(Boolean(preferredTeam));
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState('');
  const [panel, setPanel] = useState<PanelState>('auto');
  const [inboxCollapsed, setInboxCollapsed] = useState(() => {
    try { return window.localStorage.getItem('ai-team-os.chat.inbox.collapsed') === '1'; } catch { return false; }
  });

  function toggleInbox() {
    setInboxCollapsed(current => {
      try { window.localStorage.setItem('ai-team-os.chat.inbox.collapsed', current ? '0' : '1'); } catch { /* Storage may be blocked. */ }
      return !current;
    });
    setSearching(false);
    setQuery('');
  }
  const wide = useMedia(wideQuery);
  const heading = useRef<HTMLHeadingElement>(null);
  const start = useRef<HTMLButtonElement>(null);
  const infoButton = useRef<HTMLButtonElement>(null);
  const focusPanel = useRef(false);
  const active = board?.threads.find(thread => thread.id === selectedId) ?? board?.threads[0];
  const orders = board?.orders.filter(order => order.chat?.threadId === active?.id) ?? [];
  const roster = board?.agents ?? [];
  const hasDev = roster.some(agent => agent.routingRole === 'dev');
  const hasMarketing = roster.some(agent => agent.routingRole === 'marketing');
  const detailsOpen = Boolean(active && !creating) && (wide ? panel !== 'closed' : panel === 'open');
  const search = query.trim().toLowerCase();
  const visibleThreads = (board?.threads ?? []).filter(thread => !search
    || `${threadTitle(thread, roster)} ${threadPreview(thread, roster)}`.toLowerCase().includes(search));

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    chatRequest<ChatBoard>('', undefined, controller.signal).then(data => {
      if (controller.signal.aborted) return;
      setBoard(data);
      setSelectedId(current => data.threads.some(thread => thread.id === current) ? current : data.threads[0]?.id ?? '');
    }).catch(cause => {
      if (!controller.signal.aborted) setError(chatError(cause));
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [refresh]);

  useEffect(() => {
    if (selectedId) window.sessionStorage.setItem('ai-team-os.chat.active', selectedId);
  }, [selectedId]);

  function openThread(id: string) {
    setSelectedId(id);
    setCreating(false);
    setShowInbox(false);
    setPanel(current => current === 'open' ? 'auto' : current);
    setNotice('');
    setError('');
    requestAnimationFrame(() => heading.current?.focus());
  }

  function toggleDetails() {
    focusPanel.current = !detailsOpen;
    setPanel(detailsOpen ? 'closed' : 'open');
  }

  function closeDetails() {
    focusPanel.current = false;
    setPanel('closed');
    requestAnimationFrame(() => infoButton.current?.focus());
  }

  async function createThread(memberIds: string[], title?: string) {
    setBusy(true);
    setError('');
    try {
      const thread = await chatRequest<ChatThread>('/threads', { memberIds, title });
      setBoard(current => current && { ...current, threads: [thread, ...current.threads.filter(item => item.id !== thread.id)] });
      openThread(thread.id);
    } catch (cause) {
      setError(chatError(cause));
    } finally {
      setBusy(false);
    }
  }

  async function saveTeam(kind: 'dev' | 'marketing') {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await chatRequest(`/team-templates/${kind}`, {});
      setBoard(await chatRequest<ChatBoard>());
      setNotice(kind === 'dev' ? 'Đã lưu đội Dev.' : 'Đã lưu đội Marketing.');
      onWorkChanged();
    } catch (cause) {
      setError(chatError(cause));
    } finally {
      setBusy(false);
    }
  }

  async function update(path: string, body: object) {
    const data = await chatRequest<ChatUpdate>(path, body).catch(cause => {
      if (cause instanceof ChatRequestError && cause.status === 409) setRefresh(value => value + 1);
      throw cause;
    });
    setBoard(current => current && ({
      ...current, threads: [data.thread, ...current.threads.filter(thread => thread.id !== data.thread.id)],
      orders: [...data.orders, ...current.orders.filter(order => order.chat?.threadId !== data.thread.id)],
    }));
    onWorkChanged();
  }

  async function approveTeam(path: string, choices: Record<string, string>) {
    const data = await chatRequest<ChatUpdate>(path, { choices }).catch(cause => {
      if (cause instanceof ChatRequestError && cause.status === 409) setRefresh(value => value + 1);
      throw cause;
    });
    setBoard(await chatRequest<ChatBoard>());
    openThread(data.thread.id);
    setNotice(`Đã lập ${data.thread.title}. Các thành viên đã giới thiệu và bắt đầu lượt đầu.`);
    onWorkChanged();
  }

  async function submitInputs(order: WorkOrder, values: Record<string, string>) {
    try {
      await saveWorkOrder(`/${order.id}/inputs`, { revision: order.revision, values });
    } catch (cause) {
      if (cause instanceof WorkRequestError && cause.code === 'WORK_GATE_CHANGED') setRefresh(value => value + 1);
      throw cause;
    }
    setBoard(await chatRequest<ChatBoard>());
    onWorkChanged();
  }

  if (!board) {
    return <div className="screen chat-screen chat-screen-loading">
      <h1 className="visually-hidden">Chat</h1>
      {loading && <p role="status">Đang tải hội thoại…</p>}
      {!loading && error && <p role="alert" className="inline-error">{error} <button type="button" className="text-button"
        onClick={() => setRefresh(value => value + 1)}>Tải lại</button></p>}
    </div>;
  }

  const layout = ['paper-card', 'chat-app', active && 'has-thread', showInbox && 'show-inbox', creating && 'is-creating',
    detailsOpen && 'show-details', inboxCollapsed && 'inbox-collapsed'].filter(Boolean).join(' ');

  return <div className="screen chat-screen">
    <div className={layout}>
      {(error || notice) && <div className="chat-toast">
        {error && <p role="alert" className="inline-error"><span>{error}</span>
          <button type="button" className="text-button" disabled={busy || loading} onClick={() => setRefresh(value => value + 1)}>Tải lại</button>
          <button type="button" className="chat-toast-close" aria-label="Đóng thông báo" onClick={() => setError('')}>×</button></p>}
        {notice && <p role="status" className="chat-notice"><span>{notice}</span>
          <button type="button" className="chat-toast-close" aria-label="Đóng thông báo" onClick={() => setNotice('')}>×</button></p>}
      </div>}

      <aside className="chat-inbox" aria-label="Danh sách hội thoại">
        <header className="chat-inbox-header">
          <h1>Chat</h1>
          <div>
            <button type="button" className="chat-icon-button chat-inbox-collapse" onClick={toggleInbox} aria-expanded={!inboxCollapsed}
              aria-label={inboxCollapsed ? 'Mở rộng danh sách hội thoại' : 'Thu gọn danh sách hội thoại'}
              title={inboxCollapsed ? 'Mở rộng danh sách hội thoại' : 'Thu gọn danh sách hội thoại'}>{inboxCollapsed ? '»' : '«'}</button>
            <button type="button" className="chat-icon-button chat-inbox-search" aria-label="Tìm hội thoại" aria-expanded={searching}
              aria-controls="chat-search-box" onClick={() => {
                setSearching(value => !value);
                setQuery('');
              }}>⌕</button>
            <button type="button" className="chat-icon-button" ref={start} aria-label="Hội thoại mới" disabled={busy || creating}
              onClick={() => {
                setCreating(true);
                setNotice('');
                setError('');
              }}>＋</button>
          </div>
        </header>
        {searching && <div className="chat-search" id="chat-search-box">
          <label htmlFor="chat-search" className="visually-hidden">Tìm theo tên hoặc tin nhắn</label>
          <input id="chat-search" type="search" autoFocus placeholder="Tìm hội thoại…" value={query}
            onChange={event => setQuery(event.target.value)} />
        </div>}
        {visibleThreads.length ? <ul className="chat-thread-list">{visibleThreads.map(thread => {
          const preview = threadPreview(thread, roster);
          return <li key={thread.id}>
            <button type="button" className="chat-thread-button" aria-pressed={!creating && active?.id === thread.id}
              title={inboxCollapsed ? `${threadTitle(thread, roster)} · ${preview}` : undefined}
              disabled={busy} onClick={() => openThread(thread.id)}>
              <ThreadAvatar thread={thread} agents={roster} size="medium" />
              <span className="chat-thread-copy">
                <span className="chat-thread-top"><strong>{threadTitle(thread, roster)}</strong>
                  <time dateTime={thread.updatedAt}>{timeLabel(thread.updatedAt)}</time></span>
                <span className="chat-thread-preview" title={preview}>{preview}</span>
              </span>
            </button>
          </li>;
        })}</ul> : <p className="chat-thread-empty">{board.threads.length ? 'Không có hội thoại khớp.' : 'Chưa có hội thoại.'}</p>}
        {(!hasDev || !hasMarketing) && <details className="chat-team-setup" open>
          <summary>Đội cho luồng Dev → Marketing</summary>
          <p>Lưu đội còn thiếu để điều phối viên có thể chọn đúng skill.</p>
          <div className="chat-actions">
            {!hasDev && <button className="secondary-button" disabled={busy} onClick={() => void saveTeam('dev')}>Lưu đội mẫu Dev</button>}
            {!hasMarketing && <button className="secondary-button" disabled={busy} onClick={() => void saveTeam('marketing')}>Lưu đội mẫu Marketing</button>}
          </div>
        </details>}
      </aside>

      <section className="chat-main" aria-label="Nội dung hội thoại">
        {creating ? <ThreadSetup key={preferredTeam ?? 'new'} agents={roster} preferredTeam={preferredTeam} busy={busy}
          onCreate={createThread} onCancel={() => {
            setCreating(false);
            if (active) setShowInbox(true);
            requestAnimationFrame(() => start.current?.focus());
          }} />
          : active ? <Conversation key={active.id} thread={active} orders={orders} agents={roster} heading={heading}
            infoButton={infoButton} detailsOpen={detailsOpen} onToggleDetails={toggleDetails}
            onInbox={() => { setShowInbox(true); requestAnimationFrame(() => start.current?.focus()); }}
            onRefresh={() => setRefresh(value => value + 1)} refreshing={loading}
            onUpdate={update} onOpenWork={onOpenWork} onOpenSkill={onOpenSkill} onSaveTeam={saveTeam} savingTeam={busy}
            allOrders={board.orders} threads={board.threads} onApproveTeam={approveTeam} onSubmitInputs={submitInputs}
            onOpenThread={openThread} />
            : <div className="chat-empty">
              <span className="chat-empty-mark" aria-hidden="true">◫</span>
              <h2>Bắt đầu bằng một cuộc trò chuyện</h2>
              <p>Chọn một agent để chat riêng, chọn thành viên cho nhóm hoặc nhắn điều phối viên để tập hợp đội.</p>
              <p className="chat-system-note"><StatusPill tone="blue">Mô phỏng cục bộ</StatusPill> {localNote}</p>
              <button className="primary-button" onClick={() => void createThread(['coordinator'])} disabled={busy}>Nhắn điều phối viên</button>
            </div>}
      </section>

      {detailsOpen && active && <ThreadDetails key={active.id} thread={active} agents={roster} orders={orders}
        autoFocus={focusPanel.current} overlay={!wide} onClose={closeDetails} onOpenWork={onOpenWork}
        onAddMembers={memberIds => update(`/threads/${active.id}/members`, { memberIds })}
        onSaveProfile={(memberId, profile) => update(`/threads/${active.id}/members/${encodeURIComponent(memberId)}/profile`, profile)}
        memoryVersion={`${active.updatedAt}:${board.orders.reduce((sum, order) => sum + order.revision, 0)}`} />}
    </div>
  </div>;
}

function ThreadSetup({ agents, preferredTeam, busy, onCreate, onCancel }: {
  agents: ChatAgent[]; preferredTeam?: string; busy: boolean;
  onCreate: (ids: string[], title?: string) => Promise<void>; onCancel: () => void;
}) {
  const [kind, setKind] = useState<ChatThread['kind']>('direct');
  const [selected, setSelected] = useState(agents.find(agent => preferredTeam && agent.teamId === preferredTeam)?.id ?? 'coordinator');
  const [members, setMembers] = useState<string[]>(['coordinator']);
  const [title, setTitle] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  const direct = kind === 'direct';
  const validGroup = Boolean(title.trim()) && (members.length >= 2 || members[0] === 'coordinator');

  useEffect(() => { heading.current?.focus(); }, []);

  return <section className="chat-setup" aria-labelledby="chat-setup-heading">
    <h2 id="chat-setup-heading" tabIndex={-1} ref={heading}>Hội thoại mới</h2>
    <form onSubmit={event => {
      event.preventDefault();
      if (!busy && (direct || validGroup)) void onCreate(direct ? [selected] : members, direct ? undefined : title.trim());
    }}>
      <fieldset className="chat-kind">
        <legend>Loại hội thoại</legend>
        <label><input type="radio" name="chat-kind" checked={direct} onChange={() => setKind('direct')} disabled={busy} /> Chat riêng</label>
        <label><input type="radio" name="chat-kind" checked={!direct} onChange={() => setKind('group')} disabled={busy} /> Nhóm</label>
      </fieldset>
      {direct ? <div className="wizard-custom-field">
        <label htmlFor="chat-direct-agent">Agent</label>
        <select id="chat-direct-agent" value={selected} onChange={event => setSelected(event.target.value)} disabled={busy}>
          {agents.map(agent => <option key={agent.id} value={agent.id}>{agentName(agent)}</option>)}
        </select>
      </div> : <>
        <div className="wizard-custom-field">
          <label htmlFor="chat-group-name">Tên nhóm</label>
          <input id="chat-group-name" required maxLength={100} value={title} onChange={event => setTitle(event.target.value)} disabled={busy} />
        </div>
        <fieldset className="chat-member-options">
          <legend>Chọn thành viên</legend>
          <p>Chọn ít nhất hai agent hoặc chọn điều phối viên để tập hợp đội.</p>
          {agents.map(agent => <label key={agent.id}><input type="checkbox" checked={members.includes(agent.id)}
            disabled={busy || (members.length === 12 && !members.includes(agent.id))}
            onChange={event => setMembers(current => event.target.checked ? [...current, agent.id] : current.filter(id => id !== agent.id))} />
            <AgentFace agent={agent} size="small" />
            <span>{agentName(agent)}</span></label>)}
        </fieldset>
      </>}
      <div className="chat-actions">
        <button type="button" className="secondary-button" onClick={onCancel} disabled={busy}>Hủy</button>
        <button className="primary-button" disabled={busy || (!direct && !validGroup)}>{busy ? 'Đang mở…' : 'Mở hội thoại'}</button>
      </div>
    </form>
  </section>;
}

type DetailsTab = 'members' | 'flow' | 'work' | 'memory' | 'details';
const tabLabels: Record<DetailsTab, string> = {
  members: 'Thành viên', flow: 'Quy trình', work: 'Công việc', memory: 'Bộ nhớ', details: 'Chi tiết',
};

export function ThreadDetails({ thread, agents, orders, autoFocus, overlay, onClose, onOpenWork, onAddMembers, onSaveProfile, memoryVersion }: {
  thread: ChatThread; agents: ChatAgent[]; orders: WorkOrder[]; autoFocus: boolean; overlay: boolean;
  onClose: () => void; onOpenWork: (order: WorkOrder) => void; onAddMembers: (memberIds: string[]) => Promise<void>;
  onSaveProfile: (memberId: string, profile: { rules: string[]; skillIds: string[] }) => Promise<void>; memoryVersion: string;
}) {
  const [tab, setTab] = useState<DetailsTab>('members');
  const heading = useRef<HTMLHeadingElement>(null);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const [adding, setAdding] = useState(false);
  const [picks, setPicks] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [addError, setAddError] = useState('');
  const [openMember, setOpenMember] = useState('');
  const members = threadMembers(thread, agents);
  const workers = members.filter(agent => agent.id !== 'coordinator');
  const [memoryAgent, setMemoryAgent] = useState(workers[0]?.id ?? '');
  const memoryTarget = workers.find(agent => agent.id === memoryAgent) ?? workers[0];
  const candidates = agents.filter(agent => !thread.memberIds.includes(agent.id));
  const title = threadTitle(thread, agents);
  const detailTabs = (['members', 'flow', 'work', 'memory', 'details'] as DetailsTab[])
    .filter(id => (id !== 'flow' || thread.playbook) && (id !== 'memory' || workers.length))
    .map(id => ({ id, label: tabLabels[id] }));
  const latestRun = thread.playbook ? [...orders].filter(order => order.chat?.stageId)
    .sort((left, right) => right.attempts[0].startedAt.localeCompare(left.attempts[0].startedAt))[0]?.chat?.messageId : undefined;

  useEffect(() => {
    if (autoFocus) heading.current?.focus();
  }, [autoFocus]);

  async function addMembers(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || !picks.length) return;
    setSaving(true);
    setAddError('');
    try {
      await onAddMembers(picks);
      setAdding(false);
      setPicks([]);
    } catch (cause) {
      setAddError(chatError(cause));
    } finally {
      setSaving(false);
    }
  }

  function moveTab(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = (index + step + detailTabs.length) % detailTabs.length;
    setTab(detailTabs[next].id);
    tabs.current[next]?.focus();
  }

  return <aside id="chat-details" className="chat-details" aria-labelledby="chat-details-title"
    onKeyDown={event => { if (overlay && event.key === 'Escape') onClose(); }}>
    <div className="chat-details-top">
      <button type="button" className="chat-icon-button chat-details-close" aria-label="Đóng thông tin hội thoại" onClick={onClose}>×</button>
      <ThreadAvatar thread={thread} agents={agents} size="large" />
      <h2 id="chat-details-title" ref={heading} tabIndex={-1}>{title}</h2>
      <p>{thread.kind === 'group' ? `Nhóm · ${members.length} agent` : 'Chat riêng'}</p>
    </div>
    <div className="chat-tabs" role="tablist" aria-label="Thông tin hội thoại">
      {detailTabs.map((item, index) => <button key={item.id} type="button" role="tab" id={`chat-tab-${item.id}`}
        ref={element => { tabs.current[index] = element; }} aria-selected={tab === item.id} aria-controls={`chat-panel-${item.id}`}
        tabIndex={tab === item.id ? 0 : -1} onClick={() => setTab(item.id)} onKeyDown={event => moveTab(event, index)}>
        {item.label}{item.id === 'work' && orders.length > 0 && <span className="chat-tab-count">{orders.length}</span>}
      </button>)}
    </div>
    <div className="chat-tabpanel" role="tabpanel" id={`chat-panel-${tab}`} aria-labelledby={`chat-tab-${tab}`} tabIndex={0}>
      {tab === 'members' && <>
        {thread.kind === 'group' && (adding ? <form className="chat-add-members" onSubmit={addMembers}>
          <fieldset>
            <legend>Thêm thành viên</legend>
            {candidates.length ? candidates.map(agent => <label key={agent.id}>
              <input type="checkbox" checked={picks.includes(agent.id)} disabled={saving || (!picks.includes(agent.id) && members.length + picks.length >= 12)}
                onChange={event => setPicks(current => event.target.checked ? [...current, agent.id] : current.filter(id => id !== agent.id))} />
              <AgentFace agent={agent} size="small" />
              <span>{agentName(agent)}</span>
            </label>) : <p className="chat-panel-empty">Mọi agent đã lưu đều có trong nhóm. Lưu thêm đội để có agent mới.</p>}
          </fieldset>
          {addError && <p className="inline-error" role="alert">{addError}</p>}
          <div className="chat-actions">
            <button type="button" className="secondary-button" disabled={saving} onClick={() => { setAdding(false); setPicks([]); setAddError(''); }}>Hủy</button>
            <button className="primary-button" disabled={saving || !picks.length}>{saving ? 'Đang thêm…' : `Thêm ${picks.length || ''} agent`}</button>
          </div>
        </form> : <button type="button" className="chat-add-member-button" disabled={members.length >= 12}
          onClick={() => setAdding(true)}><span aria-hidden="true">＋</span> Thêm thành viên</button>)}
        <ul className="chat-member-list">{members.map(agent => {
          const expandable = thread.kind === 'group' && agent.id !== 'coordinator';
          const expanded = openMember === agent.id;
          const summary = <>
            <AgentFace agent={agent} size="small" />
            <span><strong>{translate(agent.label)}</strong>
              <small><span className="agent-kind-chip" style={{ '--kind': agentColor(agent) } as CSSProperties}>{agentKindLabel(agent)}</span>
                {agent.teamId ? ` ${agent.teamLabel} · ${(thread.profiles?.[agent.id]?.skillIds ?? agent.skills).length} skill` : ' Chọn agent theo skill và xếp thứ tự bàn giao'}</small></span>
          </>;
          return <li key={agent.id} className={expanded ? 'is-open' : undefined}>
            {expandable ? <button type="button" className="chat-member-toggle" aria-expanded={expanded}
              onClick={() => setOpenMember(expanded ? '' : agent.id)}>{summary}<span aria-hidden="true">{expanded ? '▴' : '▾'}</span></button>
              : <div className="chat-member-toggle">{summary}</div>}
            {expanded && <>
              <ChatMemberProfile thread={thread} agent={agent} agents={agents} onSave={onSaveProfile} />
              <button type="button" className="text-button" onClick={() => { setMemoryAgent(agent.id); setTab('memory'); }}>Xem bộ nhớ của agent →</button>
            </>}
          </li>;
        })}</ul>
        {thread.kind !== 'group' && <p className="chat-panel-empty">Chat riêng chỉ có một agent. Tạo nhóm mới bằng nút ＋ ở danh sách hội thoại để mời thêm agent.</p>}
      </>}
      {tab === 'work' && (orders.length ? <ul className="chat-panel-work-list">{orders.map(order => {
        const attempt = order.attempts.at(-1)!;
        return <li key={order.id}><button type="button" className="chat-panel-work" onClick={() => onOpenWork(order)}>
          <span className="chat-panel-work-top"><strong>{order.team.label}</strong>
            <StatusPill tone={workStatusTones[attempt.status]}>{workStatusLabels[attempt.status]}</StatusPill></span>
          <span className="chat-panel-work-request">{attempt.request}</span>
          <small>{order.chat?.stageLabel ? `${order.chat.stageLabel} · ${translate(order.chat.assignee.label)}`
            : order.dependsOn ? 'Nhận bàn giao từ Dev' : 'Việc khởi đầu'} · Mở công việc →</small>
        </button></li>;
      })}</ul> : <p className="chat-panel-empty">Chưa có việc trong hội thoại này.</p>)}
      {tab === 'flow' && thread.playbook && <ol className="chat-flow">{thread.playbook.stages.map((stage, index) => {
        const order = orders.find(item => item.chat?.messageId === latestRun && item.chat?.stageId === stage.id);
        const status = order?.attempts.at(-1)?.status;
        const owner = agents.find(agent => agent.id === stage.ownerId);
        return <li key={stage.id}>
          <span className="chat-flow-index" aria-hidden="true">{index + 1}</span>
          <div>
            <strong>{stage.label}</strong>
            <small>{translate(owner?.label ?? 'Agent')} · <code>{stage.skillId}</code>{stage.gate ? ' · bạn duyệt' : ''}{stage.needs?.length ? ' · cần bạn cung cấp' : ''}</small>
            {status && <StatusPill tone={workStatusTones[status]}>{workStatusLabels[status]}</StatusPill>}
            {order && status !== 'waiting_dependency' && <button type="button" className="text-button" onClick={() => onOpenWork(order)}>Mở →</button>}
          </div>
        </li>;
      })}</ol>}
      {tab === 'memory' && memoryTarget && <>
        {workers.length > 1 && <label className="wizard-custom-field">Agent
          <select value={memoryTarget.id} onChange={event => setMemoryAgent(event.target.value)}>
            {workers.map(agent => <option key={agent.id} value={agent.id}>{agentName(agent)}</option>)}
          </select>
        </label>}
        <ChatMemory key={memoryTarget.id} agent={memoryTarget} version={memoryVersion} />
      </>}
      {tab === 'details' && <>
        <dl className="chat-detail-list">
          <div><dt>Loại</dt><dd>{thread.kind === 'group' ? 'Nhóm' : 'Chat riêng'}</dd></div>
          <div><dt>Thành viên</dt><dd>{members.length} agent</dd></div>
          <div><dt>Tin nhắn</dt><dd>{thread.messages.length}</dd></div>
          <div><dt>Cập nhật</dt><dd>{new Date(thread.updatedAt).toLocaleString('vi-VN')}</dd></div>
        </dl>
        <p className="chat-detail-note"><StatusPill tone="blue">Mô phỏng cục bộ</StatusPill> {localNote}</p>
      </>}
    </div>
  </aside>;
}

type MessageMode = 'plain' | 'assign' | 'coordinate' | 'supplement' | 'feedback' | 'form_team' | 'run_playbook';
const modeLabels: Record<MessageMode, string> = {
  plain: 'Tin nhắn', coordinate: 'Điều phối Dev → Marketing', assign: 'Giao việc cho agent',
  supplement: 'Bổ sung yêu cầu cho việc', feedback: 'Góp ý cải tiến skill',
  form_team: 'Lập nhóm từ mục tiêu', run_playbook: 'Giao lượt việc mới cho cả nhóm',
};
type ConversationProps = {
  thread: ChatThread; orders: WorkOrder[]; agents: ChatAgent[]; heading: RefObject<HTMLHeadingElement | null>;
  infoButton: RefObject<HTMLButtonElement | null>; detailsOpen: boolean; onToggleDetails: () => void;
  onInbox: () => void; onUpdate: (path: string, body: object) => Promise<void>;
  onRefresh: () => void; refreshing: boolean;
  onSaveTeam: (role: 'dev' | 'marketing') => Promise<void>; savingTeam: boolean;
  allOrders: WorkOrder[]; threads: ChatThread[];
  onApproveTeam: (path: string, choices: Record<string, string>) => Promise<void>;
  onSubmitInputs: (order: WorkOrder, values: Record<string, string>) => Promise<void>;
  onOpenThread: (id: string) => void;
} & Pick<ChatProps, 'onOpenWork' | 'onOpenSkill'>;

type TimelineItem = { at: string; seq: number } & ({ type: 'message'; message: ChatMessage } | { type: 'activity'; activity: ChatActivity });

export function Conversation({ thread, orders, agents, heading, infoButton, detailsOpen, onToggleDetails, onInbox, onUpdate,
  onRefresh, refreshing, onOpenWork, onOpenSkill, onSaveTeam, savingTeam, allOrders, threads, onApproveTeam, onSubmitInputs,
  onOpenThread }: ConversationProps) {
  const [message, setMessage] = useState('');
  const [inputs, setInputs] = useState('');
  const [mode, setMode] = useState<MessageMode>('plain');
  const [target, setTarget] = useState('');
  const [source, setSource] = useState<ChatMessage | null>(null);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const draft = useRef<HTMLTextAreaElement>(null);
  const modeSelect = useRef<HTMLSelectElement>(null);
  const transcript = useRef<HTMLDivElement>(null);
  const retry = useRef<{ payload: string; id: string } | null>(null);
  const members = threadMembers(thread, agents);
  const coordinator = thread.memberIds.includes('coordinator');
  const responder = coordinator ? agents.find(agent => agent.id === 'coordinator') : members[0];
  const title = threadTitle(thread, agents);
  const skills = members.flatMap(agent => agent.skills.map(skill => ({
    id: `${agent.id}:${skill.index}`, memberId: agent.id, stepIndex: skill.index,
    label: `${agentName(agent)} · ${translate(skill.label)}`,
  })));
  const openOrders = orders.filter(order => order.attempts.at(-1)?.status !== 'completed');
  const options = mode === 'supplement' ? openOrders.map(order => ({ id: order.id, label: `${order.team.label} · ${order.attempts.at(-1)!.request}` })) : skills;
  const selected = options.find(item => item.id === target) ?? (mode === 'supplement' ? undefined : options[0]);
  const closedTarget = mode === 'supplement' && !!target && !selected;
  const targetHint = closedTarget ? 'Việc đã chọn đã kết thúc hoặc không còn trong hội thoại. Bản nháp vẫn được giữ.'
    : mode === 'supplement' && openOrders.length === 0 ? 'Hội thoại hiện không có việc đang mở. Bạn có thể đổi loại yêu cầu.' : '';
  const targeting = mode === 'assign' || mode === 'supplement' || mode === 'feedback';
  const showOptions = optionsOpen || Boolean(source) || Boolean(targetHint) || (mode === 'supplement' && !selected);
  const tooLong = mode === 'feedback' && (source?.text ?? message).trim().length > 1500;
  const [images, setImages] = useState<PendingFile[]>([]);
  const [dragging, setDragging] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const imageList = useRef(images);
  imageList.current = images;
  // Files alone can be sent as a plain message; work requests still need a description.
  const imagesOnly = !source && !message.trim() && images.length > 0;
  const blockedImagesOnly = imagesOnly && mode !== 'plain';
  const canSend = !busy && (Boolean(source) || Boolean(message.trim()) || (imagesOnly && mode === 'plain'))
    && !(targeting && !selected) && !tooLong;
  const base = `/threads/${thread.id}/messages`;
  const authorOf = (id?: string) => agents.find(agent => agent.id === id);
  const timeline: TimelineItem[] = [
    ...thread.messages.map((item, seq) => ({ type: 'message' as const, at: item.at, seq, message: item })),
    ...(thread.activity ?? []).map((item, seq) => ({ type: 'activity' as const, at: item.at, seq: 10_000 + seq, activity: item })),
  ].sort((left, right) => left.at.localeCompare(right.at) || left.seq - right.seq);
  const soloAgent = thread.kind === 'direct' && !coordinator ? members[0] : undefined;
  const waitingForMe = soloAgent ? allOrders.filter(order => order.chat?.assignee.id === soloAgent.id
    && order.attempts.at(-1)?.status === 'waiting_input') : [];

  useEffect(() => {
    if (transcript.current) transcript.current.scrollTop = transcript.current.scrollHeight;
  }, [thread.messages, thread.activity?.length]);

  function makeAction(): ChatAction | undefined {
    if (mode === 'coordinate' || mode === 'form_team' || mode === 'run_playbook') return { kind: mode };
    if (mode === 'supplement' && selected) return { kind: mode, orderId: selected.id };
    const skill = skills.find(item => item.id === selected?.id);
    if ((mode === 'assign' || mode === 'feedback') && skill) return { kind: mode, memberId: skill.memberId, stepIndex: skill.stepIndex };
  }

  useEffect(() => () => { for (const image of imageList.current) URL.revokeObjectURL(image.url); }, []);

  function addImages(files: File[]) {
    if (!files.length) return;
    const accepted: PendingFile[] = [];
    const problems = new Set<string>();
    for (const file of files) {
      if (!file.size) problems.add('Tệp trống không gửi được.');
      else if (file.size > maxFileBytes) problems.add('Mỗi tệp tối đa 50 MB.');
      else accepted.push({ key: crypto.randomUUID(), file, url: URL.createObjectURL(file) });
    }
    const room = maxFiles - images.length;
    if (accepted.length > room) {
      problems.add(`Mỗi tin nhắn tối đa ${maxFiles} tệp.`);
      for (const image of accepted.splice(Math.max(room, 0))) URL.revokeObjectURL(image.url);
    }
    setImages(current => [...current, ...accepted]);
    setError([...problems].join(' '));
  }

  function removeImage(key: string) {
    setImages(current => current.filter(image => {
      if (image.key === key) URL.revokeObjectURL(image.url);
      return image.key !== key;
    }));
  }

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSend) return;
    setBusy(true);
    setError('');
    const action = makeAction();
    try {
      if (source) {
        await onUpdate(`${base}/${source.messageId}/action`, action!);
      } else {
        // Uploads are keyed by the image bytes, so a retry reuses the same ids and the same message id.
        const uploaded: PendingFile[] = [];
        for (const image of images) uploaded.push(image.uploaded ? image : { ...image, uploaded: await uploadAttachment(image.file) });
        setImages(uploaded);
        const attachments = uploaded.map(image => ({ id: image.uploaded!.id, name: image.file.name || 'tệp dán' }));
        const fields = { text: message.trim(), inputs: parseWorkInputs(inputs), action, ...(attachments.length ? { attachments } : {}) };
        const payload = JSON.stringify(fields);
        if (retry.current?.payload !== payload) retry.current = { payload, id: crypto.randomUUID() };
        await onUpdate(base, { ...fields, id: retry.current.id });
        setMessage('');
        setInputs('');
        for (const image of uploaded) URL.revokeObjectURL(image.url);
        setImages([]);
        retry.current = null;
      }
      setSource(null);
      setMode('plain');
      setTarget('');
      setOptionsOpen(false);
      requestAnimationFrame(() => draft.current?.focus({ preventScroll: true }));
    } catch (cause) {
      setError(chatError(cause));
    } finally {
      setBusy(false);
    }
  }

  async function retryAction(item: ChatMessage, action: ChatAction) {
    setBusy(true);
    setError('');
    try {
      await onUpdate(`${base}/${item.messageId}/action`, action);
    } catch (cause) {
      setError(chatError(cause));
    } finally {
      setBusy(false);
    }
  }

  function editCoordination(item: ChatMessage) {
    if (message.trim()) {
      setError('Hãy gửi hoặc xóa bản nháp hiện tại trước khi sửa yêu cầu này.');
      draft.current?.focus();
      return;
    }
    setSource(null);
    setMode('coordinate');
    setMessage(item.text);
    setInputs(item.inputs.join('\n'));
    setError('');
    requestAnimationFrame(() => draft.current?.focus());
  }

  function sendOnEnter(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
    if (window.matchMedia('(pointer: coarse)').matches) return;
    event.preventDefault();
    event.currentTarget.form?.requestSubmit();
  }

  return <div className="chat-conversation">
    <header className="chat-conversation-header">
      <button className="chat-icon-button chat-inbox-back" type="button" aria-label="Về danh sách hội thoại" onClick={onInbox} disabled={busy}>←</button>
      <div className="chat-title-pill">
        <ThreadAvatar thread={thread} agents={agents} size="small" />
        <h2 id="chat-active-title" ref={heading} tabIndex={-1}>{title}</h2>
      </div>
      <div className="chat-header-actions">
        <button className="chat-icon-button" type="button" aria-label="Cập nhật hội thoại" onClick={onRefresh} disabled={busy || refreshing}>↻</button>
        <button className="chat-icon-button" type="button" ref={infoButton} aria-label="Thông tin hội thoại"
          aria-expanded={detailsOpen} aria-controls="chat-details" onClick={onToggleDetails}>ⓘ</button>
      </div>
    </header>

    <div className="chat-scroll" ref={transcript}>
      <p className="chat-system-note"><StatusPill tone="blue">Mô phỏng cục bộ</StatusPill> {localNote}</p>
      {waitingForMe.length > 0 && <div className="chat-pending-requests">
        {waitingForMe.map(order => <ChatInputRequest key={`${order.id}:${order.revision}`} order={order} onSubmit={onSubmitInputs} />)}
      </div>}
      {timeline.length ? <ol className="chat-transcript" aria-label="Lịch sử tin nhắn">
        {timeline.map(entry => {
          if (entry.type === 'activity') {
            const activity = entry.activity;
            const author = authorOf(activity.author);
            const order = orders.find(item => item.id === activity.orderId);
            const status = order?.attempts.at(-1)?.status;
            const live = (activity.kind === 'waiting_input' && status === 'waiting_input')
              || (activity.kind === 'waiting_approval' && activity.id.endsWith(':gate') && status === 'awaiting_approval');
            return <li className="chat-entry" key={activity.id}>
              <div className="chat-response-row">
                <AgentFace agent={author} fallbackId={activity.author} size="small" />
                <div className={`chat-response chat-activity chat-activity-${activity.kind}`}>
                  <strong className="chat-response-author">{translate(author?.label ?? 'Agent')} <small>· Mô phỏng · {timeLabel(activity.at)}</small></strong>
                  <p>{activity.text}</p>
                  <ChatAttachments items={activity.attachments ?? []} />
                  {live && activity.kind === 'waiting_input' && order && <ChatInputRequest key={`${order.id}:${order.revision}`} order={order} onSubmit={onSubmitInputs} />}
                  {live && activity.kind === 'waiting_approval' && order && <button type="button" className="secondary-button"
                    onClick={() => onOpenWork(order)}>Mở để duyệt</button>}
                </div>
              </div>
            </li>;
          }
          const item = entry.message;
          const author = item.author ? authorOf(item.author) : undefined;
          return <li className="chat-entry" key={item.messageId}>
            {item.author ? <div className="chat-response-row">
              <AgentFace agent={author} fallbackId={item.author} size="small" />
              <div className="chat-response chat-agent-message">
                <strong className="chat-response-author">{translate(author?.label ?? 'Agent')} <small>· Mô phỏng · {timeLabel(item.at)}</small></strong>
                <ChatAttachments items={item.attachments ?? []} />
                {item.text && <p>{item.text}</p>}<InputReferences inputs={item.inputs} />
              </div>
            </div> : <div className="chat-bubble">
              <span className="visually-hidden">Bạn:</span>
              <ChatAttachments items={item.attachments ?? []} />
              {item.text && <p>{item.text}</p>}<InputReferences inputs={item.inputs} />
              <span className="chat-bubble-meta">
                {(item.outcome?.kind === 'note' || item.outcome?.kind === 'blocked') && skills.length > 0 && Boolean(item.text.trim()) &&
                <button className="text-button" type="button" disabled={busy}
                  onClick={() => {
                    setSource(item);
                    setMode('assign');
                    setTarget('');
                    requestAnimationFrame(() => modeSelect.current?.focus());
                  }}>Tạo việc từ tin nhắn</button>}
                <time dateTime={item.at}>{timeLabel(item.at)}</time>
              </span>
            </div>}
            <MessageOutcome message={item} orders={orders} allOrders={allOrders} threads={threads} agents={agents}
              busy={busy || refreshing || savingTeam} responder={item.author ? author : responder} authored={Boolean(item.author)}
              onRetry={action => void retryAction(item, action)} onEdit={() => editCoordination(item)}
              onApproveTeam={choices => onApproveTeam(`${base}/${item.messageId}/team`, choices)} onOpenThread={onOpenThread}
              onSaveTeam={onSaveTeam} onOpenWork={onOpenWork} onOpenSkill={onOpenSkill} />
          </li>;
        })}
      </ol> : <div className="chat-welcome">
        <ThreadAvatar thread={thread} agents={agents} size="large" />
        <h3>{coordinator ? 'Giao việc cho nhiều đội' : 'Gửi tin nhắn đầu tiên'}</h3>
        {coordinator ? <><p>Nhờ điều phối viên lập nhóm từ mục tiêu, hoặc dùng hai dòng có nhãn <strong>Dev:</strong> và <strong>Marketing:</strong> để chuyển việc giữa hai đội.</p>
          <div className="chat-actions">
            <button className="secondary-button" type="button" onClick={() => {
              setMessage('Tạo 1 nhóm mkt cho sản phẩm SaaS của tôi');
              setMode('form_team');
              draft.current?.focus();
            }}>Lập nhóm Marketing mẫu</button>
            <button className="secondary-button" type="button" onClick={() => {
              setMessage(example);
              setMode('coordinate');
              draft.current?.focus();
            }}>Dùng yêu cầu Dev → Marketing</button>
          </div></>
          : <p>Trao đổi với {title}. Bấm ＋ trong ô nhắn để giao việc hoặc góp ý skill. Nhắn "tiếp tục" để agent nhắc lại việc đang dở.</p>}
      </div>}
    </div>

    <form className={`chat-composer${dragging ? ' is-dragging' : ''}`} onSubmit={send}
      onDragOver={event => { if (!source && event.dataTransfer.types.includes('Files')) { event.preventDefault(); setDragging(true); } }}
      onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false); }}
      onDrop={event => { if (source) return; event.preventDefault(); setDragging(false); addImages(Array.from(event.dataTransfer.files)); }}>
      {dragging && <p className="chat-drop-hint" aria-hidden="true">Thả tệp vào đây để gửi</p>}
      {source && <p className="chat-quoted">
        <strong>Từ tin nhắn</strong> <span>{source.text}</span>
        <button className="text-button" disabled={busy} type="button" onClick={() => { setSource(null); setMode('plain'); }}>Hủy chọn</button>
      </p>}
      {showOptions && <div className="chat-composer-options" id="chat-composer-options">
        <div className="wizard-custom-field">
          <label htmlFor="chat-mode">Loại yêu cầu</label>
          <select id="chat-mode" ref={modeSelect} value={mode} disabled={busy} onChange={event => { setMode(event.target.value as MessageMode); setTarget(''); }}>
            {!source && <option value="plain">{modeLabels.plain}</option>}
            {!source && thread.playbook && <option value="run_playbook">{modeLabels.run_playbook}</option>}
            {!source && coordinator && <option value="form_team">{modeLabels.form_team}</option>}
            {coordinator && <option value="coordinate">{modeLabels.coordinate}</option>}
            {skills.length > 0 && <option value="assign">{modeLabels.assign}</option>}
            {(openOrders.length > 0 || mode === 'supplement') && <option value="supplement">{modeLabels.supplement}</option>}
            {skills.length > 0 && <option value="feedback">{modeLabels.feedback}</option>}
          </select>
        </div>
        {targeting && <div className="wizard-custom-field">
          <label htmlFor="chat-target">{mode === 'supplement' ? 'Việc cần bổ sung' : 'Agent và skill'}</label>
          <select id="chat-target" value={selected?.id ?? ''} disabled={busy || (mode === 'supplement' && !openOrders.length)}
            aria-describedby={targetHint ? 'chat-target-hint' : undefined} onChange={event => setTarget(event.target.value)}>
            {mode === 'supplement' && <option value="">Chọn việc…</option>}
            {options.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>
          {targetHint && <p id="chat-target-hint" className="inline-feedback" role="status">{targetHint}</p>}
        </div>}
        {!source && mode !== 'feedback' && <div className="wizard-custom-field chat-inputs-field">
          <label htmlFor="chat-inputs">Tham chiếu đầu vào · link hoặc đường dẫn, mỗi dòng một mục</label>
          <textarea id="chat-inputs" rows={2} maxLength={8008} value={inputs} disabled={busy}
            onChange={event => setInputs(event.target.value)} />
        </div>}
      </div>}
      {!showOptions && (mode !== 'plain' || inputs.trim()) && <p className="chat-mode-chip">
        <span>{modeLabels[mode]}{targeting && selected ? ` · ${selected.label}` : ''}
          {inputs.trim() ? ` · ${parseWorkInputs(inputs).length} tham chiếu` : ''}</span>
        <button type="button" className="text-button" disabled={busy} onClick={() => setOptionsOpen(true)}>Đổi</button>
      </p>}
      {!source && <PendingFiles files={images} busy={busy} onRemove={removeImage} />}
      {blockedImagesOnly && <p className="inline-feedback" role="status">Thêm vài chữ mô tả để {modeLabels[mode].toLowerCase()} kèm tệp.</p>}
      {tooLong && <p className="inline-error" role="alert">Góp ý skill cần tối đa 1.500 ký tự.</p>}
      {error && <p className="inline-error" role="alert">{error}</p>}
      <div className="chat-composer-bar">
        <button type="button" className="chat-icon-button" disabled={busy || Boolean(source)}
          aria-label={showOptions ? 'Ẩn tùy chọn gửi' : 'Tùy chọn gửi: giao việc, bổ sung, góp ý, tham chiếu'}
          aria-expanded={showOptions} aria-controls="chat-composer-options" onClick={() => setOptionsOpen(!showOptions)}>
          {showOptions ? '×' : '＋'}
        </button>
        {!source && <>
          <button type="button" className="chat-icon-button" disabled={busy || images.length >= maxFiles}
            aria-label="Đính kèm tệp: ảnh, video, tài liệu" title="Đính kèm tệp: ảnh, video, tài liệu (hoặc kéo thả, dán)"
            onClick={() => picker.current?.click()}>📎</button>
          <input ref={picker} type="file" multiple hidden tabIndex={-1}
            onChange={event => { addImages(Array.from(event.target.files ?? [])); event.target.value = ''; }} />
        </>}
        {source ? <p className="chat-composer-source">Chọn cách xử lý tin nhắn rồi bấm Áp dụng.</p> : <>
          <label htmlFor="chat-message" className="visually-hidden">Tin nhắn</label>
          <textarea ref={draft} id="chat-message" rows={Math.min(6, Math.max(1, message.split('\n').length))} required={!images.length} value={message}
            disabled={busy} maxLength={mode === 'feedback' ? 1500 : 4000} aria-describedby="chat-send-hint"
            onChange={event => setMessage(event.target.value)} onKeyDown={sendOnEnter}
            onPaste={event => {
              const files = Array.from(event.clipboardData.files);
              if (files.length) { event.preventDefault(); addImages(files); }
            }}
            placeholder={mode === 'coordinate' ? 'Dev: …  /  Marketing: …' : 'Nhập tin nhắn…'} />
        </>}
        <button className="chat-send" disabled={!canSend}
          aria-label={busy ? 'Đang lưu' : source ? 'Áp dụng cho tin nhắn' : 'Gửi'}>
          {busy ? '…' : source ? '✓' : '➤'}
        </button>
      </div>
      <span id="chat-send-hint" className="visually-hidden">Enter để gửi, Shift và Enter để xuống dòng.</span>
    </form>
  </div>;
}

function MessageOutcome({ message, orders, allOrders, threads, agents, responder, authored, busy, onRetry, onEdit, onSaveTeam,
  onApproveTeam, onOpenThread, onOpenWork, onOpenSkill }: {
  message: ChatMessage; orders: WorkOrder[]; allOrders: WorkOrder[]; threads: ChatThread[]; agents: ChatAgent[];
  responder?: ChatAgent; authored: boolean; busy: boolean;
  onRetry: (action: ChatAction) => void; onEdit: () => void; onSaveTeam: ConversationProps['onSaveTeam'];
  onApproveTeam: (choices: Record<string, string>) => Promise<void>; onOpenThread: (id: string) => void;
} & Pick<ChatProps, 'onOpenWork' | 'onOpenSkill'>) {
  const outcome = message.outcome;
  // A message written by an agent already shows its avatar; its result continues in the same column.
  const avatar = authored ? <span className="chat-avatar-spacer" aria-hidden="true" />
    : <AgentFace agent={responder} size="small" />;
  const author = authored ? null : <strong className="chat-response-author">{translate(responder?.label ?? 'Agent')} <small>· Mô phỏng</small></strong>;
  if (outcome?.kind === 'team_proposal') {
    return <div className="chat-response-row">{avatar}<div className="chat-response chat-response-wide">
      {author}
      <p>Mình đề xuất nhóm dưới đây. Bạn kiểm tra người nhận từng phần rồi duyệt để mình lập nhóm.</p>
      <ChatTeamProposal formation={outcome.formation} agents={agents} busy={busy} onApprove={onApproveTeam} />
    </div></div>;
  }
  if (outcome?.kind === 'team_formed') {
    const group = threads.find(thread => thread.id === outcome.threadId);
    return <div className="chat-response-row">{avatar}<div className="chat-response">
      {author}
      <p>Đã lập {group?.title ?? 'nhóm'} với {group ? group.memberIds.length - 1 : ''} agent. Các thành viên đã giới thiệu và bắt đầu lượt đầu.</p>
      <button type="button" className="secondary-button" onClick={() => onOpenThread(outcome.threadId)}>Mở nhóm</button>
    </div></div>;
  }
  if (outcome?.kind === 'recall') {
    const open = outcome.orderIds.flatMap(id => allOrders.filter(order => order.id === id));
    return <div className="chat-response-row">{avatar}<div className="chat-response">
      {author}
      <p>{outcome.text}</p>
      {open.length > 0 && <ChatRunProgress orders={open} agents={agents} threads={threads} onOpenWork={onOpenWork} />}
    </div></div>;
  }
  if (outcome?.kind === 'work' && outcome.orderIds.some(id => orders.find(order => order.id === id)?.chat?.stageId)) {
    const run = outcome.orderIds.flatMap(id => orders.filter(order => order.id === id));
    return <div className="chat-response-row">{avatar}<div className="chat-response chat-response-wide">
      {author}
      <p>Quy trình của lượt này:</p>
      <ChatRunProgress orders={run} agents={agents} onOpenWork={onOpenWork} />
    </div></div>;
  }
  if (!outcome) {
    const action = message.action;
    return action ? <div className="chat-response-row">{avatar}<div className="chat-response chat-pending">
      {author}
      <p>Thao tác đang chờ xác nhận.</p>
      <button className="text-button" type="button" disabled={busy} onClick={() => onRetry(action)}>Tiếp tục thao tác đang chờ</button>
    </div></div> : null;
  }
  const orderFor = (id: string) => orders.find(order => order.id === id);
  const supplemented = outcome.kind === 'supplement' ? orderFor(outcome.orderId) : undefined;
  return <div className="chat-response-row">
    {avatar}
    <div className={`chat-response ${outcome.kind === 'blocked' ? 'chat-blocked' : ''}`}>
      {author}
      {outcome.kind === 'note' && <p>{outcome.text}</p>}
      {outcome.kind === 'blocked' && <><p>{outcome.nextStep}</p>
        {outcome.reason === 'template' ? null : outcome.reason === 'format' ? <button className="text-button" type="button" disabled={busy}
          onClick={onEdit}>Sửa yêu cầu</button> : outcome.reason === 'choose_agent' && outcome.candidates ?
          <RoutingChoice candidates={outcome.candidates} agents={agents} busy={busy} onChoose={onRetry} /> : <div className="chat-actions">
            {outcome.missing?.filter(role => !agents.some(item => item.routingRole === role)).map(role => (
              <button className="secondary-button" type="button" key={role} disabled={busy} onClick={() => void onSaveTeam(role)}>
                Lưu đội mẫu {role === 'dev' ? 'Dev' : 'Marketing'}
              </button>
            ))}
            <button className="text-button" type="button" disabled={busy}
              onClick={() => onRetry(message.action?.kind === 'coordinate' ? message.action : { kind: 'coordinate' })}>Thử điều phối lại</button>
          </div>}
      </>}
      {outcome.kind === 'feedback' && <>
        <p>Đã ghi góp ý cho <code>{outcome.skillId}</code> · Bản {outcome.version}.</p>
        <button className="text-button" type="button" onClick={() => onOpenSkill(outcome.teamId, outcome.stepIndex)}>Mở phiên bản và kiểm tra</button>
      </>}
      {supplemented && <p>Đã bổ sung vào việc của {supplemented.team.label}. <button type="button" className="text-button"
        onClick={() => onOpenWork(supplemented)}>Mở việc</button></p>}
      {outcome.kind === 'work' && <div className="chat-work-list">
        {outcome.orderIds.map(id => {
          const order = orderFor(id);
          return order?.chat && <ChatWork key={id} order={order} onOpen={onOpenWork} />;
        })}
      </div>}
    </div>
  </div>;
}

function ChatRunProgress({ orders, agents, threads, onOpenWork }: {
  orders: WorkOrder[]; agents: ChatAgent[]; threads?: ChatThread[]; onOpenWork: (order: WorkOrder) => void;
}) {
  return <ol className="chat-run">{orders.map(order => {
    const attempt = order.attempts.at(-1)!;
    const owner = agents.find(agent => agent.id === order.chat?.assignee.id) ?? order.chat?.assignee;
    const where = threads?.find(thread => thread.id === order.chat?.threadId)?.title;
    return <li key={order.id}>
      <AgentFace agent={owner} size="small" />
      <div>
        <strong>{order.chat?.stageLabel ?? order.team.label}</strong>
        <small>{translate(owner?.label ?? 'Agent')}{where ? ` · ${where}` : ''}</small>
        {attempt.result && attempt.status === 'completed' && <p>{attempt.result}</p>}
      </div>
      <StatusPill tone={workStatusTones[attempt.status]}>{workStatusLabels[attempt.status]}</StatusPill>
      {attempt.status !== 'waiting_dependency' && <button type="button" className="text-button"
        aria-label={`Mở việc ${order.chat?.stageLabel ?? order.team.label}`} onClick={() => onOpenWork(order)}>Mở</button>}
    </li>;
  })}</ol>;
}

function RoutingChoice({ candidates, agents, busy, onChoose }: {
  candidates: { dev?: string[]; marketing?: string[] }; agents: ChatAgent[]; busy: boolean;
  onChoose: (action: ChatAction) => void;
}) {
  const [dev, setDev] = useState('');
  const [marketing, setMarketing] = useState('');
  const devs = agents.filter(agent => candidates.dev?.includes(agent.id));
  const marketers = agents.filter(agent => candidates.marketing?.includes(agent.id));
  const selectedDev = devs.length === 1 ? devs[0].id : devs.find(agent => agent.id === dev)?.id;
  const selectedMarketing = marketers.length === 1 ? marketers[0].id : marketers.find(agent => agent.id === marketing)?.id;
  return <div className="chat-routing-choice">
    <label className="wizard-custom-field">Agent Dev
      <select value={selectedDev ?? ''} onChange={event => setDev(event.target.value)} disabled={busy}>
        <option value="">Chọn agent Dev</option>
        {devs.map(agent => <option key={agent.id} value={agent.id}>{agentName(agent)}</option>)}
      </select>
    </label>
    <label className="wizard-custom-field">Agent Marketing
      <select value={selectedMarketing ?? ''} onChange={event => setMarketing(event.target.value)} disabled={busy}>
        <option value="">Chọn agent Marketing</option>
        {marketers.map(agent => <option key={agent.id} value={agent.id}>{agentName(agent)}</option>)}
      </select>
    </label>
    <button className="secondary-button" type="button" disabled={busy || !selectedDev || !selectedMarketing}
      onClick={() => onChoose({ kind: 'coordinate', devMemberId: selectedDev, marketingMemberId: selectedMarketing })}>Giao cho agent đã chọn</button>
  </div>;
}

function ChatWork({ order, onOpen }: { order: WorkOrder; onOpen: (order: WorkOrder) => void }) {
  const attempt = order.attempts.at(-1)!;
  const assignment = order.chat!;
  return <article className="chat-work">
    <div className="chat-work-header">
      <h3>{order.team.label}</h3>
      <StatusPill tone={workStatusTones[attempt.status]}>{workStatusLabels[attempt.status]}</StatusPill>
    </div>
    <p className="chat-work-request">{attempt.request}</p>
    <p><strong>Agent nhận việc</strong> · {translate(assignment.assignee.label)}</p>
    <p><strong>Lý do chọn</strong> · Skill <code>{assignment.skillId}</code> được gắn với vai trò này trong đội đã lưu.</p>
    {order.dependsOn && !order.handoff && <p>Chờ việc Dev được duyệt và có kết quả bàn giao.</p>}
    {order.handoff && <HandoffContext handoff={order.handoff} />}
    {!order.dependsOn && attempt.result && <div className="chat-handoff"><h4>Kết quả được ghi nhận</h4><p>{attempt.result}</p></div>}
    {order.dependsOn && attempt.result && <div className="chat-handoff"><h4>Kết quả Marketing</h4><p>{attempt.result}</p></div>}
    <WorkAdditions additions={order.additions ?? []} />
    <button className="text-button" type="button" onClick={() => onOpen(order)}
      aria-label={`Mở việc của ${order.team.label}`}>Mở công việc →</button>
  </article>;
}
