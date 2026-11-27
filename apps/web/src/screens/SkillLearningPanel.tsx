import { useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import type { CaptionCase, SkillFeedback, SkillLearning, SkillVersion } from '../../../../packages/contracts/src/index.js';
import { StatusPill } from '../components/Ui.js';
import { skillSourceLabels, translate } from '../uiCopy.js';
import type { SkillLearningAction } from './skillLearningApi.js';

const caseLabels: Record<CaptionCase, string> = {
  face_in_center: 'Mặt nhân vật ở giữa',
  face_in_lower_band: 'Mặt nhân vật ở vùng dưới',
  no_face: 'Khung hình không có mặt',
};

const feedbackLabels: Record<SkillFeedback['source'], string> = {
  user: 'Bạn góp ý', self_check: 'Agent tự kiểm tra · mô phỏng', peer_review: 'Agent kiểm định góp ý · mô phỏng',
};

type Update = (action: SkillLearningAction, data: object) => Promise<void>;

export function SkillLearningPanel({ history, busy, hasCaptionChecks, onUpdate }: {
  history?: SkillLearning;
  busy: boolean;
  hasCaptionChecks: boolean;
  onUpdate: Update;
}) {
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [pending, setPending] = useState<SkillLearningAction | null>(null);
  const retry = useRef<{ message: string; requestId: string } | null>(null);
  const active = history?.activeVersion ?? 1;
  const versions = history?.versions ?? [];
  const disabled = busy || pending !== null;

  async function update(action: SkillLearningAction, data: object) {
    if (disabled) return;
    setPending(action);
    setError('');
    try {
      await onUpdate(action, data);
      if (action === 'feedback') {
        setMessage('');
        retry.current = null;
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không thể cập nhật skill. Vui lòng thử lại.');
    } finally {
      setPending(null);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = message.trim();
    if (!text || disabled) return;
    if (retry.current?.message !== text) retry.current = { message: text, requestId: crypto.randomUUID() };
    void update('feedback', retry.current);
  }

  return <section className="skill-learning" aria-labelledby="skill-learning-title">
    <header>
      <h3 id="skill-learning-title">Cải tiến skill</h3>
      <span role="status"><StatusPill tone="green">Đang dùng bản {active}</StatusPill></span>
    </header>
    {hasCaptionChecks && <label className="skill-auto-apply">
      <input type="checkbox" checked={history?.autoApply ?? false} disabled={disabled}
        onChange={event => void update('settings', { autoApply: event.target.checked })} />
      Tự áp dụng bản cải tiến khi qua bộ kiểm tra phụ đề
    </label>}

    <form onSubmit={submit} className="wizard-custom-field">
      <label htmlFor="skill-feedback-message">Góp ý với đội ngũ</label>
      <textarea id="skill-feedback-message" rows={3} maxLength={1500} required value={message} disabled={disabled}
        placeholder={hasCaptionChecks ? 'Ví dụ: Lần sau để phụ đề thấp hơn.' : 'Bạn muốn đội làm khác đi như thế nào ở công đoạn này?'}
        onChange={event => setMessage(event.target.value)} />
      <button className="primary-button" disabled={disabled || !message.trim()}>{pending === 'feedback' ? 'Đang ghi góp ý…' : 'Gửi góp ý'}</button>
    </form>
    {error && <p className="inline-error" role="alert">{error}</p>}

    <h4>Lịch sử phiên bản</h4>
    {versions.length ? <ol className="skill-versions">
      {versions.slice().reverse().map((version, index) => <SkillVersionRow key={version.version} version={version}
        active={active} expanded={index === 0} busy={disabled} onUpdate={update} />)}
    </ol> : <p>Bản 1 là skill từ nguồn đang chọn. Góp ý hoặc kết quả mô phỏng sẽ xuất hiện ở đây.</p>}
  </section>;
}

function SkillVersionRow({ version, active, expanded, busy, onUpdate }: {
  version: SkillVersion;
  active: number;
  expanded: boolean;
  busy: boolean;
  onUpdate: Update;
}) {
  const [note, setNote] = useState('');
  const evaluation = version.evaluation;
  const fixture = evaluation?.kind === 'fixture' ? evaluation : undefined;
  const failed = fixture?.cases.some(item => !item.afterPassed) ?? false;
  const canApply = !version.appliedAt && version.basedOn === active && !failed;
  const source = version.origin;
  const imported = source?.kind === 'github' ? source.githubSkill : undefined;
  const body = { version: version.version, expectedActiveVersion: active };
  let status: ReactNode = <StatusPill tone="amber">Cần thử thủ công</StatusPill>;
  if (version.version === active) status = <StatusPill tone="green">Đang dùng</StatusPill>;
  else if (version.appliedAt) status = <StatusPill tone="muted">Đã từng dùng</StatusPill>;
  else if (failed) status = <StatusPill tone="coral">Có ca chưa đạt</StatusPill>;
  else if (version.basedOn !== active) status = <StatusPill tone="muted">Dựa trên bản cũ</StatusPill>;
  else if (fixture) status = <StatusPill tone="blue">Qua bộ kiểm tra mẫu</StatusPill>;

  return <li>
    <details open={expanded}>
      <summary><strong>Bản {version.version}</strong> {status}</summary>
      {source && <p>
        Nguồn khởi đầu · {imported ? <><a href={imported.url} target="_blank" rel="noreferrer">{imported.name}</a> <code>{imported.sha.slice(0, 12)}</code></>
          : skillSourceLabels[source.kind]}
      </p>}
      {version.instruction && <p className="skill-revision-instruction">{translate(version.instruction)}</p>}
      {version.feedback.length > 0 && <ul className="skill-revision-feedback">
        {version.feedback.map(item => <li key={item.source}><strong>{feedbackLabels[item.source]}</strong>
          <span>{item.source === 'user' ? item.message : translate(item.message)}</span></li>)}
      </ul>}
      {fixture && <ul className="skill-fixtures" aria-label={`Ca mẫu từ bản ${version.basedOn} sang bản ${version.version}`}>
        {fixture.cases.map(item => <li key={item.id}><span>{caseLabels[item.id]}</span>
          <span>{item.beforePassed ? 'Đạt' : 'Chưa đạt'} → <strong>{item.afterPassed ? 'Đạt' : 'Chưa đạt'}</strong></span>
        </li>)}
      </ul>}
      {evaluation?.kind === 'manual' && <p><strong>Kết quả thử thủ công</strong> · {evaluation.note}</p>}
      {canApply && !fixture && <div className="wizard-custom-field">
        <label htmlFor={`skill-verification-${version.version}`}>Bạn đã kiểm tra thế nào?</label>
        <input id={`skill-verification-${version.version}`} maxLength={1500} value={note} disabled={busy}
          placeholder="Ghi ca đã thử và kết quả đạt được" onChange={event => setNote(event.target.value)} />
      </div>}
      {canApply && <button type="button" className="secondary-button" disabled={busy || (!fixture && !note.trim())}
        onClick={() => void onUpdate('apply', { ...body, note: note.trim() })}>Áp dụng bản {version.version}</button>}
      {version.appliedAt && version.version !== active && <button type="button" className="secondary-button" disabled={busy}
        onClick={() => void onUpdate('restore', body)}>Dùng lại bản {version.version}</button>}
    </details>
  </li>;
}
