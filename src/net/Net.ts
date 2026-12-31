/**
 * Online link to the relay server (server/server.mjs). One room holds two players:
 * the host (creates the room, runs the AI field) and the guest (joins with the code).
 * Game messages are relayed verbatim to the other player and queued here until a
 * state drains them; ping/pong for latency is handled internally.
 */
export type Role = 'host' | 'guest';

export interface PeerSetup {
  car: string;
  paint: number;
  manual: boolean;
}

/** Messages exchanged between the two players. */
export type NetMsg =
  | { k: 'cursor'; i: number }
  | { k: 'course'; i: number }
  | { k: 'ready'; setup: PeerSetup }
  | { k: 'go'; track: string; seed: number; host: PeerSetup; guest: PeerSetup; difficulty: 0 | 1 | 2 }
  | { k: 'loaded' }
  | { k: 'countdown' }
  | { k: 'snap'; t: number; cars: number[][] }
  | { k: 'bye' }
  | { k: 'ping'; t: number }
  | { k: 'pong'; t: number }
  | { k: 'peer-joined' }
  | { k: 'peer-left' }
  | { k: 'closed' };

export type NetStatus = 'idle' | 'connecting' | 'lobby' | 'closed';

export class Net {
  status: NetStatus = 'idle';
  role: Role = 'host';
  code = '';
  peer = false;
  error = '';
  /** Round-trip time to the other player in seconds (smoothed). */
  rtt = 0.12;
  private ws: WebSocket | null = null;
  private queue: NetMsg[] = [];
  private pingTimer = 0;
  private pending: ((ok: boolean) => void) | null = null;

  constructor(private url: string) {}

  static defaultUrl(): string {
    const q = new URLSearchParams(location.search).get('server');
    if (q) return q;
    return `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
  }

  get connected(): boolean {
    return this.status === 'lobby';
  }

  /** Open the socket and create or join a room. Resolves false (with `error` set) on failure. */
  open(action: { create: true } | { join: string }): Promise<boolean> {
    this.close();
    this.status = 'connecting';
    this.error = '';
    this.peer = false;
    this.queue = [];
    return new Promise((resolve) => {
      let ws: WebSocket;
      try {
        ws = new WebSocket(this.url);
      } catch {
        this.fail('NO CONNECTION');
        resolve(false);
        return;
      }
      this.ws = ws;
      this.pending = resolve;
      const timeout = setTimeout(() => {
        if (this.status === 'connecting') {
          this.fail('SERVER NOT RESPONDING');
          ws.close();
        }
      }, 8000);
      ws.onopen = () => {
        if ('create' in action) this.raw({ t: 'create' });
        else this.raw({ t: 'join', code: action.join });
      };
      ws.onmessage = (ev) => this.onRaw(String(ev.data));
      ws.onerror = () => {
        if (this.status === 'connecting') this.fail('CANNOT REACH SERVER');
      };
      ws.onclose = () => {
        clearTimeout(timeout);
        if (this.ws !== ws) return;
        this.ws = null;
        if (this.status === 'connecting') this.fail('CANNOT REACH SERVER');
        else if (this.status === 'lobby') {
          this.status = 'closed';
          this.peer = false;
          this.error = 'CONNECTION LOST';
          this.queue.push({ k: 'closed' });
        }
      };
    });
  }

  private fail(msg: string): void {
    this.status = 'closed';
    this.error = msg;
    const p = this.pending;
    this.pending = null;
    p?.(false);
  }

  private raw(o: unknown): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(o));
  }

  private onRaw(s: string): void {
    let m: { t: string; code?: string; msg?: string; d?: NetMsg };
    try {
      m = JSON.parse(s);
    } catch {
      return;
    }
    switch (m.t) {
      case 'created':
      case 'joined': {
        this.status = 'lobby';
        this.role = m.t === 'created' ? 'host' : 'guest';
        this.code = m.code ?? '';
        this.peer = m.t === 'joined';
        const p = this.pending;
        this.pending = null;
        p?.(true);
        if (this.peer) this.ping();
        break;
      }
      case 'error':
        this.fail(m.msg ?? 'ERROR');
        this.ws?.close();
        break;
      case 'peer-joined':
        this.peer = true;
        this.queue.push({ k: 'peer-joined' });
        this.ping();
        break;
      case 'peer-left':
        this.peer = false;
        if (this.role === 'guest') {
          // the host's room is gone
          this.status = 'closed';
          this.error = 'RIVAL LEFT';
          this.ws?.close();
        }
        this.queue.push({ k: 'peer-left' });
        break;
      case 'relay': {
        const d = m.d;
        if (!d || typeof d !== 'object') return;
        if (d.k === 'ping') this.send({ k: 'pong', t: d.t });
        else if (d.k === 'pong') {
          const r = Math.max(0, (performance.now() - d.t) / 1000);
          this.rtt = this.rtt * 0.7 + Math.min(r, 2) * 0.3;
        } else this.queue.push(d);
        break;
      }
    }
  }

  send(m: NetMsg): void {
    this.raw({ t: 'relay', d: m });
  }

  private ping(): void {
    this.send({ k: 'ping', t: performance.now() });
  }

  /** Call once per frame: keeps the latency estimate fresh. */
  update(dt: number): void {
    if (!this.connected || !this.peer) return;
    this.pingTimer -= dt;
    if (this.pingTimer <= 0) {
      this.pingTimer = 1;
      this.ping();
    }
  }

  /** Take all queued messages. */
  drain(): NetMsg[] {
    return this.queue.splice(0);
  }

  close(): void {
    const ws = this.ws;
    this.ws = null;
    if (ws) {
      try {
        if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ t: 'leave' }));
        ws.close();
      } catch {
        /* already closed */
      }
    }
    this.status = 'idle';
    this.peer = false;
    this.code = '';
    this.queue = [];
  }
}
