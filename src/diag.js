// Grelha de diagnóstico para o VR (?grelha): travessas no chão a cada 2 m ao longo do caminho e postes de
// 1,6 m (a altura dos olhos) a cada 10 m, dos dois lados. Serve para ver no óculos se a cabeça está à altura
// certa (o topo dos postes deve ficar à altura dos olhos) e se o caminho avança.
import * as THREE from 'three';
import { duneHeight } from './dunes.js';

export function diagGrid(length = 1400, eye = 1.6) {
  const pts = [], cols = [], green = [0.2, 1, 0.4], red = [1, 0.25, 0.2];
  const seg = (a, b, c) => { pts.push(...a, ...b); cols.push(...c, ...c); };
  for (let z = 0; z > -length; z -= 2) {
    const y = duneHeight(0, z) + 0.02;
    seg([-4, y, z], [4, y, z], green);
  }
  for (const x of [-1.5, 1.5]) for (let z = 0; z > -length; z -= 2) seg([x, duneHeight(x, z) + 0.02, z], [x, duneHeight(x, z - 2) + 0.02, z - 2], green);
  for (let z = 0; z > -length; z -= 10) for (const x of [-3, 3]) {
    const y = duneHeight(x, z);
    seg([x, y, z], [x, y + eye, z], red);
    seg([x - 0.3, y + eye, z], [x + 0.3, y + eye, z], red);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  const m = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true, fog: false, toneMapped: false }));
  m.frustumCulled = false; m.renderOrder = 10;
  return m;
}
