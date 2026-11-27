import type { WorkBoard, WorkOrder, WorkStatus } from '../../../../packages/contracts/src/index.js';

export const workStatusLabels: Record<WorkStatus, string> = {
  waiting_dependency: 'Chờ bàn giao',
  waiting_input: 'Cần bạn cung cấp',
  awaiting_approval: 'Chờ duyệt',
  changes_requested: 'Cần sửa',
  completed: 'Mô phỏng hoàn tất',
};

export const workStatusTones = { waiting_dependency: 'blue', waiting_input: 'amber', awaiting_approval: 'coral', changes_requested: 'amber', completed: 'green' } as const;

export async function loadWorkBoard(signal?: AbortSignal): Promise<WorkBoard> {
  const response = await fetch('/api/work-orders', { cache: 'no-store', signal });
  if (!response.ok) throw new Error('Không thể tải công việc.');
  return await response.json() as WorkBoard;
}

const workErrors: Record<string, string> = {
  INVALID_WORK_REQUEST: 'Nhập yêu cầu và tối đa 8 dòng đầu vào, mỗi dòng tối đa 1.000 ký tự.',
  WORK_TEAM_NOT_FOUND: 'Không tìm thấy đội đã chọn. Vui lòng chọn lại.',
  WORK_GATE_CHANGED: 'Trạng thái việc vừa thay đổi. Hãy xem lại trước khi quyết định.',
  INVALID_WORK_DECISION: 'Ghi nội dung cần sửa, tối đa 1.500 ký tự.',
  WORK_RESULT_REQUIRED: 'Nhập kết quả bàn giao, tối đa 6.000 ký tự.',
  INVALID_WORK_INPUT: 'Nhập thông tin được yêu cầu, mỗi mục tối đa 1.000 ký tự.',
  LOCAL_STATE_UNAVAILABLE: 'Không thể lưu công việc vào bộ nhớ cục bộ.',
};

export class WorkRequestError extends Error {
  constructor(public readonly code: string) {
    super(Object.hasOwn(workErrors, code) ? workErrors[code] : 'Không thể cập nhật công việc. Vui lòng thử lại.');
  }
}

export async function saveWorkOrder(path: string, body: object): Promise<WorkOrder> {
  const response = await fetch(`/api/work-orders${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    const data = await response.json().catch(() => null) as { error?: string } | null;
    throw new WorkRequestError(data?.error ?? '');
  }
  return await response.json() as WorkOrder;
}

export function parseWorkInputs(value: string): string[] {
  return value.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
}
