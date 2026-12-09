/// <reference lib="webworker" />
// Built-in chess engine (alpha-beta search) running in a Web Worker so the UI never freezes.
// Kept dependency free so the project can stay MIT licensed. Stockfish can be plugged in later.
import { Chess, Move } from 'chess.js';

const VAL: Record<string, number> = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };
const MATE = 100000;

function evaluate(c: Chess): number {
  // Score from white's point of view.
  let s = 0;
  const board = c.board();
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const p = board[r][f];
      if (!p) continue;
      let v = VAL[p.type];
      const adv = p.color === 'w' ? 7 - r : r; // how far the piece has advanced
      const center = 3.5 - Math.max(Math.abs(f - 3.5), Math.abs(r - 3.5)); // 0 edge to 3 center
      if (p.type === 'p') v += adv * 8 + (f >= 2 && f <= 5 ? center * 4 : 0);
      else if (p.type === 'n' || p.type === 'b') v += center * 10;
      else if (p.type === 'q') v += center * 3;
      else if (p.type === 'k') v += adv === 0 ? 15 : -adv * 8;
      s += p.color === 'w' ? v : -v;
    }
  }
  return s;
}

function moveScore(m: Move): number {
  let s = 0;
  if (m.captured) s += VAL[m.captured] * 10 - VAL[m.piece];
  if (m.promotion) s += 800;
  return s;
}

function negamax(c: Chess, depth: number, alpha: number, beta: number, color: number): number {
  if (depth === 0) return color * evaluate(c);
  const moves = c.moves({ verbose: true });
  if (moves.length === 0) return c.inCheck() ? -MATE - depth : 0;
  if (c.isDraw()) return 0;
  moves.sort((a, b) => moveScore(b) - moveScore(a));
  let best = -Infinity;
  for (const m of moves) {
    c.move({ from: m.from, to: m.to, promotion: m.promotion });
    const v = -negamax(c, depth - 1, -beta, -alpha, -color);
    c.undo();
    if (v > best) best = v;
    if (v > alpha) alpha = v;
    if (alpha >= beta) break;
  }
  return best;
}

self.onmessage = (e: MessageEvent<{ fen: string; depth: number; noise: number }>) => {
  const { fen, depth, noise } = e.data;
  const c = new Chess(fen);
  const color = c.turn() === 'w' ? 1 : -1;
  const moves = c.moves({ verbose: true });
  moves.sort((a, b) => moveScore(b) - moveScore(a));
  let best: Move | null = null;
  let bestV = -Infinity;
  for (const m of moves) {
    c.move({ from: m.from, to: m.to, promotion: m.promotion });
    const alpha = noise > 0 ? -Infinity : bestV;
    let v = -negamax(c, depth - 1, -Infinity, -alpha, -color);
    c.undo();
    v += (Math.random() * 2 - 1) * noise;
    if (v > bestV) {
      bestV = v;
      best = m;
    }
  }
  if (best) self.postMessage({ from: best.from, to: best.to, promotion: best.promotion });
};
