import type { WorkOrder } from '../../../../packages/contracts/src/index.js';
import { activityFeed, demoAgents, demoSystems } from '../mockData.js';
import type { AppView } from '../types.js';
import { PageHeading, PrototypeNotice, StatusPill } from '../components/Ui.js';
import { AgentFace } from '../components/AgentFace.js';
import { translate } from '../uiCopy.js';

const overviewStages = [
  { label: 'Nhận source', detail: 'Brief, footage và mục tiêu', agentId: 'coordinator', state: 'done' },
  { label: 'Phân tích', detail: '28 clip đã có evidence', agentId: 'media-analyst', state: 'done' },
  { label: 'Storyboard', detail: 'Kịch bản 8 cảnh · v2', agentId: 'coordinator', state: 'done' },
  { label: 'Cổng duyệt', detail: 'Đang chờ quyết định', agentId: undefined, state: 'current' },
  { label: 'Dựng nháp', detail: 'Chờ quyền từ cổng duyệt', agentId: 'video-editor', state: 'locked' },
  { label: 'QA độc lập', detail: 'Kiểm tra theo rubric', agentId: 'reviewer', state: 'locked' },
  { label: 'Bản cuối', detail: 'Bàn giao có bằng chứng', agentId: 'video-editor', state: 'locked' },
] as const;

export function OverviewScreen({ onNavigate, pendingWork, pendingCount, openWorkCount }: {
  onNavigate: (view: AppView) => void;
  pendingWork?: WorkOrder;
  pendingCount: number;
  openWorkCount: number;
}) {
  const pendingAttempt = pendingWork?.attempts.at(-1);
  return <div className="screen overview-screen">
    <PageHeading eyebrow="TRUNG TÂM ĐIỀU HÀNH" title="Chào buổi sáng, Nam" description="Giao việc cho đội đã thiết lập và xem các quyết định cần bạn xử lý." action={<div className="work-buttons">
      <button className="secondary-button" onClick={() => onNavigate('create')}>✦ Tạo hệ thống AI</button>
      <button className="primary-button" onClick={() => onNavigate('work')}>Giao việc</button>
    </div>} />
    <PrototypeNotice />

    <section className="metrics-grid" aria-label="Chỉ số tổng quan">
      <article className="metric-card mint"><span>HỆ THỐNG HOẠT ĐỘNG</span><strong>1</strong><small>2 hệ thống đang thiết lập</small><i>↗</i></article>
      <article className="metric-card blue"><span>AI AGENT TRONG ĐỘI</span><strong>4</strong><small>Video Studio đang online</small><i>♙</i></article>
      <article className="metric-card amber"><span>VIỆC ĐANG XỬ LÝ</span><strong>{openWorkCount}</strong><small>{pendingCount} việc đang chờ bạn</small><i>↝</i></article>
      <article className="metric-card coral"><span>CHỜ BẠN PHÊ DUYỆT</span><strong>{pendingCount}</strong><small>Cần quyết định của bạn</small><i aria-hidden="true">✓</i></article>
      <article className="metric-card purple"><span>MỨC DÙNG PHIÊN DEMO</span><strong className="usage-value">0 token · 0 credit</strong><small>Mô phỏng chưa gọi mô hình AI.</small><i aria-hidden="true">◈</i></article>
    </section>

    <div className="operating-overview">
      <section className="content-card live-system-card">
        <header className="live-system-heading">
          <div className="system-title-lockup"><span className="system-title-icon">▶</span><div><span className="tiny-label">HỆ THỐNG ĐANG CHẠY</span><h2>Video Studio</h2><p>Từ footage thô đến bản dựng đã kiểm định, có cổng duyệt của bạn.</p></div></div>
          <div><StatusPill tone="green">Đang hoạt động</StatusPill><button className="secondary-button" onClick={() => onNavigate('office')}>Mở văn phòng</button></div>
        </header>
        <div className="overview-route" aria-label="Luồng điều phối Video Studio">
          {overviewStages.map((stage, index) => {
            const agent = demoAgents.find(member => member.id === stage.agentId);
            const approval = stage.agentId === undefined;
            return <button key={stage.label} className={`overview-stage ${stage.state} ${approval ? 'approval' : ''}`} onClick={() => onNavigate(approval ? 'approvals' : 'work')}>
              <span className="stage-index">{index + 1}</span>
              {agent ? <AgentFace agent={{ id: agent.id }} kind={agent.kind} size="medium" /> : <span className="avatar avatar-user owner-face" aria-hidden="true">NA</span>}
              <span className="overview-stage-copy"><small>{agent?.name ?? 'Bạn'}</small><b>{stage.label}</b><em>{stage.detail}</em></span>
              <span className="stage-state">{stage.state === 'done' ? '✓ xong' : stage.state === 'current' ? '♥ chờ duyệt' : '○ đang khóa'}</span>
            </button>;
          })}
        </div>
        <footer className="live-system-footer">
          <div><span className="tiny-label">MỤC TIÊU HỆ THỐNG</span><strong>Tạo video marketing ngắn từ brief, có review trước bàn giao</strong></div>
          <div><span>Ước tính còn ~52 phút</span><button className="text-button" onClick={() => onNavigate('work')}>Xem chi tiết →</button></div>
        </footer>
      </section>

      <aside className="overview-rail">
        <section className="content-card rail-approval">
          <div className="card-heading"><h2>Chờ phê duyệt</h2><StatusPill tone={pendingWork ? 'coral' : 'green'}>{pendingCount} việc</StatusPill></div>
          {pendingAttempt && pendingWork ? <>
            <div className="approval-preview"><span aria-hidden="true">♥</span><div><b>{pendingAttempt.request}</b><small>{translate(pendingWork.steps[pendingAttempt.cursor].label)}</small></div></div>
            <button className="primary-button wide" onClick={() => onNavigate('approvals')}>Xem yêu cầu phê duyệt</button>
          </> : <p className="inline-feedback">Bạn đã xử lý hết yêu cầu trong phiên này.</p>}
        </section>

        <section className="content-card rail-systems">
          <div className="card-heading"><div><span className="tiny-label">CÔNG TY AI</span><h2>Hệ thống gần đây</h2></div><button className="text-button" onClick={() => onNavigate('teams')}>Xem tất cả →</button></div>
          {demoSystems.map(system => <button key={system.id} onClick={() => onNavigate(system.id === 'video-studio' ? 'office' : 'create')}><span className={`system-icon ${system.status}`}>{system.name[0]}</span><span><b>{system.name}</b><small>{system.description}</small></span><StatusPill tone={system.status === 'active' ? 'green' : system.status === 'draft' ? 'amber' : 'muted'}>{system.status === 'active' ? 'Đang chạy' : system.status === 'draft' ? 'Bản nháp' : 'Thiết lập'}</StatusPill></button>)}
        </section>

        <section className="content-card rail-activity">
          <div className="card-heading"><div><span className="tiny-label">NHẬT KÝ</span><h2>Hoạt động gần đây</h2></div><span className="live-indicator"><i /> trực tiếp</span></div>
          <ol className="activity-list compact">{activityFeed.slice(0, 3).map((item, index) => <li key={`${item.actor}-${index}`}><span className={`activity-dot ${item.tone}`} /><div><p><strong>{item.actor}</strong> {item.action}</p><small>{item.time}</small></div></li>)}</ol>
        </section>
      </aside>
    </div>
  </div>;
}
