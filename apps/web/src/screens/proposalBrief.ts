import type { ProposalBrief } from '../../../../packages/contracts/src/index.js';

export const briefFields = ['input', 'output', 'approval'] as const satisfies readonly (keyof ProposalBrief)[];
export type BriefField = typeof briefFields[number];
export type AnswerDraft = { option: string; custom: string };

export function inferProposalBrief(request: string): Partial<ProposalBrief> {
  const clauses = request.split(/\r?\n|[.!?](?=\s|$)|;/).map(clause => clause.trim());
  const brief: Partial<ProposalBrief> = {};
  for (const clause of clauses) {
    const input = clause.match(/^(?:đầu vào|dữ liệu đầu vào|nguồn dữ liệu)\s*:\s*(.+)$/i);
    const output = clause.match(/^(?:đầu ra|kết quả bàn giao|sản phẩm bàn giao)\s*:\s*(.+)$/i);
    const approval = clause.match(/^(?:bước cần duyệt|bước cần người duyệt|cần duyệt|điểm phê duyệt)\s*:\s*(.+)$/i);
    if (input) brief.input = input[1];
    if (output) brief.output = output[1];
    if (approval) brief.approval = approval[1];
    if (input || output || approval) continue;

    const conversion = clause.match(/(?:^|\s)từ\s+([^,]+?)\s+(?:thành|sang)\s+([^,]+)/i);
    const source = clause.match(/(?:^|\s)(?:đọc|nhận|dựa trên|sử dụng|từ)\s+((?:tệp|file|bảng|tài liệu|dữ liệu|footage|clip|ảnh|email)(?=\s|,|$)[^,]*?)(?=\s+(?:và|để)\s|,|$)/i);
    const deliverable = clause.match(/(?:^|\s)(?:xuất|tạo|bàn giao|trả về)\s+((?:tệp|file|báo cáo|bảng|video|bản nháp|danh sách|tài liệu)(?=\s|,|$)[^,]*?)(?=\s+(?:từ|dựa trên|để)\s|,|$)/i);
    const review = clause.match(/(?:^|[,\s])(?:(?:cần\s+)?(?:tôi|người dùng|người quản lý)\s+duyệt|cần\s+(?:(?:người|được)\s+)?(?:phê\s+)?duyệt)\s+([^,]+)/i);
    brief.input ??= conversion?.[1] ?? source?.[1];
    brief.output ??= conversion?.[2] ?? deliverable?.[1];
    brief.approval ??= review?.[1];
  }

  for (const field of briefFields) {
    const answer = brief[field]?.trim();
    if (answer && answer.length <= 1000 && !/^(?:chưa rõ|chưa xác định|chưa biết|tbd)$/i.test(answer)) brief[field] = answer;
    else delete brief[field];
  }
  return brief;
}
