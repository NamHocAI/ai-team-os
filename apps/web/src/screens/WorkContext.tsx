import type { ChatWorkAddition, WorkHandoff } from '../../../../packages/contracts/src/index.js';
import { ChatAttachments, parseAttachmentRef } from './ChatAttachments.js';

export function InputReferences({ inputs }: { inputs: string[] }) {
  const files = inputs.flatMap(input => parseAttachmentRef(input) ?? []);
  const links = inputs.filter(input => !parseAttachmentRef(input));
  if (inputs.length === 0) return null;
  return <div className="chat-references">
    {links.length > 0 && <><strong>Tham chiếu đầu vào</strong>
      <ul>{links.map((input, index) => <li key={index}>{input}</li>)}</ul></>}
    {files.length > 0 && <><strong>Tệp đính kèm</strong><ChatAttachments items={files} /></>}
  </div>;
}

export function WorkAdditions({ additions }: { additions: ChatWorkAddition[] }) {
  if (!additions.length) return null;
  return <div className="chat-additions"><strong>Yêu cầu bổ sung</strong>
    <ul>{additions.map(item => <li key={item.messageId}><p>{item.text}</p><InputReferences inputs={item.inputs} /></li>)}</ul>
  </div>;
}

export function HandoffContext({ handoff }: { handoff: WorkHandoff }) {
  const source = handoff.fromStage ?? 'Dev';
  return <div className="chat-handoff">
    <h4>Bàn giao nội bộ từ {source}</h4>
    <strong>Kết quả {handoff.fromStage ? 'nhận được' : 'Dev'}</strong>
    <p>{handoff.result}</p>
    {handoff.deliverables?.length ? <div className="chat-handoff-files">
      <strong>Tệp bàn giao</strong>
      <ChatAttachments items={handoff.deliverables.flatMap(item => parseAttachmentRef(item) ?? [])} />
    </div> : null}
    <details>
      <summary>Brief và tham chiếu {handoff.fromStage ? 'của công đoạn trước' : 'của Dev'}</summary>
      <p>{handoff.request}</p>
      <InputReferences inputs={handoff.inputs} />
      <WorkAdditions additions={handoff.additions} />
    </details>
    {handoff.earlier?.length ? <details>
      <summary>Đồng đội đã làm trước đó ({handoff.earlier.length})</summary>
      <ol className="chat-handoff-chain">{handoff.earlier.map(item => <li key={item.fromOrderId}>
        <strong>{item.fromStage ?? 'Công đoạn trước'}</strong><p>{item.result}</p>
        <ChatAttachments items={(item.deliverables ?? []).flatMap(ref => parseAttachmentRef(ref) ?? [])} />
      </li>)}</ol>
    </details> : null}
  </div>;
}
