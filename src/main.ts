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
  players: $('players'),
  playerName: $<HTMLInputElement>('player-name'),
  lobby: $('lobby'),
  lobbyModal: document.querySelector('#lobby .modal') as HTMLElement,
  lobbyTitle: $('lobby-title'),
  lobbySub: $('lobby-sub'),
  lobbyCode: $('lobby-code'),
  lobbyShare: $('lobby-share'),
  versus: $('versus'),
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
let opponentName = 'Opponent';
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
  board.side = c;
  board.cinematic = true;
  await director.camTo(board.homeCam(c), new THREE.Vector3(0, 0, 0), 800);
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
    const me = `<span class="dot ${color}"></span>${escapeHtml(myName())} <span class="muted-sm">(you)</span>`;
    const them = `<span class="dot ${color === 'w' ? 'b' : 'w'}"></span>${escapeHtml(opponentName)}`;
    ui.players.innerHTML = `<span class="live" title="Connected"></span>${me}<span class="muted-sm">vs</span>${them}`;
    show(ui.players);
  } else hide(ui.players);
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
  hide(ui.lobby);
  hide(ui.versus);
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

// ---------- Online: lobby, handshake and match intro ----------

let pendingColor: PieceColor = 'w';
let connected = false;
let gotHello = false;
let introStarted = false;
let helloTimer = 0;

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

function myName(): string {
  const n = ui.playerName.value.trim().slice(0, 16);
  return n || (pendingColor === 'w' ? 'Host' : 'Guest');
}

function saveName() {
  try {
    localStorage.setItem('kingfall-name', ui.playerName.value.trim());
  } catch {
    /* storage unavailable */
  }
}

function openLobby(state: 'wait' | 'success' | 'error', title: string, sub: string, code?: string, share = false) {
  ui.lobbyModal.classList.remove('success', 'error');
  if (state !== 'wait') ui.lobbyModal.classList.add(state);
  ui.lobbyTitle.textContent = title;
  ui.lobbySub.textContent = sub;
  ui.lobbyCode.textContent = code ?? '';
  ui.lobbyCode.classList.toggle('hidden-code', !code);
  ui.lobbyShare.classList.toggle('hidden', !share);
  $('btn-lobby-cancel').textContent = state === 'error' ? 'Back' : 'Cancel';
  show(ui.lobby);
}

function closeLobby() {
  hide(ui.lobby);
}

function inviteLink() {
  return `${location.origin}${location.pathname}?join=${gameId.replace('-', '')}`;
}

function flash(btn: HTMLElement, text: string) {
  const old = btn.textContent;
  btn.textContent = text;
  setTimeout(() => (btn.textContent = old), 1500);
}

function maybeStartIntro() {
  if (introStarted || !connected) return;
  if (!gotHello) {
    // Give the other side a moment to send its name, then start anyway.
    if (!helloTimer) helloTimer = window.setTimeout(() => {
      gotHello = true;
      maybeStartIntro();
    }, 2500);
    return;
  }
  introStarted = true;
  clearTimeout(helloTimer);
  openLobby('success', 'Opponent found!', `${opponentName} joined the battle`, gameId);
  setTimeout(() => void playVersus(), 900);
}

async function playVersus() {
  closeLobby();
  const me = myName();
  const whiteName = pendingColor === 'w' ? me : opponentName;
  const blackName = pendingColor === 'b' ? me : opponentName;
  $('vs-white').textContent = whiteName;
  $('vs-black').textContent = blackName;
  $('vs-white-tag').textContent = pendingColor === 'w' ? 'You' : '';
  $('vs-black-tag').textContent = pendingColor === 'b' ? 'You' : '';
  // Restart the entry animations each time.
  ui.versus.classList.remove('leaving');
  ui.versus.querySelectorAll<HTMLElement>('.player-card, .vs').forEach((el) => {
    el.style.animation = 'none';
    void el.offsetWidth;
    el.style.animation = '';
  });
  show(ui.versus);
  hide(ui.menu);
  const count = $('vs-count');
  count.textContent = '';
  await new Promise((r) => setTimeout(r, 900));
  for (const n of ['3', '2', '1', 'Fight!']) {
    if (!net) return; // cancelled
    count.textContent = n;
    count.classList.remove('tick');
    void count.offsetWidth;
    count.classList.add('tick');
    sfx.select();
    await new Promise((r) => setTimeout(r, n === 'Fight!' ? 700 : 800));
  }
  ui.versus.classList.add('leaving');
  await new Promise((r) => setTimeout(r, 450));
  hide(ui.versus);
  startGame('online', pendingColor);
}

function resetHandshake(color: PieceColor) {
  pendingColor = color;
  connected = false;
  gotHello = false;
  introStarted = false;
  clearTimeout(helloTimer);
  helloTimer = 0;
  opponentName = color === 'w' ? 'Guest' : 'Host';
}

function setupNet(n: Net) {
  n.onConnected = () => {
    connected = true;
    n.send({ t: 'hello', name: myName() });
    if (pendingColor === 'w') openLobby('success', 'Opponent connecting', 'Getting ready...', gameId);
    else openLobby('success', 'Connected!', 'Getting ready...', gameId);
    maybeStartIntro();
  };
  n.onMessage = (m) => {
    if (m.t === 'hello') {
      opponentName = (m.name || '').toString().slice(0, 16) || opponentName;
      gotHello = true;
      maybeStartIntro();
    } else if (m.t === 'move') {
      if (mode !== 'online' || chess.turn() === myColor) return;
      void commit({ from: m.from, to: m.to, promotion: m.promotion }, false);
    } else if (m.t === 'resign') {
      endBanner('Victory', `${opponentName} resigned.`);
    } else if (m.t === 'rematch') {
      startGame('online', myColor);
    }
  };
  n.onDisconnected = () => {
    if (mode === 'online' && !over) endBanner('Opponent left', `${opponentName} disconnected.`);
    else if (!mode && !ui.lobby.classList.contains('hidden')) openLobby('error', 'Connection closed', 'The other player left before the match started.');
  };
  n.onError = (msg) => {
    if (!mode) openLobby('error', "Couldn't connect", msg);
  };
}

function cancelOnline() {
  net?.destroy();
  net = null;
  closeLobby();
  hide(ui.versus);
  show(ui.menu);
}

// Menu: single player
$('btn-ai').onclick = () => {
  depth = parseInt(ui.difficulty.value, 10);
  startGame('ai', ui.color.value as PieceColor);
};

// Menu: online host
$('btn-host').onclick = async () => {
  saveName();
  net?.destroy();
  resetHandshake('w');
  net = new Net();
  setupNet(net);
  openLobby('wait', 'Creating game', 'Setting up your battle room...');
  try {
    gameId = await net.host();
    openLobby('wait', 'Waiting for opponent', 'Share this game ID or send the invite link', gameId, true);
  } catch {
    openLobby('error', "Couldn't create a game", 'Check your internet connection and try again.');
  }
};

// Menu: online join
async function joinGame(code: string) {
  if (code.replace(/[^A-Za-z0-9]/g, '').length < 6) {
    ui.onlineStatus.textContent = 'Enter the 6 character game ID.';
    return;
  }
  saveName();
  net?.destroy();
  resetHandshake('b');
  net = new Net();
  setupNet(net);
  const clean = code.toUpperCase().replace(/[^A-Z0-9]/g, '');
  gameId = `${clean.slice(0, 3)}-${clean.slice(3, 6)}`;
  openLobby('wait', 'Joining game', 'Connecting to your opponent...', gameId);
  try {
    await net.join(clean);
  } catch {
    openLobby('error', "Couldn't connect", 'Check your internet connection and try again.');
  }
}

$('btn-join').onclick = () => void joinGame(ui.joinCode.value.trim());
ui.joinCode.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') $('btn-join').click();
});

$('btn-lobby-cancel').onclick = cancelOnline;
$('btn-copy-code').onclick = (e) => {
  void navigator.clipboard?.writeText(gameId);
  flash(e.currentTarget as HTMLElement, 'Copied!');
};
$('btn-copy-link').onclick = async (e) => {
  const link = inviteLink();
  const btn = e.currentTarget as HTMLElement;
  // Use the native share sheet on phones, clipboard elsewhere.
  if (navigator.share && /Mobi|Android|iPhone/i.test(navigator.userAgent)) {
    try {
      await navigator.share({ title: 'Play Kingfall with me', text: `Join my chess battle. Game ID ${gameId}`, url: link });
      return;
    } catch {
      /* share cancelled, fall back to copy */
    }
  }
  void navigator.clipboard?.writeText(link);
  flash(btn, 'Link copied!');
};

// Restore the saved name and open invite links (?join=CODE).
try {
  ui.playerName.value = localStorage.getItem('kingfall-name') ?? '';
} catch {
  /* storage unavailable */
}
const joinParam = new URLSearchParams(location.search).get('join');
if (joinParam) {
  history.replaceState(null, '', location.pathname);
  ui.joinCode.value = joinParam;
  setTimeout(() => void joinGame(joinParam), 300);
}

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
