import type { SkillManifest } from '../../contracts/src/index.js';

const define = (domain: SkillManifest['domain'], stage: SkillManifest['stage'], instruction: string, outputSchema: string, rubric: string[], toolAllowlist: string[] = []): SkillManifest => ({
  id: `${domain}.${stage}`,
  domain,
  stage,
  instruction,
  inputSchema: 'request, priorEvidence, constraints',
  outputSchema,
  rubric,
  toolAllowlist,
  eval: `Check ${rubric.join('; ').toLowerCase()} against fixture evidence`,
  provenance: 'AI Team OS spike; requires domain expert validation before real execution',
});

export const manifests: readonly SkillManifest[] = [
  define('video', 'analyze', 'Identify footage, audience, deliverables, privacy and format constraints.', 'productionBrief', ['Source assets identified', 'Unknowns listed']),
  define('video', 'plan', 'Write storyboard, shot sequence, edit plan and acceptance criteria.', 'storyboardPlan', ['Storyboard reviewable', 'Dependencies explicit']),
  define('video', 'approve', 'Present storyboard or final output to a human with evidence and explicit choice.', 'approvalRecord', ['Approver identified', 'Decision recorded']),
  define('video', 'execute', 'Create a proposed local-only draft operation plan; no real media work in this spike.', 'draftPlan', ['Footage remains local', 'Operations are structured'], ['fixture.simulate']),
  define('video', 'verify', 'Check draft metadata, file presence and stated format criteria.', 'verificationEvidence', ['Checks reproducible', 'Failures visible'], ['fixture.read']),
  define('video', 'review', 'Assess narrative, pacing, accessibility and technical quality from evidence.', 'reviewFindings', ['Rubric applied', 'Uncertain findings flagged']),
  define('code_review', 'analyze', 'Inspect scope, changed files, risk and expected behavior.', 'diffBrief', ['Scope clear', 'Risk listed']),
  define('code_review', 'plan', 'Plan one feature branch, tests, typecheck and review gate.', 'branchPlan', ['Branch scoped', 'Verification defined']),
  define('code_review', 'execute', 'Propose code work on an isolated feature branch only.', 'changePlan', ['No unrelated changes', 'No merge'], ['fixture.simulate']),
  define('code_review', 'verify', 'Collect test, typecheck and build evidence.', 'testEvidence', ['Failures retained', 'Commands reproducible'], ['fixture.read']),
  define('code_review', 'review', 'Review diff for correctness, regressions and security.', 'findings', ['Each finding actionable', 'Evidence cited']),
  define('code_review', 'approve', 'Present merge readiness and evidence for human decision.', 'approvalRecord', ['Checks passed', 'Human gate explicit']),
  define('general', 'analyze', 'Identify industry, users, stakeholders, data and failure impact.', 'domainBrief', ['Unknowns listed', 'Risks identified']),
  define('general', 'plan', 'Draft stage-specific skills, tools, evidence and operating procedure.', 'draftPlaybook', ['Each stage has owner', 'Acceptance criteria defined']),
  define('general', 'approve', 'Require domain expert to validate the draft playbook before execution.', 'approvalRecord', ['Expert named', 'Unvalidated steps blocked']),
  { ...define('general', 'execute', 'Soạn nội dung nội bộ từ brief và kết quả Dev.', 'bản nháp nội dung',
    ['Thông tin sản phẩm có nguồn', 'Nêu rõ đối tượng đọc']), id: 'marketing.draft' },
  { ...define('general', 'verify', 'Đối chiếu các mô tả tính năng với kết quả Dev.', 'ghi chú đối chiếu',
    ['Mô tả khớp kết quả Dev']), id: 'marketing.verify' },
  { ...define('general', 'review', 'Rà soát bản nháp trước khi chuyển người duyệt nội bộ.', 'nhận xét nội dung',
    ['Ghi lại thông tin cần xác thực']), id: 'marketing.review' },
  { ...define('general', 'analyze', 'Tìm hiểu khách hàng mục tiêu, đối thủ và khoảng trống thông điệp.', 'báo cáo nghiên cứu',
    ['Số liệu có nguồn', 'Tách dữ kiện và giả định']), id: 'marketing.research' },
  { ...define('general', 'plan', 'Chốt định vị, thông điệp chính và kế hoạch chiến dịch từ nghiên cứu.', 'kế hoạch định vị',
    ['Thông điệp bám nghiên cứu', 'Mục tiêu đo được']), id: 'marketing.positioning' },
  { ...define('general', 'approve', 'Trình kế hoạch marketing cho người dùng duyệt kèm bằng chứng.', 'quyết định duyệt',
    ['Người duyệt được nêu rõ', 'Quyết định được ghi lại']), id: 'marketing.plan_approval' },
  { ...define('general', 'verify', 'Lên kênh, lịch đăng và ngân sách đề xuất; không tự đăng.', 'lịch kênh',
    ['Không đăng khi chưa có quyền', 'Ngân sách trong giới hạn']), id: 'marketing.channel' },
  { ...define('general', 'approve', 'Trình bộ nội dung cuối cho người dùng duyệt; xuất bản cần quyền riêng.', 'quyết định duyệt',
    ['Người duyệt được nêu rõ', 'Xuất bản vẫn bị khóa']), id: 'marketing.final_approval' },
];

export function getSkillManifest(id: string): SkillManifest | undefined {
  return manifests.find(manifest => manifest.id === id);
}
