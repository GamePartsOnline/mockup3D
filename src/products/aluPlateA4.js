import * as THREE from 'three';

// Plaque aluminium blanc A4 paysage (297 x 210 x 1 mm), impression par sublimation, coins arrondis 3 mm.
// Meme echelle que le poster 80 x 60 (1,44 unite pour 800 mm) pour cohabiter au mur du showroom.
const UNIT_PER_MM = 1.44 / 800;
const WIDTH = 297 * UNIT_PER_MM;
const HEIGHT = 210 * UNIT_PER_MM;
const RADIUS = 3 * UNIT_PER_MM;
const THICKNESS = 0.004; // tranche visible (1 mm reel, legerement epaissie pour la lisibilite)
const Y_CENTER = 0.55;   // meme hauteur de centre que le poster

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

export const aluPlateA4Product = {
  id: 'alu-plate-a4',
  name: 'Plaque aluminium A4',
  dimensions: [297, 210, 1],
  printable: [297, 210],
  create() {
    const group = new THREE.Group();
    const shape = roundedRect(WIDTH, HEIGHT, RADIUS);

    // Plaque en aluminium brosse (tranche et dos)
    const plateGeo = new THREE.ExtrudeGeometry(shape, { depth: THICKNESS, bevelEnabled: false, curveSegments: 12 });
    plateGeo.translate(0, Y_CENTER, -THICKNESS);
    const baseMaterial = new THREE.MeshStandardMaterial({ color: 0xd9dde2, roughness: 0.35, metalness: 0.85 });
    const plate = new THREE.Mesh(plateGeo, baseMaterial);
    plate.castShadow = true;
    plate.receiveShadow = true;
    group.add(plate);

    // Face imprimee (revetement blanc satine de l'aluminium a sublimer)
    const topGeo = new THREE.ShapeGeometry(shape, 12);
    const positions = topGeo.attributes.position;
    const uv = topGeo.attributes.uv;
    for (let i = 0; i < positions.count; i++) {
      uv.setXY(i, (positions.getX(i) + WIDTH / 2) / WIDTH, (positions.getY(i) + HEIGHT / 2) / HEIGHT);
    }
    uv.needsUpdate = true;
    topGeo.translate(0, Y_CENTER, 0.0005);
    const topMaterial = new THREE.MeshStandardMaterial({
      color: 0xffffff, roughness: 0.22, metalness: 0.15,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1
    });
    const top = new THREE.Mesh(topGeo, topMaterial);
    top.receiveShadow = true;
    group.add(top);

    return {
      group, top, topMaterial, baseMaterial,
      printMesh: top,
      printAspect: WIDTH / HEIGHT,
      meshWidth: WIDTH,
      meshHeight: HEIGHT,
      yOffset: Y_CENTER,
      vertical: true,
      type: 'flat'
    };
  }
};
