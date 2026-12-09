import * as THREE from 'three';
import { Board3D } from '../scene/board3d';
import type { PieceColor, PieceType } from '../scene/pieces';
import { ease, tween, wait } from './tween';
import { sfx } from '../ui/sound';

export type AnimMode = 'cinematic' | 'quick' | 'off';

/** Plays every on-board animation: moves, capture battles, check and checkmate. */
export class Director {
  constructor(private b: Board3D, public mode: AnimMode = 'cinematic') {}

  private setFlash(g: THREE.Group, color: number, intensity: number) {
    for (const m of g.userData.mats as THREE.MeshStandardMaterial[]) {
      m.emissive.setHex(color);
      m.emissiveIntensity = intensity;
    }
  }

  private saveCam() {
    return { pos: this.b.camera.position.clone(), target: this.b.controls.target.clone() };
  }

  async camTo(pos: THREE.Vector3, target: THREE.Vector3, ms: number) {
    const p0 = this.b.camera.position.clone();
    const t0 = this.b.controls.target.clone();
    await tween(ms, (t) => {
      this.b.camera.position.lerpVectors(p0, pos, t);
      this.b.controls.target.lerpVectors(t0, target, t);
    });
  }

  async move(g: THREE.Group, to: string, isKnight = false) {
    const from = g.position.clone();
    const dest = Board3D.squareToPos(to);
    const ms = this.mode === 'cinematic' ? 420 : this.mode === 'quick' ? 240 : 0;
    const h = isKnight ? 0.9 : 0.18;
    await tween(ms, (t) => {
      g.position.lerpVectors(from, dest, t);
      g.position.y = Math.sin(Math.PI * t) * h;
    });
    g.position.copy(dest);
  }

  /** The battle: approach, wind up, strike, knock the victim off the board, step in. */
  async capture(att: THREE.Group, victim: THREE.Group, toSq: string) {
    const toPos = Board3D.squareToPos(toSq);
    const vicPos = victim.position.clone();

    if (this.mode === 'off') {
      this.b.removePiece(victim);
      att.position.copy(toPos);
      sfx.capture();
      return;
    }

    const cine = this.mode === 'cinematic';
    const fromPos = att.position.clone();
    const dir = vicPos.clone().sub(fromPos).setY(0);
    if (dir.lengthSq() < 1e-6) dir.set(0, 0, -1);
    dir.normalize();
    const saved = this.saveCam();

    if (cine) {
      this.b.cinematic = true;
      const mid = fromPos.clone().lerp(vicPos, 0.6);
      const side = new THREE.Vector3(dir.z, 0, -dir.x);
      const toCam = this.b.camera.position.clone().sub(mid).setY(0);
      if (toCam.dot(side) < 0) side.negate();
      const camPos = mid.clone().add(side.multiplyScalar(3)).add(dir.clone().multiplyScalar(-1.2)).setY(2);
      await this.camTo(camPos, mid.clone().setY(0.45), 650);
    }

    // Approach
    const isKnight = att.userData.type === 'n';
    const strikeFrom = vicPos.clone().sub(dir.clone().multiplyScalar(0.8));
    const a0 = att.position.clone();
    await tween(cine ? 420 : 200, (t) => {
      att.position.lerpVectors(a0, strikeFrom, t);
      att.position.y = Math.sin(Math.PI * t) * (isKnight ? 0.7 : 0.15);
    });

    // Wind up (squash back)
    const back = strikeFrom.clone().sub(dir.clone().multiplyScalar(0.18));
    await tween(cine ? 220 : 110, (t) => {
      att.position.lerpVectors(strikeFrom, back, t);
      att.scale.set(1 + 0.08 * t, 1 - 0.15 * t, 1 + 0.08 * t);
    }, ease.out);

    // Strike (stretch forward)
    const hit = vicPos.clone().sub(dir.clone().multiplyScalar(0.42));
    await tween(cine ? 110 : 70, (t) => {
      att.position.lerpVectors(back, hit, t);
      att.scale.set(1.08 - 0.14 * t, 0.85 + 0.3 * t, 1.08 - 0.14 * t);
    }, ease.in);

    // Impact
    sfx.capture();
    this.b.shakeAmount = cine ? 0.22 : 0.1;
    this.setFlash(victim, 0xff3020, 2.5);
    const shard = victim.userData.color === 'w' ? 0xf1e6d0 : 0x8a8aa0;
    this.b.burst(vicPos.clone().setY(0.5), shard, cine ? 90 : 50);
    this.b.burst(vicPos.clone().setY(0.5), 0xffb347, cine ? 40 : 20);
    if (cine) await wait(70); // hit stop

    // Knockback and recover
    const v0 = victim.position.clone();
    const ry = victim.rotation.y;
    const spin = Math.random() < 0.5 ? -1 : 1;
    const knock = tween(cine ? 750 : 380, (t) => {
      victim.position.copy(v0).add(dir.clone().multiplyScalar(2.6 * t));
      victim.position.y = Math.sin(Math.PI * Math.min(1, t * 1.1)) * 1.4 * (1 - t * 0.3);
      victim.rotation.set(t * 6 * spin, ry, t * 4);
      victim.scale.setScalar(Math.max(0.001, t < 0.6 ? 1 : 1 - (t - 0.6) / 0.4));
    }, ease.out);
    const recover = tween(cine ? 250 : 150, (t) => {
      att.scale.set(0.94 + 0.06 * t, 1.15 - 0.15 * t, 0.94 + 0.06 * t);
    });
    await Promise.all([knock, recover]);
    this.b.removePiece(victim);

    // Step into the square
    const h0 = att.position.clone();
    await tween(cine ? 260 : 150, (t) => {
      att.position.lerpVectors(h0, toPos, t);
      att.position.y = Math.sin(Math.PI * t) * 0.08;
    });
    att.position.copy(toPos);
    att.scale.set(1, 1, 1);

    if (cine) {
      await this.camTo(saved.pos, saved.target, 650);
      this.b.cinematic = false;
    }
  }

  async check(king: THREE.Group) {
    await tween(this.mode === 'off' ? 300 : 700, (t) => {
      this.setFlash(king, 0xff2a2a, Math.abs(Math.sin(t * Math.PI * 2)) * 1.6);
    }, ease.linear);
    this.setFlash(king, 0x000000, 0);
  }

  /** The finale: the king pulses, the camera circles, the king falls, the winners celebrate. */
  async checkmate(king: THREE.Group, winner: PieceColor) {
    sfx.mate();
    const kp = king.position.clone();
    const ry = king.rotation.y;
    const tilt = Math.random() < 0.5 ? 1 : -1;

    if (this.mode === 'off') {
      king.rotation.set(0, ry, tilt * (Math.PI / 2));
      king.position.y = 0.32;
      return;
    }

    const cine = this.mode === 'cinematic';
    const saved = this.saveCam();

    await tween(cine ? 700 : 350, (t) => {
      this.setFlash(king, 0xff2020, Math.abs(Math.sin(t * Math.PI * 3)) * 2);
    }, ease.linear);

    let orbit: Promise<void> = Promise.resolve();
    if (cine) {
      this.b.cinematic = true;
      const p0 = this.b.camera.position.clone();
      const t0 = this.b.controls.target.clone();
      const start = Math.atan2(p0.x - kp.x, p0.z - kp.z);
      const target = new THREE.Vector3(kp.x, 0.5, kp.z);
      orbit = tween(3200, (t) => {
        const a = start + t * Math.PI * 1.25;
        const r = 4.2 - 1.2 * t;
        const orbitPos = new THREE.Vector3(kp.x + Math.sin(a) * r, 2.6 - 0.8 * t, kp.z + Math.cos(a) * r);
        const blend = ease.inOut(Math.min(1, t * 4));
        this.b.camera.position.lerpVectors(p0, orbitPos, blend);
        this.b.controls.target.lerpVectors(t0, target, blend);
      }, ease.linear);
      await wait(600);
    }

    // The king falls
    await tween(cine ? 900 : 450, (t) => {
      king.rotation.set(0, ry, tilt * (Math.PI / 2) * t);
      king.position.y = 0.32 * t + Math.sin(Math.PI * t) * 0.25;
    }, ease.in);
    this.setFlash(king, 0x000000, 0);
    this.b.shakeAmount = cine ? 0.3 : 0.12;
    this.b.burst(kp.clone().setY(0.4), 0xffd166, 120);
    sfx.capture();

    // Winners celebrate
    const winners = [...this.b.pieces.values()].filter((p) => p.userData.color === winner);
    winners.forEach((p, i) => {
      const y0 = p.position.y;
      setTimeout(() => void tween(500, (t) => { p.position.y = y0 + Math.sin(Math.PI * t) * 0.35; }), i * 60);
    });

    await orbit;
    if (cine) {
      await wait(300);
      await this.camTo(saved.pos, saved.target, 900);
      this.b.cinematic = false;
    }
  }

  async promote(old: THREE.Group, type: PieceType, color: PieceColor, square: string) {
    this.b.removePiece(old);
    const g = this.b.addPiece(type, color, square);
    this.b.burst(g.position.clone().setY(0.6), 0xffd166, 60);
    await tween(this.mode === 'off' ? 0 : 350, (t) => g.scale.setScalar(Math.max(0.001, t)), ease.outBack);
    g.scale.setScalar(1);
  }
}
