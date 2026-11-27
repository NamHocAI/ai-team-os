const githubErrors: Record<string, string> = {
  GITHUB_INVALID_LINK: 'Dùng link HTTPS tới một kho công khai, thư mục hoặc tệp SKILL.md trên github.com.',
  GITHUB_INVALID_SKILL: 'Tệp này cần là SKILL.md hợp lệ, có tên, mô tả và nội dung UTF-8 (tối đa 64 KB).',
  GITHUB_RATE_LIMIT: 'GitHub đang giới hạn lượt truy vấn. Vui lòng thử lại sau.',
  GITHUB_UNAVAILABLE: 'Không thể kết nối GitHub lúc này. Vui lòng thử lại.',
  GITHUB_STALE_SEARCH: 'Kết quả GitHub đã thay đổi. Hãy tìm lại trong công đoạn này.',
  GITHUB_PREVIEW_REQUIRED: 'Hãy xem trước skill rồi nhập vào đề xuất.',
};

export async function requestGitHubSkill<T>(
  sourcePath: string, action: 'search' | 'preview' | 'import', body: object, signal?: AbortSignal,
): Promise<T> {
  const response = await fetch(`${sourcePath}/github/${action}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });
  if (!response.ok) {
    const data = await response.json().catch(() => null) as { error?: string } | null;
    const message = data?.error && Object.hasOwn(githubErrors, data.error) ? githubErrors[data.error] : undefined;
    throw new Error(message ?? 'Không thể xử lý nguồn GitHub. Vui lòng thử lại.');
  }
  return await response.json() as T;
}
