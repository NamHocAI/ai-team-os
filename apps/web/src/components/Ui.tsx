import type { ReactNode } from 'react';

export function PageHeading({ eyebrow, title, description, action }: { eyebrow: string; title: string; description: string; action?: ReactNode }) {
  return <header className="page-heading">
    <div><span className="page-eyebrow">{eyebrow}</span><h1>{title}</h1><p>{description}</p></div>
    {action && <div className="page-action">{action}</div>}
  </header>;
}

export function PrototypeNotice({ description = 'Mọi dữ liệu và thao tác đều là demo. Không có agent thật hoặc dịch vụ bên ngoài nào được gọi.' }: { description?: string }) {
  return <div className="prototype-notice" role="note"><span aria-hidden="true">✦</span><strong>Prototype mô phỏng</strong><p>{description}</p></div>;
}

export function StatusPill({ tone, children }: { tone: 'green' | 'coral' | 'amber' | 'blue' | 'muted'; children: ReactNode }) {
  return <span className={`status-pill ${tone}`}>{children}</span>;
}
