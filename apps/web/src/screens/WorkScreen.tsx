import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { WorkAttempt, WorkBoard, WorkDecisionKind, WorkOrder } from '../../../../packages/contracts/src/index.js';
import { PageHeading, PrototypeNotice, StatusPill } from '../components/Ui.js';
import { translate } from '../uiCopy.js';
import { parseWorkInputs, saveWorkOrder, workStatusLabels, workStatusTones, WorkRequestError } from './workApi.js';
import { HandoffContext, WorkAdditions } from './WorkContext.js';
import { ChatInputRequest } from './ChatInputRequest.js';
import { ChatAttachments } from './ChatAttachments.js';

export function WorkScreen({ board, loading, loadError, teamId, orderId, onStored, onRefresh, onCreateTeam }: {
  board: WorkBoard | null;
  loading: boolean;
  loadError: string;
  teamId?: string;
  orderId?: string;
  onStored: (order: WorkOrder) => void;
  onRefresh: () => void;
  onCreateTeam: () => void;
}) {
  const [team, setTeam] = useState(teamId ?? '');
  const [request, setRequest] = useState('');
  const [inputs, setInputs] = useState('');
  const [selectedId, setSelectedId] = useState(orderId);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const dedupe = useRef<{ payload: string; id: string } | null>(null);
  const assignmentHeading = useRef<HTMLHeadingElement>(null);
  const orderHeading = useRef<HTMLHeadingElement>(null);
  const teams = board?.teams ?? [];
  const selectedTeam = teams.find(item => item.id === team) ?? (team && loading ? undefined : teams[0]);
  const orders = board?.orders ?? [];
  const current = orders.find(item => item.id === selectedId) ?? orders[0];

  useEffect(() => {
    if (orderId && current?.id === orderId) orderHeading.current?.focus();
  }, [orderId, current?.id]);
  useEffect(() => {
    if (teamId && !orderId && selectedTeam?.id === teamId) assignmentHeading.current?.focus();
  }, [teamId, orderId, selectedTeam?.id]);

  function focusOrder(id: string) {
    setSelectedId(id);
    requestAnimationFrame(() => orderHeading.current?.focus());
  }

  async function assign(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedTeam || !request.trim() || sending || loading) return;
    setError('');
    setSending(true);
    const fields = { proposalId: selectedTeam.id, request: request.trim(), inputs: parseWorkInputs(inputs) };
    const payload = JSON.stringify(fields);
    if (dedupe.current?.payload !== payload) dedupe.current = { payload, id: crypto.randomUUID() };
    try {
      const accepted = await saveWorkOrder('', { ...fields, requestId: dedupe.current.id });
      onStored(accepted);
      setRequest('');
      setInputs('');
      dedupe.current = null;
      focusOrder(accepted.id);
    } catch (cause) {
      setError(messageFor(cause));
    } finally {
      setSending(false);
    }
  }

  return <div className="screen work-screen">
    <PageHeading eyebrow="PHÒNG ĐIỀU HÀNH" title="Giao việc cho đội" description="Giao một việc cụ thể cho đội đã lưu, theo dõi các bước và quyết định khi việc đến cổng duyệt." />
    <PrototypeNotice description="Yêu cầu, tham chiếu và quyết định được lưu trên máy. Lượt chạy mô phỏng các công đoạn." />
    {loadError && <div className="inline-error" role="alert">{loadError} <button type="button" className="text-button" onClick={onRefresh}>Tải lại</button></div>}
    {loading && !board && <p role="status">Đang tải đội và công việc…</p>}
    {board && <div className="work-desk">
      <section className="paper-card work-form-card" aria-labelledby="assign-heading">
        <h2 id="assign-heading" ref={assignmentHeading} tabIndex={-1}>Việc mới</h2>
        {selectedTeam ? <form onSubmit={assign}>
          <div className="wizard-custom-field">
            <label htmlFor="work-team">Đội nhận việc</label>
            <select id="work-team" value={selectedTeam.id} disabled={sending} onChange={event => setTeam(event.target.value)}>
              {teams.map(item => <option key={item.id} value={item.id}>{item.label} · #{item.id.slice(0, 6)}</option>)}
            </select>
          </div>
          <WorkBriefFields request={request} inputs={inputs} disabled={sending} onRequest={setRequest} onInputs={setInputs} />
          {error && <p role="alert" className="inline-error">{error}</p>}
          <button className="primary-button" disabled={sending || loading || !request.trim()}>{sending ? 'Đang giao việc…' : 'Giao việc'}</button>
        </form> : loading ? <p role="status">Đang tải đội nhận việc…</p> : <>
          <p>Bạn cần một đội đã lưu để nhận việc.</p>
          <button className="primary-button" onClick={onCreateTeam}>Tạo hệ thống</button>
        </>}
      </section>

      <section className="paper-card work-order-list" aria-labelledby="work-list-heading">
        <h2 id="work-list-heading">Việc đã giao</h2>
        {orders.length ? <ul>{orders.map(order => {
          const attempt = order.attempts.at(-1)!;
          return <li key={order.id}><button className="work-order-button" aria-pressed={current?.id === order.id} onClick={() => focusOrder(order.id)}>
            <span><strong>{attempt.request}</strong><small>{order.team.label}</small></span>
            <StatusPill tone={workStatusTones[attempt.status]}>{workStatusLabels[attempt.status]}</StatusPill>
          </button></li>;
        })}</ul> : <p>Việc bạn giao sẽ xuất hiện ở đây.</p>}
      </section>
    </div>}
    {current && <section className="paper-card work-order-detail" aria-labelledby="work-detail-heading">
      <h2 id="work-detail-heading" tabIndex={-1} ref={orderHeading}>Chi tiết công việc</h2>
      <WorkDetails key={`${current.id}:${current.attempts.length}`} order={current} loading={loading} onStored={onStored} onRefresh={onRefresh}
        requiresResult={orders.some(item => item.dependsOn === current.id && item.attempts[0].status === 'waiting_dependency')} />
    </section>}
  </div>;
}

function WorkDetails({ order, loading, onStored, onRefresh, requiresResult }: {
  order: WorkOrder;
  loading: boolean;
  onStored: (order: WorkOrder) => void;
  onRefresh: () => void;
  requiresResult: boolean;
}) {
  const attempt = order.attempts.at(-1)!;
  const [note, setNote] = useState('');
  const [result, setResult] = useState('');
  const [request, setRequest] = useState(attempt.request);
  const [inputs, setInputs] = useState(attempt.inputs.join('\n'));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const gate = order.steps[attempt.cursor];
  const finalGate = !!order.chat && !order.steps.slice(attempt.cursor + 1).some(step => step.approvalRequired);
  // A simulated team stage already has a result to hand on; the user may replace it but does not have to.
  const simulated = Boolean(order.chat?.simulatedResult);
  const mustWrite = requiresResult && !simulated;

  async function submitInputs(target: WorkOrder, values: Record<string, string>) {
    try {
      onStored(await saveWorkOrder(`/${target.id}/inputs`, { revision: target.revision, values }));
      onRefresh();
    } catch (cause) {
      if (cause instanceof WorkRequestError && cause.code === 'WORK_GATE_CHANGED') onRefresh();
      throw new Error(messageFor(cause));
    }
  }

  async function update(action: 'decision' | 'retry', fields: object) {
    if (pending || loading) return;
    setError('');
    setPending(true);
    try {
      onStored(await saveWorkOrder(`/${order.id}/${action}`, { revision: order.revision, ...fields }));
      setNote('');
      setResult('');
    } catch (cause) {
      setError(messageFor(cause));
      if (cause instanceof WorkRequestError && cause.code === 'WORK_GATE_CHANGED') onRefresh();
    } finally {
      setPending(false);
    }
  }

  function decide(decision: WorkDecisionKind) {
    void update('decision', { stepIndex: attempt.cursor, decision, note: note.trim(),
      ...(decision === 'approved' && finalGate && result.trim() ? { result: result.trim() } : {}) });
  }

  return <>
    <div className="work-detail-meta">
      <strong>{order.team.label}</strong>
      <span>Lượt {order.attempts.length} · {attempt.cursor}/{order.steps.length} công đoạn</span>
      <StatusPill tone={workStatusTones[attempt.status]}>{workStatusLabels[attempt.status]}</StatusPill>
    </div>
    <WorkBrief attempt={attempt} />
    {order.chat && <p className="inline-feedback">Agent nhận việc · {translate(order.chat.assignee.label)}</p>}
    {order.handoff && <HandoffContext handoff={order.handoff} />}
    <WorkAdditions additions={order.additions ?? []} />
    {attempt.result && <div className="chat-handoff"><h4>Kết quả được ghi nhận</h4><p>{attempt.result}</p>
      {attempt.status === 'completed' && order.chat?.deliverable && <ChatAttachments items={[order.chat.deliverable]} />}</div>}
    {attempt.status === 'waiting_dependency' && <p role="status">{order.chat?.stageId
      ? 'Việc này bắt đầu khi agent trước hoàn tất và bàn giao kết quả.' : 'Việc này bắt đầu khi Dev được duyệt và có kết quả bàn giao.'}</p>}
    {attempt.status === 'waiting_input' && <ChatInputRequest order={order} onSubmit={submitInputs} />}
    <ol className="work-steps" aria-label="Tiến độ mô phỏng">{order.steps.map((step, index) => {
      const done = index < attempt.cursor;
      const atGate = index === attempt.cursor && attempt.status !== 'waiting_dependency';
      return <li key={index} aria-current={atGate ? 'step' : undefined}>
        <span aria-hidden="true">{index + 1}</span>
        <div><strong>{translate(step.label)}</strong><small><code>{step.skillId}</code> · Bản {step.skillVersion}</small></div>
        <StatusPill tone={done ? 'green' : atGate ? workStatusTones[attempt.status] : 'muted'}>
          {done ? 'Đã qua' : atGate ? workStatusLabels[attempt.status] : 'Chưa tới'}
        </StatusPill>
      </li>;
    })}</ol>
    {error && <p role="alert" className="inline-error">{error}</p>}
    {attempt.status === 'awaiting_approval' && gate && <section className="work-gate">
      <h3>{translate(gate.label)}</h3>
      <div className="wizard-custom-field">
        <label htmlFor="work-decision-note">Ghi chú duyệt hoặc điều cần sửa</label>
        <textarea id="work-decision-note" value={note} onChange={event => setNote(event.target.value)} rows={2} maxLength={1500} disabled={pending} />
      </div>
      {finalGate && <div className="wizard-custom-field chat-result-field">
        <label htmlFor="work-result">{mustWrite ? 'Kết quả Dev để bàn giao (bắt buộc)'
          : requiresResult ? 'Kết quả để bàn giao (để trống sẽ dùng kết quả mô phỏng)' : 'Kết quả để lưu trong chat (nếu có)'}</label>
        <textarea id="work-result" value={result} onChange={event => setResult(event.target.value)} rows={3} maxLength={6000} disabled={pending} />
      </div>}
      <div className="work-buttons">
        <button className="secondary-button" disabled={pending || loading || !note.trim()} onClick={() => decide('changes_requested')}>Yêu cầu sửa</button>
        <button className="primary-button" disabled={pending || loading || (finalGate && mustWrite && !result.trim())} onClick={() => decide('approved')}>{pending ? 'Đang lưu…' : requiresResult && finalGate ? 'Duyệt và bàn giao nội bộ' : 'Duyệt bước này'}</button>
      </div>
    </section>}
    {attempt.status === 'changes_requested' && <form className="work-gate" onSubmit={event => {
      event.preventDefault();
      if (!request.trim()) return;
      void update('retry', { request: request.trim(), inputs: parseWorkInputs(inputs) });
    }}>
      <h3>Sửa yêu cầu và chạy lại</h3>
      <p>{attempt.decisions.at(-1)?.note}</p>
      <WorkBriefFields request={request} inputs={inputs} disabled={pending} onRequest={setRequest} onInputs={setInputs} editing />
      <button className="primary-button" disabled={pending || loading || !request.trim()}>{pending ? 'Đang lưu…' : 'Chạy lại mô phỏng'}</button>
    </form>}
    {attempt.status === 'completed' && <p role="status" className="simulation-success">Mô phỏng hoàn tất. Đã ghi đủ {order.steps.length} công đoạn và các quyết định duyệt.</p>}
    {order.attempts.some(item => item.decisions.length > 0) && <section className="work-decision-history">
      <h3>Lịch sử duyệt</h3>
      {order.attempts.map((item, index) => item.decisions.length > 0 && <details key={index} open={index === order.attempts.length - 1}>
        <summary>Lượt {index + 1} · {item.decisions.length} quyết định</summary>
        {index < order.attempts.length - 1 && <WorkBrief attempt={item} />}
        <ul>{item.decisions.map(decision => <li key={decision.stepIndex}>
          <strong>{decision.decision === 'approved' ? 'Đã duyệt' : 'Yêu cầu sửa'}</strong> · {translate(order.steps[decision.stepIndex].label)}
          {decision.note && <p>{decision.note}</p>}
        </li>)}</ul>
      </details>)}
    </section>}
  </>;
}

function WorkBrief({ attempt }: { attempt: WorkAttempt }) {
  return <div className="work-brief">
    <p>{attempt.request}</p>
    {attempt.inputs.length > 0 && <><strong>Tham chiếu đầu vào</strong><ul>{attempt.inputs.map((input, index) => <li key={index}>{input}</li>)}</ul></>}
  </div>;
}

function WorkBriefFields({ request, inputs, disabled, editing, onRequest, onInputs }: {
  request: string;
  inputs: string;
  disabled: boolean;
  editing?: boolean;
  onRequest: (value: string) => void;
  onInputs: (value: string) => void;
}) {
  const prefix = editing ? 'work-retry' : 'work-new';
  return <>
    <div className="wizard-custom-field">
      <label htmlFor={`${prefix}-request`}>Yêu cầu công việc</label>
      <textarea id={`${prefix}-request`} value={request} onChange={event => onRequest(event.target.value)} required rows={4}
        disabled={disabled} maxLength={4000} placeholder="Ví dụ: Dựng video dọc 45 giây và gửi bản nháp để tôi duyệt." />
    </div>
    <div className="wizard-custom-field">
      <label htmlFor={`${prefix}-inputs`}>Link hoặc đường dẫn đầu vào (nếu có)</label>
      <textarea id={`${prefix}-inputs`} value={inputs} onChange={event => onInputs(event.target.value)} rows={2}
        disabled={disabled} maxLength={8008} placeholder="Mỗi link hoặc đường dẫn trên một dòng" />
    </div>
  </>;
}

function messageFor(cause: unknown) {
  if (cause instanceof TypeError) return 'Không thể kết nối với bộ điều phối trên máy.';
  return cause instanceof Error ? cause.message : 'Không thể cập nhật công việc.';
}
