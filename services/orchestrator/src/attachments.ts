import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import express from 'express';
import type { Express, NextFunction, Request, Response } from 'express';
import type { ChatAttachment } from '../../../packages/contracts/src/index.js';

export const maxAttachmentBytes = 50 * 1024 * 1024;
export const maxAttachmentsPerMessage = 10;

/** Only these, confirmed by their file signature, are shown inside the app. Everything else is download-only. */
const previewable = {
  png: { type: 'image/png', kind: 'image' }, jpg: { type: 'image/jpeg', kind: 'image' },
  gif: { type: 'image/gif', kind: 'image' }, webp: { type: 'image/webp', kind: 'image' },
  mp4: { type: 'video/mp4', kind: 'video' }, mov: { type: 'video/quicktime', kind: 'video' },
  webm: { type: 'video/webm', kind: 'video' },
} as const;
type Extension = keyof typeof previewable | 'bin';
const extensions: Extension[] = [...Object.keys(previewable) as (keyof typeof previewable)[], 'bin'];

function describeExtension(extension: Extension): Pick<ChatAttachment, 'type' | 'kind'> {
  return extension === 'bin' ? { type: 'application/octet-stream', kind: 'file' } : { ...previewable[extension] };
}

export class AttachmentError extends Error {
  constructor(readonly status: number, readonly code: string) { super(code); }
}

/** Reads the real type from the file signature; the declared Content-Type and the file name are not trusted. */
function detect(bytes: Buffer): Extension {
  const ascii = (start: number, end: number) => bytes.subarray(start, end).toString('latin1');
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpg';
  if (bytes.length >= 6 && /^GIF8[79]a$/.test(ascii(0, 6))) return 'gif';
  if (bytes.length >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'webp';
  if (bytes.length >= 12 && ascii(4, 8) === 'ftyp') return ascii(8, 12) === 'qt  ' ? 'mov' : 'mp4';
  if (bytes.length >= 4 && bytes.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))) return 'webm';
  return 'bin';
}

/**
 * Files live on disk under a content hash, so sending the same file twice (a retry, a second tab)
 * returns the same id and stores one copy.
 */
export class AttachmentStore {
  constructor(private readonly directory: string, readonly maxBytes = maxAttachmentBytes) {}

  private locate(id: string) {
    if (!/^[a-f0-9]{64}$/.test(id)) return;
    for (const extension of extensions) {
      const file = join(this.directory, `${id}.${extension}`);
      if (existsSync(file)) return { file, extension, size: statSync(file).size };
    }
  }

  put(bytes: Buffer): Omit<ChatAttachment, 'name'> {
    if (!bytes.length) throw new AttachmentError(400, 'CHAT_ATTACHMENT_EMPTY');
    if (bytes.length > this.maxBytes) throw new AttachmentError(413, 'CHAT_ATTACHMENT_TOO_LARGE');
    const id = createHash('sha256').update(bytes).digest('hex');
    const existing = this.locate(id);
    if (existing) return { id, size: existing.size, ...describeExtension(existing.extension) };
    const extension = detect(bytes);
    mkdirSync(this.directory, { recursive: true });
    const file = join(this.directory, `${id}.${extension}`);
    const temporary = `${file}.${randomUUID()}.tmp`;
    try {
      writeFileSync(temporary, bytes, { flag: 'wx', mode: 0o600 });
      renameSync(temporary, file);
    } catch (error) {
      try { unlinkSync(temporary); } catch { /* The temporary file may not exist. */ }
      throw error;
    }
    return { id, size: bytes.length, ...describeExtension(extension) };
  }

  describe(id: string): Omit<ChatAttachment, 'name'> | undefined {
    const found = this.locate(id);
    return found && { id, size: found.size, ...describeExtension(found.extension) };
  }

  find(id: string) {
    const found = this.locate(id);
    return found && { ...found, ...describeExtension(found.extension) };
  }
}

export function cleanAttachmentName(value: unknown) {
  const name = typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]/g, '').replace(/[\\/]/g, '_').trim() : '';
  return (name || 'tệp').slice(0, 120);
}

function contentDisposition(kind: 'inline' | 'attachment', name: string) {
  const ascii = name.normalize('NFD').replace(/[^\x20-\x7e]/g, '').replace(/["\\]/g, '_') || 'file';
  return `${kind}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}

/** Registered before the Chat routes so file bodies are not rejected by the JSON-only Chat guard. */
export function registerAttachments(app: Express, store: AttachmentStore | undefined) {
  const path = '/api/chat/attachments';
  const available = () => {
    if (!store) throw new AttachmentError(503, 'CHAT_ATTACHMENTS_UNAVAILABLE');
    return store;
  };
  app.post(path, express.raw({ type: () => true, limit: store?.maxBytes ?? maxAttachmentBytes }), (request, response) => {
    if (!Buffer.isBuffer(request.body)) throw new AttachmentError(400, 'CHAT_ATTACHMENT_EMPTY');
    response.set('cache-control', 'no-store').status(201).json(available().put(request.body));
  });
  app.get(`${path}/:id`, (request, response) => {
    const found = available().find(request.params.id);
    if (!found) throw new AttachmentError(404, 'CHAT_ATTACHMENT_NOT_FOUND');
    const name = cleanAttachmentName(request.query.name);
    // Anything that is not a verified image or video is sent as an opaque download, so an uploaded
    // HTML or SVG file can never run inside the app's origin.
    const inline = found.kind !== 'file';
    response.set({
      'content-type': found.type,
      'content-disposition': contentDisposition(inline ? 'inline' : 'attachment', name),
      'x-content-type-options': 'nosniff',
      'content-security-policy': "default-src 'none'; sandbox",
      'cache-control': 'private, max-age=31536000, immutable',
      'cross-origin-resource-policy': 'same-origin',
      'accept-ranges': 'bytes',
    });
    const range = /^bytes=(\d*)-(\d*)$/.exec(String(request.headers.range ?? ''));
    if (range && (range[1] || range[2])) {
      const start = range[1] ? Number(range[1]) : Math.max(found.size - Number(range[2]), 0);
      const end = range[1] && range[2] ? Math.min(Number(range[2]), found.size - 1) : found.size - 1;
      if (start > end || start >= found.size) {
        response.status(416).set('content-range', `bytes */${found.size}`).end();
        return;
      }
      response.status(206).set({ 'content-range': `bytes ${start}-${end}/${found.size}`, 'content-length': String(end - start + 1) });
      createReadStream(found.file, { start, end }).pipe(response);
      return;
    }
    response.set('content-length', String(found.size));
    createReadStream(found.file).pipe(response);
  });
  app.use(path, (error: unknown, _request: Request, response: Response, next: NextFunction) => {
    if (error instanceof AttachmentError) {
      response.status(error.status).json({ error: error.code });
      return;
    }
    if (error && typeof error === 'object' && 'type' in error && error.type === 'entity.too.large') {
      response.status(413).json({ error: 'CHAT_ATTACHMENT_TOO_LARGE' });
      return;
    }
    next(error);
  });
}
