// One online match from the client's view: connect to the MatchDO, pick fighter/stage, run the lockstep
// simulation, show results and handle rematch / disconnects. Rendering uses the offline fight view via OnlineHost.

import { createGameState } from '../engine/combat';
import { getFighterDef } from '../engine/fighters';
import type { GamepadMenuAction } from '../engine/input';
import { STAGE_LIST } from '../engine/stages';
import { createEmptyInput, type FighterId, type GameState, type StageId } from '../engine/types';
import { Conn } from './conn';
import type { OnlineHost } from './host';
import { hashSimState, LockstepSync, type SyncOut } from './shared/lockstep';
import {
  encode, packInput, unpackInput, type FinalReason, type MatchServerMsg, type Slot,
} from './shared/protocol';
import { isOnlineFighter, ONLINE_FIGHTERS } from './shared/roster';
import { esc, OnlineGamepadNav } from './ui';

export interface OnlineResultDisplay {
  title: 'YOU WIN' | 'YOU LOSE' | 'NO CONTEST';
  sub: string;
  outcome: 'win' | 'lose' | 'void';
}

export function formatOnlineResult(
  winner: Slot | -1,
  localSlot: Slot,
  reason: FinalReason,
): OnlineResultDisplay {
  if (winner === -1) {
    return {
      title: 'NO CONTEST',
      sub: 'The game could not be verified, so it does not count.',
      outcome: 'void',
    };
  }
  const won = winner === localSlot;
  if (won) {
    return {
      title: 'YOU WIN',
      sub: reason === 'forfeit' ? 'Your opponent forfeited.' : 'You win the match!',
      outcome: 'win',
    };
  }
  return {
    title: 'YOU LOSE',
    sub: reason === 'forfeit' ? 'You forfeited.' : 'Your opponent wins the match.',
    outcome: 'lose',
  };
}

export interface MatchedInfo {
  room: string; ticket: string; slot: Slot; friend: boolean;
}

export interface MatchOptions {
  wsBase: string;
  host: OnlineHost;
  ui: HTMLElement;
  matched: MatchedInfo;
  /** Called when the match is over and the player should return to the hub (notice shown there). */
  onDone(notice?: string): void;
}

const LAST_FIGHTER_KEY = 'nb.online.fighter';
const RECONNECT_WINDOW_MS = 20_000;
const RESULT_DELAY_MS = 1600;

type Msg = MatchServerMsg & Record<string, unknown>;

export class OnlineMatch {
  private conn: Conn | null = null;
  private slot: Slot;
  private sync: LockstepSync | null = null;
  private state: GameState | null = null;
  private fightActive = false;
  private reported = false;
  private desyncSent = false;
  private finalMsg: Extract<MatchServerMsg, { t: 'final' }> | null = null;
  private finalShownAt = 0;
  private disposed = false;
  private timer: ReturnType<typeof setInterval> | null = null;
  private deadlineAt = 0;
  private pickFighter: FighterId;
  private pickStage: StageId;
  private locked = false;
  private oppLocked = false;
  private rematchMine = false;
  private rematchOpp = false;
  private oppAway = false;
  private reconnecting = false;
  private leaveConfirm = false;
  private closing = false;
  private gameNo = 1;
  private view: 'status' | 'select' | 'fight' | 'results' = 'status';
  private gpNav = new OnlineGamepadNav();

  constructor(private readonly o: MatchOptions) {
    this.slot = o.matched.slot;
    let saved: string | null = null;
    try { saved = localStorage.getItem(LAST_FIGHTER_KEY); } catch { /* ignore */ }
    this.pickFighter = isOnlineFighter(saved) ? (saved as FighterId) : 'kael';
    this.pickStage = STAGE_LIST[Math.floor(Math.random() * STAGE_LIST.length)].id;
  }

  async start(): Promise<void> {
    this.renderStatus('CONNECTING TO MATCH…');
    if (!(await this.connect())) this.finish('Could not join the match.');
  }

  // ---------- connection ----------
  private async connect(): Promise<boolean> {
    const conn = new Conn(`${this.o.wsBase}/ws/match/${this.o.matched.room}`, {
      onMessage: (m) => this.onMessage(m as unknown as Msg),
      onClose: () => this.onClosed(conn),
      pingIntervalMs: 3000,
    });
    this.conn = conn;
    try {
      await conn.open();
    } catch {
      return false;
    }
    conn.send({ t: 'mhello', v: 1, room: this.o.matched.room, ticket: this.o.matched.ticket });
    return true;
  }

  private onClosed(conn: Conn): void {
    if (this.disposed || this.closing || conn !== this.conn) return;
    void this.reconnect();
  }

  private async reconnect(): Promise<void> {
    if (this.reconnecting) return;
    this.reconnecting = true;
    const until = Date.now() + RECONNECT_WINDOW_MS;
    this.setBanner('CONNECTION LOST · RECONNECTING…');
    while (!this.disposed && !this.closing && Date.now() < until) {
      if (await this.connect()) { this.reconnecting = false; return; }
      await new Promise((r) => setTimeout(r, 1500));
    }
    this.reconnecting = false;
    if (!this.disposed && !this.closing) this.finish('Connection to the match was lost.');
  }

  private send(msg: object): void {
    this.conn?.send(msg);
  }
  private sendSync(out: SyncOut[]): void {
    for (const m of out) this.send(m);
  }

  // ---------- server messages ----------
  private onMessage(m: Msg): void {
    if (this.disposed) return;
    switch (m.t) {
      case 'welcome': {
        this.hideBanner();
        this.gameNo = m.game as number;
        const phase = m.phase as string;
        if (phase === 'playing' && this.sync) this.sendSync([this.sync.requestResync()]);
        else if (phase === 'waiting') this.renderStatus('WAITING FOR OPPONENT…');
        break;
      }
      case 'opp_here': break;
      case 'select': this.showSelect(); break;
      case 'opp_picked': this.oppLocked = true; this.renderSelect(); break;
      case 'start': this.onStart(m as Extract<MatchServerMsg, { t: 'start' }>); break;
      case 'in': case 'hb': case 'ck': case 'need': case 'inlog':
        if (this.sync) this.sendSync(this.sync.receive(m as unknown as SyncOut));
        break;
      case 'opp_disc':
        this.oppAway = true;
        this.setBanner(`OPPONENT DISCONNECTED · WAITING ${Math.round((m.graceMs as number) / 1000)}s…`);
        break;
      case 'opp_back':
        this.oppAway = false;
        this.hideBanner();
        if (this.sync) this.sendSync([this.sync.requestResync()]);
        break;
      case 'final': this.onFinal(m as Extract<MatchServerMsg, { t: 'final' }>); break;
      case 'rematch_state':
        this.rematchMine = m.mine as boolean;
        this.rematchOpp = m.opp as boolean;
        this.startTimer(20_000);
        if (this.finalShown()) this.renderResults();
        break;
      case 'closed': this.onServerClosed(m.reason as string); break;
      case 'error': this.onError(m as { code: string; msg: string } & Msg); break;
      default: break;
    }
  }

  private onError(m: { code: string; msg: string }): void {
    if (m.code === 'bad_ticket' || m.code === 'bad_version') this.finish(m.msg);
  }

  private onServerClosed(reason: string): void {
    this.closing = true;
    const notes: Record<string, string> = {
      declined: 'Rematch declined.',
      timeout: 'Rematch timed out.',
      opponent_left: 'Your opponent left the match.',
      no_show: 'Your opponent did not show up.',
      done: '',
      error: 'The match ended unexpectedly.',
      closed_by_mod: 'This match was closed by a moderator.',
    };
    this.finish(notes[reason] ?? '');
  }

  // ---------- select ----------
  private showSelect(): void {
    this.locked = false;
    this.oppLocked = false;
    this.view = 'select';
    this.gpNav.reset(this.pickFighter);
    this.startTimer(30_000);
    this.renderSelect();
  }

  private renderSelect(): void {
    this.view = 'select';
    const fighters = ONLINE_FIGHTERS.map((id) => {
      const d = getFighterDef(id);
      return `<button class="nbo-tile ${id === this.pickFighter ? 'is-sel' : ''}" data-f="${id}" style="--acc:${d.accentColor}" ${this.locked ? 'disabled' : ''}>
        <span class="nbo-tile-name">${esc(d.name)}</span><span class="nbo-tile-sub">${esc(d.archetype)}</span></button>`;
    }).join('');
    const stages = STAGE_LIST.map((s) =>
      `<button class="nbo-tile nbo-tile-sm ${s.id === this.pickStage ? 'is-sel' : ''}" data-s="${s.id}" style="--acc:${s.accentColor}" ${this.locked ? 'disabled' : ''}>
        <span class="nbo-tile-name">${esc(s.tileName ?? s.shortName)}</span></button>`).join('');
    this.o.ui.innerHTML = `
      <div class="nbo-screen"><div class="nbo-panel nbo-wide">
        <div class="nbo-vs"><span>YOU</span><b>VS</b><span>OPPONENT</span></div>
        <h2 class="nbo-h2">CHOOSE YOUR FIGHTER <span class="nbo-timer" id="nbo-timer"></span></h2>
        <div class="nbo-grid">${fighters}</div>
        <h3 class="nbo-h3">STAGE <small>(one of the two picks is used)</small></h3>
        <div class="nbo-grid nbo-grid-sm">${stages}</div>
        <div class="nbo-row">
          <button class="nbo-btn nbo-primary" id="nbo-lock" ${this.locked ? 'disabled' : ''}>${this.locked ? 'LOCKED IN · WAITING…' : 'LOCK IN'}</button>
        </div>
        <p class="nbo-note">${this.oppLocked ? 'Opponent is locked in.' : 'Opponent is choosing…'} Unchosen picks are random when time runs out.</p>
        <div class="nbo-row"><button class="nbo-btn nbo-ghost" id="nbo-leave" data-gp-back>LEAVE MATCH</button></div>
      </div></div>`;
    this.o.ui.querySelectorAll<HTMLElement>('[data-f]').forEach((b) => b.addEventListener('click', () => { this.pickFighter = b.dataset.f as FighterId; this.renderSelect(); }));
    this.o.ui.querySelectorAll<HTMLElement>('[data-s]').forEach((b) => b.addEventListener('click', () => { this.pickStage = b.dataset.s as StageId; this.renderSelect(); }));
    this.o.ui.querySelector('#nbo-lock')?.addEventListener('click', () => this.lockIn());
    this.o.ui.querySelector('#nbo-leave')?.addEventListener('click', () => this.leaveNow());
    this.tickTimer();
    this.gpNav.syncFocus(this.o.ui);
  }

  private lockIn(): void {
    if (this.locked) return;
    this.locked = true;
    try { localStorage.setItem(LAST_FIGHTER_KEY, this.pickFighter); } catch { /* ignore */ }
    this.send({ t: 'pick', fighter: this.pickFighter, stage: this.pickStage });
    this.renderSelect();
  }

  // ---------- fight ----------
  private onStart(m: Extract<MatchServerMsg, { t: 'start' }>): void {
    this.stopTimer();
    this.gameNo = m.game;
    this.finalMsg = null;
    this.reported = false;
    this.desyncSent = false;
    this.rematchMine = false;
    this.rematchOpp = false;
    this.fightActive = true;
    this.leaveConfirm = false;
    this.view = 'fight';
    this.sync = new LockstepSync(this.slot);
    const [f0, f1] = m.fighters as [FighterId, FighterId];
    this.state = createGameState(f0, f1, { mode: 'local2p', stageId: m.stage as StageId, skipIntro: false });
    const tags: [string, string] = this.slot === 0 ? ['YOU', 'OPPONENT'] : ['OPPONENT', 'YOU'];
    this.o.host.beginFight({
      state: this.state,
      slot: this.slot,
      tags,
      tick: () => this.tick(),
      onEscape: () => this.toggleLeaveConfirm(),
      getPingMs: () => this.conn?.pingMs ?? null,
    });
    this.renderFightUi();
  }

  private tick(): void {
    const st = this.state;
    const sync = this.sync;
    if (!st || !sync || !this.fightActive || this.disposed) return;
    if (st.phase === 'matchEnd') {
      this.o.host.stepWith([createEmptyInput(), createEmptyInput()]);
      if (!this.reported) this.reportResult(st);
      this.maybeShowResults();
      return;
    }
    if (this.finalMsg) { // server ended the game early (forfeit / void)
      this.maybeShowResults();
      return;
    }
    const r = sync.tick(packInput(this.o.host.sampleLocalInput()));
    this.sendSync(r.out);
    if (!r.step) {
      if (sync.stalledTicks === 20) this.setBanner(this.oppAway ? 'OPPONENT DISCONNECTED…' : 'WAITING FOR OPPONENT…');
      return;
    }
    if (sync.stalledTicks === 0) this.hideBannerIfStall();
    this.o.host.stepWith([unpackInput(r.step[0]) as never, unpackInput(r.step[1]) as never]);
    this.sendSync(sync.commit(hashSimState(st)));
    if (sync.desyncFrame !== null && !this.desyncSent) {
      this.desyncSent = true;
      this.send({ t: 'desync', f: sync.desyncFrame });
      this.setBanner('CONNECTION OUT OF SYNC · MATCH WILL NOT COUNT');
    }
    if ((st.phase as string) === 'matchEnd') this.reportResult(st);
  }

  private reportResult(st: GameState): void {
    this.reported = true;
    const w: Slot = st.matchWinner === 1 ? 1 : 0;
    // A drawn match (matchWinner "draw") reports an impossible tie the server voids.
    const r: [number, number] = st.matchWinner === 'draw' ? [st.roundWins[0], st.roundWins[0]] : [st.roundWins[0], st.roundWins[1]];
    this.send({ t: 'result', w, r, fr: st.frame });
  }

  private onFinal(m: Extract<MatchServerMsg, { t: 'final' }>): void {
    this.finalMsg = m;
    this.finalShownAt = 0;
    this.startTimer(20_000);
    // Forfeits/voids end the fight immediately; a normal KO waits for the victory pose.
    if (m.reason !== 'ko') this.fightActive = true;
  }

  private finalShown(): boolean {
    return this.finalShownAt > 0;
  }

  private maybeShowResults(): void {
    if (!this.finalMsg || this.finalShown()) return;
    if (this.finalMsg.reason === 'ko') {
      const st = this.state;
      if (!st || st.phase !== 'matchEnd') return;
      if (!this.finalShownAt) {
        this.finalShownAt = -performance.now();
        setTimeout(() => {
          if (this.disposed) return;
          this.finalShownAt = performance.now();
          this.gpNav.reset('nbo-rematch');
          this.renderResults();
        }, RESULT_DELAY_MS);
      }
      return;
    }
    this.finalShownAt = performance.now();
    this.gpNav.reset('nbo-rematch');
    this.renderResults();
  }

  private renderFightUi(): void {
    this.o.ui.innerHTML = `
      <div class="nbo-fight">
        <div class="nbo-banner" id="nbo-banner" hidden></div>
        <button class="nbo-leave" id="nbo-leave">✕ LEAVE</button>
        <div class="nbo-confirm" id="nbo-confirm" hidden>
          <div class="nbo-panel"><h2 class="nbo-h2">LEAVE MATCH?</h2>
          <p class="nbo-note">Leaving counts as a forfeit.</p>
          <div class="nbo-row"><button class="nbo-btn nbo-danger" id="nbo-yes">FORFEIT</button><button class="nbo-btn" id="nbo-no" data-gp-back>KEEP FIGHTING</button></div></div>
        </div>
      </div>`;
    this.o.ui.querySelector('#nbo-leave')?.addEventListener('click', () => this.toggleLeaveConfirm());
    this.o.ui.querySelector('#nbo-yes')?.addEventListener('click', () => this.leaveNow());
    this.o.ui.querySelector('#nbo-no')?.addEventListener('click', () => this.toggleLeaveConfirm(false));
  }

  private toggleLeaveConfirm(force?: boolean): void {
    if (this.finalShown()) return;
    this.leaveConfirm = force ?? !this.leaveConfirm;
    const c = this.o.ui.querySelector<HTMLElement>('#nbo-confirm');
    if (c) {
      c.hidden = !this.leaveConfirm;
      if (this.leaveConfirm) {
        this.gpNav.reset('nbo-no');
        this.gpNav.syncFocus(c);
      }
    }
  }

  // ---------- results ----------
  private renderResults(): void {
    const f = this.finalMsg;
    if (!f) return;
    this.view = 'results';
    const res = formatOnlineResult(f.winner, this.slot, f.reason);
    const rematchLabel = this.rematchMine ? 'WAITING FOR OPPONENT…' : this.rematchOpp ? 'ACCEPT REMATCH' : 'REMATCH';
    this.o.ui.innerHTML = `
      <div class="nbo-screen nbo-results"><div class="nbo-panel">
        <h1 class="nbo-title ${res.outcome === 'win' ? 'win' : res.outcome === 'lose' ? 'lose' : ''}">${res.title}</h1>
        <p class="nbo-sub">${esc(res.sub)}</p>
        <p class="nbo-note" id="nbo-rm-note">${this.rematchOpp && !this.rematchMine ? 'Opponent wants a rematch!' : ''} <span id="nbo-timer"></span></p>
        <div class="nbo-row">
          <button class="nbo-btn nbo-primary" id="nbo-rematch" ${this.rematchMine ? 'disabled' : ''}>${rematchLabel}</button>
          <button class="nbo-btn" id="nbo-hub" data-gp-back>BACK TO ONLINE</button>
        </div>
      </div></div>`;
    this.o.ui.querySelector('#nbo-rematch')?.addEventListener('click', () => {
      this.rematchMine = true;
      this.send({ t: 'rematch', yes: true });
      this.renderResults();
    });
    this.o.ui.querySelector('#nbo-hub')?.addEventListener('click', () => {
      this.send({ t: 'rematch', yes: false });
      this.finish('');
    });
    this.tickTimer();
    this.gpNav.syncFocus(this.o.ui);
  }

  // ---------- banner / status / timer ----------
  private renderStatus(text: string): void {
    this.view = 'status';
    this.gpNav.reset('nbo-leave');
    this.o.ui.innerHTML = `<div class="nbo-screen"><div class="nbo-panel"><div class="nbo-spinner"></div><h2 class="nbo-h2">${esc(text)}</h2>
      <div class="nbo-row"><button class="nbo-btn nbo-ghost" id="nbo-leave" data-gp-back>CANCEL</button></div></div></div>`;
    this.o.ui.querySelector('#nbo-leave')?.addEventListener('click', () => this.leaveNow());
    this.gpNav.syncFocus(this.o.ui);
  }

  handleGamepadAction(action: GamepadMenuAction): boolean {
    if (this.disposed) return false;
    if (this.view === 'fight') {
      if (!this.leaveConfirm) {
        if (action === 'start') {
          this.o.host.audio.playUiSelect();
          this.toggleLeaveConfirm(true);
          return true;
        }
        return false;
      }
      const confirmEl = this.o.ui.querySelector<HTMLElement>('#nbo-confirm');
      if (!confirmEl) return true;
      if (action === 'back' || action === 'start') {
        this.o.host.audio.playUiSelect();
        this.toggleLeaveConfirm(false);
        return true;
      }
      return this.gpNav.handleAction(confirmEl, action, {
        onSelectSound: () => this.o.host.audio.playUiSelect(),
      });
    }

    if (this.view === 'select') {
      return this.gpNav.handleAction(this.o.ui, action, {
        onSelectSound: () => this.o.host.audio.playUiSelect(),
        onBack: () => {
          this.o.host.audio.playUiSelect();
          this.leaveNow();
          return true;
        },
        onStart: () => {
          if (!this.locked) {
            this.o.host.audio.playUiConfirm();
            this.lockIn();
          }
          return true;
        },
      });
    }

    return this.gpNav.handleAction(this.o.ui, action, {
      onSelectSound: () => this.o.host.audio.playUiSelect(),
    });
  }
  private setBanner(text: string): void {
    const b = this.o.ui.querySelector<HTMLElement>('#nbo-banner');
    if (b) { b.textContent = text; b.hidden = false; return; }
    // On non-fight screens show it inline.
    const n = this.o.ui.querySelector<HTMLElement>('.nbo-note');
    if (n) n.textContent = text;
  }
  private hideBanner(): void {
    const b = this.o.ui.querySelector<HTMLElement>('#nbo-banner');
    if (b) b.hidden = true;
  }
  private hideBannerIfStall(): void {
    const b = this.o.ui.querySelector<HTMLElement>('#nbo-banner');
    if (b && !this.oppAway && !this.desyncSent && !this.reconnecting) b.hidden = true;
  }
  private startTimer(ms: number): void {
    this.deadlineAt = performance.now() + ms;
    if (!this.timer) this.timer = setInterval(() => this.tickTimer(), 250);
  }
  private stopTimer(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
  private tickTimer(): void {
    const el = this.o.ui.querySelector<HTMLElement>('#nbo-timer');
    if (el) el.textContent = this.timer ? `${Math.max(0, Math.ceil((this.deadlineAt - performance.now()) / 1000))}s` : '';
  }

  // ---------- teardown ----------
  private leaveNow(): void {
    this.send({ t: 'leave' });
    this.finish('');
  }

  private finish(notice?: string): void {
    if (this.disposed) return;
    this.disposed = true;
    this.closing = true;
    this.stopTimer();
    this.conn?.close();
    this.o.host.endFight();
    this.o.ui.innerHTML = '';
    this.o.onDone(notice);
  }

  /** Called by the hub if the whole online UI is closed while a match is open. */
  dispose(): void {
    if (this.disposed) return;
    this.send({ t: 'leave' });
    this.finish();
  }

  get game(): number {
    return this.gameNo;
  }
}

export { encode };
