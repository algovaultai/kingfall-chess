<div align="center">

# ♚ Kingfall: Cinematic 3D Chess

### Free, open source 3D chess for the browser. Every capture is a battle.

[![Live demo](https://img.shields.io/badge/play-live%20demo-e0b45a?style=for-the-badge)](https://algovaultai.github.io/kingfall-chess/)
[![GitHub stars](https://img.shields.io/github/stars/algovaultai/kingfall-chess?style=for-the-badge&color=e0b45a)](https://github.com/algovaultai/kingfall-chess/stargazers)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue?style=for-the-badge)](LICENSE)
![Three.js](https://img.shields.io/badge/Three.js-black?style=for-the-badge&logo=three.js)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white)

Play against the computer or challenge a friend online with a 6 character game ID.
No sign up, no install, no server to pay for.

**[▶ Play the live demo](https://algovaultai.github.io/kingfall-chess/)**

<!-- Record a 5 to 10 second GIF of a capture animation and put it here. It is the most important thing in this README. -->
![Kingfall capture battle](docs/screenshot.png)

</div>

---

## Why Kingfall?

Most browser chess games are flat and silent. Kingfall turns every capture into a short cinematic fight and every checkmate into a finale, while keeping real chess rules underneath. It runs entirely in the browser, works on desktop and mobile, and online games need no account and no paid server.

## Features

- **Capture battles.** The camera swoops in, the attacker winds up and strikes, and the defeated piece is knocked off the board in a burst of particles.
- **Checkmate finale.** The camera circles the doomed king, the king topples, and the winning army celebrates.
- **Play vs Computer.** Four difficulty levels (Easy to Grandmaster). The engine runs in a Web Worker so the game never freezes.
- **Play Online.** Create a game, share the ID (like `KQ7-M2X`), and your friend joins instantly. Peer to peer, so moves go straight between browsers.
- **Full chess rules.** Castling, en passant, promotion (with a picker), check, checkmate, stalemate and all draw rules.
- **Animation modes.** Cinematic, Quick, or Off, switchable mid game.
- **Synthesized sound.** Every sound is generated in code. No audio files.
- **Zero asset licensing risk.** Every piece is built from code with Three.js, so the repo is small and fully open.

## Quick start

```bash
git clone https://github.com/algovaultai/kingfall-chess.git
cd kingfall-chess
npm install
npm run dev
```

Open the URL Vite prints (usually http://localhost:5173).

To test online mode on one machine, open the game in two browser windows: create a game in one, join with the ID in the other.

## Build and deploy

```bash
npm run build     # outputs to dist/
npm run preview   # serves the production build locally
```

**GitHub Pages (automatic):** this repo includes `.github/workflows/deploy.yml`.
1. Push to `main`.
2. In your repo, go to **Settings > Pages** and set **Source** to **GitHub Actions**.
3. Every push to `main` now deploys the game.

## How it works

| Part | Tech | Folder |
| --- | --- | --- |
| Rules and move validation | [chess.js](https://github.com/jhlywa/chess.js) | `src/main.ts` |
| 3D board, pieces, camera, particles | [Three.js](https://threejs.org) | `src/scene` |
| Capture, check and checkmate cinematics | Custom tween director | `src/animations` |
| Computer opponent | Alpha-beta search in a Web Worker | `src/ai` |
| Online play by game ID | [PeerJS](https://peerjs.com) (WebRTC) | `src/online` |
| Menus, HUD, sound | Plain DOM and Web Audio | `index.html`, `src/ui` |

**Online mode:** the host registers a short game ID on the public PeerJS signaling server. The guest connects to it, and from then on only moves (like `e2 to e4`) travel between the two browsers. Each browser validates the move with chess.js and plays the animation locally, so both players see the same battle with almost no network traffic.

## Roadmap

- [ ] Rigged character models (knights, archers, a crowned king) with real attack animations per piece type
- [ ] Unique capture animations for every attacker and victim pair
- [ ] Stronger engine option (Stockfish WASM)
- [ ] Reconnect to an online game after a refresh
- [ ] Move list, clocks and time controls
- [ ] Board and piece themes
- [ ] Spectator mode and game replays
- [ ] Mobile touch polish

Want to help with one of these? Open an issue or a pull request.

## Contributing

1. Fork the repo and create a branch: `git checkout -b feature/my-idea`
2. Run `npm run dev` and make your change
3. Make sure `npm run build` passes
4. Open a pull request with a short description and, for visual changes, a GIF

Issues labelled **good first issue** are a great place to start.

## License

[MIT](LICENSE). Use it, fork it, learn from it.

---

<div align="center">

Built by **[Sreeraj KS](https://github.com/algovaultai)** with AI.
If you enjoyed it, a ⭐ helps the project reach more players.

</div>
