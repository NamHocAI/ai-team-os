import type { DemoAgent, DemoApproval, DemoSystem, PipelineNode } from './types.js';

export const demoSystems: DemoSystem[] = [
  { id: 'video-studio', name: 'Video Studio', description: 'Từ footage thô đến bản dựng đã kiểm định', status: 'active', domain: 'Video production', agents: 4, runs: 12, lastActivity: '2 phút trước' },
  { id: 'code-review', name: 'Code Review Team', description: 'Review diff, test và kiểm tra trước khi merge', status: 'draft', domain: 'Software quality', agents: 2, runs: 4, lastActivity: 'Hôm qua' },
  { id: 'marketing', name: 'Marketing Team', description: 'Nghiên cứu, lên kế hoạch và duyệt nội dung', status: 'setup', domain: 'Marketing', agents: 0, runs: 0, lastActivity: 'Chưa thiết lập' },
];

export const demoAgents: DemoAgent[] = [
  { id: 'coordinator', systemId: 'video-studio', name: 'Mia', initials: 'MI', kind: 'coordinator', role: 'Điều phối viên', provider: 'Codex CLI', model: 'GPT-5', status: 'working', currentTask: 'Điều phối vòng review storyboard', skills: ['workflow.coordination', 'approval.routing'], permissions: ['Đọc brief', 'Tạo task', 'Yêu cầu phê duyệt'], recentWork: ['Tạo kế hoạch sản xuất', 'Phân công Media Analyst', 'Mở cổng duyệt storyboard'], accent: '#f39a78' },
  { id: 'media-analyst', systemId: 'video-studio', name: 'Noah', initials: 'NO', kind: 'researcher', role: 'Media Analyst', provider: 'Claude CLI', model: 'Sonnet', status: 'ready', currentTask: 'Đã hoàn tất phân tích source', skills: ['video.source-analysis', 'asset.inventory'], permissions: ['Đọc footage local', 'Ghi metadata', 'Không xuất file'], recentWork: ['Quét 28 clip', 'Đánh dấu 6 đoạn nổi bật', 'Tạo inventory.json'], accent: '#75c7b5' },
  { id: 'video-editor', systemId: 'video-studio', name: 'Kai', initials: 'KA', kind: 'editor', role: 'Video Editor', provider: 'Codex CLI', model: 'GPT-5', status: 'paused', currentTask: 'Chờ storyboard được duyệt', skills: ['video.edit-plan', 'video.draft'], permissions: ['Đọc footage local', 'Tạo draft trong workspace', 'Không publish'], recentWork: ['Tạo edit decision list', 'Ước tính 32 phút render'], accent: '#e7c66d' },
  { id: 'reviewer', systemId: 'video-studio', name: 'Lina', initials: 'LI', kind: 'reviewer', role: 'Reviewer', provider: 'Claude CLI', model: 'Sonnet', status: 'reviewing', currentTask: 'Review pacing và technical checklist', skills: ['video.qa-review', 'evidence.check'], permissions: ['Đọc artifact', 'Tạo finding', 'Không chỉnh source'], recentWork: ['Review storyboard v2', 'Ghi 3 finding', 'Đạt 8/10 tiêu chí'], accent: '#b49ce7' },
  { id: 'code-builder', systemId: 'code-review', name: 'Dev', initials: 'DE', kind: 'builder', role: 'Code Builder', provider: 'Codex CLI', model: 'GPT-5', status: 'ready', currentTask: 'Chờ repository được chọn', skills: ['code.feature-branch', 'test.execution'], permissions: ['Đọc repo', 'Sửa nhánh tính năng', 'Không merge'], recentWork: ['Tạo branch plan', 'Đề xuất test matrix'], accent: '#67a8e5' },
  { id: 'code-reviewer', systemId: 'code-review', name: 'Iris', initials: 'IR', kind: 'reviewer', role: 'Independent Reviewer', provider: 'Claude CLI', model: 'Sonnet', status: 'ready', currentTask: 'Chờ diff mới', skills: ['code.review', 'security.review'], permissions: ['Đọc diff', 'Đọc test result', 'Tạo finding'], recentWork: ['Review 14 tệp', 'Phát hiện 1 regression risk'], accent: '#ed91b0' },
];

export const pipeline: PipelineNode[] = [
  { id: 'source', label: 'Nhận source', owner: 'Mia', location: 'local', duration: '1 phút', status: 'done' },
  { id: 'analyze', label: 'Phân tích', owner: 'Noah', location: 'local', duration: '6 phút', status: 'done' },
  { id: 'storyboard', label: 'Storyboard', owner: 'Mia', location: 'either', duration: '4 phút', status: 'done' },
  { id: 'gate-1', label: 'Cổng duyệt 1', owner: 'Bạn', location: 'either', duration: 'Đang chờ', status: 'current', approval: true },
  { id: 'draft', label: 'Dựng nháp', owner: 'Kai', location: 'local', duration: '~32 phút', status: 'locked' },
  { id: 'qa', label: 'QA', owner: 'Lina', location: 'local', duration: '~8 phút', status: 'locked' },
  { id: 'gate-2', label: 'Cổng duyệt 2', owner: 'Bạn', location: 'either', duration: 'Chưa mở', status: 'locked', approval: true },
  { id: 'final', label: 'Bản cuối', owner: 'Kai', location: 'local', duration: '~12 phút', status: 'locked' },
];

export const runningTasks = [
  { id: 'TASK-014', task: 'Duyệt storyboard phiên bản 2', owner: 'Bạn', status: 'Chờ duyệt', elapsed: '12 phút', evidence: 'storyboard-v2.md' },
  { id: 'TASK-013', task: 'Kiểm tra nhịp dựng và hook', owner: 'Lina', status: 'Đã xong', elapsed: '4 phút', evidence: 'review-findings.json' },
  { id: 'TASK-012', task: 'Tạo storyboard từ source inventory', owner: 'Mia', status: 'Đã xong', elapsed: '6 phút', evidence: 'storyboard-v2.md' },
  { id: 'TASK-011', task: 'Phân tích 28 clip footage', owner: 'Noah', status: 'Đã xong', elapsed: '5 phút', evidence: 'inventory.json' },
];

export const activityFeed = [
  { actor: 'Mia', action: 'đã gửi storyboard v2 để phê duyệt', time: '2 phút trước', tone: 'coral' },
  { actor: 'Lina', action: 'đã hoàn tất review với 3 finding', time: '8 phút trước', tone: 'purple' },
  { actor: 'Noah', action: 'đã phân tích 28 clip trong workspace', time: '14 phút trước', tone: 'green' },
  { actor: 'Hệ thống', action: 'đã khóa bước dựng nháp cho đến khi được duyệt', time: '15 phút trước', tone: 'blue' },
];

export const demoApprovals: DemoApproval[] = [
  { id: 'storyboard', title: 'Storyboard đang chờ duyệt', summary: 'Kịch bản 8 cảnh cho video giới thiệu sản phẩm dài 45 giây.', createdBy: 'Mia · Điều phối viên', artifact: 'storyboard-v2.md', changes: ['Rút hook mở đầu còn 3 giây', 'Đổi CTA sang cảnh cuối', 'Thêm cảnh minh họa trước/sau'], estimate: '3 phút xem · 0 lượt model', createdAt: '2 phút trước', type: 'Cổng duyệt 1' },
  { id: 'draft-review', title: 'Bản dựng nháp chờ review', summary: 'Bản mô phỏng draft 01 với phụ đề và nhịp cắt theo storyboard.', createdBy: 'Kai · Video Editor', artifact: 'draft-01-preview.mp4', changes: ['18 nhịp cắt', 'Phụ đề tự động đã soát', 'Nhạc nền ở -18 LUFS'], estimate: '8 phút review · ~2 lượt model', createdAt: '18 phút trước', type: 'Cổng duyệt 2' },
];

export const skillCatalog = [
  { id: 'video.storyboard', name: 'Video Storyboard', source: 'AI Team OS / built-in', version: '0.1.0', kind: 'Declarative', permissions: ['Đọc brief', 'Đọc inventory'], eval: '8/8 fixtures đạt', status: 'Đã kiểm chứng' },
  { id: 'video.edit-plan', name: 'Video Edit Plan', source: 'AI Team OS / built-in', version: '0.1.0', kind: 'Declarative', permissions: ['Đọc footage metadata', 'Tạo EDL'], eval: '6/6 fixtures đạt', status: 'Đã kiểm chứng' },
  { id: 'video.qa-review', name: 'QA Review', source: 'AI Team OS / built-in', version: '0.1.0', kind: 'Declarative', permissions: ['Đọc artifact', 'Tạo finding'], eval: '7/8 fixtures đạt', status: 'Cần review' },
  { id: 'code.review', name: 'Code Review', source: 'AI Team OS / built-in', version: '0.1.0', kind: 'Declarative', permissions: ['Đọc diff', 'Đọc test log'], eval: '10/10 fixtures đạt', status: 'Đã kiểm chứng' },
];

export const providerCatalog = [
  { id: 'codex', name: 'Codex CLI', status: 'connected', version: 'Đã phát hiện trên máy', capabilities: ['Code', 'Shell có kiểm soát', 'Review', 'Structured output'], location: 'Local runner' },
  { id: 'claude', name: 'Claude CLI', status: 'connected', version: 'Đã phát hiện trên máy', capabilities: ['Phân tích', 'Viết nội dung', 'Review', 'Structured output'], location: 'Local runner' },
  { id: 'openai-compatible', name: 'OpenAI-compatible API', status: 'disconnected', version: 'Chưa kết nối', capabilities: ['Chat completion', 'Tool calling', 'Custom model'], location: 'Cloud / self-hosted' },
];
