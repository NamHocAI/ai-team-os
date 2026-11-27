import { useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { ProposalBrief, SimulationResult, SkillSourceInput, TeamBlueprint } from '../../../../packages/contracts/src/index.js';
import { getSkillManifest } from '../../../../packages/skills/src/manifests.js';
import { getRoleSkills } from '../../../../packages/skills/src/roleSkills.js';
import { briefQuestions, createSystemExamples, locationLabel, skillInstruction, skillSourceLabels, stateLabel, strategyLabel, translate, translateReason } from '../uiCopy.js';
import { PageHeading, PrototypeNotice, StatusPill } from '../components/Ui.js';
import { AgentFace } from '../components/AgentFace.js';
import { ProposalQuestions } from './ProposalQuestions.js';
import { briefFields, inferProposalBrief } from './proposalBrief.js';
import type { AnswerDraft, BriefField } from './proposalBrief.js';
import { SkillSourceEditor } from './SkillSourceEditor.js';
import { requestGitHubSkill } from './githubSkillApi.js';
import { SkillLearningPanel } from './SkillLearningPanel.js';
import { SkillLearningRequestError } from './skillLearningApi.js';
import type { SkillLearningAction } from './skillLearningApi.js';

const wizardSteps = ['Mục tiêu', 'Đội ngũ đề xuất', 'Quy trình', 'Quyền và cổng duyệt', 'Mô phỏng'];

export function ProposedTeamCards({ proposal }: { proposal: TeamBlueprint }) {
  return <div className="agent-proposal-grid">
    {proposal.roles.map((role, index) => <article key={role.id}>
      <AgentFace agent={{ id: `${proposal.id}:${role.id}`, skills: getRoleSkills(proposal, role) }} size="card" />
      <div><span>AGENT {index + 1}</span><h3>{translate(role.label)}</h3><p>{translate(role.responsibility)}</p><small>{role.provider} · skill theo công đoạn</small></div>
    </article>)}
  </div>;
}

export function CreateSystemScreen({ onAssign, skillTarget }: {
  onAssign: (proposalId: string) => void;
  skillTarget?: { teamId: string; stepIndex: number };
}) {
  const [wizardStep, setWizardStep] = useState(0);
  const [request, setRequest] = useState('');
  const [showQuestions, setShowQuestions] = useState(false);
  const [answers, setAnswers] = useState<Partial<Record<BriefField, AnswerDraft>>>({});
  const [proposal, setProposal] = useState<TeamBlueprint | null>(null);
  const [recent, setRecent] = useState<TeamBlueprint | null>(null);
  const [simulation, setSimulation] = useState<SimulationResult | null>(null);
  const [providers, setProviders] = useState<string[]>([]);
  const [selectedStepIndex, setSelectedStepIndex] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [focusLearning, setFocusLearning] = useState(false);
  const stageContent = useRef<HTMLDivElement>(null);
  const previousStage = useRef('0:false');
  const sourcePanel = useRef<HTMLDivElement>(null);
  const learningPanel = useRef<HTMLDivElement>(null);

  const inferred = useMemo(() => inferProposalBrief(request), [request]);
  const missingFields = briefFields.filter(field => !inferred[field]);
  const answerFor = (field: BriefField) => inferred[field]
    ?? (answers[field]?.option === 'custom' ? answers[field].custom.trim() : answers[field]?.option);
  const input = answerFor('input');
  const output = answerFor('output');
  const approval = answerFor('approval');
  const brief: ProposalBrief | null = input && output && approval ? { input, output, approval } : null;
  const sameRequest = proposal?.request === request.trim();
  const sameBrief = brief && briefFields.every(field => proposal?.brief?.[field] === brief[field]);
  const currentProposal = sameRequest && (!proposal?.brief || sameBrief);
  const stepPath = proposal ? `/api/proposals/${proposal.id}/steps/${selectedStepIndex}` : '';

  useEffect(() => {
    fetch('/api/health').then(response => response.json()).then(data => setProviders(data.availableProviders ?? [])).catch(() => setError('Không thể kết nối với bộ điều phối trên máy.'));
    fetch('/api/proposals/recent', { cache: 'no-store' })
      .then(response => response.ok ? response.json() : null)
      .then(data => { if (data?.id) setRecent(current => current ?? data); })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!skillTarget) return;
    const controller = new AbortController();
    setBusy(true);
    fetch(`/api/proposals/${skillTarget.teamId}`, { cache: 'no-store', signal: controller.signal })
      .then(response => {
        if (!response.ok) throw new Error('PROPOSAL_NOT_FOUND');
        return response.json() as Promise<TeamBlueprint>;
      })
      .then(saved => {
        if (!controller.signal.aborted) restoreProposal(saved, skillTarget.stepIndex);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError('Không thể mở phiên bản skill từ Chat.');
      })
      .finally(() => {
        if (!controller.signal.aborted) setBusy(false);
      });
    return () => controller.abort();
  }, [skillTarget]);

  useEffect(() => {
    const stage = `${wizardStep}:${showQuestions}`;
    if (previousStage.current === stage) return;
    previousStage.current = stage;
    stageContent.current?.querySelector<HTMLElement>('h2')?.focus();
  }, [wizardStep, showQuestions]);

  useEffect(() => {
    if (!focusLearning || wizardStep !== 2) return;
    learningPanel.current?.focus();
    setFocusLearning(false);
  }, [focusLearning, wizardStep]);

  function acceptProposal(saved: TeamBlueprint) {
    setProposal(saved);
    setRecent(saved);
  }

  function resumeProposal() {
    if (!recent || busy) return;
    restoreProposal(recent);
  }

  function restoreProposal(saved: TeamBlueprint, stepIndex?: number) {
    const restoredAnswers: Partial<Record<BriefField, AnswerDraft>> = {};
    const savedBrief = saved.brief;
    if (savedBrief) for (const field of briefFields) {
      const answer = savedBrief[field];
      const option = briefQuestions[field].options.includes(answer) ? answer : 'custom';
      restoredAnswers[field] = { option, custom: option === 'custom' ? answer : '' };
    }
    setRequest(saved.request);
    setAnswers(restoredAnswers);
    setProposal(saved);
    const index = stepIndex ?? saved.steps.findIndex(step => (step.skillLearning?.versions.length ?? 0) > 1);
    setSelectedStepIndex(Math.max(index, 0));
    setFocusLearning(index !== -1);
    setSimulation(null);
    setError('');
    setShowQuestions(false);
    setWizardStep(2);
  }

  function submitGoal(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!request.trim() || busy) return;
    setError('');
    if (missingFields.length) setShowQuestions(true);
    else if (brief) void createProposal(brief);
  }

  async function createProposal(completedBrief: ProposalBrief) {
    if (sameRequest && sameBrief) {
      setWizardStep(1);
      return;
    }
    setBusy(true);
    setError('');
    try {
      const response = await sendJson('/api/proposals', 'POST', { request, brief: completedBrief });
      if (!response.ok) throw new Error('PROPOSAL_FAILED');
      acceptProposal(await response.json() as TeamBlueprint);
      setSelectedStepIndex(0);
      setSimulation(null);
      setWizardStep(1);
    } catch {
      setError('Không thể tạo đề xuất đội ngũ. Vui lòng thử lại.');
    } finally {
      setBusy(false);
    }
  }

  async function saveSkillSource(source: SkillSourceInput) {
    if (!proposal || busy) return;
    setBusy(true);
    setError('');
    try {
      const response = await sendJson(`${stepPath}/skill-source`, 'PUT', source);
      if (response.status === 400 && source.kind === 'github') {
        throw new Error('Nhập link HTTPS dẫn đến một kho mã hoặc một tệp trên github.com.');
      }
      if (!response.ok) throw new Error('Không thể lưu nguồn skill. Vui lòng thử lại.');
      acceptProposal(await response.json() as TeamBlueprint);
      setSimulation(null);
    } catch (cause) {
      if (cause instanceof TypeError) throw new Error('Không thể kết nối với bộ điều phối trên máy.');
      throw cause;
    } finally {
      setBusy(false);
    }
  }

  async function importGitHubSkill(candidateId: string) {
    if (!proposal || busy) return;
    setBusy(true);
    setError('');
    try {
      acceptProposal(await requestGitHubSkill<TeamBlueprint>(`${stepPath}/skill-source`, 'import', { candidateId }));
      setSimulation(null);
    } finally {
      setBusy(false);
    }
  }

  async function refreshProposal(id: string) {
    const response = await fetch(`/api/proposals/${id}`, { cache: 'no-store' });
    if (!response.ok) throw new Error('Không thể tải lại lịch sử skill. Vui lòng thử lại.');
    acceptProposal(await response.json() as TeamBlueprint);
  }

  async function updateLearning(action: SkillLearningAction, body: object) {
    if (!proposal || busy) return;
    setBusy(true);
    setError('');
    try {
      const response = await sendJson(`${stepPath}/skill-learning/${action}`, 'POST', body);
      if (!response.ok) {
        const data = await response.json().catch(() => null) as { error?: string } | null;
        const failure = new SkillLearningRequestError(data?.error ?? '');
        if (failure.code === 'SKILL_VERSION_CHANGED') await refreshProposal(proposal.id);
        throw failure;
      }
      acceptProposal(await response.json() as TeamBlueprint);
      setSimulation(null);
    } catch (cause) {
      if (cause instanceof TypeError) throw new Error('Không thể kết nối với bộ điều phối trên máy.');
      throw cause;
    } finally {
      setBusy(false);
    }
  }

  async function runSimulation() {
    if (!proposal || busy) return;
    setBusy(true);
    setError('');
    try {
      const response = await sendJson('/api/simulations', 'POST', { proposalId: proposal.id });
      if (!response.ok) throw new Error('SIMULATION_FAILED');
      const result = await response.json() as SimulationResult;
      setSimulation(result);
      if (result.skillUpdate) {
        try {
          await refreshProposal(proposal.id);
        } catch {
          setError('Mô phỏng hoàn tất. Chưa tải được lịch sử skill vừa cập nhật.');
        }
      }
    } catch {
      setError('Mô phỏng không thành công. Vui lòng thử lại.');
    } finally {
      setBusy(false);
    }
  }

  function startOver() {
    setRequest('');
    setAnswers({});
    setShowQuestions(false);
    setProposal(null);
    setSimulation(null);
    setError('');
    setWizardStep(0);
  }

  const selectedStep = proposal?.steps[selectedStepIndex];
  const selectedSource = selectedStep?.skillSource;
  const sourceVersion = selectedSource?.kind === 'github' ? selectedSource.githubSkill?.id ?? selectedSource.url
    : selectedSource?.kind === 'custom' ? selectedSource.description : selectedSource?.kind;
  const skill = selectedStep ? getSkillManifest(selectedStep.skillId) : undefined;
  const canOpen = (index: number) => !busy && (index === 0 || Boolean(currentProposal));

  return <div className="screen create-screen" ref={stageContent}>
    <PageHeading eyebrow="XƯỞNG THIẾT KẾ" title="Tạo một hệ thống AI" description="Kể mục tiêu bằng ngôn ngữ tự nhiên. AI Team OS sẽ đề xuất đội ngũ, quy trình và các điểm bạn cần kiểm soát." />
    <PrototypeNotice description="Mô phỏng chạy trên máy. Khi bạn tìm nguồn, ứng dụng truy vấn GitHub công khai." />

    <nav className="wizard-nav" aria-label="Các bước tạo hệ thống">
      {wizardSteps.map((label, index) => <button key={label} disabled={!canOpen(index)} aria-current={wizardStep === index ? 'step' : undefined}
        className={wizardStep === index ? 'active' : index < wizardStep || currentProposal ? 'complete' : ''}
        onClick={() => { if (index === 0) setShowQuestions(false); setWizardStep(index); setError(''); }}>
        <span aria-hidden="true">{index < wizardStep || (currentProposal && index === 0) ? '✓' : index + 1}</span><b>{label}</b>
      </button>)}
    </nav>

    {error && <div className="inline-error" role="alert">{error}</div>}

    {wizardStep === 0 && showQuestions && <ProposalQuestions fields={missingFields} answers={answers}
      onAnswer={(field, draft) => setAnswers(current => ({ ...current, [field]: draft }))}
      onBack={() => { setShowQuestions(false); setError(''); }}
      onSubmit={event => { event.preventDefault(); if (brief && !busy) void createProposal(brief); }}
      busy={busy} ready={Boolean(brief)} />}

    {wizardStep === 0 && !showQuestions && <div className="builder-grid">
      <section className="paper-card goal-card">
        <span className="tiny-label">BƯỚC 1 · MỤC TIÊU</span><h2 tabIndex={-1}>Bạn muốn đội ngũ AI làm gì?</h2><p className="card-intro">Mô tả như đang giao việc cho một cộng sự. Hệ thống sẽ tự nhận diện ngành, rủi ro và cách chia công đoạn.</p>
        <form onSubmit={submitGoal}>
          <label htmlFor="system-request">Mục tiêu của hệ thống</label>
          <textarea id="system-request" value={request} onChange={event => setRequest(event.target.value)} maxLength={4000} required disabled={busy} placeholder="Ví dụ: Mỗi tuần hãy biến footage trong thư mục dự án thành một video ngắn đã có storyboard, phụ đề và vòng review trước khi xuất bản..." />
          <div className="textarea-meta"><span>{request.length}/4000</span><span>Không cần dùng thuật ngữ kỹ thuật</span></div>
          <button className="primary-button wide" disabled={busy || !request.trim()}>{busy ? 'Đang tạo đề xuất…' : 'Tiếp tục →'}</button>
        </form>
        <div className="template-row"><span className="tiny-label">HOẶC DÙNG MẪU</span>{createSystemExamples.map(example => <button key={example.label} disabled={busy} onClick={() => setRequest(example.prompt)}><i>{example.icon}</i><span><b>{example.label}</b><small>Tự điền mô tả mẫu</small></span></button>)}</div>
        {recent && <button type="button" className="secondary-button resume-proposal" disabled={busy} onClick={resumeProposal}>Tiếp tục thiết kế gần nhất</button>}
      </section>
      <aside className="paper-card readiness-card">
        <span className="tiny-label">MỨC ĐỘ SẴN SÀNG</span><h2>Kết nối hiện có</h2>
        <div className="readiness-item"><span className="provider-orb codex">C</span><div><b>Codex CLI</b><small>{providers.includes('codex') ? 'Đã phát hiện trên máy' : 'Chưa phát hiện'}</small></div><StatusPill tone={providers.includes('codex') ? 'green' : 'muted'}>{providers.includes('codex') ? 'Sẵn sàng' : 'Cần thiết lập'}</StatusPill></div>
        <div className="readiness-item"><span className="provider-orb claude">A</span><div><b>Claude CLI</b><small>{providers.includes('claude') ? 'Đã phát hiện trên máy' : 'Chưa phát hiện'}</small></div><StatusPill tone={providers.includes('claude') ? 'green' : 'muted'}>{providers.includes('claude') ? 'Sẵn sàng' : 'Cần thiết lập'}</StatusPill></div>
        <div className="readiness-item"><span className="provider-orb workspace">▣</span><div><b>Workspace</b><small>Sẽ chọn trước khi chạy thật</small></div><StatusPill tone="amber">Chưa chọn</StatusPill></div>
        <div className="soft-note"><b>Trong bản prototype</b><p>Chúng tôi chỉ tạo bản thiết kế và mô phỏng. Không đọc file, gọi model hoặc tiêu tốn chi phí.</p></div>
      </aside>
    </div>}

    {wizardStep === 1 && proposal && <section className="paper-card proposal-stage">
      <StageHeader step="BƯỚC 2" title="Đội ngũ được đề xuất" description="Hệ thống chọn chiến lược và vai trò dựa trên loại công việc, rủi ro và provider đang có." />
      {proposal.brief && <dl className="brief-summary">{briefFields.map(field => <div key={field}>
        <dt>{briefQuestions[field].label}</dt><dd>{proposal.brief?.[field]}</dd>
      </div>)}</dl>}
      <div className="proposal-summary"><div><span>CHIẾN LƯỢC</span><strong>{strategyLabel(proposal.strategy)}</strong></div><div><span>QUY MÔ</span><strong>{proposal.roles.length} agent</strong></div><div><span>ƯỚC TÍNH</span><strong>{proposal.estimatedUsage.agentTurns} lượt</strong></div></div>
      <div className="reason-strip">{proposal.reasonCodes.map(code => <span key={code}>✓ {translateReason(code)}</span>)}</div>
      <ProposedTeamCards proposal={proposal} />
      <StageActions back={() => { setShowQuestions(missingFields.length > 0); setWizardStep(0); }}
        next={() => setWizardStep(2)} nextLabel="Chọn nguồn skill →" />
    </section>}

    {wizardStep === 2 && proposal && <section className="paper-card proposal-stage">
      <StageHeader step="BƯỚC 3" title="Bản đồ quy trình" description="Chọn công đoạn để xem mẫu được đề xuất hoặc lưu nguồn skill khác." />
      <div className="route-map">{proposal.steps.map((item, index) => <button key={`${item.label}-${index}`} disabled={busy}
        aria-pressed={selectedStepIndex === index} className={selectedStepIndex === index ? 'selected' : ''}
        onClick={() => { setSelectedStepIndex(index); requestAnimationFrame(() => sourcePanel.current?.focus()); }}>
        <span aria-hidden="true">{index + 1}</span><b>{translate(item.label)}</b>
        <small>{stateLabel(item.state)} · {locationLabel(item.location)}</small>
        <small>{skillSourceLabels[item.skillSource?.kind ?? 'built_in']}</small>
        {item.skillSource?.kind === 'github' && item.skillSource.githubSkill && <small>{item.skillSource.githubSkill.name}</small>}
        {item.skillSource?.status === 'pending_review' && <em className="pending-review">Chờ thẩm định</em>}
        {item.approvalRequired && <em>♥ cần duyệt</em>}
      </button>)}</div>
      {selectedStep && <div ref={sourcePanel} tabIndex={-1} role="region" aria-label={`Nguồn skill cho công đoạn ${translate(selectedStep.label)}`}>
        <SkillSourceEditor key={`${proposal.id}-${selectedStepIndex}-${selectedSource?.kind}-${sourceVersion}`}
          step={selectedStep} sourcePath={`${stepPath}/skill-source`}
          busy={busy} onSave={saveSkillSource} onImport={importGitHubSkill} />
      </div>}
      {skill && <div className="skill-inspector"><div><span className="tiny-label">MẪU NỘI BỘ · {skill.id}</span><h3>{skillInstruction(skill)}</h3></div><dl><div><dt>Đầu vào → đầu ra</dt><dd>{skill.inputSchema} → {skill.outputSchema}</dd></div><div><dt>Tiêu chí đánh giá</dt><dd>{skill.rubric.map(translate).join(' · ')}</dd></div><div><dt>Công cụ được phép</dt><dd>{skill.toolAllowlist.length ? skill.toolAllowlist.join(', ') : 'Không có'}</dd></div></dl></div>}
      {selectedStep && <div ref={learningPanel} tabIndex={-1} role="region" aria-label="Lịch sử và phản hồi cho skill">
        <SkillLearningPanel key={`${proposal.id}-${selectedStepIndex}`} history={selectedStep.skillLearning}
          hasCaptionChecks={selectedStep.skillId === 'video.execute'} busy={busy} onUpdate={updateLearning} />
      </div>}
      <StageActions back={() => setWizardStep(1)} next={() => setWizardStep(3)} nextLabel="Kiểm tra quyền →" disabled={busy} />
    </section>}

    {wizardStep === 3 && proposal && <section className="paper-card proposal-stage">
      <StageHeader step="BƯỚC 4" title="Quyền và cổng phê duyệt" description="Bạn luôn nhìn thấy agent được làm gì, dữ liệu nằm ở đâu và bước nào phải chờ quyết định của con người." />
      {proposal.brief && <p className="approval-preference"><strong>Bước bạn muốn duyệt</strong> {proposal.brief.approval}</p>}
      <div className="permissions-grid"><div><h3>Quy tắc vận hành</h3><ul>{proposal.rules.map(rule => <li key={rule}>✓ {translate(rule)}</li>)}</ul></div><div><h3>Cách vận hành an toàn</h3><ol>{proposal.operatingGuide.map(item => <li key={item}>{translate(item)}</li>)}</ol></div></div>
      <div className="approval-gates">{proposal.steps.filter(item => item.approvalRequired).map(item => <article key={`${item.gate}-${item.label}`}><span>♥</span><div><small>CỔNG PHÊ DUYỆT</small><h3>{translate(item.label)}</h3><p>Agent sẽ dừng tại đây và chỉ tiếp tục khi bạn đưa ra quyết định.</p></div><StatusPill tone="coral">Luôn cần người duyệt</StatusPill></article>)}</div>
      <StageActions back={() => setWizardStep(2)} next={() => setWizardStep(4)} nextLabel="Sang mô phỏng →" />
    </section>}

    {wizardStep === 4 && proposal && <section className="paper-card proposal-stage">
      <StageHeader step="BƯỚC 5" title="Chạy thử trước khi thiết lập" description="Mô phỏng hiển thị thứ tự công việc, cổng duyệt mặc định và skill nội bộ dùng ở mỗi công đoạn." />
      {!simulation ? <div className="simulation-ready"><div className="simulation-orbit"><span>✦</span><i /><i /><i /></div><h3>Sẵn sàng mô phỏng {proposal.steps.length} công đoạn</h3><button className="primary-button" disabled={busy} onClick={runSimulation}>{busy ? 'Đang mô phỏng…' : '▶ Chạy mô phỏng'}</button></div> :
        <div className="simulation-timeline">
          <div className="simulation-success" role="status">✓ Mô phỏng hoàn tất</div>
          <ol>{simulation.events.map((event, index) => <li key={`${event.label}-${index}`}><span aria-hidden="true">{index + 1}</span><div><b>{translate(event.label)}</b><small>{stateLabel(event.state)} · Skill nội bộ <code>{event.skillId}</code>{event.skillVersion && ` · Bản ${event.skillVersion}`}</small></div><StatusPill tone={event.reasonCode === 'HUMAN_GATE_SIMULATED' ? 'coral' : 'green'}>{translateReason(event.reasonCode)}</StatusPill></li>)}</ol>
          {simulation.captionCheck && <div className="simulation-learning-result">
            <p>{simulation.captionCheck.passed ? 'Ca mẫu phụ đề đã đạt.' : 'Ca mẫu phát hiện phụ đề che mặt nhân vật.'}</p>
            {simulation.skillUpdate && <p>{simulation.skillUpdate.applied
              ? `Đã tự áp dụng bản ${simulation.skillUpdate.version} sau kiểm tra. Lần chạy sau sẽ dùng bản này.`
              : `Agent đã đề xuất bản ${simulation.skillUpdate.version} và thử lại trên các ca mẫu.`}</p>}
            <button type="button" className="secondary-button" disabled={busy} onClick={() => {
              setSelectedStepIndex(simulation.captionCheck!.stepIndex);
              setFocusLearning(true);
              setWizardStep(2);
            }}>Xem cải tiến skill</button>
          </div>}
          <button type="button" className="secondary-button" disabled={busy} onClick={runSimulation}>{busy ? 'Đang mô phỏng…' : 'Chạy lại mô phỏng'}</button>
        </div>}
      <StageActions back={() => setWizardStep(3)} next={startOver} nextLabel="Tạo thiết kế khác" disabled={busy} />
      <div className="work-assignment-link"><button type="button" className="primary-button" disabled={busy} onClick={() => onAssign(proposal.id)}>Giao việc cho đội này →</button></div>
    </section>}
  </div>;
}

function sendJson(path: string, method: 'POST' | 'PUT', body: object) {
  return fetch(path, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
}

function StageHeader({ step, title, description }: { step: string; title: string; description: string }) {
  return <header className="stage-header"><span className="tiny-label">{step}</span><h2 tabIndex={-1}>{title}</h2><p>{description}</p></header>;
}

function StageActions({ back, next, nextLabel, disabled }: { back: () => void; next: () => void; nextLabel: string; disabled?: boolean }) {
  return <div className="stage-actions"><button className="text-button" disabled={disabled} onClick={back}>← Quay lại</button><button className="primary-button" disabled={disabled} onClick={next}>{nextLabel}</button></div>;
}
