import { useState } from 'react';
import type { ChatAgent, TeamFormation } from '../../../../packages/contracts/src/index.js';
import { StatusPill } from '../components/Ui.js';
import { AgentFace } from '../components/AgentFace.js';

function agentName(agent: ChatAgent) {
  return [agent.label, agent.teamLabel].filter(Boolean).join(' · ');
}

export function ChatTeamProposal({ formation, agents, busy, onApprove }: {
  formation: TeamFormation; agents: ChatAgent[]; busy: boolean;
  onApprove: (choices: Record<string, string>) => Promise<void>;
}) {
  const [choices, setChoices] = useState<Record<string, string>>(() => Object.fromEntries(
    formation.members.map(member => [member.key, member.agentId ?? 'new'])));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const stageLabel = (id: string) => formation.stages.find(stage => stage.id === id)?.label ?? id;
  const newCount = formation.members.filter(member => choices[member.key] === 'new').length;

  async function approve() {
    if (saving || busy) return;
    setSaving(true);
    setError('');
    try {
      await onApprove(choices);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không thể lập nhóm.');
    } finally {
      setSaving(false);
    }
  }

  return <section className="chat-proposal" aria-label={`Đề xuất ${formation.title}`}>
    <h3>Đề xuất {formation.title}</h3>
    <p className="chat-proposal-goal"><strong>Mục tiêu</strong> · {formation.goal}</p>
    <details>
      <summary>Giả định của điều phối viên</summary>
      <ul>{formation.assumptions.map(item => <li key={item}>{item}</li>)}</ul>
    </details>
    <h4>Quy trình chuyển việc</h4>
    <ol className="chat-proposal-flow">{formation.stages.map(stage => <li key={stage.id}>
      <span>{stage.label}</span>
      {stage.gate && <StatusPill tone="coral">Bạn duyệt</StatusPill>}
      {stage.needs?.length ? <StatusPill tone="amber">Cần bạn cung cấp</StatusPill> : null}
    </li>)}</ol>
    <h4>Thành viên</h4>
    <ul className="chat-proposal-members">{formation.members.map(member => {
      const choice = choices[member.key];
      const role = member.newRole;
      return <li key={member.key}>
        <div className="chat-proposal-member-top">
          <AgentFace agent={choice === 'new' || !agents.some(agent => agent.id === choice)
            ? { id: member.newAgentId ?? member.key, skills: (role?.skillIds ?? []).map(id => ({ id })) }
            : agents.find(agent => agent.id === choice)} size="medium" />
          <strong>{role?.label ?? member.key}</strong>
          {choice === 'new' ? <StatusPill tone="blue">Agent mới</StatusPill> : <StatusPill tone="green">Agent có sẵn</StatusPill>}
        </div>
        <p>Phụ trách: {member.stageIds.map(stageLabel).join(' → ')}</p>
        <label className="wizard-custom-field">Người nhận
          <select value={choice} disabled={saving || busy} onChange={event => setChoices(current => ({ ...current, [member.key]: event.target.value }))}>
            {member.candidates.map(id => {
              const agent = agents.find(item => item.id === id);
              return agent && <option key={id} value={id}>{agentName(agent)}</option>;
            })}
            {role && <option value="new">Tạo agent mới · {role.label}</option>}
          </select>
        </label>
        <p className="chat-proposal-reason">{member.reason}</p>
        {choice === 'new' && role && <p className="chat-proposal-role">
          Skill: <code>{role.skillIds.join(', ')}</code><br />Quy tắc: {role.rules.join('; ')}
        </p>}
      </li>;
    })}</ul>
    {error && <p className="inline-error" role="alert">{error}</p>}
    <p className="chat-proposal-note">{newCount
      ? `Khi duyệt, ${newCount} agent mới và skill của họ sẽ được lưu, rồi nhóm tự chạy lượt đầu theo mục tiêu.`
      : 'Khi duyệt, nhóm dùng các agent có sẵn và tự chạy lượt đầu theo mục tiêu.'}</p>
    <button type="button" className="primary-button" disabled={saving || busy} onClick={() => void approve()}>
      {saving ? 'Đang lập nhóm…' : 'Duyệt và lập nhóm'}
    </button>
  </section>;
}
