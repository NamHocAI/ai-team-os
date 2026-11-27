import { createHash, randomUUID } from 'node:crypto';
import { parse } from 'yaml';
import type { GitHubSkillCandidate, GitHubSkillPreview, TeamBlueprint, WorkflowState } from '../../../packages/contracts/src/index.js';

const apiBase = 'https://api.github.com';
const maxSkillSize = 64 * 1024;
const maxTreeResponse = 8 * 1024 * 1024;
const repositoryPattern = /^[a-z\d-]+\/[a-z\d_.-]+$/i;
const shaPattern = /^[a-f\d]{40}$/;

const domainSearch: Record<TeamBlueprint['domain'], { query: string; matches: RegExp; seed: string }> = {
  video: {
    query: 'video in:name,description topic:agent-skills',
    matches: /video|footage|film|caption|storyboard|render|remotion/i,
    seed: 'remotion-dev/skills',
  },
  code_review: {
    query: 'code-review in:name,description topic:agent-skills',
    matches: /code-review|diff|pull.request|typecheck|gh-address-comments|gh-fix-ci|qa/i,
    seed: 'openai/skills',
  },
  general: {
    query: 'agent-skills in:name,description',
    matches: /workflow|process|plan|research|requirement|approval/i,
    seed: 'wshobson/agents',
  },
};

const stageMatches: Record<WorkflowState, RegExp> = {
  analyze: /analy|research|scope|brief|requirement/i,
  plan: /plan|storyboard|design|workflow/i,
  execute: /edit|render|implement|build|draft/i,
  verify: /verif|test|validat|check/i,
  review: /review|audit|quality|critique/i,
  approve: /approv|handoff|review/i,
  publish: /publish|export|release/i,
};

export class GitHubSkillError extends Error {
  constructor(public readonly status: number, public readonly code: string) {
    super(code);
  }
}

interface SkillFile {
  repository: string;
  ref: string;
  path: string;
  sha: string;
}

export async function findGitHubSkills(
  fetchGitHub: typeof fetch, domain: TeamBlueprint['domain'], stage: WorkflowState, link?: string,
): Promise<GitHubSkillCandidate[]> {
  const { query, matches, seed } = domainSearch[domain];
  let files: SkillFile[];
  let discoveryError: unknown;
  if (link) {
    files = await findLinkedSkills(fetchGitHub, link);
  } else {
    const repositories = new Set([seed]);
    try {
      const search = new URLSearchParams({ q: query, sort: 'stars', per_page: '3' });
      const result = await readGitHub<{ items?: { full_name?: unknown }[] }>(fetchGitHub, `/search/repositories?${search}`, 256 * 1024);
      const names = Array.isArray(result?.items) ? result.items.map(item => item?.full_name) : [];
      for (const repository of names.filter(isRepository).slice(0, 3)) repositories.add(repository);
    } catch (error) {
      discoveryError = error;
    }
    const trees = await Promise.allSettled([...repositories].map(repository => readTree(fetchGitHub, repository, 'HEAD')));
    files = trees.flatMap(tree => tree.status === 'fulfilled' ? tree.value : []);
    discoveryError ??= trees.find(tree => tree.status === 'rejected')?.reason;
  }

  const score = (file: SkillFile) => (matches.test(file.path) ? 4 : 0) + (stageMatches[stage].test(file.path) ? 2 : 0)
    + (matches.test(file.repository) ? 1 : 0);
  const candidates = files.map(file => ({ file, score: score(file) }))
    .filter(match => Boolean(link) || match.score >= 2)
    .sort((left, right) => right.score - left.score)
    .slice(0, 6)
    .map(({ file }) => ({
      id: randomUUID(),
      repository: file.repository,
      path: file.path,
      sha: file.sha,
      url: `https://github.com/${file.repository}/blob/${encodePath(file.ref)}/${encodePath(file.path)}`,
    }));
  if (!candidates.length && discoveryError) throw discoveryError;
  return candidates;
}

export async function readGitHubSkill(fetchGitHub: typeof fetch, candidate: GitHubSkillCandidate): Promise<GitHubSkillPreview> {
  const blob = await readGitHub<{ sha?: string; encoding?: string; content?: string }>(
    fetchGitHub, `/repos/${candidate.repository}/git/blobs/${candidate.sha}`, 128 * 1024,
  );
  if (blob?.sha !== candidate.sha || blob.encoding !== 'base64' || typeof blob.content !== 'string') {
    throw new GitHubSkillError(422, 'GITHUB_INVALID_SKILL');
  }

  try {
    const bytes = Buffer.from(blob.content, 'base64');
    if (!bytes.length || bytes.length > maxSkillSize) throw new Error('INVALID_SIZE');
    const sha = createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
    if (sha !== candidate.sha) throw new Error('SKILL_CHANGED');
    const content = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    const frontmatter = content.match(/^---[ \t]*\r?\n([\s\S]{1,8192}?)\r?\n---[ \t]*\r?\n/);
    if (!frontmatter || !content.slice(frontmatter[0].length).trim() || content.includes('\0')) {
      throw new Error('INVALID_FRONTMATTER');
    }
    const metadata: unknown = parse(frontmatter[1], { maxAliasCount: 0, logLevel: 'silent' });
    if (!metadata || typeof metadata !== 'object') throw new Error('INVALID_METADATA');
    const { name, description } = metadata as Record<string, unknown>;
    if (typeof name !== 'string' || name.length > 64 || !/^[a-z\d]+(?:-[a-z\d]+)*$/.test(name)
      || typeof description !== 'string' || !description.trim() || description.length > 1024) {
      throw new Error('INVALID_METADATA');
    }
    return { ...candidate, name, description: description.trim(), content };
  } catch {
    throw new GitHubSkillError(422, 'GITHUB_INVALID_SKILL');
  }
}

async function findLinkedSkills(fetchGitHub: typeof fetch, link: string): Promise<SkillFile[]> {
  const url = URL.canParse(link) ? new URL(link) : undefined;
  if (link.length > 2048 || url?.origin !== 'https://github.com' || url.username || url.password) {
    throw new GitHubSkillError(400, 'GITHUB_INVALID_LINK');
  }
  let parts: string[];
  try {
    parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
  } catch {
    throw new GitHubSkillError(400, 'GITHUB_INVALID_LINK');
  }
  const [owner, repo, mode, ...tail] = parts;
  const repository = `${owner ?? ''}/${repo?.replace(/\.git$/i, '') ?? ''}`;
  if (!isRepository(repository) || (mode && mode !== 'blob' && mode !== 'tree')) {
    throw new GitHubSkillError(400, 'GITHUB_INVALID_LINK');
  }
  if (!mode) return readTree(fetchGitHub, repository, 'HEAD');
  if (!tail.length || (mode === 'blob' && (tail.length < 2 || tail.at(-1) !== 'SKILL.md'))) {
    throw new GitHubSkillError(400, 'GITHUB_INVALID_LINK');
  }

  // GitHub links may contain unescaped slashes in branch names.
  const maxRefSegments = Math.min(mode === 'blob' ? tail.length - 1 : tail.length, 4);
  for (let split = 1; split <= maxRefSegments; split++) {
    const ref = tail.slice(0, split).join('/');
    const path = tail.slice(split).join('/');
    const tree = await readTree(fetchGitHub, repository, ref);
    const files = tree.filter(file => mode === 'blob' ? file.path === path : !path || file.path.startsWith(`${path}/`));
    if (files.length) return files;
  }
  return [];
}

async function readTree(fetchGitHub: typeof fetch, repository: string, ref: string): Promise<SkillFile[]> {
  if (!ref || ref === '.' || ref === '..' || ref.includes('\\')) return [];
  const result = await readGitHub<{ tree?: { path?: unknown; type?: string; mode?: string; sha?: unknown; size?: unknown }[] }>(
    fetchGitHub, `/repos/${repository}/git/trees/${encodeURIComponent(ref)}?recursive=1`, maxTreeResponse,
  );
  const tree = Array.isArray(result?.tree) ? result.tree : [];
  return tree.flatMap(entry => {
    if (entry?.type !== 'blob' || (entry.mode !== '100644' && entry.mode !== '100755') || typeof entry.size !== 'number'
      || entry.size < 1 || entry.size > maxSkillSize || typeof entry.path !== 'string' || entry.path.length > 1024
      || entry.path.split('/').at(-1) !== 'SKILL.md' || typeof entry.sha !== 'string' || !shaPattern.test(entry.sha)) return [];
    return [{ repository, ref, path: entry.path, sha: entry.sha }];
  });
}

function isRepository(value: unknown): value is string {
  return typeof value === 'string' && repositoryPattern.test(value) && !/\/(?:\.|\.\.)$/.test(value);
}

function encodePath(path: string) {
  return path.split('/').map(encodeURIComponent).join('/');
}

async function readGitHub<T>(fetchGitHub: typeof fetch, path: string, limit: number): Promise<T | null> {
  try {
    const response = await fetchGitHub(new URL(`${apiBase}${path}`), {
      headers: { accept: 'application/vnd.github+json', 'user-agent': 'AI-Team-OS' },
      redirect: 'error',
      signal: AbortSignal.timeout(7000),
    });
    if (response.status === 403 || response.status === 429) {
      await response.body?.cancel();
      throw new GitHubSkillError(429, 'GITHUB_RATE_LIMIT');
    }
    if (!response.ok || !response.body) {
      await response.body?.cancel();
      if ([404, 409, 422].includes(response.status)) return null;
      throw new GitHubSkillError(502, 'GITHUB_UNAVAILABLE');
    }
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let bytes = 0;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > limit) {
        await reader.cancel();
        throw new GitHubSkillError(502, 'GITHUB_UNAVAILABLE');
      }
      chunks.push(value);
    }
    return JSON.parse(Buffer.concat(chunks, bytes).toString('utf8')) as T;
  } catch (error) {
    if (error instanceof GitHubSkillError) throw error;
    throw new GitHubSkillError(502, 'GITHUB_UNAVAILABLE');
  }
}
