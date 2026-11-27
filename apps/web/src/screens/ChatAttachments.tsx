import { useEffect, useRef, useState } from 'react';
import type { ChatAttachment } from '../../../../packages/contracts/src/index.js';

export const maxFileBytes = 50 * 1024 * 1024;
export const maxFiles = 10;

type Kind = ChatAttachment['kind'];
type Shown = { id: string; name: string; kind: Kind; size?: number };
export type PendingFile = { key: string; file: File; url: string; uploaded?: ChatAttachment };

export function attachmentUrl(id: string, name?: string) {
  return `/api/chat/attachments/${id}${name ? `?name=${encodeURIComponent(name)}` : ''}`;
}

/** Work inputs carry files as "attachment:<sha256>:<kind> <name>"; older image refs have no kind. */
export function parseAttachmentRef(input: string): Shown | undefined {
  const match = input.match(/^attachment:([a-f0-9]{64})(?::(image|video|file))?(?: (.*))?$/);
  return match ? { id: match[1], kind: (match[2] as Kind | undefined) ?? 'image', name: match[3] || 'tệp' } : undefined;
}

export function sizeLabel(bytes: number) {
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

const fileIcons: [RegExp, string][] = [
  [/\.(pdf)$/i, '📕'], [/\.(docx?|odt|rtf|txt|md)$/i, '📝'], [/\.(xlsx?|csv|ods)$/i, '📊'],
  [/\.(pptx?|key|odp)$/i, '📽'], [/\.(zip|rar|7z|tar|gz)$/i, '🗜'], [/\.(mp3|wav|m4a|aac|ogg|flac)$/i, '🎵'],
  [/\.(mp4|mov|webm|mkv|avi)$/i, '🎬'], [/\.(png|jpe?g|gif|webp|svg|heic|bmp)$/i, '🖼'],
];

export function fileIcon(name: string) {
  return fileIcons.find(([pattern]) => pattern.test(name))?.[1] ?? '📄';
}

/** The browser's guess for a file still waiting to be sent; the server decides the real kind from its bytes. */
function pendingKind(file: File): Kind {
  if (/^image\/(png|jpeg|gif|webp)$/.test(file.type)) return 'image';
  if (/^video\/(mp4|quicktime|webm)$/.test(file.type)) return 'video';
  return 'file';
}

export function ChatAttachments({ items }: { items: Shown[] }) {
  const [open, setOpen] = useState<Shown | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  const images = items.filter(item => item.kind === 'image');
  const videos = items.filter(item => item.kind === 'video');
  const files = items.filter(item => item.kind === 'file');

  useEffect(() => {
    const element = dialog.current;
    if (open && element && !element.open) element.showModal();
  }, [open]);

  if (!items.length) return null;
  return <div className="chat-attachments">
    {images.length > 0 && <ul className={`chat-images count-${Math.min(images.length, 4)}`} aria-label={`${images.length} ảnh`}>
      {images.map(image => <li key={image.id}>
        <button type="button" aria-label={`Xem lớn ${image.name}`} onClick={event => { opener.current = event.currentTarget; setOpen(image); }}>
          <img src={attachmentUrl(image.id)} alt={image.name} loading="lazy" decoding="async" />
        </button>
      </li>)}
    </ul>}
    {videos.map(video => <figure key={video.id} className="chat-video">
      <video src={attachmentUrl(video.id)} controls preload="metadata" playsInline aria-label={video.name} />
      <figcaption>🎬 {video.name}{video.size ? ` · ${sizeLabel(video.size)}` : ''}</figcaption>
    </figure>)}
    {files.length > 0 && <ul className="chat-files" aria-label={`${files.length} tệp`}>
      {files.map(file => <li key={file.id}>
        <a href={attachmentUrl(file.id, file.name)} download={file.name}>
          <span aria-hidden="true">{fileIcon(file.name)}</span>
          <span><strong>{file.name}</strong><small>{file.size ? `${sizeLabel(file.size)} · ` : ''}Tải về</small></span>
        </a>
      </li>)}
    </ul>}
    {open && <dialog ref={dialog} className="chat-lightbox" aria-label={open.name}
      onClose={() => { setOpen(null); opener.current?.focus(); }}
      onClick={event => { if (event.target === event.currentTarget) event.currentTarget.close(); }}>
      <figure>
        <img src={attachmentUrl(open.id)} alt={open.name} />
        <figcaption>{open.name}</figcaption>
      </figure>
      <button type="button" className="chat-icon-button chat-lightbox-close" aria-label="Đóng ảnh" autoFocus
        onClick={() => dialog.current?.close()}>×</button>
    </dialog>}
  </div>;
}

export function PendingFiles({ files, busy, onRemove }: {
  files: PendingFile[]; busy: boolean; onRemove: (key: string) => void;
}) {
  if (!files.length) return null;
  return <ul className="chat-pending-images" aria-label="Tệp sẽ gửi">
    {files.map(item => {
      const name = item.file.name || 'tệp dán';
      const kind = pendingKind(item.file);
      return <li key={item.key}>
        {kind === 'image' ? <img src={item.url} alt="" />
          : <span className="chat-pending-icon" aria-hidden="true">{kind === 'video' ? '🎬' : fileIcon(name)}</span>}
        <span><strong>{name}</strong><small>{sizeLabel(item.file.size)}</small></span>
        <button type="button" className="chat-pending-remove" disabled={busy} aria-label={`Bỏ tệp ${name}`}
          onClick={() => onRemove(item.key)}>×</button>
      </li>;
    })}
  </ul>;
}
