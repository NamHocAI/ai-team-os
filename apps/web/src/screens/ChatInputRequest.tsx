import { useState } from 'react';
import type { FormEvent } from 'react';
import type { WorkOrder } from '../../../../packages/contracts/src/index.js';

/** Lets the user answer what an agent asked for. Sensitive fields are confirmed, never stored. */
export function ChatInputRequest({ order, onSubmit }: {
  order: WorkOrder; onSubmit: (order: WorkOrder, values: Record<string, string>) => Promise<void>;
}) {
  const attempt = order.attempts.at(-1)!;
  const requests = attempt.requests ?? [];
  const [values, setValues] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const filled = Object.fromEntries(Object.entries(values).map(([key, value]) => [key, value.trim()]).filter(([, value]) => value));

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || !Object.keys(filled).length) return;
    setSaving(true);
    setError('');
    try {
      await onSubmit(order, filled);
      setValues({});
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không thể gửi thông tin.');
    } finally {
      setSaving(false);
    }
  }

  if (attempt.status !== 'waiting_input') return null;
  return <form className="chat-input-request" onSubmit={submit} aria-label={`Thông tin cho ${order.chat?.stageLabel ?? order.team.label}`}>
    <strong>Cần bạn cung cấp · {order.chat?.stageLabel ?? order.team.label}</strong>
    {requests.map(item => {
      const id = `request-${order.id}-${item.id}`;
      return <div key={item.id} className="wizard-custom-field">
        <label htmlFor={id}>{item.label}{item.sensitive && <span className="chat-sensitive"> · nhạy cảm</span>}</label>
        {item.providedAt ? <p className="chat-provided">✓ Đã cung cấp{item.value ? `: ${item.value}` : ''}</p> : <>
          <input id={id} type={item.sensitive ? 'password' : 'text'} autoComplete="off" maxLength={1000} disabled={saving}
            value={values[item.id] ?? ''} aria-describedby={`${id}-hint`}
            onChange={event => setValues(current => ({ ...current, [item.id]: event.target.value }))} />
          <small id={`${id}-hint`}>{item.hint}</small>
        </>}
      </div>;
    })}
    {requests.some(item => item.sensitive && !item.providedAt) && <p className="chat-sensitive-note">
      Bản mô phỏng chỉ xác nhận bạn đã cung cấp thông tin nhạy cảm. Giá trị không được lưu vào máy, Chat hay bộ nhớ agent.
    </p>}
    {error && <p className="inline-error" role="alert">{error}</p>}
    <button className="secondary-button" disabled={saving || !Object.keys(filled).length}>{saving ? 'Đang gửi…' : 'Gửi cho agent'}</button>
  </form>;
}
