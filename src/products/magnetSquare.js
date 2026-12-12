import * as THREE from 'three';

// Aimant acrylique 50 x 50 mm, coins arrondis (gabarit 2026-12-09_gabarit-aimant-acryl_V01.svg).
// Echelle : 1 unite = 100 mm. Image imprimee collee au dos du bloc, vue a travers l'acrylique.
const SIZE = 0.5;        // 50 mm
const RADIUS = 0.05;     // 5 mm d'arrondi dans les coins
const THICKNESS = 0.02;  // 2 mm d'acrylique

const roundedRect = (width, height, radius) => {
  const x = -width / 2, y = -height / 2;
  const s = new THREE.Shape();
  s.moveTo(x + radius, y);
  s.lineTo(x + width - radius, y); s.quadraticCurveTo(x + width, y, x + width, y + radius);
  s.lineTo(x + width, y + height - radius); s.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
  s.lineTo(x + radius, y + height); s.quadraticCurveTo(x, y + height, x, y + height - radius);
  s.lineTo(x, y + radius); s.quadraticCurveTo(x, y, x + radius, y);
  return s;
};

export const magnetSquareProduct = {
  id: 'magnet-square', name: 'Aimant carré 5 × 5 cm', dimensions: [50, 50, 2], printable: [49, 49],
  create() {
    const group = new THREE.Group();
    const shape = roundedRect(SIZE, SIZE, RADIUS);

    // Image imprimee (face visible a travers l'acrylique)
    const topGeo = new THREE.ShapeGeometry(shape, 24);
    topGeo.rotateX(-Math.PI / 2);
    topGeo.translate(0, 0.001, 0);
    const positions = topGeo.attributes.position;
    const uv = topGeo.attributes.uv;
    for (let i = 0; i < positions.count; i++) {
      uv.setXY(i, (positions.getX(i) + SIZE / 2) / SIZE, (SIZE / 2 - positions.getZ(i)) / SIZE);
    }
    uv.needsUpdate = true;
    const topMaterial = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3, metalness: 0.0 });
    const top = new THREE.Mesh(topGeo, topMaterial);
    top.receiveShadow = true;
    group.add(top);

    // Bloc acrylique transparent par-dessus l'image
    const blockGeo = new THREE.ExtrudeGeometry(shape, { depth: THICKNESS, bevelEnabled: true, bevelSegments: 3, bevelSize: 0.004, bevelThickness: 0.004, curveSegments: 24 });
    blockGeo.rotateX(-Math.PI / 2);
    blockGeo.translate(0, 0.002, 0);
    const baseMaterial = new THREE.MeshPhysicalMaterial({
      color: 0xffffff, roughness: 0.05, metalness: 0.0, transmission: 0.95, thickness: THICKNESS,
      transparent: true, opacity: 0.25, clearcoat: 1.0, clearcoatRoughness: 0.05, depthWrite: false
    });
    const block = new THREE.Mesh(blockGeo, baseMaterial);
    block.castShadow = true;
    group.add(block);

    // Aimant noir couvrant tout le dos du bloc
    const magnetGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.01, bevelEnabled: false, curveSegments: 24 });
    magnetGeo.rotateX(-Math.PI / 2);
    magnetGeo.translate(0, -0.012, 0);
    const magnet = new THREE.Mesh(magnetGeo, new THREE.MeshStandardMaterial({ color: 0x1f2328, roughness: 0.6, metalness: 0.3 }));
    magnet.castShadow = true;
    group.add(magnet);

    return { group, top, topMaterial, baseMaterial, printAspect: 1.0, type: 'flat', printMesh: top, meshWidth: SIZE, meshHeight: SIZE };
  }
};
