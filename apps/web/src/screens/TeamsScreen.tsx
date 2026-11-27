import { useState } from 'react';
import type { TeamBlueprint, WorkTeam } from '../../../../packages/contracts/src/index.js';
import { demoAgents, demoSystems } from '../mockData.js';
import { PageHeading, PrototypeNotice, StatusPill } from '../components/Ui.js';
import { AgentFace } from '../components/AgentFace.js';

const domainLabels: Record<WorkTeam['domain'], string> = { video: 'Dựng video', code_review: 'Review code', general: 'Quy trình riêng' };

export function TeamsScreen({ teams, loading, loadError, onCreate, onAssign, onChat, onRefresh }: {
  teams: WorkTeam[];
  loading: boolean;
  loadError: string;
  onCreate: () => void;
  onAssign: (id: string) => void;
  onChat: (id: string) => void;
  onRefresh: () => void;
}) {
  const [systemId, setSystemId] = useState('video-studio');
  const [agentId, setAgentId] = useState('coordinator');
  const [startingStudio, setStartingStudio] = useState(false);
  const [studioError, setStudioError] = useState(false);
  const studio = teams.find(team => team.preset === 'video_studio');

  function selectSystem(id: string) {
    setSystemId(id);
    const first = demoAgents.find(agent => agent.systemId === id);
    if (first) setAgentId(first.id);
  }

  async function assignToStudio() {
    if (startingStudio || loading) return;
    setStudioError(false);
    setStartingStudio(true);
    try {
      const response = await fetch('/api/proposals/templates/video-studio', { method: 'POST' });
      if (!response.ok) throw new Error('STUDIO_SETUP_FAILED');
      const saved = await response.json() as TeamBlueprint;
      onAssign(saved.id);
    } catch {
      setStudioError(true);
    } finally {
      setStartingStudio(false);
    }
  }

  return <div className="screen teams-screen">
    <PageHeading eyebrow="CÔNG TY AI" title="Đội ngũ của bạn" description="Chọn đội để giao việc mới hoặc tạo một đội theo quy trình của bạn." action={<button className="secondary-button" onClick={onCreate}>Tạo hệ thống mới</button>} />
    <PrototypeNotice description="Các đội đã lưu có thể nhận yêu cầu và chạy qua các công đoạn mô phỏng." />
    <section className="paper-card work-order-list team-assignment-list" aria-labelledby="assign-team-heading">
      <h2 id="assign-team-heading">Chọn đội nhận việc</h2>
      {loadError && <p role="alert">{loadError} <button type="button" className="text-button" onClick={onRefresh}>Tải lại</button></p>}
      {loading && teams.length === 0 && <p role="status">Đang tải đội đã lưu…</p>}
      {studioError && <p role="alert" className="inline-error">Không thể mở đội mẫu Video Studio. Thử lại sau khi bộ điều phối kết nối.</p>}
      <ul>
        {teams.map(team => <li key={team.id} className="saved-team-actions">
          <button type="button" className="work-order-button" aria-label={`Giao việc cho ${team.label}`} onClick={() => onAssign(team.id)}>
            <span><strong>{team.label}</strong><small>{domainLabels[team.domain]}</small></span>
            <span>Giao việc →</span>
          </button>
          <button type="button" className="secondary-button" aria-label={`Chat với agent đội ${team.label}`} onClick={() => onChat(team.id)}>Chat</button>
        </li>)}
        {!studio && !loading && <li>
          <button type="button" className="work-order-button" aria-label="Giao việc cho đội mẫu Video Studio"
            disabled={startingStudio} onClick={() => void assignToStudio()}>
            <span><strong>Video Studio</strong><small>Đội mẫu dựng video từ clip và brief</small></span>
            <span>{startingStudio ? 'Đang mở đội…' : 'Dùng đội mẫu →'}</span>
          </button>
        </li>}
      </ul>
    </section>
    <DemoTeamRoster systemId={systemId} agentId={agentId} onSelectSystem={selectSystem} onSelectAgent={setAgentId} onCreate={onCreate} />
  </div>;
}

export function DemoTeamRoster({ systemId, agentId, onSelectSystem, onSelectAgent, onCreate }: {
  systemId: string;
  agentId: string;
  onSelectSystem: (id: string) => void;
  onSelectAgent: (id: string) => void;
  onCreate: () => void;
}) {
  const agents = demoAgents.filter(agent => agent.systemId === systemId);
  const selectedAgent = agents.find(agent => agent.id === agentId) ?? agents[0];

  return <details className="demo-team-roster">
    <summary>Đội hình minh họa</summary>
    <div className="teams-layout">
      <aside className="paper-card company-list">
        <span className="tiny-label">HỆ THỐNG</span>
        {demoSystems.map(system => <button key={system.id} className={systemId === system.id ? 'active' : ''} onClick={() => onSelectSystem(system.id)}>
          <span className={`system-icon ${system.status}`}>{system.name.slice(0, 1)}</span><div><b>{system.name}</b><small>{system.agents} agent · {system.domain}</small></div><span>›</span>
        </button>)}
        <button className="add-company" onClick={onCreate}>＋ Tạo hệ thống mới</button>
      </aside>

      <section className="paper-card team-board">
        <div className="team-board-heading"><div><span className="tiny-label">ĐỘI HÌNH</span><h2>{demoSystems.find(system => system.id === systemId)?.name}</h2></div><StatusPill tone={systemId === 'video-studio' ? 'green' : 'amber'}>{systemId === 'video-studio' ? 'Đang hoạt động' : 'Bản nháp'}</StatusPill></div>
        {agents.length ? <div className="agent-roster">{agents.map(agent => <button key={agent.id} className={selectedAgent?.id === agent.id ? 'active' : ''} onClick={() => onSelectAgent(agent.id)}>
          <AgentFace agent={{ id: agent.id }} kind={agent.kind} size="card" />
          <div><small>{agent.role.toUpperCase()}</small><h3>{agent.name}</h3><p>{agent.currentTask}</p><span className={`agent-state ${agent.status}`}><i />{agent.status === 'working' ? 'Đang làm' : agent.status === 'reviewing' ? 'Đang review' : agent.status === 'paused' ? 'Đang chờ' : 'Sẵn sàng'}</span></div>
        </button>)}</div> : <div className="empty-company"><span>◇</span><h3>Đội ngũ chưa được thiết lập</h3><p>Hoàn tất wizard để hệ thống đề xuất agent phù hợp.</p></div>}
      </section>

      <aside className="paper-card agent-detail">
        {selectedAgent ? <>
          <div className="agent-profile"><AgentFace agent={{ id: selectedAgent.id }} kind={selectedAgent.kind} size="card" /><div><span className="tiny-label">{selectedAgent.role}</span><h2>{selectedAgent.name}</h2><small>{selectedAgent.provider} · {selectedAgent.model}</small></div></div>
          <section><span className="tiny-label">ĐANG LÀM GÌ</span><p className="current-task">{selectedAgent.currentTask}</p></section>
          <section><span className="tiny-label">SKILL ĐƯỢC GẮN</span><div className="tag-list">{selectedAgent.skills.map(skill => <span key={skill}>{skill}</span>)}</div></section>
          <section><span className="tiny-label">QUYỀN ĐƯỢC PHÉP</span><ul>{selectedAgent.permissions.map(permission => <li key={permission}>✓ {permission}</li>)}</ul></section>
          <section><span className="tiny-label">CÔNG VIỆC GẦN ĐÂY</span><ol>{selectedAgent.recentWork.map(work => <li key={work}>{work}</li>)}</ol></section>
        </> : <div className="empty-company"><span>♙</span><p>Chọn một agent để xem chi tiết.</p></div>}
      </aside>
    </div>
  </details>;
}
