import { useEffect, useRef, useState, type ReactNode } from 'react';
import { appCopy } from '../uiCopy.js';
import type { AppView } from '../types.js';

const navigation: { id: AppView; icon: string; label: string; section?: boolean }[] = [
  { id: 'overview', icon: '⌂', label: appCopy.nav.overview },
  { id: 'office', icon: '▦', label: appCopy.nav.office },
  { id: 'create', icon: '✦', label: appCopy.nav.create },
  { id: 'teams', icon: '♙', label: appCopy.nav.teams, section: true },
  { id: 'chat', icon: '◫', label: appCopy.nav.chat },
  { id: 'work', icon: '↝', label: appCopy.nav.work },
  { id: 'approvals', icon: '✓', label: appCopy.nav.approvals },
  { id: 'skills', icon: '◇', label: appCopy.nav.skills, section: true },
  { id: 'providers', icon: '⌘', label: appCopy.nav.providers },
  { id: 'settings', icon: '⚙', label: appCopy.nav.settings },
];

const collapseKey = 'ai-team-os.sidebar.collapsed';

interface AppShellProps {
  activeView: AppView;
  approvalCount: number;
  workspace: string;
  showApprovalBadge: boolean;
  children: ReactNode;
  mobileOpen: boolean;
  onNavigate: (view: AppView) => void;
  onToggleMobile: () => void;
}

export function AppShell({ activeView, approvalCount, workspace, showApprovalBadge, children, mobileOpen, onNavigate, onToggleMobile }: AppShellProps) {
  const [providerCount, setProviderCount] = useState<number | null>(null);
  const [collapsed, setCollapsed] = useState(() => {
    try { return window.localStorage.getItem(collapseKey) === '1'; } catch { return false; }
  });

  function toggleCollapsed() {
    setCollapsed(current => {
      try { window.localStorage.setItem(collapseKey, current ? '0' : '1'); } catch { /* Storage may be blocked; the toggle still works. */ }
      return !current;
    });
  }
  const menuButton = useRef<HTMLButtonElement>(null);
  const sidebar = useRef<HTMLElement>(null);
  const main = useRef<HTMLElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/health', { signal: controller.signal })
      .then(response => response.ok ? response.json() : null)
      .then(health => {
        if (Array.isArray(health?.availableProviders)) setProviderCount(health.availableProviders.length);
      })
      .catch(() => {});
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (mobileOpen) sidebar.current?.querySelector<HTMLButtonElement>('[aria-current="page"]')?.focus();
  }, [mobileOpen]);

  const navigate = (view: AppView) => {
    onNavigate(view);
    if (mobileOpen) onToggleMobile();
    main.current?.focus();
  };

  function closeMenu() {
    onToggleMobile();
    menuButton.current?.focus();
  }

  return <div className={`app-shell${collapsed ? ' sidebar-collapsed' : ''}`} onKeyDown={event => {
    if (mobileOpen && event.key === 'Escape') closeMenu();
  }}>
    <a className="skip-link" href="#main-content">Bỏ qua điều hướng</a>
    {mobileOpen && <button className="sidebar-scrim" aria-label="Đóng menu" onClick={closeMenu} />}
    <aside id="sidebar" ref={sidebar} className={`sidebar ${mobileOpen ? 'is-open' : ''}`} aria-label="Điều hướng chính">
      <div className="sidebar-brand">
        <span className="brand-emblem" aria-hidden="true">A</span>
        <div><strong>{appCopy.product}</strong><small>AI company builder</small></div>
        <button type="button" className="sidebar-collapse" onClick={toggleCollapsed} aria-expanded={!collapsed} aria-controls="sidebar"
          aria-label={collapsed ? 'Mở rộng thanh bên' : 'Thu gọn thanh bên'} title={collapsed ? 'Mở rộng thanh bên' : 'Thu gọn thanh bên'}>
          {collapsed ? '»' : '«'}
        </button>
      </div>
      <nav className="sidebar-nav">
        {navigation.map(item => <div className={item.section ? 'nav-section' : ''} key={item.id}>
          {item.section && <span className="nav-divider" />}
          <button className={activeView === item.id ? 'active' : ''} onClick={() => navigate(item.id)} aria-current={activeView === item.id ? 'page' : undefined}
            title={collapsed ? item.label : undefined}>
            <span className="nav-icon" aria-hidden="true">{item.icon}</span>
            <span className="nav-label">{item.label}</span>
            {item.id === 'approvals' && approvalCount > 0 && <span className="nav-count">{approvalCount}</span>}
          </button>
        </div>)}
      </nav>
      <div className="sidebar-card">
        <span className="tiny-label">CHẾ ĐỘ HIỆN TẠI</span>
        <strong>Prototype mô phỏng</strong>
        <p>Không agent hoặc dịch vụ trả phí nào được gọi.</p>
      </div>
      <div className="sidebar-profile">
        <span className="avatar avatar-user">NA</span>
        <div><strong>Nam</strong><small>Chủ không gian làm việc</small></div>
        <span aria-hidden="true">•••</span>
      </div>
    </aside>

    <div className="app-frame">
      <header className="app-topbar">
        <button className="mobile-menu" ref={menuButton} onClick={onToggleMobile} aria-controls="sidebar" aria-expanded={mobileOpen} aria-label={mobileOpen ? 'Thu menu' : 'Mở menu'}>☰</button>
        <div className="workspace-name"><span className="workspace-mark">✦</span><div><small>WORKSPACE</small><strong>{workspace}</strong></div></div>
        <div className="topbar-actions">
          <span className="runner-status"><i /> Local Runner</span>
          <span className="provider-status" title="Nhà cung cấp được phát hiện trên máy"><b>{providerCount ?? '–'}</b> Nhà cung cấp</span>
          <button className="notification-button" onClick={() => navigate('approvals')} aria-label={`${approvalCount} việc chờ phê duyệt`}>♢{showApprovalBadge && approvalCount > 0 && <b>{approvalCount}</b>}</button>
          <span className="avatar avatar-user">NA</span>
        </div>
      </header>
      <main id="main-content" ref={main} className="app-main" tabIndex={-1}>{children}</main>
    </div>
  </div>;
}
