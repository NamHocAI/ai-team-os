import { useEffect, useRef, useState } from 'react';
import type { GitHubSkillCandidate, GitHubSkillPreview } from '../../../../packages/contracts/src/index.js';
import { requestGitHubSkill } from './githubSkillApi.js';

export function GitHubSkillFinder({ sourcePath, url, imported, busy, onImport }: {
  sourcePath: string;
  url: string;
  imported?: GitHubSkillPreview;
  busy: boolean;
  onImport: (candidateId: string) => Promise<void>;
}) {
  const [candidates, setCandidates] = useState<GitHubSkillCandidate[] | null>(null);
  const [preview, setPreview] = useState<GitHubSkillPreview | null>(null);
  const [pending, setPending] = useState<'search' | 'preview' | 'import' | null>(null);
  const [error, setError] = useState('');
  const request = useRef<AbortController | null>(null);
  const previewPanel = useRef<HTMLDivElement>(null);

  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => { if (preview) previewPanel.current?.focus(); }, [preview]);

  async function searchOrPreview(action: 'search' | 'preview', candidateId?: string) {
    if (busy || pending) return;
    const controller = new AbortController();
    request.current = controller;
    setPending(action);
    setError('');
    setPreview(null);
    try {
      if (action === 'search') {
        setCandidates(null);
        const result = await requestGitHubSkill<{ candidates: GitHubSkillCandidate[] }>(
          sourcePath, action, { url: url || undefined }, controller.signal,
        );
        setCandidates(result.candidates);
      } else {
        const result = await requestGitHubSkill<GitHubSkillPreview>(sourcePath, action, { candidateId }, controller.signal);
        setPreview(result);
      }
    } catch (cause) {
      if (!controller.signal.aborted) setError(githubErrorMessage(cause));
    } finally {
      if (request.current === controller) {
        request.current = null;
        setPending(null);
      }
    }
  }

  async function importSkill() {
    if (!preview || busy || pending) return;
    setPending('import');
    setError('');
    try {
      await onImport(preview.id);
      setPreview(null);
      setCandidates(null);
    } catch (cause) {
      setError(githubErrorMessage(cause));
    } finally {
      setPending(null);
    }
  }

  const disabled = busy || pending !== null;
  return <section className="github-skill-finder" aria-label="Tìm skill GitHub">
    <button type="button" className="secondary-button" disabled={disabled} onClick={() => void searchOrPreview('search')}>
      {pending === 'search' ? 'Đang tìm…' : url ? 'Tìm trong link GitHub' : 'Tìm trên GitHub'}
    </button>
    <div className="github-feedback" role="status">
      {pending === 'search' && 'Đang tìm tệp SKILL.md phù hợp với công đoạn.'}
      {pending === 'preview' && 'Đang đọc và kiểm tra định dạng skill.'}
      {pending === 'import' && 'Đang nhập skill vào đề xuất.'}
      {candidates && !pending && (candidates.length
        ? `Tìm thấy ${candidates.length} skill để xem trước.`
        : 'Chưa tìm thấy tệp SKILL.md phù hợp. Bạn có thể thử một link GitHub khác.')}
    </div>
    {error && <p className="inline-error" role="alert">{error}</p>}
    {candidates && candidates.length > 0 && <ul className="github-candidates">
      {candidates.map(candidate => <li key={candidate.id}>
        <div>
          <strong>{candidate.path.split('/').at(-2) ?? candidate.repository}</strong>
          <small>{candidate.repository} · {candidate.path}</small>
        </div>
        <button type="button" className="secondary-button" disabled={disabled}
          aria-pressed={preview?.id === candidate.id} onClick={() => void searchOrPreview('preview', candidate.id)}>Xem trước</button>
      </li>)}
    </ul>}
    {preview && <div ref={previewPanel} tabIndex={-1} role="region" aria-label="Bản xem trước skill">
      <GitHubSkillDetails skill={preview} label="Bản xem trước">
        <button type="button" className="primary-button" disabled={disabled} onClick={() => void importSkill()}>
          {pending === 'import' ? 'Đang nhập…' : 'Nhập vào đề xuất'}
        </button>
      </GitHubSkillDetails>
    </div>}
    {imported && <GitHubSkillDetails skill={imported} label="Đã nhập vào đề xuất" />}
  </section>;
}

function GitHubSkillDetails({ skill, label, children }: {
  skill: GitHubSkillPreview;
  label: string;
  children?: React.ReactNode;
}) {
  return <article className="github-preview">
    <small>{label}</small>
    <h4>{skill.name}</h4>
    <p>{skill.description}</p>
    <a href={skill.url} target="_blank" rel="noreferrer">{skill.repository} · {skill.path}</a>
    <small>Mã phiên bản <code>{skill.sha}</code></small>
    <details>
      <summary>Xem nội dung SKILL.md</summary>
      <pre tabIndex={0}>{skill.content}</pre>
    </details>
    {children}
  </article>;
}

function githubErrorMessage(cause: unknown) {
  if (cause instanceof TypeError) return 'Không thể kết nối với bộ điều phối trên máy.';
  return cause instanceof Error ? cause.message : 'Không thể xử lý nguồn GitHub.';
}
