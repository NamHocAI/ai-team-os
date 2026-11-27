export type SkillLearningAction = 'feedback' | 'settings' | 'apply' | 'restore';

const errors: Record<string, string> = {
  INVALID_SKILL_FEEDBACK: 'Nhập góp ý hợp lệ, tối đa 1.500 ký tự.',
  SKILL_VERSION_CHANGED: 'Bản đang dùng đã thay đổi. Hệ thống đã tải lại lịch sử để bạn xem trước khi thử lại.',
  SKILL_EVALUATION_FAILED: 'Bản này còn ca mẫu chưa đạt.',
  SKILL_VERIFICATION_REQUIRED: 'Ghi rõ bạn đã thử gì và kết quả trước khi áp dụng.',
  LOCAL_STATE_UNAVAILABLE: 'Không thể ghi lịch sử vào bộ nhớ cục bộ.',
};

export class SkillLearningRequestError extends Error {
  constructor(public readonly code: string) {
    super(Object.hasOwn(errors, code) ? errors[code] : 'Không thể cập nhật skill. Vui lòng thử lại.');
  }
}
