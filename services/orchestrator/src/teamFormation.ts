import { translate } from '../../../apps/web/src/uiCopy.js';
import type {
  ChatAgent, FormationMember, FormationRole, FormationStage, InputNeed, TeamFormation, TeamTemplate, WorkflowState,
} from '../../../packages/contracts/src/index.js';

/**
 * The coordinator's planning step. This first version is template based and runs locally; a model-backed
 * brain can replace it later behind the same interface without changing the chat or work-order flow.
 */
export interface CoordinatorBrain {
  proposeTeam(goal: string, roster: ChatAgent[], memberIds: string[]): TeamFormation | { blocked: string };
}

type StageSpec = Omit<FormationStage, 'id'> & { id: string; roleKey: string };
type Template = { label: string; roles: Record<string, FormationRole>; stages: StageSpec[]; assumptions: (subject: string) => string[] };

export const templateLabels: Record<TeamTemplate, string> = { marketing: 'Marketing', dev: 'Dev', video: 'Video' };

function normalize(text: string) {
  return text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd');
}

export function isTeamRequest(text: string) {
  return /\b(tao|lap|dung|thanh lap|xay dung|set up|create|build)\b.{0,24}\b(nhom|team|doi ngu|doi)\b/.test(normalize(text));
}

export function detectTemplate(text: string): TeamTemplate | undefined {
  const value = normalize(text);
  if (/\b(video|dung phim|footage|clip|reels?|tiktok)\b/.test(value)) return 'video';
  if (/\b(mkt|marketing|quang ba|noi dung|content|seo|ra mat|truyen thong|growth|quang cao|ads)\b/.test(value)) return 'marketing';
  if (/\b(dev|code|lap trinh|tinh nang|feature|backend|frontend|website|web app|phan mem)\b/.test(value)) return 'dev';
}

// "Hãy tạo cho tôi 1 nhóm mkt", "Lập đội ngũ video", "Create a dev team"… up to and including the team word
// and an optional template keyword right after it. JavaScript's \b only knows ASCII letters, so word ends
// are checked with a whitespace lookahead to handle Vietnamese letters such as "ũ".
const requestPrefix = new RegExp([
  '^\\s*(?:(?:hãy|giúp|bạn|vui\\s+lòng|please)\\s+)*',
  '(?:(?:thành\\s+lập|xây\\s+dựng|tạo|lập|dựng|set\\s+up|create|build|make)(?=\\s)\\s+',
  '(?:(?:cho\\s+(?:tôi|mình|em|anh|chị)|giúp\\s+(?:tôi|mình)|một|1|a|an|new|mới)(?=\\s)\\s+)*)?',
  '(?:(?:mkt|marketing|dev|video)\\s+)?',
  '(?:đội\\s+ngũ|nhóm|team|đội)(?=\\s|$)\\s*',
  '(?:(?:mkt|marketing|dev|video)(?=\\s|$)\\s*)?',
].join(''), 'iu');
const subjectFiller = /^(?:để\s+làm|để|làm|chuyên|về|phụ\s+trách|lo|to|for)(?=\s)\s+/iu;

/** The part of the request that names what the team is for, without the "create a … team" wording. */
export function subjectOf(goal: string) {
  const rest = goal.replace(/\s+/g, ' ').trim().replace(requestPrefix, '');
  // "cho sản phẩm SaaS" names the subject on its own; "dựng video ngắn cho kênh" needs the words before "cho" too.
  const split = rest.match(/^(.*?)(?:^|\s)(?:cho|for)\s+(.+)$/iu);
  const target = split && !split[1].replace(subjectFiller, '').trim() ? split[2] : rest;
  const subject = target.replace(subjectFiller, '').replace(/[.!?…]+$/u, '').trim();
  if (!subject) return '';
  const capitalised = subject[0].toLocaleUpperCase('vi') + subject.slice(1);
  return capitalised.length > 48 ? `${capitalised.slice(0, 47)}…` : capitalised;
}

const productUrl: InputNeed = { id: 'product_url', label: 'Link trang sản phẩm', sensitive: false,
  hint: 'Link công khai của sản phẩm để gắn vào nội dung và lịch đăng.' };
const adsAccount: InputNeed = { id: 'ads_account', label: 'Tài khoản quảng cáo', sensitive: true,
  hint: 'Mã hoặc thông tin đăng nhập tài khoản quảng cáo. Bản mô phỏng chỉ ghi nhận đã cung cấp, không lưu giá trị.' };
const repository: InputNeed = { id: 'repository', label: 'Link repository', sensitive: false,
  hint: 'Đường dẫn repository hoặc thư mục dự án mà đội sẽ làm việc.' };
const footage: InputNeed = { id: 'footage', label: 'Thư mục footage', sensitive: false,
  hint: 'Đường dẫn thư mục chứa clip nguồn trên máy.' };

const stage = (id: string, roleKey: string, label: string, skillId: string, state: WorkflowState, simulatedResult: string,
  extra: Partial<Pick<FormationStage, 'gate' | 'needs' | 'deliverable'>> = {}): StageSpec => ({ id, roleKey, label, skillId, state, simulatedResult, ...extra });

/** "Nghiên cứu khách hàng" → "nghien-cuu-khach-hang". */
export function fileSlug(text: string) {
  return text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'ket-qua';
}

const channelCalendar = [
  'tuan,kenh,noi dung,muc tieu,ngan sach de xuat (VND)',
  '1,Website,Trang giới thiệu tính năng chính,Đăng ký dùng thử,0',
  '1,LinkedIn,Bài ra mắt sản phẩm,Tiếp cận,3000000',
  '2,Email,Chuỗi chào mừng 2 email,Kích hoạt,0',
  '2,LinkedIn,Câu chuyện khách hàng,Tin cậy,2000000',
  '3,Website,Bài so sánh với cách làm cũ,SEO,0',
  '4,LinkedIn,Tổng kết tháng đầu,Chuyển đổi,2000000',
].join('\n');

const templates: Record<TeamTemplate, Template> = {
  marketing: {
    label: 'Marketing',
    roles: {
      researcher: { label: 'Chuyên viên nghiên cứu thị trường', responsibility: 'Tìm hiểu khách hàng, đối thủ và khoảng trống thông điệp',
        skillIds: ['marketing.research'], rules: ['Ghi nguồn cho mọi số liệu', 'Tách rõ dữ kiện và giả định'] },
      strategist: { label: 'Chiến lược thương hiệu', responsibility: 'Chốt định vị, thông điệp và kế hoạch chiến dịch',
        skillIds: ['marketing.positioning', 'marketing.plan_approval'], rules: ['Bám định vị đã duyệt', 'Không hứa tính năng chưa có'] },
      writer: { label: 'Chuyên viên nội dung', responsibility: 'Soạn nội dung chiến dịch từ định vị đã duyệt',
        skillIds: ['marketing.draft'], rules: ['Viết đúng giọng thương hiệu', 'Không hứa số liệu chưa có nguồn'] },
      channel: { label: 'Chuyên viên kênh và tăng trưởng', responsibility: 'Lên kênh, lịch đăng và ngân sách đề xuất',
        skillIds: ['marketing.channel'], rules: ['Không đăng hay chạy quảng cáo khi chưa có quyền riêng', 'Ngân sách đề xuất không vượt mức bạn đặt'] },
      reviewer: { label: 'Chuyên viên kiểm định nội dung', responsibility: 'Đối chiếu số liệu, tuyên bố và định vị trước khi duyệt',
        skillIds: ['marketing.review', 'marketing.final_approval'], rules: ['Đánh dấu mọi tuyên bố chưa có nguồn', 'Không tự duyệt thay người dùng'] },
    },
    stages: [
      stage('research', 'researcher', 'Nghiên cứu khách hàng và đối thủ', 'marketing.research', 'analyze',
        'Chân dung 3 nhóm khách hàng, 5 đối thủ chính và các khoảng trống thông điệp cần xác thực.'),
      stage('positioning', 'strategist', 'Định vị và thông điệp', 'marketing.positioning', 'plan',
        'Tuyên bố định vị, 3 thông điệp chính và kế hoạch chiến dịch 4 tuần.'),
      stage('plan_approval', 'strategist', 'Duyệt kế hoạch marketing', 'marketing.plan_approval', 'approve',
        'Kế hoạch marketing đã được duyệt.', { gate: true }),
      stage('draft', 'writer', 'Soạn nội dung chiến dịch', 'marketing.draft', 'execute',
        'Bản nháp landing page, 6 bài mạng xã hội và 2 email giới thiệu.'),
      stage('channel', 'channel', 'Kế hoạch kênh và lịch đăng', 'marketing.channel', 'verify',
        'Lịch đăng 4 tuần trên website, LinkedIn và email, kèm ngân sách đề xuất.',
        { needs: [productUrl, adsAccount], deliverable: { name: 'lich-dang-4-tuan.csv', body: channelCalendar } }),
      stage('review', 'reviewer', 'Kiểm định thông tin và số liệu', 'marketing.review', 'review',
        'Đã đánh dấu 4 tuyên bố cần nguồn và 2 chỗ chưa khớp định vị.'),
      stage('final_approval', 'reviewer', 'Duyệt bản cuối', 'marketing.final_approval', 'approve',
        'Bộ nội dung đã được duyệt nội bộ. Xuất bản vẫn cần quyền riêng.', { gate: true }),
    ],
    assumptions: subject => [`Sản phẩm: ${subject}`, 'Kênh mặc định: website, LinkedIn và email',
      'Mục tiêu 4 tuần đầu: tăng lượt đăng ký dùng thử', 'Không xuất bản hay chạy quảng cáo khi chưa có quyền riêng'],
  },
  dev: {
    label: 'Dev',
    roles: {
      builder: { label: 'Kỹ sư triển khai', responsibility: 'Phân tích, lập kế hoạch nhánh và triển khai tính năng',
        skillIds: ['code_review.execute', 'code_review.analyze', 'code_review.plan'], rules: ['Mỗi tính năng một nhánh riêng', 'Không tự gộp code'] },
      reviewer: { label: 'Chuyên viên review độc lập', responsibility: 'Kiểm tra test, review thay đổi và trình duyệt gộp',
        skillIds: ['code_review.review', 'code_review.verify', 'code_review.approve'], rules: ['Mọi kết luận phải có bằng chứng', 'Không tự duyệt thay người dùng'] },
    },
    stages: [
      stage('analyze', 'builder', 'Phân tích phạm vi và rủi ro', 'code_review.analyze', 'analyze',
        'Phạm vi gồm 3 màn hình, 2 API và một rủi ro về phân quyền.'),
      stage('plan', 'builder', 'Lập kế hoạch nhánh và kiểm thử', 'code_review.plan', 'plan',
        'Nhánh tính năng riêng, 6 ca kiểm thử nghiệm thu và cổng review.', { needs: [repository] }),
      stage('execute', 'builder', 'Triển khai trên nhánh riêng', 'code_review.execute', 'execute',
        'Đề xuất thay đổi cho 5 tệp, không đụng phần ngoài phạm vi.'),
      stage('verify', 'reviewer', 'Kiểm tra test và typecheck', 'code_review.verify', 'verify',
        'Test, typecheck và build đạt trên nhánh.'),
      stage('review', 'reviewer', 'Review thay đổi và bằng chứng', 'code_review.review', 'review',
        'Không còn lỗi chặn; 2 góp ý nhỏ đã ghi lại.'),
      stage('approve', 'reviewer', 'Duyệt sẵn sàng gộp', 'code_review.approve', 'approve',
        'Sẵn sàng gộp sau khi bạn duyệt. Mô phỏng không tự gộp.', { gate: true }),
    ],
    assumptions: subject => [`Phạm vi: ${subject}`, 'Làm trên một nhánh tính năng riêng', 'Gộp code luôn cần bạn duyệt'],
  },
  video: {
    label: 'Video',
    roles: {
      planner: { label: 'Điều phối quy trình video', responsibility: 'Phân tích brief và dựng storyboard',
        skillIds: ['video.analyze', 'video.plan'], rules: ['Footage gốc luôn giữ trên máy', 'Storyboard phải được duyệt trước khi dựng'] },
      builder: { label: 'Chuyên viên dựng bản nháp', responsibility: 'Đề xuất thao tác dựng từ footage trên máy',
        skillIds: ['video.execute'], rules: ['Không xử lý footage ngoài thư mục được cấp'] },
      reviewer: { label: 'Chuyên viên kiểm định chất lượng', responsibility: 'Kiểm tra bản nháp và trình duyệt bản cuối',
        skillIds: ['video.review', 'video.verify'], rules: ['Đối chiếu với tiêu chí đã duyệt', 'Xuất bản luôn bị khóa'] },
    },
    stages: [
      stage('analyze', 'planner', 'Phân tích yêu cầu video', 'video.analyze', 'analyze',
        'Xác định đối tượng xem, định dạng dọc 45 giây và các ràng buộc quyền riêng tư.'),
      stage('plan', 'planner', 'Lập storyboard và kế hoạch dựng', 'video.plan', 'plan', 'Storyboard 8 cảnh và kế hoạch dựng.'),
      stage('storyboard_approval', 'planner', 'Duyệt storyboard', 'video.approve', 'approve', 'Storyboard đã được duyệt.', { gate: true }),
      stage('execute', 'builder', 'Mô phỏng dựng bản nháp', 'video.execute', 'execute',
        'Kế hoạch dựng bản nháp từ 12 clip, chưa xử lý media thật.', { needs: [footage] }),
      stage('verify', 'reviewer', 'Kiểm tra bản nháp', 'video.verify', 'verify', 'Metadata và định dạng đạt tiêu chí.'),
      stage('review', 'reviewer', 'Review hình ảnh và kỹ thuật', 'video.review', 'review', 'Nhịp dựng ổn; phụ đề cần dời ở cảnh 3.'),
      stage('final_approval', 'reviewer', 'Duyệt bản cuối', 'video.approve', 'approve',
        'Bản cuối đã được duyệt. Xuất bản vẫn bị khóa.', { gate: true }),
    ],
    assumptions: subject => [`Video cho: ${subject}`, 'Định dạng dọc, khoảng 45 giây', 'Footage gốc luôn giữ trên máy'],
  },
};

export function stageRole(template: TeamTemplate, stageId: string) {
  return templates[template].stages.find(item => item.id === stageId)?.roleKey;
}

export function formationRoles(template: TeamTemplate) {
  return templates[template].roles;
}

export const templateBrain: CoordinatorBrain = {
  proposeTeam(goal, roster, memberIds) {
    const template = detectTemplate(goal);
    if (!template) {
      return { blocked: 'Mình chưa có mẫu cho loại nhóm này. Hãy nói rõ bạn cần nhóm Marketing, Dev hay Video, ví dụ "Tạo nhóm marketing cho sản phẩm SaaS của tôi".' };
    }
    const spec = templates[template];
    const subject = subjectOf(goal);
    const members: FormationMember[] = Object.entries(spec.roles).map(([key, role]) => {
      const primary = role.skillIds[0];
      const qualified = roster.filter(agent => agent.id !== 'coordinator' && agent.skills.some(skill => skill.id === primary));
      const preferred = qualified.find(agent => memberIds.includes(agent.id)) ?? qualified[0];
      const stageIds = spec.stages.filter(item => item.roleKey === key).map(item => item.id);
      return {
        key, stageIds, newRole: role, candidates: qualified.map(agent => agent.id), ...(preferred ? { agentId: preferred.id } : {}),
        reason: preferred
          ? `Đã có ${translate(preferred.label)}${preferred.teamLabel ? ` (đội ${preferred.teamLabel})` : ''} với skill ${primary}.`
          : `Chưa có agent nào có skill ${primary}. Đề xuất tạo ${role.label}.`,
      };
    });
    return {
      goal, template, title: subject ? `Nhóm ${spec.label} · ${subject}` : `Nhóm ${spec.label}`,
      assumptions: spec.assumptions(subject || 'chưa nêu rõ, cần bạn bổ sung'), members,
      // Every stage an agent works on ends with a file it sends to the group; approval gates are the user's decision.
      stages: spec.stages.map(({ roleKey: _roleKey, ...rest }) => rest.gate ? rest
        : { ...rest, deliverable: rest.deliverable ?? { name: `${fileSlug(rest.label)}.md` } }),
    };
  },
};
