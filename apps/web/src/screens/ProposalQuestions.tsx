import type { FormEventHandler } from 'react';
import { briefQuestions } from '../uiCopy.js';
import type { AnswerDraft, BriefField } from './proposalBrief.js';

export function ProposalQuestions({ fields, answers, onAnswer, onBack, onSubmit, busy, ready }: {
  fields: BriefField[];
  answers: Partial<Record<BriefField, AnswerDraft>>;
  onAnswer: (field: BriefField, draft: AnswerDraft) => void;
  onBack: () => void;
  onSubmit: FormEventHandler<HTMLFormElement>;
  busy: boolean;
  ready: boolean;
}) {
  return <section className="paper-card proposal-stage">
    <header className="stage-header">
      <h2 tabIndex={-1}>Làm rõ mục tiêu</h2>
      <p>Chọn câu trả lời gợi ý hoặc nhập theo công việc của bạn.</p>
    </header>
    <form onSubmit={onSubmit}>
      {fields.map(field => {
        const { question, options, placeholder, label } = briefQuestions[field];
        const draft = answers[field] ?? { option: '', custom: '' };
        return <fieldset className="wizard-fieldset" key={field} disabled={busy}>
          <legend>{question}</legend>
          <div className="wizard-options">
            {[...options, 'custom'].map(option => <label key={option}>
              <input type="radio" name={field} value={option} checked={draft.option === option} required
                onChange={() => onAnswer(field, { ...draft, option })} />
              <span>{option === 'custom' ? 'Tự nhập' : option}</span>
            </label>)}
          </div>
          {draft.option === 'custom' && <div className="wizard-custom-field">
            <label htmlFor={`answer-${field}`}>{label} của bạn</label>
            <input id={`answer-${field}`} value={draft.custom} onChange={event => onAnswer(field, { ...draft, custom: event.target.value })}
              placeholder={placeholder} required maxLength={1000} />
          </div>}
        </fieldset>;
      })}
      <div className="stage-actions">
        <button type="button" className="text-button" disabled={busy} onClick={onBack}>← Quay lại mục tiêu</button>
        <button className="primary-button" disabled={busy || !ready}>{busy ? 'Đang tạo đề xuất…' : 'Xem đề xuất →'}</button>
      </div>
    </form>
  </section>;
}
