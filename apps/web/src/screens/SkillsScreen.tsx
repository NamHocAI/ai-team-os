import { useState } from 'react';
import { getSkillManifest } from '../../../../packages/skills/src/manifests.js';
import { skillCatalog } from '../mockData.js';
import { PageHeading, PrototypeNotice, StatusPill } from '../components/Ui.js';
import { skillInstruction, translate } from '../uiCopy.js';

const filters = [
  { label: 'Tất cả', prefix: '' },
  { label: 'Video', prefix: 'video.' },
  { label: 'Code', prefix: 'code.' },
];

const manifestIds: Record<string, string> = {
  'video.storyboard': 'video.plan',
  'video.edit-plan': 'video.execute',
  'video.qa-review': 'video.review',
  'code.review': 'code_review.review',
};

export function SkillsScreen() {
  const [query, setQuery] = useState('');
  const [prefix, setPrefix] = useState('');
  const search = query.trim().toLocaleLowerCase('vi').normalize();
  const results = skillCatalog.filter(skill =>
    skill.id.startsWith(prefix) &&
    [skill.id, skill.name].some(value => value.toLocaleLowerCase('vi').normalize().includes(search)),
  );

  return <div className="screen catalog-screen">
    <PageHeading eyebrow="THƯ VIỆN BỘ NÃO" title="Kỹ năng (Skills)" description="Xem hướng dẫn, đầu vào, đầu ra và tiêu chí đánh giá của từng kỹ năng." action={<button className="secondary-button" disabled>Tạo kỹ năng · Sắp có</button>} />
    <PrototypeNotice />
    <div className="catalog-toolbar">
      <div className="search-box">⌕ <input type="search" aria-label="Tìm kỹ năng" placeholder="Tìm theo tên hoặc mã kỹ năng…" value={query} onChange={event => setQuery(event.target.value)} /></div>
      <div role="group" aria-label="Lọc theo lĩnh vực">{filters.map(filter =>
        <button key={filter.label} aria-pressed={prefix === filter.prefix} className={`filter-button ${prefix === filter.prefix ? 'active' : ''}`} onClick={() => setPrefix(filter.prefix)}>{filter.label}</button>,
      )}</div>
    </div>
    <p className="inline-feedback" role="status">{results.length ? `${results.length} kỹ năng` : 'Không tìm thấy kỹ năng phù hợp.'}</p>
    <section className="skill-catalog">{results.map((skill, index) => {
      const manifest = getSkillManifest(manifestIds[skill.id] ?? skill.id);
      return <article className="paper-card skill-card" key={skill.id}>
      <header><span className={`skill-glyph tone-${index}`}>{index % 2 ? '◇' : '✦'}</span><div><span className="tiny-label">{skill.id}</span><h2>{skill.name}</h2></div><StatusPill tone={skill.status === 'Đã kiểm chứng' ? 'green' : 'amber'}>{skill.status}</StatusPill></header>
      <dl><div><dt>Nguồn</dt><dd>{skill.source}</dd></div><div><dt>Phiên bản</dt><dd>{skill.version}</dd></div></dl>
      <div className="skill-permissions"><span className="tiny-label">QUYỀN</span>{skill.permissions.map(permission => <span key={permission}>{permission}</span>)}</div>
      {manifest && <details>
        <summary>Xem quy trình của kỹ năng</summary>
        <p>{skillInstruction(manifest)}</p>
        <p><b>Đầu vào</b> {manifest.inputSchema} <br /><b>Đầu ra</b> {manifest.outputSchema}</p>
        <ol>{manifest.rubric.map(criterion => <li key={criterion}>{translate(criterion)}</li>)}</ol>
      </details>}
    </article>;
    })}</section>
  </div>;
}
