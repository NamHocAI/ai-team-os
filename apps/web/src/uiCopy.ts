import type { ExecutionStrategy, ProposalBrief, ProposalStep, SkillManifest, SkillSourceKind, WorkflowState } from '../../../packages/contracts/src/index.js';

export const appCopy = {
  product: 'AI Team OS',
  prototype: 'Prototype mô phỏng',
  workspace: 'Workspace của Nam',
  nav: {
    overview: 'Tổng quan', office: 'Văn phòng AI', create: 'Tạo hệ thống', teams: 'Đội ngũ', chat: 'Chat', work: 'Công việc',
    approvals: 'Chờ phê duyệt', skills: 'Kỹ năng', providers: 'Nhà cung cấp', settings: 'Cài đặt',
  },
  overview: {
    eyebrow: 'TRUNG TÂM ĐIỀU HÀNH',
    title: 'Chào buổi sáng, Nam',
    description: 'Theo dõi đội ngũ AI, công việc đang chạy và những quyết định cần bạn phê duyệt.',
  },
  simulationNotice: 'Tất cả dữ liệu và thao tác trên màn hình này chỉ là mô phỏng. Không agent hoặc dịch vụ bên ngoài nào được gọi.',
} as const;

export const createSystemExamples = [
  {
    label: 'Dựng video tự động',
    icon: '▶',
    prompt: 'Tạo hệ thống dựng video tự động.\nĐầu vào: footage trong thư mục dự án.\nĐầu ra: video hoàn chỉnh.\nBước cần duyệt: storyboard và bản video cuối.',
  },
  {
    label: 'Review code trước khi merge',
    icon: '</>',
    prompt: 'Review diff code trước khi merge.\nĐầu vào: các thay đổi trong pull request.\nĐầu ra: nhận xét review và kết quả kiểm thử.\nBước cần duyệt: trước khi gộp code.',
  },
] as const;

export const briefQuestions = {
  input: {
    label: 'Đầu vào',
    question: 'Đội ngũ sẽ nhận gì để bắt đầu?',
    options: ['Tệp hoặc thư mục', 'Đường dẫn tài liệu', 'Ghi chú tôi gửi'],
    placeholder: 'Ví dụ: Bảng đơn hàng trong thư mục chung',
  },
  output: {
    label: 'Đầu ra',
    question: 'Bạn muốn nhận kết quả gì?',
    options: ['Báo cáo tóm tắt', 'Bản nháp để xem trước', 'Tệp hoàn chỉnh'],
    placeholder: 'Ví dụ: Bảng doanh thu theo tuần',
  },
  approval: {
    label: 'Bước cần duyệt',
    question: 'Bạn muốn người duyệt ở bước nào?',
    options: ['Duyệt kế hoạch trước khi làm', 'Duyệt bản nháp', 'Duyệt trước khi bàn giao'],
    placeholder: 'Ví dụ: Duyệt nội dung trước khi gửi cho khách',
  },
} satisfies Record<keyof ProposalBrief, { label: string; question: string; options: string[]; placeholder: string }>;

export const skillSourceLabels: Record<SkillSourceKind, string> = {
  built_in: 'Dùng mẫu có sẵn',
  custom: 'Cung cấp quy trình riêng',
  github: 'Muốn tìm từ GitHub',
};

const translations: Record<string, string> = {
  'CAPTIONS_OVERLAP_SUBJECT': 'Bản tự kiểm tra phát hiện phụ đề chồng lên mặt nhân vật.',
  'USE_CLEAR_CAPTION_BAND': 'Agent kiểm định đề nghị chọn vùng đặt phụ đề tránh mặt nhân vật.',
  'Place captions in the center band.': 'Đặt phụ đề ở vùng giữa khung hình.',
  'Prefer the lower safe band for captions. Move captions above the subject when the lower band overlaps a face.': 'Ưu tiên vùng dưới. Dời phụ đề lên khi vùng dưới trùng với mặt nhân vật.',
  'Always place captions in the lower band.': 'Luôn đặt phụ đề ở vùng dưới.',
  'Workflow planner': 'Điều phối quy trình',
  'Draft operator': 'Chuyên viên tạo bản nháp',
  'Quality reviewer': 'Chuyên viên kiểm định chất lượng',
  'Code builder': 'Kỹ sư triển khai',
  'Independent reviewer': 'Chuyên viên review độc lập',
  'Domain planner': 'Chuyên gia thiết kế quy trình',
  'Domain reviewer': 'Chuyên gia thẩm định ngành',
  'Break down production steps and draft storyboard': 'Chia nhỏ quy trình sản xuất và xây dựng storyboard.',
  'Propose local footage operations': 'Đề xuất các thao tác xử lý footage trên máy.',
  'Check artifacts against rubric and evidence': 'Đối chiếu sản phẩm với tiêu chí và bằng chứng.',
  'Work on one feature branch and provide test evidence': 'Làm việc trên một nhánh tính năng và cung cấp bằng chứng kiểm thử.',
  'Review diff, tests and merge readiness': 'Review thay đổi, kết quả test và mức độ sẵn sàng để gộp.',
  'Define scope and domain specific acceptance criteria': 'Xác định phạm vi và tiêu chí nghiệm thu theo ngành.',
  'Check expertise, evidence and risk before execution': 'Kiểm tra chuyên môn, bằng chứng và rủi ro trước khi chạy.',
  'Raw footage stays local': 'Footage gốc luôn được giữ trên máy.',
  'Storyboard approval before draft': 'Storyboard phải được duyệt trước khi tạo bản nháp.',
  'Final approval after independent review': 'Bản cuối chỉ được duyệt sau một vòng review độc lập.',
  'Publishing is disabled': 'Chức năng xuất bản đang bị khóa.',
  'One feature per branch': 'Mỗi tính năng sử dụng một nhánh riêng.',
  'Tests and typecheck must pass': 'Test và typecheck phải chạy thành công.',
  'Independent review before merge': 'Phải có review độc lập trước khi gộp.',
  'Merge requires human approval; simulation never merges': 'Gộp code cần người dùng phê duyệt; mô phỏng không bao giờ tự gộp.',
  'Identify domain, stakeholders and failure impact': 'Xác định ngành, các bên liên quan và hậu quả khi xảy ra lỗi.',
  'Require domain specific evidence and human approval': 'Yêu cầu bằng chứng theo ngành và sự phê duyệt của con người.',
  'No real operation until domain rules are approved': 'Không chạy tác vụ thật trước khi quy tắc ngành được duyệt.',
  'Choose a local footage workspace and confirm asset permissions': 'Chọn thư mục footage trên máy và xác nhận quyền sử dụng tài sản.',
  'Review storyboard before any draft operation': 'Duyệt storyboard trước khi thực hiện bất kỳ thao tác tạo bản nháp nào.',
  'Retain verification evidence and reviewer findings': 'Lưu bằng chứng kiểm tra và kết luận của người review.',
  'Approve final output explicitly; publishing remains disabled': 'Duyệt rõ ràng bản cuối; chức năng xuất bản vẫn bị khóa.',
  'Choose the repository and isolate one feature branch': 'Chọn repository và tạo nhánh riêng cho một tính năng.',
  'Define acceptance tests before implementation': 'Xác định test nghiệm thu trước khi triển khai.',
  'Run tests, typecheck and build on the branch': 'Chạy test, typecheck và build trên nhánh.',
  'Review findings and request explicit approval before merge': 'Xem kết luận review và yêu cầu phê duyệt rõ ràng trước khi gộp.',
  'Describe the real workflow, inputs and outcomes': 'Mô tả quy trình thực tế, dữ liệu đầu vào và kết quả mong muốn.',
  'Validate every stage with a domain expert': 'Xác thực từng công đoạn với chuyên gia trong ngành.',
  'Configure provider, workspace and tool permissions': 'Cấu hình provider, workspace và quyền sử dụng công cụ.',
  'Run a fixture evaluation before enabling real operations': 'Chạy đánh giá bằng dữ liệu mẫu trước khi bật tác vụ thật.',
  'Analyze video request': 'Phân tích yêu cầu video',
  'Plan storyboard and production': 'Lập storyboard và kế hoạch sản xuất',
  'Approve storyboard': 'Duyệt storyboard',
  'Simulate footage draft': 'Mô phỏng tạo bản nháp từ footage',
  'Verify draft artifacts': 'Kiểm tra sản phẩm bản nháp',
  'Review visual and technical quality': 'Review chất lượng hình ảnh và kỹ thuật',
  'Approve final': 'Duyệt bản cuối',
  'Analyze diff and scope': 'Phân tích thay đổi và phạm vi',
  'Plan feature branch and checks': 'Lập kế hoạch nhánh và bước kiểm tra',
  'Simulate branch work': 'Mô phỏng triển khai trên nhánh',
  'Verify tests and typecheck': 'Kiểm tra test và typecheck',
  'Review diff and evidence': 'Review thay đổi và bằng chứng',
  'Approve merge readiness': 'Duyệt mức độ sẵn sàng để gộp',
  'Analyze domain and risk': 'Phân tích ngành và rủi ro',
  'Draft domain workflow and acceptance criteria': 'Phác thảo quy trình ngành và tiêu chí nghiệm thu',
  'Approve domain rules': 'Duyệt quy tắc ngành',
  'Estimate only; no provider invocation in simulation': 'Chỉ là ước tính; bản mô phỏng không gọi provider.',
  'Planning estimate only; execution is gated': 'Chỉ là ước tính cho khâu lập kế hoạch; việc chạy thật đang bị khóa.',
  'Identify footage, audience, deliverables, privacy and format constraints.': 'Xác định footage, đối tượng xem, sản phẩm bàn giao, quyền riêng tư và giới hạn định dạng.',
  'Write storyboard, shot sequence, edit plan and acceptance criteria.': 'Xây dựng storyboard, thứ tự cảnh, kế hoạch dựng và tiêu chí nghiệm thu.',
  'Present storyboard or final output to a human with evidence and explicit choice.': 'Trình storyboard hoặc bản cuối cho người duyệt cùng bằng chứng và lựa chọn rõ ràng.',
  'Create a proposed local-only draft operation plan; no real media work in this spike.': 'Tạo kế hoạch thao tác bản nháp chỉ chạy trên máy; phiên bản này chưa xử lý media thật.',
  'Check draft metadata, file presence and stated format criteria.': 'Kiểm tra metadata, sự tồn tại của tệp và các tiêu chí định dạng đã đặt ra.',
  'Assess narrative, pacing, accessibility and technical quality from evidence.': 'Đánh giá nội dung, nhịp dựng, khả năng tiếp cận và chất lượng kỹ thuật từ bằng chứng.',
  'Inspect scope, changed files, risk and expected behavior.': 'Kiểm tra phạm vi, tệp thay đổi, rủi ro và hành vi mong đợi.',
  'Plan one feature branch, tests, typecheck and review gate.': 'Lập kế hoạch cho một nhánh tính năng, test, typecheck và cổng review.',
  'Propose code work on an isolated feature branch only.': 'Đề xuất thay đổi code chỉ trên một nhánh tính năng độc lập.',
  'Collect test, typecheck and build evidence.': 'Thu thập bằng chứng từ test, typecheck và build.',
  'Review diff for correctness, regressions and security.': 'Review diff về tính đúng đắn, hồi quy và bảo mật.',
  'Present merge readiness and evidence for human decision.': 'Trình mức độ sẵn sàng để gộp cùng bằng chứng cho người dùng quyết định.',
  'Identify industry, users, stakeholders, data and failure impact.': 'Xác định ngành, người dùng, các bên liên quan, dữ liệu và hậu quả khi xảy ra lỗi.',
  'Draft stage-specific skills, tools, evidence and operating procedure.': 'Phác thảo skill, công cụ, bằng chứng và cách vận hành cho từng công đoạn.',
  'Require domain expert to validate the draft playbook before execution.': 'Yêu cầu chuyên gia ngành xác thực playbook trước khi chạy.',
  'Source assets identified': 'Đã xác định tài sản nguồn',
  'Unknowns listed': 'Đã liệt kê các điểm chưa rõ',
  'Storyboard reviewable': 'Storyboard có thể review',
  'Dependencies explicit': 'Các phụ thuộc được nêu rõ',
  'Approver identified': 'Đã xác định người duyệt',
  'Decision recorded': 'Quyết định được ghi nhận',
  'Footage remains local': 'Footage được giữ trên máy',
  'Operations are structured': 'Thao tác có cấu trúc',
  'Checks reproducible': 'Bước kiểm tra có thể lặp lại',
  'Failures visible': 'Lỗi được hiển thị rõ',
  'Rubric applied': 'Đã áp dụng bộ tiêu chí',
  'Uncertain findings flagged': 'Các kết luận chưa chắc chắn được đánh dấu',
  'Scope clear': 'Phạm vi rõ ràng',
  'Risk listed': 'Đã liệt kê rủi ro',
  'Branch scoped': 'Nhánh có phạm vi rõ',
  'Verification defined': 'Đã xác định cách kiểm chứng',
  'No unrelated changes': 'Không có thay đổi ngoài phạm vi',
  'No merge': 'Không tự gộp code',
  'Failures retained': 'Giữ lại bằng chứng lỗi',
  'Commands reproducible': 'Lệnh có thể chạy lại',
  'Each finding actionable': 'Mỗi kết luận đều có hướng xử lý',
  'Evidence cited': 'Có dẫn bằng chứng',
  'Checks passed': 'Các bước kiểm tra đã đạt',
  'Human gate explicit': 'Cổng phê duyệt của con người rõ ràng',
  'Risks identified': 'Đã xác định rủi ro',
  'Each stage has owner': 'Mỗi công đoạn có người chịu trách nhiệm',
  'Acceptance criteria defined': 'Đã xác định tiêu chí nghiệm thu',
  'Expert named': 'Đã xác định chuyên gia',
  'Unvalidated steps blocked': 'Các bước chưa xác thực đang bị khóa',
};

const reasons: Record<string, string> = {
  VIDEO_ASSET_WORKFLOW: 'Quy trình có xử lý tài sản video',
  CODE_REVIEW_REQUEST: 'Yêu cầu review code trước khi gộp',
  GENERAL_REQUEST_REQUIRES_DOMAIN_REVIEW: 'Cần xác thực quy trình theo ngành',
  NO_LOCAL_PROVIDER_AVAILABLE: 'Chưa phát hiện provider trên máy',
  LOCAL_PROVIDER_AVAILABLE: 'Đã phát hiện provider trên máy',
  HUMAN_APPROVAL_FOR_STORYBOARD_AND_FINAL: 'Cần duyệt storyboard và bản cuối',
  FEATURE_BRANCH_TEST_REVIEW_BEFORE_MERGE: 'Tách nhánh, test và review trước khi gộp',
  SIMULATION_ONLY: 'Chỉ mô phỏng',
  HUMAN_GATE_SIMULATED: 'Mô phỏng cổng phê duyệt',
};

const states: Record<WorkflowState, string> = {
  analyze: 'Phân tích',
  plan: 'Lập kế hoạch',
  execute: 'Thực hiện',
  verify: 'Kiểm chứng',
  review: 'Review',
  approve: 'Phê duyệt',
  publish: 'Xuất bản',
};

export function translate(value: string): string {
  return translations[value] ?? value;
}

export function translateReason(value: string): string {
  return reasons[value] ?? value;
}

export function strategyLabel(strategy: ExecutionStrategy): string {
  return ({ solo: 'Một agent', build_review: 'Triển khai + Review', high_risk_council: 'Hội đồng kiểm định' })[strategy];
}

export function stateLabel(state: WorkflowState | string): string {
  return states[state as WorkflowState] ?? state;
}

export function locationLabel(location: ProposalStep['location']): string {
  return ({ local: 'trên máy', cloud: 'đám mây', either: 'linh hoạt' })[location];
}

export function skillInstruction(skill: SkillManifest): string {
  return translate(skill.instruction);
}

