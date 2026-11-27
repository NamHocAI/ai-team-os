import { useState } from 'react';
import type { WorkOrder } from '../../../../packages/contracts/src/index.js';
import { demoApprovals } from '../mockData.js';
import type { ApprovalStatus } from '../types.js';
import { PageHeading, PrototypeNotice, StatusPill } from '../components/Ui.js';
import { translate } from '../uiCopy.js';

interface ApprovalsScreenProps {
  statuses: Record<string, ApprovalStatus>;
  onDecision: (id: string, status: ApprovalStatus) => void;
  pending: WorkOrder[];
  loading: boolean;
  loadError: string;
  onOpenOrder: (order: WorkOrder) => void;
}

export function ApprovalsScreen({ statuses, onDecision, pending, loading, loadError, onOpenOrder }: ApprovalsScreenProps) {
  const [expanded, setExpanded] = useState<string | null>('storyboard');
  return <div className="screen approvals-screen">
    <PageHeading eyebrow="HỘP THƯ QUYẾT ĐỊNH" title="Chờ phê duyệt" description="Agent chỉ tiếp tục khi bạn đã xem bằng chứng và đưa ra quyết định rõ ràng." />
    <PrototypeNotice description="Cổng duyệt của việc được giao lưu quyết định trên máy và cho lượt mô phỏng tiếp tục." />
    <section className="paper-card work-order-list approval-work-list" aria-labelledby="assigned-approvals-heading">
      <h2 id="assigned-approvals-heading">Việc bạn đã giao</h2>
      {loadError && <p role="alert">{loadError}</p>}
      {loading && <p role="status">Đang tải công việc…</p>}
      {pending.length ? <ul>{pending.map(order => {
        const attempt = order.attempts.at(-1)!;
        return <li key={order.id}><button className="work-order-button" onClick={() => onOpenOrder(order)}>
          <span><strong>{attempt.request}</strong><small>{translate(order.steps[attempt.cursor].label)}</small></span>
          <StatusPill tone="coral">Mở để duyệt</StatusPill>
        </button></li>;
      })}</ul> : !loading && !loadError && <p>Bạn không có việc nào đang chờ duyệt.</p>}
    </section>
    <details className="demo-approval-list"><summary>Ví dụ phê duyệt minh họa</summary>
    <div className="approval-list">{demoApprovals.map(approval => {
      const status = statuses[approval.id] ?? 'pending';
      return <article className={`paper-card approval-card ${status}`} key={approval.id}>
        <header><div className="approval-heart">♥</div><div><span className="tiny-label">{approval.type}</span><h2>{approval.title}</h2><p>{approval.summary}</p></div><StatusPill tone={status === 'approved' ? 'green' : status === 'changes_requested' ? 'amber' : 'coral'}>{status === 'approved' ? 'Đã duyệt · mô phỏng' : status === 'changes_requested' ? 'Đã yêu cầu sửa · mô phỏng' : 'Đang chờ'}</StatusPill></header>
        <div className="approval-meta"><div><span>Người tạo</span><b>{approval.createdBy}</b></div><div><span>Artifact</span><b>{approval.artifact}</b></div><div><span>Ước tính</span><b>{approval.estimate}</b></div><div><span>Thời điểm</span><b>{approval.createdAt}</b></div></div>
        {expanded === approval.id && <div className="approval-details"><span className="tiny-label">THAY ĐỔI CHÍNH</span><ul>{approval.changes.map(change => <li key={change}>✓ {change}</li>)}</ul><div className="artifact-preview"><span aria-hidden="true">▤</span><div><b>{approval.artifact}</b><small>Tệp minh họa của bản mô phỏng</small></div></div></div>}
        <footer><button className="text-button" onClick={() => setExpanded(expanded === approval.id ? null : approval.id)}>{expanded === approval.id ? 'Thu gọn' : 'Xem chi tiết'}</button><div><button className="secondary-button" onClick={() => onDecision(approval.id, 'changes_requested')}>Yêu cầu sửa</button><button className="primary-button" onClick={() => onDecision(approval.id, 'approved')}>✓ Duyệt mô phỏng</button></div></footer>
      </article>;
    })}</div></details>
  </div>;
}
