import { useEffect, useState } from 'react';
import type { AgentMemory, AgentMemoryEntry, ChatAgent, ChatThread } from '../../../../packages/contracts/src/index.js';
import { translate } from '../uiCopy.js';
import { chatRequest } from './chatApi.js';

const kindLabels: Record<AgentMemoryEntry['kind'], string> = {
  assigned: 'Nhận việc', completed: 'Đã xong', handoff_received: 'Nhận bàn giao', handoff_sent: 'Đã bàn giao',
  waiting: 'Đang chờ', feedback: 'Góp ý skill', membership: 'Nhóm', teammate: 'Đồng đội',
};

export function ChatMemory({ agent, version }: { agent: ChatAgent; version: string }) {
  const [memory, setMemory] = useState<AgentMemory | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    setError('');
    chatRequest<AgentMemory>(`/agents/${encodeURIComponent(agent.id)}/memory`, undefined, controller.signal)
      .then(data => { if (!controller.signal.aborted) setMemory(data); })
      .catch(cause => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Không tải được bộ nhớ.'); });
    return () => controller.abort();
  }, [agent.id, version]);

  if (error) return <p className="inline-error" role="alert">{error}</p>;
  if (!memory) return <p role="status" className="chat-panel-empty">Đang tải bộ nhớ…</p>;
  return <div className="chat-memory">
    <p className="chat-memory-summary"><strong>{translate(agent.label)}</strong> · {memory.open.length
      ? `${memory.open.length} việc đang dở` : 'không có việc đang dở'}</p>
    {memory.entries.length ? <ol>{memory.entries.map((entry, index) => <li key={index} className={`chat-memory-${entry.kind}`}>
      <span>{kindLabels[entry.kind]} · <time dateTime={entry.at}>{new Date(entry.at).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</time></span>
      <p>{entry.text}</p>
    </li>)}</ol> : <p className="chat-panel-empty">Agent chưa có gì để nhớ. Giao việc hoặc thêm vào nhóm để bắt đầu.</p>}
  </div>;
}

export function ChatMemberProfile({ thread, agent, agents, onSave }: {
  thread: ChatThread; agent: ChatAgent; agents: ChatAgent[];
  onSave: (memberId: string, profile: { rules: string[]; skillIds: string[] }) => Promise<void>;
}) {
  const saved = thread.profiles?.[agent.id];
  const [rules, setRules] = useState((saved?.rules ?? agent.rules ?? []).join('\n'));
  const [skills, setSkills] = useState<string[]>(saved?.skillIds ?? agent.skills.map(skill => skill.id));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const stages = thread.playbook?.stages ?? [];
  const mine = stages.filter(stage => stage.ownerId === agent.id);
  const lastIndex = stages.map(stage => stage.ownerId).lastIndexOf(agent.id);
  const nextOwner = lastIndex >= 0 ? stages.slice(lastIndex + 1).find(stage => stage.ownerId !== agent.id)?.ownerId : undefined;
  const nextLabel = nextOwner ? translate(agents.find(item => item.id === nextOwner)?.label ?? 'đồng đội') : 'bạn để duyệt';
  const uniqueSkills = [...new Map(agent.skills.map(skill => [skill.id, skill])).values()];

  async function save() {
    setSaving(true);
    setError('');
    setNotice('');
    try {
      await onSave(agent.id, { rules: rules.split(/\r?\n/).map(line => line.trim()).filter(Boolean), skillIds: skills });
      setNotice('Đã lưu hồ sơ trong nhóm.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không lưu được hồ sơ.');
    } finally {
      setSaving(false);
    }
  }

  return <div className="chat-member-profile">
    {agent.responsibility && <p>{translate(agent.responsibility)}</p>}
    {mine.length > 0 && <p><strong>Phụ trách</strong> · {mine.map(stage => stage.label).join(', ')}<br />
      <strong>Xong thì chuyển cho</strong> · {nextLabel}, kèm brief, tham chiếu và kết quả</p>}
    <div className="wizard-custom-field">
      <label htmlFor={`rules-${agent.id}`}>Quy tắc riêng trong nhóm · mỗi dòng một quy tắc</label>
      <textarea id={`rules-${agent.id}`} rows={3} value={rules} disabled={saving} onChange={event => setRules(event.target.value)} />
    </div>
    {uniqueSkills.length > 0 && <fieldset className="chat-profile-skills">
      <legend>Skill bật trong nhóm</legend>
      {uniqueSkills.map(skill => <label key={skill.id}>
        <input type="checkbox" checked={skills.includes(skill.id)} disabled={saving}
          onChange={event => setSkills(current => event.target.checked ? [...current, skill.id] : current.filter(id => id !== skill.id))} />
        <span>{translate(skill.label)} <code>{skill.id}</code></span>
      </label>)}
    </fieldset>}
    {error && <p className="inline-error" role="alert">{error}</p>}
    {notice && <p className="inline-feedback" role="status">{notice}</p>}
    <button type="button" className="secondary-button" disabled={saving} onClick={() => void save()}>{saving ? 'Đang lưu…' : 'Lưu hồ sơ'}</button>
  </div>;
}
