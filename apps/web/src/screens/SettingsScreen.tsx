import { useState } from 'react';
import { PageHeading, PrototypeNotice } from '../components/Ui.js';

interface SettingsScreenProps {
  workspace: string;
  showApprovalBadge: boolean;
  onSaveWorkspace: (name: string) => void;
  onToggleApprovalBadge: (visible: boolean) => void;
}

export function SettingsScreen({ workspace, showApprovalBadge, onSaveWorkspace, onToggleApprovalBadge }: SettingsScreenProps) {
  const [name, setName] = useState(workspace);
  const [feedback, setFeedback] = useState('');
  return <div className="screen settings-screen">
    <PageHeading eyebrow="KHÔNG GIAN LÀM VIỆC" title="Cài đặt" description="Thay đổi áp dụng trong phiên demo hiện tại." />
    <PrototypeNotice />
    <div className="settings-grid">
      <form className="paper-card settings-section" onSubmit={event => {
        event.preventDefault();
        if (!name.trim()) return;
        onSaveWorkspace(name.trim());
        setFeedback('Đã lưu tên trong phiên demo.');
      }}>
        <h2>Thông tin chung</h2>
        <label>Tên không gian làm việc<input value={name} required maxLength={48} onChange={event => { setName(event.target.value); setFeedback(''); }} /></label>
        <p>Ngôn ngữ giao diện · Tiếng Việt</p>
        <button className="primary-button" disabled={!name.trim() || name.trim() === workspace}>Lưu tên</button>
        <p className="inline-feedback" role="status">{feedback}</p>
      </form>
      <section className="paper-card settings-section">
        <h2>Hiển thị và thông báo</h2>
        <label className="toggle-row">
          <span><b>Hiện số việc chờ phê duyệt</b><small>Hiện số lượng cạnh biểu tượng trên thanh trên cùng.</small></span>
          <input type="checkbox" role="switch" aria-label="Hiện số việc chờ phê duyệt" checked={showApprovalBadge} onChange={event => onToggleApprovalBadge(event.target.checked)} />
          <i aria-hidden="true" />
        </label>
        <p className="inline-feedback">Chế độ hiển thị gọn · Sắp có</p>
      </section>
      <section className="paper-card settings-section danger-free"><span className="tiny-label">GIỚI HẠN PROTOTYPE</span><h2>Chạy thật đang bị khóa</h2><p>Workspace, credential vault, connector và durable event store chưa được triển khai. Các nút trong prototype không tạo tác động bên ngoài.</p><button className="secondary-button" disabled>Bật real execution</button></section>
    </div>
  </div>;
}
