import './style.css';
import { Chess, Move, Square } from 'chess.js';
import * as THREE from 'three';
import { Board3D } from './scene/board3d';
import { AnimMode, Director } from './animations/director';
import { Net } from './online/net';
import { setSound, sfx } from './ui/sound';
import type { PieceColor, PieceType } from './scene/pieces';

type Mode = 'ai' | 'online' | null;
type MoveInput = { from: string; to: string; promotion?: string };

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const show = (el: HTMLElement) => el.classList.remove('hidden');
const hide = (el: HTMLElement) => el.classList.add('hidden');

const ui = {
  menu: $('menu'),
  hud: $('hud'),
  banner: $('banner'),
  promo: $('promo'),
  status: $('status'),
  gameId: $('gameid'),
  onlineStatus: $('online-status'),
  difficulty: $<HTMLSelectElement>('difficulty'),
  color: $<HTMLSelectElement>('color'),
  anim: $<HTMLSelectElement>('anim'),
  sound: $<HTMLInputElement>('sound'),
  joinCode: $<HTMLInputElement>('join-code'),
  btnAnim: $('btn-anim'),
  btnUndo: $('btn-undo'),
};

const board = new Board3D($('app'));
const director = new Director(board);
const chess = new Chess();
const ai = new Worker(new URL('./ai/ai.worker.ts', import.meta.url), { type: 'module' });

let mode: Mode = null;
let myColor: PieceColor = 'w';
let depth = 2;
let busy = false;
let over = false;
let selected: string | null = null;
let net: Net | null = null;
let gameId = '';
let aiToken = 0;

board.sync(chess.board());
board.controls.autoRotate = true;
board.controls.autoRotateSpeed = 0.6;

const ANIM_LABEL: Record<AnimMode, string> = { cinematic: 'Cinematic', quick: 'Quick', off: 'Animations off' };

function setAnim(m: AnimMode) {
  director.mode = m;
  ui.anim.value = m;
  ui.btnAnim.textContent = ANIM_LABEL[m];
}

function setStatus(text: string) {
  ui.status.textContent = text;
}

function updateStatus() {
  if (over) return;
  const mine = chess.turn() === myColor;
  let text = mine ? 'Your move' : mode === 'ai' ? 'Computer is thinking...' : "Opponent's move";
  if (chess.inCheck()) text += mine ? ' (you are in check!)' : ' (check!)';
  setStatus(text);
}

async function setCameraSide(c: PieceColor) {
  board.cinematic = true;
  await director.camTo(new THREE.Vector3(0, 9, c === 'w' ? 9 : -9), new THREE.Vector3(0, 0, 0), 800);
  board.cinematic = false;
}

function startGame(m: Exclude<Mode, null>, color: PieceColor) {
  aiToken++;
  mode = m;
  myColor = color;
  over = false;
  busy = false;
  chess.reset();
  board.sync(chess.board());
  select(null);
  board.controls.autoRotate = false;
  hide(ui.menu);
  hide(ui.banner);
  hide(ui.promo);
  show(ui.hud);
  ui.btnUndo.style.display = m === 'ai' ? '' : 'none';
  if (m === 'online') {
    ui.gameId.innerHTML = `Game ID <b>${gameId}</b>. You play ${color === 'w' ? 'White' : 'Black'}`;
    show(ui.gameId);
  } else hide(ui.gameId);
  void setCameraSide(color);
  updateStatus();
  if (m === 'ai' && chess.turn() !== myColor) aiMove();
}

function leaveGame() {
  aiToken++;
  net?.destroy();
  net = null;
  mode = null;
  over = false;
  busy = false;
  select(null);
  hide(ui.hud);
  hide(ui.banner);
  hide(ui.promo);
  show(ui.menu);
  ui.onlineStatus.textContent = '';
  board.controls.autoRotate = true;
}

function endBanner(title: string, sub: string) {
  over = true;
  setStatus(title);
  $('banner-title').textContent = title;
  $('banner-sub').textContent = sub;
  show(ui.banner);
}

function select(sq: string | null) {
  selected = sq;
  if (!sq) {
    board.clearMarkers();
    return;
  }
  const legal = chess.moves({ square: sq as Square, verbose: true }) as Move[];
  board.showMarkers(sq, legal.map((m) => ({ square: m.to, capture: !!m.captured })));
  sfx.select();
}

function askPromotion(): Promise<string> {
  return new Promise((resolve) => {
    show(ui.promo);
    ui.promo.querySelectorAll<HTMLButtonElement>('button').forEach((b) => {
      b.onclick = () => {
        hide(ui.promo);
        resolve(b.dataset.p ?? 'q');
      };
    });
  });
}

board.onSquareClick = (sq) => {
  if (!mode || busy || over || chess.turn() !== myColor) return;

  if (selected) {
    const legal = chess.moves({ square: selected as Square, verbose: true }) as Move[];
    const matches = legal.filter((m) => m.to === sq);
    if (matches.length) {
      const from = selected;
      select(null);
      if (matches.some((m) => m.promotion)) {
        busy = true;
        void askPromotion().then((p) => {
          busy = false;
          void commit({ from, to: sq, promotion: p }, true);
        });
      } else {
        void commit({ from, to: sq }, true);
      }
      return;
    }
  }

  const p = chess.get(sq as Square);
  if (p && p.color === myColor) select(sq === selected ? null : sq);
  else select(null);
};

async function commit(m: MoveInput, local: boolean) {
  let move: Move | null = null;
  try {
    move = chess.move(m);
  } catch {
    move = null;
  }
  if (!move) return;

  busy = true;
  board.clearMarkers();
  if (local && mode === 'online') net?.send({ t: 'move', from: m.from, to: m.to, promotion: m.promotion });

  const token = aiToken;
  await animateMove(move);
  if (token !== aiToken) return; // game was reset during the animation
  await afterMove();
  busy = false;

  if (!over && mode === 'ai' && chess.turn() !== myColor) aiMove();
}

async function animateMove(mv: Move) {
  const g = board.pieces.get(mv.from);
  if (!g) {
    board.sync(chess.board());
    return;
  }

  let capSq: string | null = null;
  if (mv.flags.includes('e')) capSq = mv.to[0] + mv.from[1]; // en passant
  else if (mv.captured) capSq = mv.to;
  const victim = capSq ? board.pieces.get(capSq) : undefined;

  board.pieces.delete(mv.from);
  if (capSq) board.pieces.delete(capSq);
  board.pieces.set(mv.to, g);
  g.userData.square = mv.to;

  const jobs: Promise<void>[] = [];

  // Castling also moves the rook.
  const kingSide = mv.flags.includes('k');
  if (kingSide || mv.flags.includes('q')) {
    const rank = mv.from[1];
    const rf = (kingSide ? 'h' : 'a') + rank;
    const rt = (kingSide ? 'f' : 'd') + rank;
    const rook = board.pieces.get(rf);
    if (rook) {
      board.pieces.delete(rf);
      board.pieces.set(rt, rook);
      rook.userData.square = rt;
      jobs.push(director.move(rook, rt));
    }
  }

  if (victim) {
    jobs.unshift(director.capture(g, victim, mv.to));
  } else {
    sfx.move();
    jobs.unshift(director.move(g, mv.to, mv.piece === 'n'));
  }
  await Promise.all(jobs);

  if (mv.promotion) await director.promote(g, mv.promotion as PieceType, mv.color, mv.to);
}

function findKing(color: PieceColor): string | null {
  for (const row of chess.board()) {
    for (const p of row) if (p && p.type === 'k' && p.color === color) return p.square;
  }
  return null;
}

async function afterMove() {
  if (chess.isCheckmate()) {
    over = true;
    const loser = chess.turn();
    const winner: PieceColor = loser === 'w' ? 'b' : 'w';
    setStatus('Checkmate!');
    const ks = findKing(loser);
    const king = ks ? board.pieces.get(ks) : undefined;
    if (king) await director.checkmate(king, winner);
    const youWon = winner === myColor;
    endBanner(youWon ? 'Victory' : 'Defeat', youWon ? 'Checkmate. The enemy king has fallen.' : 'Checkmate. Your king has fallen.');
    return;
  }

  if (chess.isDraw()) {
    const reason = chess.isStalemate()
      ? 'Stalemate.'
      : chess.isThreefoldRepetition()
        ? 'Threefold repetition.'
        : chess.isInsufficientMaterial()
          ? 'Insufficient material.'
          : '50-move rule.';
    endBanner('Draw', reason);
    return;
  }

  if (chess.inCheck()) {
    sfx.check();
    const ks = findKing(chess.turn());
    const king = ks ? board.pieces.get(ks) : undefined;
    if (king) void director.check(king);
  }
  updateStatus();
}

function aiMove() {
  const token = aiToken;
  const started = performance.now();
  setStatus('Computer is thinking...');
  ai.onmessage = (e: MessageEvent<MoveInput>) => {
    const delay = Math.max(0, 450 - (performance.now() - started));
    setTimeout(() => {
      if (token !== aiToken || mode !== 'ai' || over) return;
      void commit(e.data, false);
    }, delay);
  };
  const noise = depth === 1 ? 120 : depth === 2 ? 25 : 0;
  ai.postMessage({ fen: chess.fen(), depth, noise });
}

function setupNet(n: Net) {
  n.onMessage = (m) => {
    if (m.t === 'move') {
      if (mode !== 'online' || chess.turn() === myColor) return;
      void commit({ from: m.from, to: m.to, promotion: m.promotion }, false);
    } else if (m.t === 'resign') {
      endBanner('Victory', 'Your opponent resigned.');
    } else if (m.t === 'rematch') {
      startGame('online', myColor);
    }
  };
  n.onDisconnected = () => {
    if (mode === 'online' && !over) endBanner('Opponent left', 'The connection was closed.');
  };
  n.onError = (msg) => {
    ui.onlineStatus.textContent = msg;
  };
}

// Menu: single player
$('btn-ai').onclick = () => {
  depth = parseInt(ui.difficulty.value, 10);
  startGame('ai', ui.color.value as PieceColor);
};

// Menu: online host
$('btn-host').onclick = async () => {
  net?.destroy();
  net = new Net();
  setupNet(net);
  net.onConnected = () => startGame('online', 'w');
  ui.onlineStatus.textContent = 'Creating game...';
  try {
    gameId = await net.host();
    ui.onlineStatus.innerHTML = `Your game ID: <b id="copy-id" title="Click to copy">${gameId}</b><br/>Share it with a friend. Waiting for opponent...`;
    $('copy-id').onclick = () => {
      void navigator.clipboard?.writeText(gameId);
      ui.onlineStatus.innerHTML = ui.onlineStatus.innerHTML.replace('Share it', 'Copied! Share it');
    };
  } catch {
    ui.onlineStatus.textContent = 'Could not create a game. Check your connection and try again.';
  }
};

// Menu: online join
$('btn-join').onclick = async () => {
  const code = ui.joinCode.value.trim();
  if (code.replace(/[^A-Za-z0-9]/g, '').length < 6) {
    ui.onlineStatus.textContent = 'Enter the 6 character game ID.';
    return;
  }
  net?.destroy();
  net = new Net();
  setupNet(net);
  gameId = code.toUpperCase();
  net.onConnected = () => startGame('online', 'b');
  ui.onlineStatus.textContent = 'Connecting...';
  try {
    await net.join(code);
  } catch {
    ui.onlineStatus.textContent = 'Could not connect. Check your connection and try again.';
  }
};
ui.joinCode.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') $('btn-join').click();
});

// Settings
ui.anim.onchange = () => setAnim(ui.anim.value as AnimMode);
ui.sound.onchange = () => setSound(ui.sound.checked);
ui.btnAnim.onclick = () => {
  const order: AnimMode[] = ['cinematic', 'quick', 'off'];
  setAnim(order[(order.indexOf(director.mode) + 1) % order.length]);
};

// HUD
ui.btnUndo.onclick = () => {
  if (mode !== 'ai' || busy) return;
  aiToken++;
  chess.undo();
  if (chess.turn() !== myColor) chess.undo();
  over = false;
  hide(ui.banner);
  board.sync(chess.board());
  select(null);
  updateStatus();
  if (chess.turn() !== myColor) aiMove();
};

$('btn-resign').onclick = () => {
  if (!mode || over) return;
  if (mode === 'online') net?.send({ t: 'resign' });
  endBanner('Defeat', 'You resigned.');
};

$('btn-menu').onclick = leaveGame;
$('btn-banner-menu').onclick = leaveGame;

$('btn-again').onclick = () => {
  if (mode === 'ai') startGame('ai', myColor);
  else if (mode === 'online') {
    if (!net?.conn?.open) {
      leaveGame();
      return;
    }
    net.send({ t: 'rematch' });
    startGame('online', myColor);
  }
};

setAnim('cinematic');

// Dev-only hook for debugging and automated tests. Not included in production builds.
if (import.meta.env.DEV) {
  (window as unknown as Record<string, unknown>).__kingfall = { chess, commit, startGame, board, director };
}
