import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { createApp } from './server.js';

test('API creates a video proposal and a simulation without execution', async () => {
  const server = createServer(createApp(['codex']));
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('NO_ADDRESS');
    const base = `http://127.0.0.1:${address.port}`;
    const proposalResponse = await fetch(`${base}/api/proposals`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ request: 'Tạo hệ thống edit video từ footage đến bản final' }) });
    assert.equal(proposalResponse.status, 200);
    const proposal = await proposalResponse.json() as { id: string; strategy: string; simulationOnly: boolean };
    assert.equal(proposal.simulationOnly, true);
    const runResponse = await fetch(`${base}/api/simulations`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ proposalId: proposal.id }) });
    assert.equal(runResponse.status, 200);
    const run = await runResponse.json() as { status: string; events: unknown[] };
    assert.equal(run.status, 'simulated');
    assert.ok(run.events.length > 0);
  } finally {
    server.close();
  }
});

test('GitHub search previews a pinned public skill and imports it as a proposal source', async () => {
  const markdown = [
    '---', 'name: video-editing', 'description: >-', '  Review a video draft',
    '  against its export settings.', '---', '# Review a draft', '<script>example</script>',
  ].join('\n');
  const sha = createHash('sha1').update(`blob ${Buffer.byteLength(markdown)}\0`).update(markdown).digest('hex');
  const invalidSha = 'a'.repeat(40);
  const file = { path: 'skills/video-editing/SKILL.md', mode: '100644', type: 'blob', sha, size: Buffer.byteLength(markdown) };
  const calls: string[] = [];
  let rateLimited = false;
  const github: typeof fetch = async (input, options) => {
    const url = new URL(String(input));
    assert.equal(url.origin, 'https://api.github.com');
    assert.equal(options?.redirect, 'error');
    assert.equal(url.href.includes('PrivateProjectName'), false);
    calls.push(url.pathname);
    if (url.pathname === '/search/repositories') {
      assert.match(url.searchParams.get('q') ?? '', /video/);
      if (rateLimited) return Response.json({}, { status: 429 });
      return Response.json({ items: [{ full_name: 'example/public-skills' }] });
    }
    if (url.pathname === '/repos/remotion-dev/skills/git/trees/HEAD') return Response.json({}, { status: 503 });
    if (url.pathname === '/repos/example/public-skills/git/trees/HEAD' || url.pathname === '/repos/example/public-skills/git/trees/feature%2Fvideo') {
      return Response.json({ tree: [
        file,
        { ...file, path: 'skills/video-symlink/SKILL.md', mode: '120000' },
        { ...file, path: 'skills/video-review/SKILL.md', sha: invalidSha },
      ] });
    }
    if (url.pathname.endsWith(`/git/blobs/${sha}`)) {
      return Response.json({ sha, encoding: 'base64', content: Buffer.from(markdown).toString('base64') });
    }
    if (url.pathname.endsWith(`/git/blobs/${invalidSha}`)) {
      return Response.json({ sha: invalidSha, encoding: 'base64', content: 'bm90IGEgc2tpbGw=' });
    }
    return Response.json({}, { status: 404 });
  };
  const server = createServer(createApp([], github));
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('NO_ADDRESS');
    const base = `http://127.0.0.1:${address.port}/api`;
    const send = (path: string, body: object, method = 'POST') => fetch(`${base}${path}`, {
      method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    });
    const created = await send('/proposals', { request: 'Edit video for PrivateProjectName' });
    const proposal = await created.json();
    const step = (index: number) => `/proposals/${proposal.id}/steps/${index}/skill-source`;
    const githubStep = `${step(3)}/github`;
    assert.equal((await send(`${githubStep}/search`, { url: 'https://evil.test/user/repo' })).status, 400);
    assert.equal(calls.length, 0);

    const searched = await send(`${githubStep}/search`, {});
    assert.equal(searched.status, 200);
    const { candidates } = await searched.json();
    assert.equal(candidates.length, 2);
    const candidateId = candidates.find((candidate: { sha: string }) => candidate.sha === sha).id;
    const invalidId = candidates.find((candidate: { sha: string }) => candidate.sha === invalidSha).id;
    assert.equal((await send(`${githubStep}/import`, { candidateId })).status, 409);
    assert.equal((await send(`${step(6)}/github/preview`, { candidateId })).status, 409);
    assert.equal((await send(`${githubStep}/preview`, { candidateId: invalidId })).status, 422);
    const previewResponse = await send(`${githubStep}/preview`, { candidateId });
    assert.equal(previewResponse.status, 200);
    const preview = await previewResponse.json();
    assert.equal(preview.content, markdown);
    assert.equal(preview.description, 'Review a video draft against its export settings.');
    const imported = await send(`${githubStep}/import`, { candidateId, content: 'client replacement' });
    assert.equal(imported.status, 200);
    const saved = await imported.json();
    assert.deepEqual(saved.steps[3].skillSource, { kind: 'github', status: 'pending_review', githubSkill: preview });
    const repeatedSave = await send(step(3), { kind: 'github' }, 'PUT');
    assert.deepEqual((await repeatedSave.json()).steps[3].skillSource, saved.steps[3].skillSource);
    assert.equal(saved.steps[3].skillId, 'video.execute');
    const simulated = await (await send('/simulations', { proposalId: proposal.id })).json();
    assert.equal(simulated.events.length, 7);
    assert.equal(simulated.events[3].skillId, 'video.execute');
    assert.deepEqual(simulated.skillUpdate, { stepIndex: 3, version: 2, applied: false });
    const design = await (await fetch(`${base}/proposals/${proposal.id}`)).json();
    assert.equal(design.steps[3].skillLearning.versions[0].origin.githubSkill.sha, sha);

    const url = 'https://github.com/example/public-skills/blob/feature/video/skills/video-editing/SKILL.md';
    const direct = await send(`${githubStep}/search`, { url });
    assert.equal(direct.status, 200);
    const directCandidates = (await direct.json()).candidates;
    assert.equal(directCandidates.length, 1);
    const directId = directCandidates[0].id;
    assert.equal((await send(`${githubStep}/preview`, { candidateId: directId })).status, 200);
    assert.equal((await send(step(3), { kind: 'built_in' }, 'PUT')).status, 200);
    assert.equal((await send(`${githubStep}/import`, { candidateId: directId })).status, 409);
    const restore = await send(`/proposals/${proposal.id}/steps/3/skill-learning/restore`, { version: 1, expectedActiveVersion: 3 });
    assert.equal(restore.status, 200);
    assert.equal((await restore.json()).steps[3].skillSource.githubSkill.sha, sha);
    rateLimited = true;
    const throttled = await send(`${githubStep}/search`, {});
    assert.equal(throttled.status, 429);
    assert.deepEqual(await throttled.json(), { error: 'GITHUB_RATE_LIMIT' });
  } finally {
    server.close();
  }
});

test('API rejects invalid input', async () => {
  const server = createServer(createApp([]));
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('NO_ADDRESS');
    const response = await fetch(`http://127.0.0.1:${address.port}/api/proposals`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ request: '' }) });
    assert.equal(response.status, 400);
  } finally { server.close(); }
});

test('skill sources are saved by step and simulations report the internal skill', async () => {
  const server = createServer(createApp([]));
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('NO_ADDRESS');
    const base = `http://127.0.0.1:${address.port}/api`;
    const send = (path: string, method: string, body: object) => fetch(`${base}${path}`, {
      method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    });
    const brief = { input: 'Clips', output: 'A short video', approval: 'Approve final' };
    const created = await send('/proposals', 'POST', { request: 'Edit video', brief });
    assert.equal(created.status, 200);
    const proposal = await created.json();
    assert.deepEqual(proposal.brief, brief);
    assert.equal(proposal.steps.length, 7);
    assert.deepEqual(proposal.steps[2].skillSource, { kind: 'built_in', status: 'available' });
    assert.equal(proposal.steps[2].skillId, proposal.steps[6].skillId);

    const stepPath = (index: number) => `/proposals/${proposal.id}/steps/${index}/skill-source`;
    const custom = { kind: 'custom', description: 'Check the storyboard against the brief.' };
    const github = { kind: 'github', url: 'https://github.com/example/skills/tree/main/video' };
    assert.equal((await send(stepPath(6), 'PUT', { kind: 'github', url: 'https://github.com.evil.test/example/skills' })).status, 400);
    assert.equal((await send(stepPath(6), 'PUT', { kind: 'github', url: 'https://user:secret@github.com/example/skills' })).status, 400);
    assert.equal((await send(stepPath(6), 'PUT', { kind: 'custom', description: ' ', status: 'available' })).status, 400);
    assert.equal((await send(stepPath(7), 'PUT', github)).status, 404);
    assert.equal((await send(stepPath(2), 'PUT', custom)).status, 200);
    const updated = await send(stepPath(6), 'PUT', { ...github, status: 'available', skillId: 'external.skill' });
    assert.equal(updated.status, 200);
    const saved = await updated.json();
    assert.deepEqual(saved.steps[2].skillSource, { ...custom, status: 'pending_review' });
    assert.deepEqual(saved.steps[6].skillSource, { ...github, status: 'pending_review' });
    const searchLater = await send(stepPath(0), 'PUT', { kind: 'github' });
    assert.equal(searchLater.status, 200);
    assert.deepEqual((await searchLater.json()).steps[0].skillSource, { kind: 'github', status: 'pending_review' });

    const ran = await send('/simulations', 'POST', { proposalId: proposal.id });
    assert.equal(ran.status, 200);
    const simulation = await ran.json();
    assert.equal(simulation.events.length, 7);
    assert.deepEqual(simulation.events.map((event: { skillId: string }) => event.skillId),
      proposal.steps.map((stage: { skillId: string }) => stage.skillId));
    assert.equal(simulation.events.filter((event: { reasonCode: string }) => event.reasonCode === 'HUMAN_GATE_SIMULATED').length, 2);

    const reset = await send(stepPath(2), 'PUT', { kind: 'built_in' });
    assert.equal(reset.status, 200);
    assert.deepEqual((await reset.json()).steps[2].skillSource, { kind: 'built_in', status: 'available' });
    assert.equal((await send('/proposals', 'POST', { request: 'Edit video', brief: { input: [] } })).status, 400);
  } finally {
    server.close();
  }
});
