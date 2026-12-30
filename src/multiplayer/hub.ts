// Online screen: MAKE A ROOM / JOIN WITH CODE / FIND A MATCH. Casual 1v1 only, no accounts, no ratings.

import type { GamepadMenuAction } from '../engine/input';
import { Conn } from './conn';
import type { OnlineHost } from './host';
import { OnlineMatch, type MatchedInfo } from './match';
import type { ServerUrls } from './config';
import { parseRoomCode } from './shared/roomCode';
import { canShare, copyText, esc, OnlineGamepadNav, shareText } from './ui';

type Screen = 'connecting' | 'unavailable' | 'blocked' | 'menu' | 'join' | 'searching' | 'room';
type Msg = { t: string } & Record<string, unknown>;

export class OnlineHub {
  private el: HTMLElement;
  private ui: HTMLElement;
  private conn: Conn | null = null;
  private screen: Screen = 'connecting';
  private notice = '';
  private searchStart = 0;
  private searchTimer: ReturnType<typeof setInterval> | null = null;
  private roomCode = '';
  private match: OnlineMatch | null = null;
  private gpNav = new OnlineGamepadNav();
  private disposed = false;
  private onKey = (e: KeyboardEvent) => e.stopPropagation();

  constructor(private readonly host: OnlineHost, private readonly server: ServerUrls | null) {
    this.el = document.createElement('div');
    this.el.className = 'nbo-root';
    this.ui = document.createElement('div');
    this.ui.className = 'nbo-match-ui';
    host.root.append(this.el, this.ui);
    // Keep typing in the code box from reaching the game's global key shortcuts.
    this.el.addEventListener('keydown', this.onKey);
    this.el.addEventListener('keyup', this.onKey);
  }

  async open(): Promise<void> {
    await this.connect();
  }

  // ---------- connection ----------
  private async connect(): Promise<void> {
    this.go('connecting');
    if (!this.server) { this.go('unavailable'); return; }
    this.conn?.close();
    const conn = new Conn(`${this.server.ws}/ws/lobby`, {
      onMessage: (m) => this.onMessage(m as Msg),
      onClose: () => this.onClosed(conn),
    });
    this.conn = conn;
    try {
      await conn.open();
    } catch {
      if (this.conn === conn && !this.disposed) this.go('unavailable');
      return;
    }
    conn.send({ t: 'hello', v: 1 });
  }

  private onClosed(conn: Conn): void {
    if (this.disposed || conn !== this.conn || this.match) return;
    if (this.screen === 'blocked') return; // the server told us why (banned); keep that message
    this.stopSearchTimer();
    this.notice = 'Connection lost.';
    this.go('unavailable');
  }

  private onMessage(m: Msg): void {
    if (this.disposed) return;
    switch (m.t) {
      case 'hello_ok':
        if (this.screen === 'connecting') this.go('menu');
        break;
      case 'queued': this.startSearchTimer(); this.go('searching'); break;
      case 'queue_left': this.stopSearchTimer(); this.go('menu'); break;
      case 'queue_timeout':
        this.stopSearchTimer();
        this.notice = 'No opponent found. Try again in a moment.';
        this.go('menu');
        break;
      case 'room_created': this.roomCode = m.code as string; this.go('room'); break;
      case 'room_closed':
        this.notice = m.reason === 'expired' ? 'Your room expired.' : m.reason === 'closed_by_mod' ? 'Your room was closed by a moderator.' : '';
        if (this.screen === 'room') this.go('menu');
        break;
      case 'matched': this.onMatched(m as unknown as MatchedInfo); break;
      case 'error': this.onError(m as { code: string; msg: string } & Msg); break;
      default: break;
    }
  }

  private onError(m: { code: string; msg: string }): void {
    // Unknown/new codes (older clients) fall through to showing the server's message, so they degrade gracefully.
    this.notice = m.msg || (m.code === 'maintenance' ? 'Online play is paused for maintenance.' : '');
    if (m.code === 'bad_version') { this.go('unavailable'); return; }
    if (m.code === 'banned') { this.stopSearchTimer(); this.go('blocked'); return; }
    if (this.screen === 'searching') { this.stopSearchTimer(); this.go('menu'); }
    else this.render();
  }

  private onMatched(info: MatchedInfo): void {
    this.stopSearchTimer();
    this.el.hidden = true;
    this.match = new OnlineMatch({
      wsBase: this.server!.ws,
      host: this.host,
      ui: this.ui,
      matched: info,
      onDone: (notice) => {
        this.match = null;
        this.notice = notice ?? '';
        this.el.hidden = false;
        // The lobby socket may have been closed while we were away; reconnect if so.
        if (!this.conn?.isOpen) void this.connect();
        else this.go('menu');
      },
    });
    void this.match.start();
  }

  // ---------- navigation ----------
  private go(s: Screen): void {
    this.screen = s;
    this.gpNav.reset();
    this.render();
  }

  handleGamepadAction(action: GamepadMenuAction): boolean {
    if (this.disposed) return false;
    if (this.match) {
      return this.match.handleGamepadAction(action);
    }
    return this.gpNav.handleAction(this.el, action, {
      onSelectSound: () => this.host.audio.playUiSelect(),
    });
  }

  private close(): void {
    this.dispose();
    this.host.exit();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stopSearchTimer();
    this.match?.dispose();
    this.conn?.close();
    this.el.remove();
    this.ui.remove();
  }

  private startSearchTimer(): void {
    this.searchStart = performance.now();
    this.stopSearchTimer();
    this.searchTimer = setInterval(() => {
      const t = this.el.querySelector('#nbo-elapsed');
      if (t) t.textContent = `${Math.floor((performance.now() - this.searchStart) / 1000)}s`;
    }, 500);
  }
  private stopSearchTimer(): void {
    if (this.searchTimer) clearInterval(this.searchTimer);
    this.searchTimer = null;
  }

  // ---------- rendering ----------
  private render(): void {
    if (this.disposed) return;
    this.el.innerHTML = `<div class="nbo-screen"><div class="nbo-panel">
      <header class="nbo-head"><h1 class="nbo-title">ONLINE</h1><p class="nbo-tag">${this.tagline()}</p></header>
      ${this.notice ? `<p class="nbo-notice" role="status">${esc(this.notice)}</p>` : ''}
      ${this.body()}</div></div>`;
    this.bind();
    this.gpNav.syncFocus(this.el);
  }

  private tagline(): string {
    switch (this.screen) {
      case 'join': return 'ENTER YOUR FRIEND\u2019S CODE';
      case 'searching': return 'FINDING AN OPPONENT';
      case 'room': return 'PLAY A FRIEND';
      default: return 'FIGHT SOMEONE ONLINE';
    }
  }

  private body(): string {
    switch (this.screen) {
      case 'connecting':
        return `<div class="nbo-spinner"></div><p class="nbo-sub">Connecting to the multiplayer server…</p>
          <div class="nbo-row"><button class="nbo-btn nbo-ghost" data-act="exit" data-gp-back>BACK TO MENU</button></div>`;
      case 'unavailable':
        return `<h2 class="nbo-h2">ONLINE IS UNAVAILABLE RIGHT NOW</h2>
          <p class="nbo-sub">${this.server ? 'The multiplayer server could not be reached. Check your connection and try again.' : 'Online multiplayer is not set up in this build.'}
          <br/>All offline modes still work.</p>
          <div class="nbo-row">${this.server ? '<button class="nbo-btn nbo-primary" data-act="retry">TRY AGAIN</button>' : ''}<button class="nbo-btn" data-act="exit" data-gp-back>BACK TO MENU</button></div>`;
      case 'blocked':
        return `<h2 class="nbo-h2">ONLINE PLAY IS RESTRICTED</h2>
          <p class="nbo-sub">Online play isn\u2019t available for your connection right now.<br/>All offline modes still work.</p>
          <div class="nbo-row"><button class="nbo-btn" data-act="exit" data-gp-back>BACK TO MENU</button></div>`;
      case 'menu':
        return `<div class="nbo-modes">
            <button class="nbo-mode" data-act="create"><b>MAKE A ROOM</b><span>Get a code to share with a friend.</span></button>
            <button class="nbo-mode" data-act="joinscreen"><b>JOIN WITH CODE</b><span>Enter the code your friend sent you.</span></button>
            <button class="nbo-mode" data-act="quick"><b>FIND A MATCH</b><span>Jump into a fight with the next player.</span></button>
          </div>
          <div class="nbo-row"><button class="nbo-btn nbo-ghost" data-act="exit" data-gp-back>BACK TO MENU</button></div>`;
      case 'join':
        return `<label class="nbo-label" for="nbo-code">ROOM CODE</label>
          <div class="nbo-row nbo-nowrap"><input id="nbo-code" class="nbo-input nbo-code" maxlength="8" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="ABC23" />
          <button class="nbo-btn nbo-primary" data-act="join">JOIN</button></div>
          <div class="nbo-row"><button class="nbo-btn nbo-ghost" data-act="menu" data-gp-back>BACK</button></div>`;
      case 'searching':
        return `<div class="nbo-spinner"></div><h2 class="nbo-h2">SEARCHING… <span id="nbo-elapsed">0s</span></h2>
          <p class="nbo-sub">Waiting for another player.</p>
          <div class="nbo-row"><button class="nbo-btn nbo-ghost" data-act="cancelq" data-gp-back>CANCEL</button></div>`;
      case 'room':
        return `<p class="nbo-sub">Share this code with your friend:</p>
          <div class="nbo-roomcode" aria-label="Room code">${esc(this.roomCode.split('').join(' '))}</div>
          <div class="nbo-row"><button class="nbo-btn" data-act="copy">COPY CODE</button>${canShare() ? '<button class="nbo-btn" data-act="share">SHARE</button>' : ''}</div>
          <div class="nbo-spinner"></div><p class="nbo-sub">Waiting for your friend to join…</p>
          <div class="nbo-row"><button class="nbo-btn nbo-ghost" data-act="cancelroom" data-gp-back>CANCEL ROOM</button></div>`;
    }
  }

  private bind(): void {
    this.el.querySelectorAll<HTMLElement>('[data-act]').forEach((b) => b.addEventListener('click', () => this.act(b.dataset.act!)));
    const code = this.el.querySelector<HTMLInputElement>('#nbo-code');
    code?.addEventListener('keydown', (e) => { if (e.key === 'Enter') this.act('join'); });
    if (code) code.focus({ preventScroll: true });
  }

  private act(a: string): void {
    this.host.audio.unlock();
    this.host.audio.playUiSelect();
    this.notice = '';
    switch (a) {
      case 'exit': this.close(); return;
      case 'retry': void this.connect(); return;
      case 'menu': this.go('menu'); return;
      case 'joinscreen': this.go('join'); return;
      case 'quick': this.conn?.send({ t: 'q_join' }); return;
      case 'cancelq': this.conn?.send({ t: 'q_leave' }); return;
      case 'create': this.conn?.send({ t: 'room_create' }); return;
      case 'cancelroom': this.conn?.send({ t: 'room_cancel' }); this.go('menu'); return;
      case 'join': {
        const raw = this.el.querySelector<HTMLInputElement>('#nbo-code')?.value ?? '';
        const code = parseRoomCode(raw);
        if (!code) { this.notice = 'Room codes are 5 letters/numbers (no 0, O, 1, I, L).'; this.render(); return; }
        this.conn?.send({ t: 'room_join', code });
        return;
      }
      case 'copy':
        void copyText(this.roomCode).then((ok) => { this.notice = ok ? 'Code copied!' : 'Copy failed. Select the code manually.'; this.render(); });
        return;
      case 'share':
        void shareText(`Fight me in NEON BREAKER! Room code: ${this.roomCode}`).then((ok) => { if (!ok) void copyText(this.roomCode); });
        return;
    }
  }
}
