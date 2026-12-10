import Peer, { DataConnection } from 'peerjs';

export type NetMsg =
  | { t: 'hello'; name: string }
  | { t: 'move'; from: string; to: string; promotion?: string }
  | { t: 'resign' }
  | { t: 'rematch' };

const PREFIX = 'kingfall-';
const CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O or 1/I to avoid typos

function makeCode(): string {
  let s = '';
  for (let i = 0; i < 6; i++) s += CHARS[Math.floor(Math.random() * CHARS.length)];
  return s;
}

export const formatCode = (c: string) => `${c.slice(0, 3)}-${c.slice(3)}`;
export const cleanCode = (c: string) => c.toUpperCase().replace(/[^A-Z0-9]/g, '');

/**
 * Peer-to-peer online play using PeerJS. The host registers a short game ID,
 * the guest connects to it, and only moves are sent over the wire.
 */
export class Net {
  peer: Peer | null = null;
  conn: DataConnection | null = null;
  onMessage: (m: NetMsg) => void = () => {};
  onConnected: () => void = () => {};
  onDisconnected: () => void = () => {};
  onError: (msg: string) => void = () => {};

  async host(): Promise<string> {
    for (let i = 0; i < 3; i++) {
      const code = makeCode();
      try {
        await this.open(PREFIX + code);
        return formatCode(code);
      } catch (err: any) {
        if (err?.type !== 'unavailable-id') throw err;
      }
    }
    throw new Error('Could not create a game ID');
  }

  async join(code: string) {
    await this.open();
    const conn = this.peer!.connect(PREFIX + cleanCode(code), { reliable: true });
    this.bind(conn);
  }

  send(m: NetMsg) {
    if (this.conn?.open) void this.conn.send(m);
  }

  destroy() {
    this.conn?.close();
    this.peer?.destroy();
    this.conn = null;
    this.peer = null;
  }

  private open(id?: string): Promise<void> {
    return new Promise((resolve, reject) => {
      this.peer?.destroy();
      const p = id ? new Peer(id) : new Peer();
      this.peer = p;
      let opened = false;
      p.on('open', () => {
        opened = true;
        resolve();
      });
      p.on('error', (err: any) => {
        if (!opened) return reject(err);
        if (err?.type === 'peer-unavailable') this.onError('Game ID not found. Check the ID and try again.');
        else this.onError(`Connection problem (${err?.type ?? 'unknown'}).`);
      });
      p.on('connection', (c) => {
        if (this.conn?.open) {
          c.on('open', () => c.close()); // game is full
          return;
        }
        this.bind(c);
      });
      p.on('disconnected', () => {
        try {
          p.reconnect();
        } catch {
          /* peer destroyed */
        }
      });
    });
  }

  private bind(c: DataConnection) {
    this.conn = c;
    c.on('open', () => this.onConnected());
    c.on('data', (d) => this.onMessage(d as NetMsg));
    c.on('close', () => this.onDisconnected());
  }
}
