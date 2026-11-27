import { PageHeading, PrototypeNotice, StatusPill } from '../components/Ui.js';
import { AgentFace } from '../components/AgentFace.js';
import { demoAgents } from '../mockData.js';
import type { AppView } from '../types.js';

const officeRooms = [
  { id: 'control', label: 'Phòng điều phối', caption: 'Lập kế hoạch · phân công · cổng duyệt', tone: 'coral', agents: ['coordinator'] },
  { id: 'research', label: 'Phòng nghiên cứu', caption: 'Phân tích source và tạo bằng chứng', tone: 'mint', agents: ['media-analyst'] },
  { id: 'production', label: 'Xưởng sản xuất', caption: 'Tạo artifact trong workspace local', tone: 'amber', agents: ['video-editor'] },
  { id: 'quality', label: 'Phòng kiểm định', caption: 'Review độc lập trước khi bàn giao', tone: 'purple', agents: ['reviewer'] },
];

const statusLabel = { working: 'Đang làm', ready: 'Sẵn sàng', reviewing: 'Đang review', paused: 'Đang chờ' } as const;

export function OfficeScreen({ onNavigate }: { onNavigate: (view: AppView) => void }) {
  return <div className="screen office-screen">
    <PageHeading eyebrow="VĂN PHÒNG AI" title="Công ty đang vận hành" description="Nhìn toàn bộ phòng ban, nhân sự AI và luồng bàn giao như một văn phòng thật — nhưng mọi quyền hạn vẫn được kiểm soát." action={<button className="primary-button" onClick={() => onNavigate('create')}>＋ Mở phòng ban mới</button>} />
    <PrototypeNotice />

    <section className="office-toolbar" aria-label="Trạng thái văn phòng">
      <div><span className="live-indicator"><i /> đang mở cửa</span><b>Video Studio</b><small>4 agent · 1 công việc đang chạy</small></div>
      <div className="office-toolbar-actions"><span>08:30 — 18:00</span><button className="secondary-button" onClick={() => onNavigate('work')}>Xem luồng công việc</button></div>
    </section>

    <section className="office-floor" aria-label="Sơ đồ văn phòng Video Studio">
      <div className="office-hallway"><span>HÀNH LANG BÀN GIAO</span><i /><b>brief → evidence → approval → artifact</b><i /></div>
      <div className="office-rooms">
        {officeRooms.map((room, roomIndex) => {
          const agents = demoAgents.filter(agent => room.agents.includes(agent.id));
          return <article className={`office-room ${room.tone}`} key={room.id}>
            <header><div><span>PHÒNG {String(roomIndex + 1).padStart(2, '0')}</span><h2>{room.label}</h2><p>{room.caption}</p></div><i className="room-light" /></header>
            <div className="room-workspace">
              <span className="room-window" aria-hidden="true"><i /><i /><i /></span>
              {agents.map(agent => <button className="office-agent" key={agent.id} onClick={() => onNavigate('teams')} aria-label={`Mở hồ sơ ${agent.name}`}>
                <span className="office-desk" aria-hidden="true"><i /><b>⌁</b></span>
                <AgentFace agent={{ id: agent.id }} kind={agent.kind} size="card" />
                <span className="office-agent-copy"><b>{agent.name}</b><small>{agent.role}</small><em><i />{statusLabel[agent.status]}</em></span>
              </button>)}
            </div>
            <footer><span>{agents[0]?.currentTask}</span><button onClick={() => onNavigate(room.id === 'quality' ? 'approvals' : 'work')}>Mở phòng →</button></footer>
          </article>;
        })}
      </div>
      <section className="coordination-board" aria-label="Minh họa luồng điều phối giữa các agent">
        <header><div><span className="tiny-label">LUỒNG ĐIỀU PHỐI ĐANG CHẠY</span><h2>Storyboard v2 đi qua đội ngũ như thế nào?</h2></div><span className="live-indicator"><i /> cập nhật trực tiếp</span></header>
        <div className="handoff-route">
          <div className="handoff-node done"><AgentFace agent={{ id: 'coordinator' }} kind="coordinator" size="small" /><span><b>Mia</b><small>Gửi brief có tiêu chí</small></span><em>✓</em></div>
          <div className="handoff-link done"><span className="work-packet">brief</span><i>→</i></div>
          <div className="handoff-node done"><AgentFace agent={{ id: 'media-analyst' }} kind="researcher" size="small" /><span><b>Noah</b><small>Trả evidence từ 28 clip</small></span><em>✓</em></div>
          <div className="handoff-link current"><span className="work-packet">evidence</span><i>→</i></div>
          <div className="handoff-node owner current"><span className="owner-mini">NA</span><span><b>Nam</b><small>Duyệt storyboard v2</small></span><em>♥</em></div>
          <div className="handoff-link locked"><span className="work-packet">quyền dựng</span><i>→</i></div>
          <div className="handoff-node locked"><AgentFace agent={{ id: 'video-editor' }} kind="editor" size="small" /><span><b>Kai</b><small>Chờ quyền tạo draft</small></span><em>⌛</em></div>
          <div className="handoff-link locked"><span className="work-packet">artifact</span><i>→</i></div>
          <div className="handoff-node locked"><AgentFace agent={{ id: 'reviewer' }} kind="reviewer" size="small" /><span><b>Lina</b><small>Review độc lập</small></span><em>○</em></div>
        </div>
        <footer><span><b>1.</b> Mỗi lần bàn giao đều kèm artifact và bằng chứng.</span><span><b>2.</b> Agent sau không chạy nếu điều kiện trước chưa đạt.</span><span><b>3.</b> Quyền rủi ro cao luôn dừng ở bàn của bạn.</span></footer>
      </section>
      <div className="owner-desk">
        <div className="owner-seat"><span>NA</span><div><small>BÀN CHỦ DOANH NGHIỆP</small><b>Nam</b></div></div>
        <div className="owner-inbox"><StatusPill tone="coral">2 việc cần duyệt</StatusPill><p>Agent chỉ đi qua cổng này khi cần quyết định hoặc quyền mới.</p></div>
        <button className="primary-button" onClick={() => onNavigate('approvals')}>Mở hộp phê duyệt</button>
      </div>
    </section>

    <section className="office-legend" aria-label="Chú thích văn phòng">
      <span><i className="green" /> Agent đang hoạt động</span><span><i className="amber" /> Agent đang chờ</span><span><i className="coral" /> Cần con người quyết định</span><p>Đây là lớp trực quan hóa. Quy trình, skill, provider và bằng chứng vẫn được quản trị ở các màn chuyên sâu.</p>
    </section>
  </div>;
}
