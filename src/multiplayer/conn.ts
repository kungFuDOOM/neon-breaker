// Thin WebSocket wrapper: connect with timeout, JSON send, keepalive ping (answered by the DO's auto-response
// without waking it), and close/message callbacks.

import { decodeServer, encode } from './shared/protocol';

export interface ConnHandlers {
  onMessage(msg: { t: string } & Record<string, unknown>): void;
  onClose(): void;
  onPing?: (rttMs: number) => void;
  pingIntervalMs?: number;
}

export class Conn {
  private ws: WebSocket | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private pingSentAt: number | null = null;
  private lastPingMs: number | null = null;
  closed = false;

  constructor(private readonly url: string, private readonly h: ConnHandlers) {}

  get pingMs(): number | null {
    return this.lastPingMs;
  }

  private sendPing(): void {
    if (!this.isOpen) return;
    this.pingSentAt = performance.now();
    this.rawSend('ping');
  }

  open(timeoutMs = 8000): Promise<void> {
    return new Promise((resolve, reject) => {
      let settled = false;
      let ws: WebSocket;
      try {
        ws = new WebSocket(this.url);
      } catch (e) {
        reject(e);
        return;
      }
      this.ws = ws;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        try { ws.close(); } catch { /* ignore */ }
        reject(new Error('timeout'));
      }, timeoutMs);
      ws.onopen = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        const interval = this.h.pingIntervalMs ?? 20_000;
        this.sendPing();
        this.pingTimer = setInterval(() => this.sendPing(), interval);
        resolve();
      };
      ws.onmessage = (ev) => {
        if (ev.data === 'pong') {
          if (this.pingSentAt !== null) {
            const rtt = Math.max(0, Math.round(performance.now() - this.pingSentAt));
            this.pingSentAt = null;
            this.lastPingMs = rtt;
            this.h.onPing?.(rtt);
          }
          return;
        }
        const m = decodeServer<{ t: string } & Record<string, unknown>>(ev.data);
        if (m) this.h.onMessage(m);
      };
      const onEnd = () => {
        clearTimeout(timer);
        if (this.pingTimer) clearInterval(this.pingTimer);
        this.pingTimer = null;
        this.pingSentAt = null;
        if (!settled) { settled = true; reject(new Error('closed')); }
        if (!this.closed) { this.closed = true; this.h.onClose(); }
      };
      ws.onclose = onEnd;
      ws.onerror = () => { /* followed by close */ };
    });
  }

  get isOpen(): boolean {
    return !!this.ws && this.ws.readyState === WebSocket.OPEN;
  }

  private rawSend(s: string): void {
    if (this.isOpen) { try { this.ws!.send(s); } catch { /* closing */ } }
  }

  send(msg: object): void {
    this.rawSend(encode(msg));
  }

  close(): void {
    this.closed = true;
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.pingTimer = null;
    this.pingSentAt = null;
    try { this.ws?.close(1000); } catch { /* ignore */ }
  }
}
