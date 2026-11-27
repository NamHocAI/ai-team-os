import type { ReactNode } from 'react';

/**
 * Role-based agent portraits. Each role has its own colour, head shape, accessory and job badge,
 * so agents stay recognisable at 18 px in a group cluster as well as at 80 px in a profile.
 */
export type AgentKind =
  | 'coordinator' | 'researcher' | 'strategist' | 'writer' | 'channel'
  | 'editor' | 'builder' | 'reviewer' | 'planner' | 'agent';

type Shape = 'round' | 'squircle' | 'bean' | 'tall' | 'shield';
type KindStyle = { label: string; color: string; shape: Shape; badge: ReactNode; accessory?: ReactNode };

const stroke = { fill: 'none', stroke: '#fff', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

const kinds: Record<AgentKind, KindStyle> = {
  coordinator: {
    label: 'Điều phối', color: '#e38b78', shape: 'round',
    badge: <path d="M0 -4.6 1.35 -1.4 4.6 -1.2 2.1 1 2.9 4.3 0 2.5 -2.9 4.3 -2.1 1 -4.6 -1.2 -1.35 -1.4Z" fill="#fff" />,
    accessory: <g><path d="M24 4v4" stroke="#8a5246" strokeWidth="1.6" strokeLinecap="round" /><circle cx="24" cy="3.6" r="2.4" fill="#f6c453" stroke="#8a5246" strokeWidth="1.2" /></g>,
  },
  researcher: {
    label: 'Nghiên cứu', color: '#6fa9c4', shape: 'squircle',
    badge: <g {...stroke}><circle cx="-0.8" cy="-0.8" r="2.8" /><path d="M1.3 1.3 3.8 3.8" /></g>,
    accessory: <g fill="none" stroke="#3f5f6e" strokeWidth="1.5"><circle cx="17" cy="23" r="5" /><circle cx="31" cy="23" r="5" /><path d="M22 23h4" /></g>,
  },
  strategist: {
    label: 'Chiến lược', color: '#a98fdc', shape: 'bean',
    badge: <g {...stroke}><circle r="3.6" /><circle r="1.4" fill="#fff" /></g>,
    accessory: <g fill="#7d63b5"><path d="M9 13c2-8 28-8 30 0-9-3-21-3-30 0Z" /><circle cx="27" cy="5.6" r="2.2" /></g>,
  },
  writer: {
    label: 'Nội dung', color: '#e3b54d', shape: 'squircle',
    badge: <g {...stroke}><path d="M-3.4 3.4 -2.8 0.8 2 -4 4 -2 -0.8 2.8Z" /><path d="M0.6 -2.6 2.6 -0.6" /></g>,
    accessory: <g><path d="M34 6 39 13" stroke="#8a6a1f" strokeWidth="2.4" strokeLinecap="round" /><path d="M38.2 11.9 40 15" stroke="#3e3a35" strokeWidth="2.4" strokeLinecap="round" /></g>,
  },
  channel: {
    label: 'Kênh', color: '#5fb89b', shape: 'round',
    badge: <g {...stroke}><path d="M-3.8 -1.2v2.4h1.6l3.6 2.6v-7.6l-3.6 2.6Z" /><path d="M2.6 -1.6c.8.9.8 2.3 0 3.2" /></g>,
    accessory: <g><path d="M8.5 24c0-12 31-12 31 0" fill="none" stroke="#3d7e69" strokeWidth="2.6" strokeLinecap="round" /><rect x="5" y="20" width="6" height="10" rx="3" fill="#3d7e69" /><rect x="37" y="20" width="6" height="10" rx="3" fill="#3d7e69" /><path d="M8 29c0 5 4 7 9 7" fill="none" stroke="#3d7e69" strokeWidth="1.6" strokeLinecap="round" /><circle cx="18" cy="36" r="1.8" fill="#3d7e69" /></g>,
  },
  editor: {
    label: 'Dựng video', color: '#e083a3', shape: 'tall',
    badge: <g {...stroke}><rect x="-4" y="-1.6" width="8" height="5.4" rx="0.8" /><path d="M-4 -1.6 3.4 -4.2M-1.4 -2.5l1.2 1.6M1.4 -3.5l1.2 1.6" /></g>,
    accessory: <rect x="13" y="6" width="22" height="5" rx="2" fill="#4a3a42" />,
  },
  builder: {
    label: 'Triển khai', color: '#6f93d6', shape: 'squircle',
    badge: <g {...stroke}><path d="M-1.6 -3.2 -4 0l2.4 3.2M1.6 -3.2 4 0 1.6 3.2" /></g>,
    accessory: <g stroke="#a5822a" strokeWidth="1.2"><path d="M11 15c0-11 26-11 26 0Z" fill="#f2c94c" /><rect x="8" y="14" width="32" height="3.6" rx="1.8" fill="#e6b93a" /><path d="M24 5v9" fill="none" /></g>,
  },
  reviewer: {
    label: 'Kiểm định', color: '#8aa46a', shape: 'shield',
    badge: <g {...stroke}><path d="M0 -4.2 3.6 -2.8v2.4C3.6 2 2 3.6 0 4.4-2 3.6-3.6 2-3.6-.4v-2.4Z" /><path d="M-1.6 0 -.3 1.3 1.8-1.2" /></g>,
    accessory: <path d="M18 10.5 22.5 15 30 8" fill="none" stroke="#4e6237" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />,
  },
  planner: {
    label: 'Lập kế hoạch', color: '#ec9f6c', shape: 'round',
    badge: <g {...stroke}><rect x="-3.2" y="-3.8" width="6.4" height="7.8" rx="1" /><path d="M-1.6 -1h3.2M-1.6 1.2h3.2" /></g>,
    accessory: <path d="M12 12c4-8 20-8 24 0l-4 1c-3-4-13-4-16 0Z" fill="#b8693a" />,
  },
  agent: {
    label: 'Agent', color: '#a8998a', shape: 'squircle',
    badge: <circle r="2" fill="#fff" />,
  },
};

const shapes: Record<Shape, string> = {
  round: 'M24 6c10.5 0 19 8.5 19 19s-8.5 19-19 19S5 35.5 5 25 13.5 6 24 6Z',
  squircle: 'M24 7c14 0 18 4 18 18s-4 18-18 18S6 39 6 25 10 7 24 7Z',
  bean: 'M24 7c11 0 18 6 18 17 0 12-7 19-18 19S6 36 6 24C6 13 13 7 24 7Z',
  tall: 'M24 5c10 0 16 6 16 16v8c0 9-7 15-16 15S8 38 8 29v-8C8 11 14 5 24 5Z',
  shield: 'M24 5c6 2 11 3 17 3v15c0 11-7 18-17 21C14 41 7 34 7 23V8c6 0 11-1 17-3Z',
};

export type AgentLike = { id: string; label?: string; skills?: { id: string }[] } | undefined;

const bySkill: [AgentKind, RegExp][] = [
  ['researcher', /^marketing\.research$/],
  ['strategist', /^marketing\.(positioning|plan_approval)$/],
  ['writer', /^marketing\.draft$/],
  ['channel', /^marketing\.channel$/],
  ['editor', /^video\.execute$/],
  ['builder', /^code_review\.(execute|analyze|plan)$/],
  ['reviewer', /\.(review|verify|final_approval)$/],
  ['planner', /\.(analyze|plan)$/],
];
const byRole: Record<string, AgentKind> = {
  researcher: 'researcher', strategist: 'strategist', writer: 'writer', channel: 'channel',
  builder: 'builder', reviewer: 'reviewer', planner: 'planner',
};

export function agentKind(agent: AgentLike): AgentKind {
  if (!agent) return 'agent';
  if (agent.id === 'coordinator') return 'coordinator';
  const skills = agent.skills?.map(skill => skill.id) ?? [];
  for (const [kind, pattern] of bySkill) if (skills.some(id => pattern.test(id))) return kind;
  return byRole[agent.id.split(':').at(-1) ?? ''] ?? 'agent';
}

export function agentKindLabel(agent: AgentLike) {
  return kinds[agentKind(agent)].label;
}

export function agentColor(agent: AgentLike) {
  return kinds[agentKind(agent)].color;
}

function hash(text: string) {
  let value = 0;
  for (const char of text) value = (value * 31 + char.charCodeAt(0)) >>> 0;
  return value;
}

function tint(hex: string, amount: number) {
  const channels = [1, 3, 5].map(index => parseInt(hex.slice(index, index + 2), 16));
  return `rgb(${channels.map(channel => Math.round(channel + (255 - channel) * amount)).join(',')})`;
}

function shade(hex: string, amount: number) {
  const channels = [1, 3, 5].map(index => parseInt(hex.slice(index, index + 2), 16));
  return `rgb(${channels.map(channel => Math.round(channel * (1 - amount))).join(',')})`;
}

function Eyes({ variant }: { variant: number }) {
  const ink = '#3e3530';
  if (variant === 1) {
    return <g fill="none" stroke={ink} strokeWidth="2" strokeLinecap="round"><path d="M14 24q3-3.4 6 0" /><path d="M28 24q3-3.4 6 0" /></g>;
  }
  if (variant === 2) {
    return <g fill={ink}><ellipse cx="17" cy="23" rx="2.2" ry="3.2" /><ellipse cx="31" cy="23" rx="2.2" ry="3.2" />
      <circle cx="17.8" cy="21.8" r=".8" fill="#fff" /><circle cx="31.8" cy="21.8" r=".8" fill="#fff" /></g>;
  }
  return <g fill={ink}><circle cx="17" cy="23" r="2.9" /><circle cx="31" cy="23" r="2.9" />
    <circle cx="18" cy="22" r="1" fill="#fff" /><circle cx="32" cy="22" r="1" fill="#fff" /></g>;
}

export function AgentFace({ agent, fallbackId, kind: forcedKind, size = 'small', badge = true }: {
  agent: AgentLike; fallbackId?: string; kind?: AgentKind; size?: 'mini' | 'small' | 'medium' | 'card' | 'large'; badge?: boolean;
}) {
  const id = agent?.id ?? fallbackId ?? 'agent';
  const kind = forcedKind ?? agentKind(agent ?? (fallbackId ? { id: fallbackId } : undefined));
  const style = kinds[kind];
  const seed = hash(id);
  const variant = kind === 'coordinator' ? 0 : seed % 3;
  const body = tint(style.color, 0.55);
  const edge = shade(style.color, 0.28);
  const showBadge = badge && size !== 'mini';
  return <span className={`agent-face ${size}`} aria-hidden="true" data-kind={kind} title={style.label}>
    <svg viewBox="0 0 48 48" focusable="false" data-agent-id={id}>
      <path d={shapes[style.shape]} fill={body} stroke={edge} strokeWidth="1.6" />
      <ellipse cx="24" cy="39" rx="12" ry="3.4" fill={style.color} opacity=".28" />
      {style.accessory}
      <Eyes variant={variant} />
      <circle cx="12.5" cy="29" r="2.6" fill="#f19a8c" opacity=".45" />
      <circle cx="35.5" cy="29" r="2.6" fill="#f19a8c" opacity=".45" />
      <path d={variant === 1 ? 'M19 30q5 5 10 0' : variant === 2 ? 'M21.5 30.5q2.5 2.4 5 0' : 'M20 30.5q4 3.6 8 0'} fill="none" stroke="#3e3530" strokeWidth="1.8" strokeLinecap="round" />
      {showBadge && <g transform="translate(38.5 38.5)">
        <circle r="7.4" fill={style.color} stroke="#fffdf8" strokeWidth="2" />
        <g transform="scale(.95)">{style.badge}</g>
      </g>}
    </svg>
  </span>;
}
