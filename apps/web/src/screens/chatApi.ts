import type { ChatAttachment } from '../../../../packages/contracts/src/index.js';

const chatErrors: Record<string, string> = {
  INVALID_CHAT_MEMBERS: 'Kiểm tra tên nhóm và chọn tối đa 12 thành viên.',
  INVALID_CHAT_MESSAGE: 'Nhập tin nhắn và tối đa 8 dòng tham chiếu, mỗi dòng tối đa 1.000 ký tự.',
  CHAT_MESSAGE_CONFLICT: 'Tin nhắn đã được lưu với nội dung khác. Hãy tải lại hội thoại.',
  CHAT_ACTION_CONFLICT: 'Tin nhắn đã có thao tác khác. Chat đã yêu cầu cập nhật hội thoại để bạn kiểm tra.',
  CHAT_THREAD_NOT_FOUND: 'Không tìm thấy hội thoại.',
  CHAT_WORK_CLOSED: 'Công việc đã kết thúc hoặc không còn trong hội thoại.',
  CHAT_SKILL_NOT_FOUND: 'Hãy chọn một skill của thành viên trong hội thoại.',
  CHAT_COORDINATOR_REQUIRED: 'Chọn hội thoại có điều phối viên để điều phối liên đội.',
  INVALID_SKILL_FEEDBACK: 'Góp ý skill cần có nội dung và dài tối đa 1.500 ký tự.',
  INVALID_TEAM_CHOICE: 'Lựa chọn thành viên không còn hợp lệ. Hãy tải lại và chọn lại.',
  CHAT_TEAM_CHOICE_CONFLICT: 'Nhóm đã được lập với lựa chọn khác. Hãy tải lại để xem nhóm hiện có.',
  CHAT_TEAM_PROPOSAL_REQUIRED: 'Tin nhắn này không còn bản đề xuất nhóm để duyệt.',
  CHAT_PLAYBOOK_REQUIRED: 'Nhóm này chưa có quy trình. Hãy nhờ điều phối viên lập nhóm trước.',
  CHAT_PLAYBOOK_CHANGED: 'Một thành viên hoặc đội trong quy trình đã thay đổi. Hãy lập lại nhóm.',
  INVALID_MEMBER_PROFILE: 'Mỗi quy tắc tối đa 200 ký tự, tối đa 10 quy tắc, và chỉ chọn skill agent đang có.',
  CHAT_MEMBER_NOT_FOUND: 'Agent này không còn trong nhóm.',
  CHAT_AGENT_NOT_FOUND: 'Không tìm thấy agent.',
  CHAT_ATTACHMENT_TOO_LARGE: 'Mỗi tệp tối đa 50 MB.',
  CHAT_ATTACHMENT_EMPTY: 'Tệp trống. Hãy chọn tệp khác.',
  CHAT_ATTACHMENTS_UNAVAILABLE: 'Bộ điều phối chưa bật lưu tệp trên máy.',
  INVALID_CHAT_ATTACHMENTS: 'Tệp đính kèm không còn hợp lệ. Hãy chọn lại, tối đa 10 tệp mỗi tin.',
  CHAT_TEXT_REQUIRED: 'Thêm vài chữ mô tả để giao việc kèm tệp.',
  LOCAL_STATE_UNAVAILABLE: 'Chưa xác nhận được thao tác. Hãy bấm Cập nhật để xem tin nhắn hoặc thử gửi lại từ bản nháp này.',
};

export class ChatRequestError extends Error {
  constructor(readonly status: number, code?: string) {
    super(code && Object.hasOwn(chatErrors, code) ? chatErrors[code] : 'Không thể cập nhật Chat. Hãy thử lại.');
  }
}

export async function chatRequest<T>(path = '', body?: object, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`/api/chat${path}`, body === undefined ? { cache: 'no-store', signal } : {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal,
  });
  if (!response.ok) {
    const data = await response.json().catch(() => null) as { error?: string } | null;
    throw new ChatRequestError(response.status, data?.error);
  }
  return await response.json() as T;
}

export async function uploadAttachment(file: File): Promise<ChatAttachment> {
  const response = await fetch('/api/chat/attachments', {
    method: 'POST', headers: { 'content-type': file.type || 'application/octet-stream' }, body: file,
  });
  if (!response.ok) {
    const data = await response.json().catch(() => null) as { error?: string } | null;
    throw new ChatRequestError(response.status, data?.error);
  }
  return await response.json() as ChatAttachment;
}
