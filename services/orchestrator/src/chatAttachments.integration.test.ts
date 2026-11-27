import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { AttachmentStore } from './attachments.js';
import { LocalRecordStore, ProposalStore } from './proposalStore.js';
import { createApp } from './server.js';
import type { ChatAttachment, ChatBoard, ChatThread, ChatUpdate, TeamBlueprint, WorkOrder } from '../../../packages/contracts/src/index.js';

// A valid 1x1 PNG.
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const gif = Buffer.from('R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==', 'base64');

test('files are stored once, served safely and travel with messages into work', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'ai-team-attachments-'));
  const uploads = join(dir, 'uploads');
  const boot = async (withStore = true) => {
    const server = createServer(createApp([], fetch, new ProposalStore(join(dir, 'teams.json')),
      new LocalRecordStore<WorkOrder>(join(dir, 'orders.json')), new LocalRecordStore<ChatThread>(join(dir, 'chat.json')),
      withStore ? new AttachmentStore(uploads, 64 * 1024) : undefined));
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    assert(address && typeof address !== 'string');
    const base = `http://127.0.0.1:${address.port}/api`;
    const send = async <T>(path: string, body?: object, status = 200) => {
      const response = await fetch(base + path, body === undefined ? {} : {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
      });
      assert.equal(response.status, status, `${path} ${await response.clone().text()}`);
      return await response.json() as T;
    };
    const upload = (bytes: Buffer, type = 'image/png') => fetch(`${base}/chat/attachments`, {
      method: 'POST', headers: { 'content-type': type }, body: new Uint8Array(bytes),
    });
    let closed = false;
    const close = () => closed ? Promise.resolve() : new Promise<void>(resolve => { closed = true; server.closeAllConnections(); server.close(() => resolve()); });
    return { base, send, upload, close };
  };
  let api: Awaited<ReturnType<typeof boot>> | undefined;
  try {
    api = await boot();
    const first = await api.upload(png);
    assert.equal(first.status, 201);
    const image = await first.json() as ChatAttachment;
    assert.match(image.id, /^[a-f0-9]{64}$/);
    assert.equal(image.type, 'image/png');
    const again = await (await api.upload(png)).json() as ChatAttachment;
    assert.equal(again.id, image.id, 'the same picture keeps one id');
    assert.equal((await readdir(uploads)).length, 1, 'and one file');
    assert.equal(image.kind, 'image');

    // Any file can be sent, but only verified images and videos are shown inside the app.
    const svg = await (await api.upload(Buffer.from('<svg onload="alert(1)"/>'), 'image/png')).json() as ChatAttachment;
    assert.equal(svg.kind, 'file', 'an SVG pretending to be a PNG is stored as a plain file');
    const page = await (await api.upload(Buffer.from('<html><script>alert(1)</script></html>'), 'text/html')).json() as ChatAttachment;
    assert.equal(page.kind, 'file');
    const download = await fetch(`${api.base}/chat/attachments/${page.id}?name=${encodeURIComponent('trang lạ.html')}`);
    assert.equal(download.headers.get('content-type'), 'application/octet-stream');
    const disposition = download.headers.get('content-disposition') ?? '';
    assert.ok(disposition.startsWith('attachment;') && disposition.includes("filename*=UTF-8''trang%20l%E1%BA%A1.html"), disposition);
    assert.match(await download.text(), /<script>/);
    const video = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypmp42'), Buffer.alloc(200, 1)]);
    const clip = await (await api.upload(video, 'application/octet-stream')).json() as ChatAttachment;
    assert.deepEqual([clip.kind, clip.type], ['video', 'video/mp4']);
    const part = await fetch(`${api.base}/chat/attachments/${clip.id}`, { headers: { range: 'bytes=4-11' } });
    assert.equal(part.status, 206);
    assert.equal(part.headers.get('content-range'), `bytes 4-11/${video.length}`);
    assert.equal(Buffer.from(await part.arrayBuffer()).toString('latin1'), 'ftypmp42');
    assert.equal((await fetch(`${api.base}/chat/attachments/${clip.id}`, { headers: { range: 'bytes=9999-' } })).status, 416);
    assert.equal((await api.upload(Buffer.alloc(0), 'text/plain')).status, 400);
    // The test store caps files at 64 KB to exercise the limit without sending 50 MB.
    assert.equal((await api.upload(Buffer.alloc(64 * 1024 + 1, 0xff), 'application/zip')).status, 413);
    const disguised = await (await api.upload(gif, 'image/png')).json() as ChatAttachment;
    assert.equal(disguised.type, 'image/gif', 'the type comes from the bytes, not the header');

    const served = await fetch(`${api.base}/chat/attachments/${image.id}`);
    assert.equal(served.status, 200);
    assert.equal(served.headers.get('content-type'), 'image/png');
    assert.equal(served.headers.get('x-content-type-options'), 'nosniff');
    assert.match(served.headers.get('content-security-policy') ?? '', /sandbox/);
    assert.deepEqual(Buffer.from(await served.arrayBuffer()), png);
    assert.equal((await fetch(`${api.base}/chat/attachments/..%2F..%2Fchat.json`)).status, 404);
    assert.equal((await fetch(`${api.base}/chat/attachments/${'0'.repeat(64)}`)).status, 404);

    const dev = await api.send<TeamBlueprint>('/proposals', { request: 'Dev · review code' });
    const builder = `${dev.id}:builder`;
    const group = await api.send<ChatThread>('/chat/threads', { title: 'Thiết kế', memberIds: ['coordinator', builder] }, 201);
    const path = `/chat/threads/${group.id}/messages`;
    const picture = await api.send<ChatUpdate>(path, { id: 'p1', text: '', inputs: [], attachments: [{ id: image.id, name: 'màn hình\n../lỗi.png' }] });
    const saved = picture.thread.messages.find(item => item.messageId === 'p1')!;
    assert.equal(saved.text, '');
    assert.match(saved.outcome?.kind === 'note' ? saved.outcome.text : '', /Đã nhận 1 ảnh/);
    await api.send(`${path}/p1/action`, { kind: 'assign', memberId: builder, stepIndex: 2 }, 400);
    assert.deepEqual(saved.attachments, [{ id: image.id, type: 'image/png', size: png.length, kind: 'image', name: 'màn hình.._lỗi.png' }]);
    await api.send(path, { id: 'p1', text: '', inputs: [], attachments: [{ id: image.id, name: 'x' }] });
    await api.send(path, { id: 'p1', text: '', inputs: [], attachments: [] }, 400);
    await api.send(path, { id: 'p2', text: 'Ảnh lỗi', inputs: [], attachments: [{ id: 'f'.repeat(64), name: 'x' }] }, 400);
    await api.send(path, { id: 'p3', text: 'Nhiều ảnh', inputs: [], attachments: Array.from({ length: 11 }, () => ({ id: image.id, name: 'x' })) }, 400);
    await api.send(path, { id: 'p4', text: '', inputs: [], attachments: [{ id: image.id, name: 'x' }],
      action: { kind: 'assign', memberId: builder, stepIndex: 2 } }, 400);

    const assigned = await api.send<ChatUpdate>(path, { id: 'p5', text: 'Sửa nút như trong ảnh', inputs: ['brief.md'],
      attachments: [{ id: image.id, name: 'nut.png' }], action: { kind: 'assign', memberId: builder, stepIndex: 2 } });
    const order = assigned.orders.find(item => item.chat?.messageId === 'p5')!;
    assert.deepEqual(order.attempts[0].inputs, ['brief.md', `attachment:${image.id}:image nut.png`]);

    await api.close();
    api = await boot();
    const board = await api.send<ChatBoard>('/chat');
    assert.equal(board.threads.find(item => item.id === group.id)?.messages.find(item => item.messageId === 'p1')?.attachments?.[0].id, image.id);
    assert.equal((await fetch(`${api.base}/chat/attachments/${image.id}`)).status, 200);
    await api.close();

    api = await boot(false);
    assert.equal((await api.upload(png)).status, 503);
    await api.close();
  } finally {
    await api?.close();
    await rm(dir, { recursive: true, force: true });
  }
});
