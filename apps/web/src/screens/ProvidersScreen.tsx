import { useEffect, useState } from 'react';
import { providerCatalog } from '../mockData.js';
import { PageHeading, PrototypeNotice, StatusPill } from '../components/Ui.js';

export function ProvidersScreen() {
  const [available, setAvailable] = useState<string[] | null>(null);
  const [checking, setChecking] = useState(true);
  const [message, setMessage] = useState('');

  async function refresh() {
    setChecking(true);
    setMessage('');
    try {
      const response = await fetch('/api/health');
      if (!response.ok) throw new Error();
      const health = await response.json();
      if (!Array.isArray(health.availableProviders)) throw new Error();
      setAvailable(health.availableProviders);
      setMessage(`Phát hiện ${health.availableProviders.length} nhà cung cấp trên máy.`);
    } catch {
      setAvailable(null);
      setMessage('Không đọc được trạng thái từ bộ điều phối. Hãy thử lại.');
    } finally {
      setChecking(false);
    }
  }

  useEffect(() => { void refresh(); }, []);

  return <div className="screen providers-screen">
    <PageHeading eyebrow="HẠ TẦNG MÔ HÌNH" title="Nhà cung cấp AI" description="Xem mô hình nào được bộ điều phối phát hiện trên máy và các khả năng của từng nhà cung cấp." action={<button className="secondary-button" disabled={checking} onClick={() => void refresh()}>↻ Làm mới trạng thái</button>} />
    <PrototypeNotice />
    <p className="inline-feedback" role="status">{checking ? 'Đang đọc trạng thái…' : message}</p>
    <section className="provider-grid">{providerCatalog.map(provider => {
      const found = available?.includes(provider.id);
      const label = provider.id === 'openai-compatible' ? 'Chưa hỗ trợ' : !available ? 'Chưa rõ' : found ? 'Đã phát hiện' : 'Chưa phát hiện';
      return <article className="paper-card provider-card" key={provider.id}>
        <header><span className={`provider-logo ${provider.id}`}>{provider.name.slice(0, 1)}</span><div><span className="tiny-label">{provider.location}</span><h2>{provider.name}</h2></div><StatusPill tone={found ? 'green' : 'muted'}>{label}</StatusPill></header>
        <div><span className="tiny-label">KHẢ NĂNG</span><ul>{provider.capabilities.map(capability => <li key={capability}>✓ {capability}</li>)}</ul></div>
        {provider.id === 'openai-compatible' && <footer><button className="text-button" disabled>Thiết lập kết nối · Sắp có</button></footer>}
      </article>;
    })}</section>
    <section className="paper-card provider-policy"><div><span className="tiny-label">NGUYÊN TẮC BẢO MẬT</span><h2>Quyền thực thi thuộc về Local Runner</h2><p>Provider chỉ tạo structured operation. Local Runner kiểm tra chữ ký, workspace, tool, action và ngân sách trước khi cho phép bất kỳ thao tác nào.</p></div><div className="policy-flow"><span>Model</span><i>→</i><span>Structured operation</span><i>→</i><span className="highlight">Local policy</span><i>→</i><span>Workspace</span></div></section>
  </div>;
}
