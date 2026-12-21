// Pure HTML builders for the moderation tables/cards. Everything dynamic goes through esc(). Buttons carry
// data-act / data-id attributes; admin.ts attaches the handlers.

import type { BanInfo, ConnectionInfo, LogEntry, MatchInfo, Overview, QueueInfo, RoomInfo } from '../multiplayer/shared/adminTypes';
import { actionLabel, banUntilLabel, esc, fmtAge, fmtWhen, shortHash, stateLabel } from './format';

const empty = (text: string): string => `<p class="empty">${esc(text)}</p>`;

function table(heads: string[], rows: string[][]): string {
  const head = heads.map((h) => `<th>${esc(h)}</th>`).join('');
  const body = rows.map((r) => `<tr>${r.map((c, i) => `<td data-label="${esc(heads[i] ?? '')}">${c}</td>`).join('')}</tr>`).join('');
  return `<div class="scroll"><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
}

const btn = (act: string, id: string, label: string, cls = ''): string =>
  `<button class="btn small ${cls}" data-act="${esc(act)}" data-id="${esc(id)}">${esc(label)}</button>`;

export function statCards(o: Overview): string {
  const c = o.counts;
  const cards: Array<[string, string, string]> = [
    ['Online play', o.maintenance.on ? 'PAUSED' : 'LIVE', o.maintenance.on ? 'bad' : 'ok'],
    ['Connected', String(c.sockets), ''],
    ['In queue', String(c.queue), ''],
    ['Open rooms', String(c.rooms), ''],
    ['Active matches', String(c.matches), ''],
    ['Banned', String(c.bans), c.bans > 0 ? 'warn' : ''],
  ];
  return cards.map(([label, value, tone]) => `<div class="stat ${tone}"><span class="stat-n">${esc(value)}</span><span class="stat-l">${esc(label)}</span></div>`).join('');
}

export function playersTable(list: ConnectionInfo[], now: number): string {
  if (!list.length) return empty('Nobody is connected to the lobby right now.');
  return table(['Player', 'IP hash', 'State', 'Since', ''], list.map((p) => [
    `<code>${esc(p.cid)}</code>`,
    `<code title="${esc(p.ipHash)}">${esc(shortHash(p.ipHash))}</code>`,
    esc(stateLabel(p.state, p.room)),
    p.since ? esc(fmtAge(now - p.since)) : '\u2014',
    p.ipHash ? btn('ban-hash', p.ipHash, 'Ban', 'bad') : '',
  ]));
}

export function roomsTable(list: RoomInfo[], now: number): string {
  if (!list.length) return empty('No open room codes.');
  return table(['Code', 'Host', 'Age', ''], list.map((r) => [
    `<code>${esc(r.code)}</code>`, `<code>${esc(r.host)}</code>`, esc(fmtAge(now - r.created)), btn('close-room', r.code, 'Close room', 'bad'),
  ]));
}

export function queueTable(list: QueueInfo[], now: number): string {
  if (!list.length) return empty('The quick-match queue is empty.');
  return table(['Player', 'Waiting', 'Connected', ''], list.map((q) => [
    `<code>${esc(q.cid)}</code>`, esc(fmtAge(now - q.since)),
    `<span class="tag ${q.connected ? 'ok' : 'bad'}">${q.connected ? 'yes' : 'gone'}</span>`, btn('remove-queue', q.cid, 'Remove', 'bad'),
  ]));
}

export function matchesTable(list: MatchInfo[], now: number): string {
  if (!list.length) return empty('No active matches.');
  return table(['Match', 'Type', 'Phase', 'Players', 'Age', ''], list.map((m) => [
    `<code>${esc(m.short)}</code>`, esc(m.friend ? 'friend room' : 'quick match'), esc(m.phase), `${m.players}/2`, esc(fmtAge(now - m.created)),
    btn('close-match', m.room, 'End match', 'bad'),
  ]));
}

export function bansTable(list: BanInfo[], now: number): string {
  if (!list.length) return empty('No active bans.');
  return table(['IP hash', 'Reason', 'Banned', 'Until', ''], list.map((b) => [
    `<code title="${esc(b.key)}">${esc(shortHash(b.key))}</code>`, esc(b.reason || '\u2014'), esc(fmtWhen(b.created, now)),
    `<span class="tag ${b.until === null ? 'bad' : 'warn'}">${esc(banUntilLabel(b, now))}</span>`, btn('unban', b.key, 'Lift ban'),
  ]));
}

export function logTable(list: LogEntry[], now: number): string {
  if (!list.length) return empty('No moderation actions yet.');
  return table(['When', 'Action', 'Target', 'Details'], list.map((e) => [
    esc(fmtWhen(e.at, now)), esc(actionLabel(e.action)), `<code>${esc(e.target)}</code>`, esc(e.detail || '\u2014'),
  ]));
}
