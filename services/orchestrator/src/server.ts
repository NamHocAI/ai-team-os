import express from 'express';
import { createServer as createViteServer, normalizePath } from 'vite';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ChatThread, GitHubSkillCandidate, GitHubSkillPreview, ProposalBrief, ProposalStep, ProviderName, SkillSource, TeamBlueprint, WorkOrder } from '../../../packages/contracts/src/index.js';
import { discoverLocalProviders } from '../../../packages/providers/src/discovery.js';
import { findGitHubSkills, GitHubSkillError, readGitHubSkill } from './githubSkills.js';
import { compileTeamProposal, simulateRun } from './orchestrator.js';
import { LocalRecordStore, ProposalStore, replaceProposalStep } from './proposalStore.js';
import { registerWorkOrders } from './workOrders.js';
import { registerChat } from './chat.js';
import { AttachmentStore, registerAttachments } from './attachments.js';
import { changeSkillSource, learnFromSimulation, SkillLearningError, updateSkillLearning } from './skillLearning.js';

function parseBrief(value: unknown): ProposalBrief | undefined {
  if (!value || typeof value !== 'object') return;
  const { input, output, approval } = value as Partial<Record<keyof ProposalBrief, unknown>>;
  if (typeof input !== 'string' || typeof output !== 'string' || typeof approval !== 'string') return;
  if ([input, output, approval].some(answer => !answer.trim() || answer.length > 1000)) return;
  return { input: input.trim(), output: output.trim(), approval: approval.trim() };
}

function parseSkillSource(value: unknown): SkillSource | undefined {
  if (!value || typeof value !== 'object') return;
  const { kind, description, url } = value as Record<string, unknown>;
  if (kind === 'built_in') return { kind, status: 'available' };
  if (kind === 'custom' && typeof description === 'string' && description.trim() && description.length <= 2000) {
    return { kind, status: 'pending_review', description: description.trim() };
  }
  if (kind !== 'github') return;
  if (url === undefined) return { kind, status: 'pending_review' };
  if (typeof url !== 'string' || url.length > 2048) return;
  const link = url.trim();
  if (!/^https:\/\/github\.com\/[\w-]+\/[\w.-]+(?:[/?#]|$)/i.test(link)) return;
  if (!URL.canParse(link)) return;
  const parsed = new URL(link);
  if (parsed.origin !== 'https://github.com' || parsed.pathname.split('/').filter(Boolean).length < 2) return;
  return { kind, status: 'pending_review', url: link };
}

export function createApp(
  availableProviders: ProviderName[], fetchGitHub: typeof fetch = fetch,
  proposals = new ProposalStore(), workOrders = new LocalRecordStore<WorkOrder>(),
  chats = new LocalRecordStore<ChatThread>(), attachments?: AttachmentStore,
) {
  const app = express();
  const githubSearches = new Map<string, {
    url?: string;
    candidates: GitHubSkillCandidate[];
    preview?: GitHubSkillPreview;
  }>();
  const stepPath = '/api/proposals/:id/steps/:index';
  const stepSourcePath = `${stepPath}/skill-source`;
  const stepIndex = (index: string) => /^\d+$/.test(index) ? Number(index) : -1;
  const sourceKey = (proposal: TeamBlueprint, index: number) => `${proposal.id}:${index}`;
  const saveStep = (proposal: TeamBlueprint, index: number, step: ProposalStep) => step === proposal.steps[index]
    ? proposal : proposals.save(replaceProposalStep(proposal, index, step));

  app.disable('x-powered-by');
  app.use((request, response, next) => {
    if (!/^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d{1,5})?$/i.test(request.get('host') ?? '')) {
      response.status(403).json({ error: 'LOCAL_HOST_REQUIRED' });
      return;
    }
    next();
  });
  app.use(express.json({ limit: '48kb' }));
  app.use('/api/proposals', (_request, response, next) => {
    response.set('cache-control', 'no-store');
    next();
  });
  app.get('/api/health', (_request, response) => response.json({ status: 'ok', simulationOnly: true, availableProviders }));
  registerWorkOrders(app, proposals, workOrders);
  registerAttachments(app, attachments);
  registerChat(app, proposals, workOrders, chats, availableProviders, undefined, attachments);
  app.post('/api/proposals', (request, response) => {
    const input = request.body?.request;
    if (typeof input !== 'string' || !input.trim() || input.length > 4000) {
      response.status(400).json({ error: 'REQUEST_REQUIRED', message: 'Enter a request of 1–4000 characters.' });
      return;
    }
    const brief = parseBrief(request.body?.brief);
    if (request.body?.brief !== undefined && !brief) {
      response.status(400).json({ error: 'INVALID_BRIEF' });
      return;
    }
    const proposal = compileTeamProposal(input, availableProviders);
    if (brief) proposal.brief = brief;
    response.json(proposals.save(proposal));
  });
  app.post('/api/proposals/templates/video-studio', (_request, response) => {
    const existing = proposals.all().find(proposal => proposal.preset === 'video_studio');
    if (existing) {
      response.json(existing);
      return;
    }
    const proposal = compileTeamProposal('Video Studio', availableProviders);
    proposal.preset = 'video_studio';
    proposal.brief = {
      input: 'Các clip nguồn và brief cho từng video.',
      output: 'Bản dựng nháp và bản video cuối.',
      approval: 'Duyệt storyboard và bản video cuối.',
    };
    response.status(201).json(proposals.save(proposal));
  });
  app.get('/api/proposals/recent', (_request, response) => response.json(proposals.recent()));
  app.get('/api/proposals/:id', (request, response) => {
    const proposal = proposals.get(request.params.id);
    if (!proposal) {
      response.status(404).json({ error: 'PROPOSAL_NOT_FOUND' });
      return;
    }
    response.json(proposal);
  });
  app.put(stepSourcePath, (request, response) => {
    const proposal = proposals.get(request.params.id);
    const index = stepIndex(request.params.index);
    const step = proposal?.steps[index];
    if (!proposal || !step) {
      response.status(404).json({ error: 'STEP_NOT_FOUND' });
      return;
    }
    const source = parseSkillSource(request.body);
    if (!source) {
      response.status(400).json({ error: 'INVALID_SKILL_SOURCE' });
      return;
    }
    const existing = step.skillSource;
    if (source.kind === 'github' && existing?.kind === 'github' && existing.url === source.url) {
      response.json(proposal);
      return;
    }
    const saved = saveStep(proposal, index, changeSkillSource(step, source));
    if (saved !== proposal) githubSearches.delete(sourceKey(proposal, index));
    response.json(saved);
  });
  app.post(`${stepSourcePath}/github/:action`, async (request, response) => {
    const proposal = proposals.get(request.params.id);
    const index = stepIndex(request.params.index);
    const step = proposal?.steps[index];
    if (!proposal || !step) {
      response.status(404).json({ error: 'STEP_NOT_FOUND' });
      return;
    }
    const key = sourceKey(proposal, index);
    const action = request.params.action;
    try {
      if (action === 'search') {
        const input: unknown = request.body?.url;
        if (input !== undefined && typeof input !== 'string') throw new GitHubSkillError(400, 'GITHUB_INVALID_LINK');
        const url = input?.trim() || undefined;
        const search = { url, candidates: [] as GitHubSkillCandidate[] };
        githubSearches.set(key, search);
        const candidates = await findGitHubSkills(fetchGitHub, proposal.domain, step.state, url);
        if (githubSearches.get(key) !== search) throw new GitHubSkillError(409, 'GITHUB_STALE_SEARCH');
        search.candidates = candidates;
        response.json({ candidates });
        return;
      }
      if (action !== 'preview' && action !== 'import') {
        response.status(404).json({ error: 'UNKNOWN_GITHUB_ACTION' });
        return;
      }
      const search = githubSearches.get(key);
      const candidate = search?.candidates.find(item => item.id === request.body?.candidateId);
      if (!search || !candidate) throw new GitHubSkillError(409, 'GITHUB_STALE_SEARCH');
      if (action === 'preview') {
        const preview = await readGitHubSkill(fetchGitHub, candidate);
        if (githubSearches.get(key) !== search) throw new GitHubSkillError(409, 'GITHUB_STALE_SEARCH');
        search.preview = preview;
        response.json(preview);
        return;
      }
      const preview = search.preview;
      if (preview?.id !== candidate.id) throw new GitHubSkillError(409, 'GITHUB_PREVIEW_REQUIRED');
      const source: SkillSource = { kind: 'github', status: 'pending_review', url: search.url, githubSkill: preview };
      response.json(saveStep(proposal, index, changeSkillSource(step, source)));
    } catch (error) {
      if (error instanceof GitHubSkillError) {
        response.status(error.status).json({ error: error.code });
        return;
      }
      throw error;
    }
  });
  app.post(`${stepPath}/skill-learning/:action`, (request, response) => {
    const proposal = proposals.get(request.params.id);
    const index = stepIndex(request.params.index);
    const step = proposal?.steps[index];
    if (!proposal || !step) {
      response.status(404).json({ error: 'STEP_NOT_FOUND' });
      return;
    }
    try {
      const updated = updateSkillLearning(step, request.params.action, request.body ?? {});
      const saved = saveStep(proposal, index, updated);
      if (step.skillSource !== updated.skillSource) githubSearches.delete(sourceKey(proposal, index));
      response.json(saved);
    } catch (error) {
      if (error instanceof SkillLearningError) {
        response.status(error.status).json({ error: error.code });
        return;
      }
      throw error;
    }
  });
  app.post('/api/simulations', (request, response) => {
    const proposal = proposals.get(request.body?.proposalId);
    if (!proposal) {
      response.status(404).json({ error: 'PROPOSAL_NOT_FOUND' });
      return;
    }
    const simulation = simulateRun(proposal);
    const index = proposal.steps.findIndex(step => step.skillId === 'video.execute');
    if (index !== -1) {
      const result = learnFromSimulation(proposal.steps[index]);
      simulation.captionCheck = { stepIndex: index, passed: result.passed };
      if (result.version !== undefined) {
        saveStep(proposal, index, result.step);
        simulation.skillUpdate = { stepIndex: index, version: result.version, applied: result.step.skillLearning?.activeVersion === result.version };
      }
    }
    response.json(simulation);
  });
  app.use((error: unknown, _request: express.Request, response: express.Response, _next: express.NextFunction) => {
    const invalid = error instanceof SyntaxError && 'body' in error;
    const tooLarge = error && typeof error === 'object' && 'type' in error && error.type === 'entity.too.large';
    if (invalid || tooLarge) {
      response.status(tooLarge ? 413 : 400).json({ error: 'INVALID_JSON' });
      return;
    }
    response.status(500).json({ error: 'LOCAL_STATE_UNAVAILABLE' });
  });
  return app;
}

async function start(): Promise<void> {
  const health = await discoverLocalProviders();
  const available = health.filter(item => item.status === 'available').map(item => item.provider);
  const proposalFile = resolve(process.env.AI_TEAM_OS_DATA_FILE ?? '.ai-team-os/proposals.json');
  const workFile = resolve(process.env.AI_TEAM_OS_WORK_FILE ?? '.ai-team-os/work-orders.json');
  const chatFile = resolve(process.env.AI_TEAM_OS_CHAT_FILE ?? '.ai-team-os/chat.json');
  const uploadDir = resolve(process.env.AI_TEAM_OS_UPLOAD_DIR ?? '.ai-team-os/uploads');
  const localFiles = [proposalFile, workFile, chatFile].map(normalizePath);
  const privatePaths = ['**/.ai-team-os/**', ...localFiles, ...localFiles.map(file => `${file}.*.tmp`), `${normalizePath(uploadDir)}/**`];
  const app = createApp(available, fetch, new ProposalStore(proposalFile),
    new LocalRecordStore<WorkOrder>(workFile), new LocalRecordStore<ChatThread>(chatFile), new AttachmentStore(uploadDir));
  const server = createServer(app);
  const webRoot = resolve('apps/web');
  const vite = await createViteServer({
    root: webRoot,
    configFile: resolve(webRoot, 'vite.config.ts'),
    server: {
      middlewareMode: true,
      hmr: { server },
      fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', ...privatePaths] },
      watch: { ignored: privatePaths },
    },
    appType: 'custom',
  });
  app.use(vite.middlewares);
  app.use(async (request, response, next) => {
    try {
      const template = await readFile(resolve(webRoot, 'index.html'), 'utf8');
      response.status(200).set({ 'content-type': 'text/html' }).end(await vite.transformIndexHtml(request.originalUrl, template));
    } catch (error) { next(error); }
  });
  const port = Number(process.env.PORT ?? 4173);
  server.listen(port, '127.0.0.1', () => {
    process.stdout.write(`AI Team OS simulation: http://127.0.0.1:${port}\n`);
    process.stdout.write(`Providers: ${health.map(item => `${item.provider}=${item.status}`).join(', ')}\n`);
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  start().catch(error => { process.stderr.write(`${error}\n`); process.exitCode = 1; });
}
