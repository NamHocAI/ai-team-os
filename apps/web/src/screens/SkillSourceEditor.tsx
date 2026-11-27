import { useState } from 'react';
import type { FormEvent } from 'react';
import type { ProposalStep, SkillSourceInput, SkillSourceKind } from '../../../../packages/contracts/src/index.js';
import { StatusPill } from '../components/Ui.js';
import { skillSourceLabels, translate } from '../uiCopy.js';
import { GitHubSkillFinder } from './GitHubSkillFinder.js';

const sourceKinds: SkillSourceKind[] = ['built_in', 'custom', 'github'];

export function SkillSourceEditor({ step, sourcePath, busy, onSave, onImport }: {
  step: ProposalStep;
  sourcePath: string;
  busy: boolean;
  onSave: (source: SkillSourceInput) => Promise<void>;
  onImport: (candidateId: string) => Promise<void>;
}) {
  const saved = step.skillSource;
  const [kind, setKind] = useState<SkillSourceKind>(saved?.kind ?? 'built_in');
  const [description, setDescription] = useState(saved?.kind === 'custom' ? saved.description : '');
  const [url, setUrl] = useState(saved?.kind === 'github' ? saved.url ?? '' : '');
  const [error, setError] = useState('');

  const changed = kind !== (saved?.kind ?? 'built_in')
    || (kind === 'custom' && saved?.kind === kind && description.trim() !== saved.description)
    || (kind === 'github' && saved?.kind === kind && url.trim() !== (saved.url ?? ''));
  const empty = kind === 'custom' && !description.trim();

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !changed || empty) return;
    const source: SkillSourceInput = kind === 'custom' ? { kind, description: description.trim() }
      : kind === 'github' ? { kind, url: url.trim() || undefined } : { kind };
    setError('');
    try {
      await onSave(source);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không thể lưu nguồn skill.');
    }
  }

  return <div className="skill-source-editor">
    <h3>Nguồn skill cho công đoạn {translate(step.label).toLocaleLowerCase('vi')}</h3>
    <form onSubmit={save}>
      <fieldset className="wizard-fieldset" disabled={busy}>
        <legend>Chọn nguồn skill</legend>
        <div className="wizard-options">
          {sourceKinds.map(option => <label key={option}>
            <input type="radio" name="skill-source" checked={kind === option}
              onChange={() => { setKind(option); setError(''); }} />
            <span>{skillSourceLabels[option]}</span>
          </label>)}
        </div>
        {kind === 'custom' && <div className="wizard-custom-field">
          <label htmlFor="skill-description">Mô tả quy trình riêng</label>
          <textarea id="skill-description" value={description} onChange={event => setDescription(event.target.value)}
            maxLength={2000} required rows={4} placeholder="Ghi các bước bạn muốn đội ngũ làm và cách kiểm tra kết quả." />
        </div>}
        {kind === 'github' && <div className="wizard-custom-field">
          <label htmlFor="skill-url">Link GitHub (nếu có)</label>
          <input id="skill-url" type="url" value={url} onChange={event => setUrl(event.target.value)}
            maxLength={2048} placeholder="https://github.com/chu-so-huu/kho-ma" />
        </div>}
      </fieldset>
      {error && <p className="inline-error" role="alert">{error}</p>}
      <div className="skill-source-actions">
        <button className="primary-button" disabled={busy || !changed || empty}>{busy ? 'Đang lưu…' : 'Lưu nguồn skill'}</button>
        <span role="status">
          {!changed && (saved?.status === 'pending_review'
            ? <StatusPill tone="amber">Chờ thẩm định</StatusPill>
            : <StatusPill tone="green">Mẫu có sẵn</StatusPill>)}
        </span>
      </div>
    </form>
    {kind === 'github' && <GitHubSkillFinder key={url.trim()} sourcePath={sourcePath} url={url.trim()} busy={busy}
      imported={!changed && saved?.kind === 'github' ? saved.githubSkill : undefined} onImport={onImport} />}
    <p>Mô phỏng dùng skill nội bộ <code>{step.skillId}</code>.</p>
  </div>;
}
