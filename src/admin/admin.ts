// NEON BREAKER moderation page. Flow: server configured? -> sign in with the moderator key (checked by the Worker)
// -> dashboard (stats overview on top, then Players / Rooms & Queue / Matches / Banned / Maintenance / History tabs).
// Separate build (vite.admin.config.ts), not linked from the game.

import './admin.css';
import { BAN_DURATIONS, DEFAULT_MAINTENANCE_MESSAGE, MAX_REASON_LEN, classifyTarget } from '../multiplayer/shared/adminTypes';
import { AdminClient, AdminError, clearKey, getApiBase, loadKey, saveKey } from './api';
import { errorMessage, esc } from './format';
import { bansTable, logTable, matchesTable, playersTable, queueTable, roomsTable, statCards } from './views';

type Tab = 'players' | 'rooms' | 'matches' | 'banned' | 'maintenance' | 'history';
const TABS: Array<[Tab, string]> = [
  ['players', 'Players'], ['rooms', 'Rooms & Queue'], ['matches', 'Matches'], ['banned', 'Banned'], ['maintenance', 'Maintenance'], ['history', 'History'],
];

const root = document.getElementById('admin') as HTMLElement;
const base = getApiBase();
let client: AdminClient | null = null;
let tab: Tab = 'players';
let flash: { kind: 'ok' | 'bad'; text: string } | null = null;
let banPrefill = '';
let maintenanceOn = false;
let maintenanceMessage = '';

const header = (signedIn: boolean): string => `<header class="top">
  <h1>NEON BREAKER <span>moderation</span></h1>
  ${signedIn ? '<button class="btn ghost" data-act="signout">Sign out</button>' : ''}
</header>`;

function shell(inner: string, signedIn = false): void {
  root.innerHTML = `<div class="wrap">${header(signedIn)}${inner}</div>`;
}

// ---------- sign-in ----------
function showSignIn(error = ''): void {
  shell(`<section class="card signin">
    <h2>Sign in</h2>
    <p class="muted">Enter the moderator key for the multiplayer server.</p>
    <form id="signin" autocomplete="off">
      <label for="key">Moderator key</label>
      <input id="key" name="key" type="password" autocomplete="off" spellcheck="false" required />
      <button class="btn primary" type="submit">Sign in</button>
    </form>
    <p class="msg bad" id="signin-err" role="alert" ${error ? '' : 'hidden'}>${esc(error)}</p>
  </section>`);
  const form = document.getElementById('signin') as HTMLFormElement;
  const input = document.getElementById('key') as HTMLInputElement;
  input.focus();
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    void signIn(input.value.trim());
  });
}

async function signIn(key: string): Promise<void> {
  if (!key || !base) return;
  const c = new AdminClient(base, key);
  const btn = document.querySelector<HTMLButtonElement>('#signin button');
  if (btn) btn.disabled = true;
  try {
    const o = await c.overview();
    client = c;
    saveKey(key);
    showDashboard(o);
  } catch (e) {
    clearKey();
    const err = e as AdminError;
    showSignIn(errorMessage(err.code, err.status));
  }
}

function signOut(message = ''): void {
  clearKey();
  client = null;
  flash = null;
  showSignIn(message);
}

// ---------- dashboard ----------
type OverviewData = Awaited<ReturnType<AdminClient['overview']>>;

function showDashboard(o: OverviewData): void {
  maintenanceOn = o.maintenance.on;
  maintenanceMessage = o.maintenance.message;
  shell(`<section class="card">
      <div class="row between"><h2>Overview</h2><button class="btn" data-act="refresh">Refresh</button></div>
      <div class="stat-grid" id="stats">${statCards(o)}</div>
    </section>
    <nav class="tabs" id="tabs">${TABS.map(([id, label]) => `<button class="pill ${id === tab ? 'on' : ''}" data-tab="${id}">${esc(label)}</button>`).join('')}</nav>
    <div id="flash"></div>
    <section class="card" id="panel"><p class="muted">Loading\u2026</p></section>`, true);
  renderFlash();
  void loadTab();
}

function renderFlash(): void {
  const el = document.getElementById('flash');
  if (el) el.innerHTML = flash ? `<p class="msg ${flash.kind}" role="status">${esc(flash.text)}</p>` : '';
}

function say(kind: 'ok' | 'bad', text: string): void {
  flash = { kind, text };
  renderFlash();
}

/** Runs an API call; a rejected key signs out, anything else is shown as a message. */
async function guard<T>(fn: (c: AdminClient) => Promise<T>): Promise<T | null> {
  if (!client) return null;
  try {
    return await fn(client);
  } catch (e) {
    const err = e as AdminError;
    if (err.status === 401) { signOut(errorMessage('unauthorized')); return null; }
    say('bad', errorMessage(err.code, err.status));
    return null;
  }
}

async function refreshStats(): Promise<void> {
  const o = await guard((c) => c.overview());
  if (!o) return;
  maintenanceOn = o.maintenance.on;
  maintenanceMessage = o.maintenance.message;
  const el = document.getElementById('stats');
  if (el) el.innerHTML = statCards(o);
}

function setPanel(html: string): void {
  const el = document.getElementById('panel');
  if (el) el.innerHTML = html;
}

async function loadTab(): Promise<void> {
  if (!client) return;
  const t = tab;
  const panel = (title: string, body: string, extra = ''): string => `<div class="row between"><h2>${esc(title)}</h2>${extra}</div>${body}`;
  switch (t) {
    case 'players': {
      const r = await guard((c) => c.connections());
      if (r && tab === t) setPanel(panel('Players connected to the lobby', playersTable(r.connections, r.now)
        + '<p class="muted small">Players are anonymous. The ip hash identifies a connection address for bans; raw IPs are never stored.</p>'));
      break;
    }
    case 'rooms': {
      const [rooms, queue] = await Promise.all([guard((c) => c.rooms()), guard((c) => c.queue())]);
      if (rooms && queue && tab === t) {
        setPanel(panel('Open rooms', roomsTable(rooms.rooms, rooms.now))
          + panel('Quick-match queue', queueTable(queue.queue, queue.now),
            '<button class="btn small" data-act="clear-stale">Clear stale</button>'));
      }
      break;
    }
    case 'matches': {
      const r = await guard((c) => c.matches());
      if (r && tab === t) setPanel(panel('Active matches', matchesTable(r.matches, r.now)));
      break;
    }
    case 'banned': {
      const r = await guard((c) => c.bans());
      if (r && tab === t) {
        setPanel(`${panel('Ban a player', banForm())}${panel('Active bans', bansTable(r.bans, r.now))}`);
        bindBanForm();
      }
      break;
    }
    case 'maintenance':
      setPanel(panel('Maintenance', maintenanceForm()));
      bindMaintenanceForm();
      break;
    case 'history': {
      const r = await guard((c) => c.log(100));
      if (r && tab === t) setPanel(panel('Moderation history', logTable(r.log, r.now)));
      break;
    }
  }
}

// ---------- ban form ----------
function banForm(): string {
  const opts = BAN_DURATIONS.map((d, i) => `<option value="${i}">${esc(d.label)}</option>`).join('');
  return `<form id="banform" class="form" autocomplete="off">
    <label for="ban-target">IP address or ip hash</label>
    <input id="ban-target" type="text" spellcheck="false" placeholder="203.0.113.7 or a hash from the Players tab" value="${esc(banPrefill)}" required />
    <label for="ban-reason">Reason</label>
    <input id="ban-reason" type="text" maxlength="${MAX_REASON_LEN}" placeholder="Why (shown only to moderators)" />
    <label for="ban-dur">Duration</label>
    <select id="ban-dur">${opts}</select>
    <button class="btn bad" type="submit">Ban</button>
  </form>`;
}

function bindBanForm(): void {
  const form = document.getElementById('banform') as HTMLFormElement | null;
  if (!form) return;
  if (banPrefill) { (document.getElementById('ban-reason') as HTMLInputElement)?.focus(); banPrefill = ''; }
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const target = (document.getElementById('ban-target') as HTMLInputElement).value.trim();
    const reason = (document.getElementById('ban-reason') as HTMLInputElement).value.trim();
    const dur = BAN_DURATIONS[Number((document.getElementById('ban-dur') as HTMLSelectElement).value)] ?? BAN_DURATIONS[0];
    if (!classifyTarget(target)) { say('bad', errorMessage('bad_target')); return; }
    if (!confirm(`Ban this target (${dur.label.toLowerCase()})?`)) return;
    void (async () => {
      const r = await guard((c) => c.addBan(target, reason, dur.minutes));
      if (r) { say('ok', r.kicked > 0 ? `Banned. ${r.kicked} live connection(s) were disconnected.` : 'Banned.'); void refreshStats(); void loadTab(); }
    })();
  });
}

// ---------- maintenance ----------
function maintenanceForm(): string {
  return `<p>Online play is currently <span class="tag ${maintenanceOn ? 'bad' : 'ok'}">${maintenanceOn ? 'PAUSED' : 'LIVE'}</span></p>
    <p class="muted">While paused, new quick matches and rooms are refused with a notice. Matches already running can finish.</p>
    <form id="mform" class="form" autocomplete="off">
      <label for="m-msg">Message shown to players</label>
      <input id="m-msg" type="text" maxlength="${MAX_REASON_LEN}" placeholder="${esc(DEFAULT_MAINTENANCE_MESSAGE)}" value="${esc(maintenanceMessage)}" />
      <button class="btn ${maintenanceOn ? 'primary' : 'bad'}" type="submit">${maintenanceOn ? 'Resume online play' : 'Pause online play'}</button>
    </form>`;
}

function bindMaintenanceForm(): void {
  document.getElementById('mform')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const turnOn = !maintenanceOn;
    const message = (document.getElementById('m-msg') as HTMLInputElement).value.trim();
    if (!confirm(turnOn ? 'Pause online play for everyone?' : 'Resume online play?')) return;
    void (async () => {
      const r = await guard((c) => c.setMaintenance(turnOn, message));
      if (r) { maintenanceOn = turnOn; maintenanceMessage = message; say('ok', turnOn ? 'Online play is paused.' : 'Online play is live again.'); void refreshStats(); void loadTab(); }
    })();
  });
}

// ---------- actions ----------
async function act(name: string, id: string): Promise<void> {
  const done = (text: string): void => { say('ok', text); void refreshStats(); void loadTab(); };
  switch (name) {
    case 'ban-hash': banPrefill = id; selectTab('banned'); return;
    case 'close-room':
      if (confirm(`Close room ${id}? The host will be told.`)) { if (await guard((c) => c.closeRoom(id))) done('Room closed.'); }
      return;
    case 'remove-queue':
      if (confirm('Remove this player from the queue?')) { if (await guard((c) => c.clearQueue({ cid: id }))) done('Removed from the queue.'); }
      return;
    case 'clear-stale': {
      if (!confirm('Clear stale queue entries (disconnected or timed out)?')) return;
      const r = await guard((c) => c.clearQueue({ stale: true }));
      if (r) done(`Cleared ${r.removed} stale entr${r.removed === 1 ? 'y' : 'ies'}.`);
      return;
    }
    case 'close-match':
      if (confirm('End this match? Both players are disconnected.')) { if (await guard((c) => c.closeMatch(id))) done('Match ended.'); }
      return;
    case 'unban':
      if (confirm('Lift this ban?')) { if (await guard((c) => c.removeBan(id))) done('Ban lifted.'); }
      return;
  }
}

function selectTab(t: Tab): void {
  tab = t;
  flash = null;
  renderFlash();
  document.querySelectorAll<HTMLElement>('#tabs [data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === t));
  const el = document.getElementById('panel');
  if (el) el.innerHTML = '<p class="muted">Loading\u2026</p>';
  void loadTab();
}

root.addEventListener('click', (e) => {
  const t = (e.target as HTMLElement).closest<HTMLElement>('[data-act],[data-tab]');
  if (!t) return;
  if (t.dataset.tab) { selectTab(t.dataset.tab as Tab); return; }
  switch (t.dataset.act) {
    case 'signout': signOut(); return;
    case 'refresh': flash = null; renderFlash(); void refreshStats(); void loadTab(); return;
    default: void act(t.dataset.act ?? '', t.dataset.id ?? '');
  }
});

// ---------- start ----------
async function start(): Promise<void> {
  if (!base) {
    shell(`<section class="card"><p>Online play isn\u2019t configured in this build, so there is nothing to moderate here.</p></section>`);
    return;
  }
  const key = loadKey();
  if (!key) { showSignIn(); return; }
  try {
    const c = new AdminClient(base, key);
    const o = await c.overview();
    client = c;
    showDashboard(o);
  } catch (e) {
    const err = e as AdminError;
    if (err.status !== 0) clearKey(); // rejected key / not configured / rate limited: drop it; a network error keeps it for a retry
    showSignIn(errorMessage(err.code, err.status));
  }
}

void start();
