import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { createPiece, PieceColor, PieceType } from './pieces';

export interface Marker {
  square: string;
  capture: boolean;
}

interface Burst {
  points: THREE.Points;
  vel: Float32Array;
  life: number;
  max: number;
}

type BoardCell = { square: string; type: string; color: string } | null;

export class Board3D {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly controls: OrbitControls;
  readonly pieces = new Map<string, THREE.Group>();
  onSquareClick: (square: string) => void = () => {};
  /** While true, the camera is driven by animations instead of orbit controls. */
  cinematic = false;
  shakeAmount = 0;
  /** Which side the player looks from. */
  side: 'w' | 'b' = 'w';
  /** Touch screens get a lighter renderer. */
  readonly mobile = window.matchMedia('(pointer: coarse)').matches;

  private squares: THREE.Mesh[] = [];
  private markerGroup = new THREE.Group();
  private bursts: Burst[] = [];
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private downAt = { x: 0, y: 0 };
  private clock = new THREE.Clock();
  private markerGeo = {
    dot: new THREE.CircleGeometry(0.14, 24),
    ring: new THREE.RingGeometry(0.36, 0.46, 32),
    square: new THREE.PlaneGeometry(1, 1),
  };
  private markerMat = {
    dot: new THREE.MeshBasicMaterial({ color: 0x5dd39e, transparent: true, opacity: 0.85 }),
    ring: new THREE.MeshBasicMaterial({ color: 0xff4d4d, transparent: true, opacity: 0.9 }),
    square: new THREE.MeshBasicMaterial({ color: 0xffd166, transparent: true, opacity: 0.35 }),
  };

  static squareToPos(square: string): THREE.Vector3 {
    const file = square.charCodeAt(0) - 97;
    const rank = parseInt(square[1], 10);
    return new THREE.Vector3(file - 3.5, 0, 4.5 - rank);
  }

  constructor(container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, window.matchMedia('(pointer: coarse)').matches ? 1.5 : 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);

    this.scene.background = new THREE.Color(0x0d0f14);
    this.scene.fog = new THREE.Fog(0x0d0f14, 18, 40);

    this.camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.1, 100);
    this.applyLens();
    this.camera.position.copy(this.homeCam('w'));

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(0, 0, 0);
    this.controls.enableDamping = true;
    this.controls.enablePan = false;
    this.controls.maxPolarAngle = Math.PI * 0.45;
    this.applyLens();

    this.buildLights();
    this.buildBoard();
    this.scene.add(this.markerGroup);

    window.addEventListener('resize', () => this.resize());
    const el = this.renderer.domElement;
    el.addEventListener('pointerdown', (e) => {
      this.downAt = { x: e.clientX, y: e.clientY };
    });
    el.addEventListener('pointerup', (e) => {
      // Ignore drags, they rotate the camera.
      if (Math.hypot(e.clientX - this.downAt.x, e.clientY - this.downAt.y) > 6) return;
      const sq = this.pick(e.clientX, e.clientY);
      if (sq) this.onSquareClick(sq);
    });

    this.renderer.setAnimationLoop(() => this.frame());
  }

  private buildLights() {
    this.scene.add(new THREE.HemisphereLight(0xbfd4ff, 0x1a120b, 0.6));

    const key = new THREE.DirectionalLight(0xfff1dc, 2.2);
    key.position.set(5, 10, 4);
    key.castShadow = true;
    key.shadow.mapSize.set(this.mobile ? 1024 : 2048, this.mobile ? 1024 : 2048);
    const cam = key.shadow.camera as THREE.OrthographicCamera;
    cam.left = -7;
    cam.right = 7;
    cam.top = 7;
    cam.bottom = -7;
    cam.near = 1;
    cam.far = 30;
    key.shadow.bias = -0.0005;
    this.scene.add(key);

    const rim = new THREE.DirectionalLight(0x6fa8ff, 0.8);
    rim.position.set(-6, 5, -6);
    this.scene.add(rim);
  }

  private buildBoard() {
    const frame = new THREE.Mesh(
      new THREE.BoxGeometry(9.4, 0.5, 9.4),
      new THREE.MeshStandardMaterial({ color: 0x2a1b12, roughness: 0.6 }),
    );
    frame.position.y = -0.36;
    frame.receiveShadow = true;
    this.scene.add(frame);

    const ground = new THREE.Mesh(
      new THREE.CircleGeometry(30, 64),
      new THREE.MeshStandardMaterial({ color: 0x111318, roughness: 1 }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.62;
    ground.receiveShadow = true;
    this.scene.add(ground);

    const light = new THREE.MeshStandardMaterial({ color: 0xe9dcc0, roughness: 0.45 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x6b4f3a, roughness: 0.5 });
    const geo = new THREE.BoxGeometry(1, 0.1, 1);
    for (let f = 0; f < 8; f++) {
      for (let r = 1; r <= 8; r++) {
        const sq = String.fromCharCode(97 + f) + r;
        const mesh = new THREE.Mesh(geo, (f + r) % 2 === 1 ? dark : light);
        mesh.position.copy(Board3D.squareToPos(sq));
        mesh.position.y = -0.05;
        mesh.receiveShadow = true;
        mesh.userData.square = sq;
        this.squares.push(mesh);
        this.scene.add(mesh);
      }
    }
  }

  private resize() {
    this.applyLens();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    if (!this.cinematic) {
      this.camera.position.copy(this.homeCam(this.side));
      this.controls.target.set(0, 0, 0);
    }
  }

  private get portrait() {
    return window.innerWidth / window.innerHeight < 0.9;
  }

  /** Wider lens on tall screens, plus zoom limits that suit the screen. */
  private applyLens() {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.fov = this.portrait ? 52 : 45;
    this.camera.updateProjectionMatrix();
    if (!this.controls) return;
    const d = this.fitDistance();
    this.controls.minDistance = Math.min(6, d * 0.55);
    this.controls.maxDistance = Math.max(20, d * 1.5);
  }

  private halfFovX() {
    const v = THREE.MathUtils.degToRad(this.camera.fov) / 2;
    return Math.atan(Math.tan(v) * this.camera.aspect);
  }

  /** Distance at which the whole board fits the screen width. */
  private fitDistance() {
    return Math.max(12.7, 5.3 / Math.tan(this.halfFovX()));
  }

  /** How much to pull close-up camera shots back on narrow screens. */
  get closeScale() {
    return THREE.MathUtils.clamp(0.4 / Math.tan(this.halfFovX()), 1, 2.2);
  }

  /** Default camera spot for a side, fitted to the current screen. */
  homeCam(side: 'w' | 'b' = this.side) {
    const polar = this.portrait ? 0.42 : Math.PI / 4;
    const d = this.fitDistance();
    const z = Math.sin(polar) * d * (side === 'w' ? 1 : -1);
    return new THREE.Vector3(0, Math.cos(polar) * d, z);
  }

  private pick(x: number, y: number): string | null {
    this.pointer.set((x / window.innerWidth) * 2 - 1, -(y / window.innerHeight) * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObjects([...this.pieces.values()], true);
    for (const h of hits) {
      let o: THREE.Object3D | null = h.object;
      while (o && !o.userData.square) o = o.parent;
      if (o) return o.userData.square as string;
    }
    const sq = this.raycaster.intersectObjects(this.squares, false)[0];
    return sq ? (sq.object.userData.square as string) : null;
  }

  addPiece(type: PieceType, color: PieceColor, square: string): THREE.Group {
    const g = createPiece(type, color);
    g.position.copy(Board3D.squareToPos(square));
    g.userData.square = square;
    this.scene.add(g);
    this.pieces.set(square, g);
    return g;
  }

  /** Removes a piece from the scene only. The caller manages the square map. */
  removePiece(g: THREE.Group) {
    this.scene.remove(g);
  }

  sync(board: BoardCell[][]) {
    for (const g of this.pieces.values()) this.scene.remove(g);
    this.pieces.clear();
    for (const row of board) {
      for (const cell of row) {
        if (cell) this.addPiece(cell.type as PieceType, cell.color as PieceColor, cell.square);
      }
    }
  }

  showMarkers(selected: string, markers: Marker[]) {
    this.clearMarkers();
    const sel = new THREE.Mesh(this.markerGeo.square, this.markerMat.square);
    sel.rotation.x = -Math.PI / 2;
    sel.position.copy(Board3D.squareToPos(selected)).setY(0.006);
    this.markerGroup.add(sel);
    for (const m of markers) {
      const mesh = m.capture
        ? new THREE.Mesh(this.markerGeo.ring, this.markerMat.ring)
        : new THREE.Mesh(this.markerGeo.dot, this.markerMat.dot);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.copy(Board3D.squareToPos(m.square)).setY(0.01);
      this.markerGroup.add(mesh);
    }
  }

  clearMarkers() {
    this.markerGroup.clear();
  }

  burst(pos: THREE.Vector3, color: number, count = 70) {
    const positions = new Float32Array(count * 3);
    const vel = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions.set([pos.x, pos.y, pos.z], i * 3);
      vel[i * 3] = (Math.random() - 0.5) * 4;
      vel[i * 3 + 1] = Math.random() * 4 + 1;
      vel[i * 3 + 2] = (Math.random() - 0.5) * 4;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({ color, size: 0.08, transparent: true, depthWrite: false });
    const points = new THREE.Points(geo, mat);
    this.scene.add(points);
    this.bursts.push({ points, vel, life: 0, max: 1.1 });
  }

  private frame() {
    const dt = Math.min(this.clock.getDelta(), 0.05);

    for (let i = this.bursts.length - 1; i >= 0; i--) {
      const b = this.bursts[i];
      b.life += dt;
      const attr = b.points.geometry.getAttribute('position') as THREE.BufferAttribute;
      const p = attr.array as Float32Array;
      for (let j = 0; j < p.length; j += 3) {
        b.vel[j + 1] -= 9 * dt;
        p[j] += b.vel[j] * dt;
        p[j + 1] += b.vel[j + 1] * dt;
        p[j + 2] += b.vel[j + 2] * dt;
        if (p[j + 1] < 0) {
          p[j + 1] = 0;
          b.vel[j] *= 0.5;
          b.vel[j + 1] *= -0.3;
          b.vel[j + 2] *= 0.5;
        }
      }
      attr.needsUpdate = true;
      (b.points.material as THREE.PointsMaterial).opacity = Math.max(0, 1 - b.life / b.max);
      if (b.life >= b.max) {
        this.scene.remove(b.points);
        b.points.geometry.dispose();
        (b.points.material as THREE.Material).dispose();
        this.bursts.splice(i, 1);
      }
    }

    if (this.cinematic) this.camera.lookAt(this.controls.target);
    else this.controls.update();

    if (this.shakeAmount > 0.002) {
      const off = new THREE.Vector3(
        (Math.random() - 0.5) * this.shakeAmount,
        (Math.random() - 0.5) * this.shakeAmount,
        (Math.random() - 0.5) * this.shakeAmount,
      );
      this.camera.position.add(off);
      this.renderer.render(this.scene, this.camera);
      this.camera.position.sub(off);
      this.shakeAmount *= 0.88;
    } else {
      this.shakeAmount = 0;
      this.renderer.render(this.scene, this.camera);
    }
  }
}
