import * as THREE from 'three';

export type PieceType = 'p' | 'n' | 'b' | 'r' | 'q' | 'k';
export type PieceColor = 'w' | 'b';

const SEG = 40;

function lathe(pts: [number, number][], mat: THREE.Material): THREE.Mesh {
  const geo = new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), SEG);
  return new THREE.Mesh(geo, mat);
}

function at<T extends THREE.Object3D>(o: T, x: number, y: number, z: number): T {
  o.position.set(x, y, z);
  return o;
}

function collar(radius: number, y: number, mat: THREE.Material): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.025, 12, 40), mat);
  m.rotation.x = Math.PI / 2;
  m.position.y = y;
  return m;
}

/**
 * Builds a stylized piece from simple shapes. No external model files,
 * so the repo stays light and free of asset licensing issues.
 * Swap these for rigged GLB characters later (see README roadmap).
 */
export function createPiece(type: PieceType, color: PieceColor): THREE.Group {
  const g = new THREE.Group();
  const body = new THREE.MeshStandardMaterial({
    color: color === 'w' ? 0xf1e6d0 : 0x24242c,
    roughness: color === 'w' ? 0.35 : 0.28,
    metalness: 0.05,
    side: THREE.DoubleSide,
  });
  const accent = new THREE.MeshStandardMaterial({
    color: color === 'w' ? 0xd8a84e : 0xb8bcc8,
    roughness: 0.25,
    metalness: 0.9,
  });
  const add = (m: THREE.Mesh) => {
    m.castShadow = true;
    m.receiveShadow = true;
    g.add(m);
    return m;
  };

  switch (type) {
    case 'p':
      add(lathe([[0, 0], [0.34, 0], [0.34, 0.06], [0.26, 0.1], [0.2, 0.14], [0.12, 0.32], [0.2, 0.36], [0.2, 0.39], [0.1, 0.41], [0, 0.41]], body));
      add(at(new THREE.Mesh(new THREE.SphereGeometry(0.15, 28, 20), body), 0, 0.53, 0));
      add(collar(0.18, 0.37, accent));
      break;

    case 'r': {
      add(lathe([[0, 0], [0.36, 0], [0.36, 0.07], [0.28, 0.11], [0.22, 0.16], [0.2, 0.55], [0.27, 0.6], [0.27, 0.72], [0, 0.72]], body));
      add(collar(0.21, 0.58, accent));
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2 + Math.PI / 4;
        const c = add(at(new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.12, 0.13), body), Math.cos(a) * 0.19, 0.78, Math.sin(a) * 0.19));
        c.rotation.y = -a;
      }
      break;
    }

    case 'n': {
      add(lathe([[0, 0], [0.36, 0], [0.36, 0.07], [0.28, 0.11], [0.24, 0.18], [0.21, 0.3], [0, 0.3]], body));
      const neck = add(at(new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.46, 0.28), body), 0, 0.5, -0.02));
      neck.rotation.x = 0.25;
      const head = add(at(new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.18, 0.44), body), 0, 0.72, 0.1));
      head.rotation.x = 0.35;
      const mane = add(at(new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.42, 0.12), accent), 0, 0.6, -0.15));
      mane.rotation.x = 0.25;
      for (const s of [-1, 1]) {
        add(at(new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.13, 10), body), s * 0.06, 0.86, -0.03));
        add(at(new THREE.Mesh(new THREE.SphereGeometry(0.026, 10, 8), accent), s * 0.112, 0.75, 0.17));
      }
      break;
    }

    case 'b': {
      add(lathe([[0, 0], [0.36, 0], [0.36, 0.07], [0.28, 0.11], [0.22, 0.16], [0.13, 0.5], [0.22, 0.54], [0.22, 0.57], [0.12, 0.6], [0, 0.6]], body));
      add(collar(0.2, 0.555, accent));
      const head = add(at(new THREE.Mesh(new THREE.SphereGeometry(0.16, 28, 20), body), 0, 0.78, 0));
      head.scale.set(1, 1.35, 1);
      add(at(new THREE.Mesh(new THREE.SphereGeometry(0.05, 14, 10), accent), 0, 1.0, 0));
      break;
    }

    case 'q': {
      add(lathe([[0, 0], [0.38, 0], [0.38, 0.07], [0.3, 0.12], [0.23, 0.18], [0.14, 0.62], [0.25, 0.68], [0.25, 0.72], [0.15, 0.76], [0.21, 0.9], [0, 0.88]], body));
      add(collar(0.24, 0.7, accent));
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI * 2) / 8;
        add(at(new THREE.Mesh(new THREE.SphereGeometry(0.045, 12, 10), accent), Math.cos(a) * 0.19, 0.93, Math.sin(a) * 0.19));
      }
      add(at(new THREE.Mesh(new THREE.SphereGeometry(0.07, 16, 12), accent), 0, 0.98, 0));
      break;
    }

    case 'k': {
      add(lathe([[0, 0], [0.4, 0], [0.4, 0.07], [0.31, 0.12], [0.24, 0.18], [0.15, 0.68], [0.26, 0.74], [0.26, 0.78], [0.16, 0.82], [0.2, 0.95], [0, 0.95]], body));
      add(collar(0.25, 0.76, accent));
      add(at(new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.28, 0.07), accent), 0, 1.1, 0));
      add(at(new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.07, 0.07), accent), 0, 1.13, 0));
      break;
    }
  }

  g.userData = { type, color, mats: [body, accent] };
  // Pieces face the opponent: white looks toward -z, black toward +z.
  if (color === 'w') g.rotation.y = Math.PI;
  return g;
}
