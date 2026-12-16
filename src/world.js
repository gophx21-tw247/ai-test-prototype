import * as THREE from 'three';
import { getGroundHeight, STUNT_RAMPS } from './terrain.js';
import { sampleOcean } from './ocean.js';

export const LIGHTING_PRESETS = [
  {
    id: 'sunset',
    label: '🌅 日落黃金時刻 (T)',
    sunDir: new THREE.Vector3(-0.75, 0.21, -0.62).normalize(),
    sunColor: 0xff9454,
    sunIntensity: 2.5,
    ambientColor: 0x6b4c7a,
    ambientIntensity: 0.95,
    hemiSky: 0xff80a8,
    hemiGround: 0x1d2b4f,
    skyZenith: 0x1b2459,
    skyHorizon: 0xff658f,
    deepWater: 0x072647,
    shallowWater: 0x18cfc2,
    fogColor: 0xd46d8e,
    fogDensity: 0.00052,
    neonGlow: 0.72,
    windowEmissive: 0.95,
  },
  {
    id: 'night',
    label: '🌃 罪惡霓虹午夜 (T)',
    sunDir: new THREE.Vector3(0.45, 0.52, -0.72).normalize(),
    sunColor: 0x7aaeff,
    sunIntensity: 0.85,
    ambientColor: 0x1c2547,
    ambientIntensity: 0.7,
    hemiSky: 0x2d3f7a,
    hemiGround: 0x090d1a,
    skyZenith: 0x050816,
    skyHorizon: 0x1b1942,
    deepWater: 0x030f24,
    shallowWater: 0x0b7a8c,
    fogColor: 0x121533,
    fogDensity: 0.00058,
    neonGlow: 1.35,
    windowEmissive: 1.65,
  },
  {
    id: 'noon',
    label: '☀️ 熱帶碧海正午 (T)',
    sunDir: new THREE.Vector3(0.32, 0.84, 0.44).normalize(),
    sunColor: 0xfff7e6,
    sunIntensity: 3.0,
    ambientColor: 0x8ab8eb,
    ambientIntensity: 1.05,
    hemiSky: 0x96dbff,
    hemiGround: 0x245c6e,
    skyZenith: 0x1969c7,
    skyHorizon: 0x9ce6ff,
    deepWater: 0x064178,
    shallowWater: 0x1cf2d9,
    fogColor: 0x9bdfff,
    fogDensity: 0.00038,
    neonGlow: 0.12,
    windowEmissive: 0.12,
  },
];

function createBuildingWindowTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#121829';
  ctx.fillRect(0, 0, 128, 256);

  const cols = 8;
  const rows = 20;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const lit = Math.random() > 0.34;
      if (!lit) {
        ctx.fillStyle = '#1b243b';
      } else {
        const pick = Math.random();
        ctx.fillStyle =
          pick < 0.55 ? '#ffd494' : pick < 0.78 ? '#7af4ff' : '#ff73be';
      }
      ctx.fillRect(c * 16 + 3, r * 12 + 3, 10, 7);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function createRampChevronTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#192133';
  ctx.fillRect(0, 0, 128, 256);

  // 兩側霓虹邊條
  ctx.fillStyle = '#ff3e9d';
  ctx.fillRect(0, 0, 10, 256);
  ctx.fillRect(118, 0, 10, 256);

  // 發光箭頭 Chevron
  ctx.strokeStyle = '#23f0ff';
  ctx.lineWidth = 10;
  for (let y = 36; y < 245; y += 52) {
    ctx.beginPath();
    ctx.moveTo(26, y + 22);
    ctx.lineTo(64, y);
    ctx.lineTo(102, y + 22);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  return tex;
}

export function createViceBayWorld(scene) {
  const worldGroup = new THREE.Group();
  scene.add(worldGroup);

  // 1. 天空穹頂 Shader
  const skyUniforms = {
    uZenith: { value: new THREE.Color(LIGHTING_PRESETS[0].skyZenith) },
    uHorizon: { value: new THREE.Color(LIGHTING_PRESETS[0].skyHorizon) },
    uSunDir: { value: LIGHTING_PRESETS[0].sunDir.clone() },
    uSunColor: { value: new THREE.Color(LIGHTING_PRESETS[0].sunColor) },
  };

  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: skyUniforms,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uZenith;
      uniform vec3 uHorizon;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float h = clamp(d.y, 0.0, 1.0);
        vec3 col = mix(uHorizon, uZenith, pow(h, 0.58));

        // 太陽 / 月亮光暈與日盤
        float sunCos = max(dot(d, normalize(uSunDir)), 0.0);
        col += uSunColor * pow(sunCos, 10.0) * 0.35;
        col += uSunColor * smoothstep(0.9965, 0.9992, sunCos) * 2.2;

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const skyDome = new THREE.Mesh(new THREE.SphereGeometry(2400, 32, 20), skyMat);
  scene.add(skyDome);

  // 主光源組
  const sunLight = new THREE.DirectionalLight(0xff9454, 2.5);
  sunLight.position.copy(LIGHTING_PRESETS[0].sunDir).multiplyScalar(400);
  scene.add(sunLight);

  const hemiLight = new THREE.HemisphereLight(0xff80a8, 0x1d2b4f, 0.95);
  scene.add(hemiLight);

  const ambientLight = new THREE.AmbientLight(0x6b4c7a, 0.45);
  scene.add(ambientLight);

  // 2. 島嶼與海岸地形網格 (頂點著色：珊瑚海底 -> 白金沙灘 -> 熱帶草地 -> 礁岩山壁)
  const terrainSpan = 1920;
  const segs = 210;
  const terrainGeo = new THREE.PlaneGeometry(terrainSpan, terrainSpan, segs, segs);
  terrainGeo.rotateX(-Math.PI / 2);

  const posAttr = terrainGeo.attributes.position;
  const colors = new Float32Array(posAttr.count * 3);
  const cSand = new THREE.Color(0xf0d6a3);
  const cWetSand = new THREE.Color(0xc7aa77);
  const cGrass = new THREE.Color(0x2e8f52);
  const cLush = new THREE.Color(0x1e6b3f);
  const cRock = new THREE.Color(0x6e6a67);
  const tmpColor = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    const y = getGroundHeight(x, z);
    posAttr.setY(i, y);

    if (y < 0.15) {
      tmpColor.copy(cWetSand);
    } else if (y < 2.2) {
      const t = (y - 0.15) / 2.05;
      tmpColor.copy(cWetSand).lerp(cSand, t);
    } else if (y < 7.8) {
      const t = (y - 2.2) / 5.6;
      tmpColor.copy(cSand).lerp(cGrass, Math.min(1, t * 1.6));
      if (t > 0.5) tmpColor.lerp(cLush, (t - 0.5) * 1.4);
    } else {
      const t = Math.min(1, (y - 7.8) / 6.0);
      tmpColor.copy(cLush).lerp(cRock, t);
    }

    colors[i * 3] = tmpColor.r;
    colors[i * 3 + 1] = tmpColor.g;
    colors[i * 3 + 2] = tmpColor.b;
  }

  terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  terrainGeo.computeVertexNormals();

  const terrainMesh = new THREE.Mesh(
    terrainGeo,
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.88,
      metalness: 0.04,
    })
  );
  terrainMesh.receiveShadow = true;
  worldGroup.add(terrainMesh);

  // 3. Ocean Drive 霓虹天際線大樓與 Art Deco 飯店群
  const windowTex = createBuildingWindowTexture();
  const buildingMat = new THREE.MeshStandardMaterial({
    color: 0xdbe6ff,
    map: windowTex,
    emissiveMap: windowTex,
    emissive: new THREE.Color(0xffffff),
    emissiveIntensity: 0.95,
    roughness: 0.35,
    metalness: 0.4,
  });

  const neonPalette = [0xff3e9d, 0x23f0ff, 0xffb84d, 0xa855f7];
  const neonMaterials = neonPalette.map(
    (hex) =>
      new THREE.MeshStandardMaterial({
        color: hex,
        emissive: hex,
        emissiveIntensity: 2.2,
        roughness: 0.2,
      })
  );

  // 前排海濱 Art Deco 精品飯店 + 後排高聳摩天大樓
  for (let i = 0; i < 34; i++) {
    const isBackRow = i >= 16;
    const zPos = -440 + (isBackRow ? (i - 16) * 52 : i * 58) + Math.sin(i * 3.1) * 10;
    const xPos = isBackRow ? -565 - (i % 3) * 35 : -492 - (i % 2) * 18;
    const baseY = Math.max(2.5, getGroundHeight(xPos, zPos));

    const w = isBackRow ? 34 + (i % 3) * 10 : 24 + (i % 3) * 6;
    const d = isBackRow ? 34 + (i % 2) * 12 : 28 + (i % 2) * 8;
    const h = isBackRow ? 68 + ((i * 29) % 85) : 22 + ((i * 17) % 24);

    const bldg = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), buildingMat);
    bldg.position.set(xPos, baseY + h * 0.5 - 1, zPos);
    worldGroup.add(bldg);

    // 頂樓與垂直霓虹燈條
    const nMat = neonMaterials[i % neonMaterials.length];
    const crown = new THREE.Mesh(new THREE.BoxGeometry(w + 1.2, 1.4, d + 1.2), nMat);
    crown.position.set(xPos, baseY + h - 1.2, zPos);
    worldGroup.add(crown);

    const vStrip = new THREE.Mesh(new THREE.BoxGeometry(1.1, h * 0.86, 1.1), nMat);
    vStrip.position.set(xPos + w * 0.5 + 0.3, baseY + h * 0.45, zPos);
    worldGroup.add(vStrip);
  }

  // 4. Ocean Drive 遊艇碼頭木棧道與 Vice Pier 霓虹摩天輪
  const woodMat = new THREE.MeshStandardMaterial({ color: 0x7c583a, roughness: 0.85 });
  const concreteMat = new THREE.MeshStandardMaterial({ color: 0x8e99ab, roughness: 0.75 });

  // 碼頭主棧橋與 3 座停泊浮橋
  const mainWalkway = new THREE.Mesh(new THREE.BoxGeometry(14, 1.2, 165), concreteMat);
  mainWalkway.position.set(-416, 1.3, -55);
  worldGroup.add(mainWalkway);

  for (let p = 0; p < 3; p++) {
    const pz = -115 + p * 58;
    const pier = new THREE.Mesh(new THREE.BoxGeometry(74, 0.85, 6.5), woodMat);
    pier.position.set(-374, 1.05, pz);
    worldGroup.add(pier);

    // 碼頭繫船柱與暖光燈柱
    for (let k = 0; k < 4; k++) {
      const px = -402 + k * 20;
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 2.1, 8), woodMat);
      post.position.set(px, 1.6, pz + 2.8);
      const lamp = new THREE.Mesh(
        new THREE.SphereGeometry(0.28, 8, 8),
        neonMaterials[2]
      );
      lamp.position.set(px, 2.75, pz + 2.8);
      worldGroup.add(post, lamp);
    }
  }

  // Vice Pier 歡樂碼頭與旋轉霓虹摩天輪
  const vicePierDeck = new THREE.Mesh(new THREE.BoxGeometry(105, 1.8, 24), woodMat);
  vicePierDeck.position.set(-385, 2.2, 132);
  worldGroup.add(vicePierDeck);

  const ferrisWheel = new THREE.Group();
  ferrisWheel.position.set(-352, 25, 132);
  const wheelRim1 = new THREE.Mesh(new THREE.TorusGeometry(19, 0.55, 10, 36), neonMaterials[0]);
  const wheelRim2 = new THREE.Mesh(new THREE.TorusGeometry(14, 0.35, 8, 32), neonMaterials[1]);
  wheelRim1.rotation.y = Math.PI * 0.5;
  wheelRim2.rotation.y = Math.PI * 0.5;
  ferrisWheel.add(wheelRim1, wheelRim2);

  for (let s = 0; s < 12; s++) {
    const ang = (s / 12) * Math.PI * 2;
    const spoke = new THREE.Mesh(
      new THREE.CylinderGeometry(0.16, 0.16, 38, 6),
      neonMaterials[s % 2]
    );
    spoke.rotation.x = ang;
    ferrisWheel.add(spoke);
  }
  worldGroup.add(ferrisWheel);

  // 摩天輪 A 字支撐架
  for (const dz of [-4.5, 4.5]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.85, 26, 8), concreteMat);
    leg.position.set(-352, 13, 132 + dz);
    leg.rotation.x = dz > 0 ? -0.18 : 0.18;
    worldGroup.add(leg);
  }

  // 5. Star Island 海灣中央私人豪宅與無邊際泳池碼頭
  const villaMat = new THREE.MeshStandardMaterial({ color: 0xf7f5f0, roughness: 0.3 });
  const villaMain = new THREE.Mesh(new THREE.BoxGeometry(34, 11, 24), villaMat);
  const starY = getGroundHeight(125, -75);
  villaMain.position.set(125, starY + 5.2, -75);
  const villaUpper = new THREE.Mesh(new THREE.BoxGeometry(22, 7, 16), villaMat);
  villaUpper.position.set(127, starY + 13.2, -75);
  const villaPool = new THREE.Mesh(
    new THREE.BoxGeometry(16, 0.5, 10),
    new THREE.MeshStandardMaterial({
      color: 0x23f0ff,
      emissive: 0x16c8eb,
      emissiveIntensity: 0.85,
      roughness: 0.1,
    })
  );
  villaPool.position.set(100, starY + 0.4, -75);
  const starDock = new THREE.Mesh(new THREE.BoxGeometry(26, 0.9, 5.5), woodMat);
  starDock.position.set(44, 1.0, -75);
  worldGroup.add(villaMain, villaUpper, villaPool, starDock);

  // 6. Lighthouse Point 東北紅白條紋燈塔與旋轉光束
  const lhX = 372;
  const lhZ = -225;
  const lhBaseY = getGroundHeight(lhX, lhZ);
  const lhGroup = new THREE.Group();
  lhGroup.position.set(lhX, lhBaseY - 0.4, lhZ);

  const redMat = new THREE.MeshStandardMaterial({ color: 0xd9383a, roughness: 0.45 });
  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf5f7fa, roughness: 0.45 });
  for (let seg = 0; seg < 5; seg++) {
    const rBot = 4.2 - seg * 0.42;
    const rTop = 4.2 - (seg + 1) * 0.42;
    const band = new THREE.Mesh(
      new THREE.CylinderGeometry(rTop, rBot, 4.4, 16),
      seg % 2 === 0 ? whiteMat : redMat
    );
    band.position.y = seg * 4.4 + 2.2;
    lhGroup.add(band);
  }

  const lanternRoom = new THREE.Mesh(
    new THREE.CylinderGeometry(2.1, 2.1, 3.2, 16),
    new THREE.MeshStandardMaterial({
      color: 0xfff3b0,
      emissive: 0xffd166,
      emissiveIntensity: 2.5,
    })
  );
  lanternRoom.position.y = 23.6;
  const lhRoof = new THREE.Mesh(new THREE.ConeGeometry(2.6, 2.4, 16), redMat);
  lhRoof.position.y = 26.2;
  lhGroup.add(lanternRoom, lhRoof);

  // 旋轉燈塔光束錐
  const lighthousePivot = new THREE.Group();
  lighthousePivot.position.y = 23.6;
  const beamGeo = new THREE.ConeGeometry(16, 130, 20, 1, true);
  beamGeo.translate(0, -65, 0);
  beamGeo.rotateX(Math.PI * 0.5);
  const beamMat = new THREE.MeshBasicMaterial({
    color: 0xffe599,
    transparent: true,
    opacity: 0.14,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const beamCone1 = new THREE.Mesh(beamGeo, beamMat);
  const beamCone2 = beamCone1.clone();
  beamCone2.rotation.y = Math.PI;
  lighthousePivot.add(beamCone1, beamCone2);
  lhGroup.add(lighthousePivot);
  worldGroup.add(lhGroup);

  // 7. 4 座水上特技飛躍跳台 (GTA Stunt Boat Ramps)
  const rampTex = createRampChevronTexture();
  const rampDeckMat = new THREE.MeshStandardMaterial({
    map: rampTex,
    emissiveMap: rampTex,
    emissive: new THREE.Color(0xffffff),
    emissiveIntensity: 0.9,
    roughness: 0.4,
  });
  const pontoonMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.5 });

  STUNT_RAMPS.forEach((r) => {
    const rg = new THREE.Group();
    rg.position.set(r.x, 0, r.z);
    rg.rotation.y = r.yaw;

    const rise = r.topHeight + 0.9;
    const hyp = Math.hypot(r.length, rise);
    const angle = Math.atan2(rise, r.length);

    // 斜坡板 (Local -Z 為起跳高端，+Z 為入水低端)
    const deck = new THREE.Mesh(new THREE.BoxGeometry(r.width, 0.55, hyp), rampDeckMat);
    deck.position.set(0, -0.9 + rise * 0.5, 0);
    deck.rotation.x = angle;
    rg.add(deck);

    // 兩側橘黃浮筒支架與起跳端霓虹信標柱
    for (const sx of [-1, 1]) {
      const floatTube = new THREE.Mesh(
        new THREE.BoxGeometry(1.3, 1.3, r.length * 0.88),
        pontoonMat
      );
      floatTube.position.set(sx * (r.width * 0.5 + 0.5), 0.1, 0);
      rg.add(floatTube);

      const pillar = new THREE.Mesh(
        new THREE.CylinderGeometry(0.45, 0.55, r.topHeight + 0.5, 10),
        pontoonMat
      );
      pillar.position.set(sx * (r.width * 0.46), r.topHeight * 0.5, -r.length * 0.46);
      rg.add(pillar);

      const beacon = new THREE.Mesh(
        new THREE.SphereGeometry(0.55, 10, 10),
        neonMaterials[0]
      );
      beacon.position.set(sx * (r.width * 0.46), r.topHeight + 0.9, -r.length * 0.46);
      rg.add(beacon);
    }

    worldGroup.add(rg);
  });

  // 8. Instanced 熱帶椰子棕櫚樹群 (高幀率渲染 160 棵海岸棕櫚樹)
  const palmCoords = [];
  const candidates = [
    // Ocean Drive 沙灘大道
    ...Array.from({ length: 42 }, (_, i) => [-454 - (i % 2) * 14, -410 + i * 20]),
    // Star Island 環島棕櫚
    ...Array.from({ length: 34 }, (_, i) => {
      const a = (i / 34) * Math.PI * 2;
      const rad = 42 + (i % 3) * 11;
      return [125 + Math.cos(a) * rad, -75 + Math.sin(a) * rad * 0.86];
    }),
    // Emerald Sandbars 沙洲椰林
    ...Array.from({ length: 18 }, (_, i) => {
      const a = (i / 18) * Math.PI * 2;
      return [46 + Math.cos(a) * (14 + (i % 3) * 7), 236 + Math.sin(a) * (11 + (i % 2) * 6)];
    }),
    ...Array.from({ length: 18 }, (_, i) => {
      const a = (i / 18) * Math.PI * 2;
      return [172 + Math.cos(a) * (16 + (i % 3) * 8), 266 + Math.sin(a) * (12 + (i % 2) * 6)];
    }),
    // Coral Key 與燈塔島山腰
    ...Array.from({ length: 22 }, (_, i) => {
      const a = (i / 22) * Math.PI * 2;
      return [-140 + Math.cos(a) * (18 + (i % 3) * 8), -310 + Math.sin(a) * (15 + (i % 2) * 7)];
    }),
    ...Array.from({ length: 20 }, (_, i) => {
      const a = (i / 20) * Math.PI * 2;
      return [370 + Math.cos(a) * (32 + (i % 3) * 9), -225 + Math.sin(a) * (28 + (i % 2) * 8)];
    }),
  ];

  for (const [px, pz] of candidates) {
    const py = getGroundHeight(px, pz);
    if (py > 1.15 && py < 9.5) {
      palmCoords.push([px, py, pz]);
    }
  }

  const trunkGeo = new THREE.CylinderGeometry(0.22, 0.42, 8.5, 7);
  trunkGeo.translate(0, 4.25, 0);
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x8b6543, roughness: 0.9 });
  const trunksInst = new THREE.InstancedMesh(trunkGeo, trunkMat, palmCoords.length);

  const crownGeo = new THREE.ConeGeometry(3.4, 2.3, 7);
  crownGeo.translate(0, 8.7, 0);
  const crownMat = new THREE.MeshStandardMaterial({ color: 0x258f49, roughness: 0.75 });
  const crownsInst = new THREE.InstancedMesh(crownGeo, crownMat, palmCoords.length);

  const dummy = new THREE.Object3D();
  palmCoords.forEach(([px, py, pz], idx) => {
    const scale = 0.82 + ((idx * 37) % 45) / 100;
    dummy.position.set(px, py - 0.2, pz);
    dummy.rotation.set(
      Math.sin(idx * 1.7) * 0.1,
      (idx * 1.3) % (Math.PI * 2),
      Math.cos(idx * 2.1) * 0.1
    );
    dummy.scale.setScalar(scale);
    dummy.updateMatrix();
    trunksInst.setMatrixAt(idx, dummy.matrix);
    crownsInst.setMatrixAt(idx, dummy.matrix);
  });
  worldGroup.add(trunksInst, crownsInst);

  // 9. 隨波浪起伏的航道浮標 (Navigation Buoys)
  const buoyPositions = [
    [-255, -110, true],
    [-255, -15, false],
    [-160, -90, true],
    [-160, -25, false],
    [15, -90, true],
    [75, 195, false],
    [140, 295, true],
    [255, -175, false],
    [295, 210, true],
    [-65, -245, false],
  ];

  const buoys = buoyPositions.map(([bx, bz, isRed]) => {
    const bg = new THREE.Group();
    const bColor = isRed ? 0xff3355 : 0x22ee88;
    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(0.75, 0.95, 1.5, 12),
      new THREE.MeshStandardMaterial({ color: bColor, roughness: 0.4 })
    );
    const tower = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.45, 2.1, 8),
      new THREE.MeshStandardMaterial({ color: bColor, roughness: 0.4 })
    );
    tower.position.y = 1.4;
    const beacon = new THREE.Mesh(
      new THREE.SphereGeometry(0.28, 8, 8),
      new THREE.MeshBasicMaterial({ color: bColor })
    );
    beacon.position.y = 2.55;
    bg.add(base, tower, beacon);
    bg.position.set(bx, 0, bz);
    worldGroup.add(bg);
    return { group: bg, beacon, x: bx, z: bz };
  });

  let currentPresetIndex = 0;

  function applyPreset(index) {
    currentPresetIndex = ((index % LIGHTING_PRESETS.length) + LIGHTING_PRESETS.length) % LIGHTING_PRESETS.length;
    const p = LIGHTING_PRESETS[currentPresetIndex];

    skyUniforms.uZenith.value.set(p.skyZenith);
    skyUniforms.uHorizon.value.set(p.skyHorizon);
    skyUniforms.uSunDir.value.copy(p.sunDir);
    skyUniforms.uSunColor.value.set(p.sunColor);

    sunLight.position.copy(p.sunDir).multiplyScalar(400);
    sunLight.color.set(p.sunColor);
    sunLight.intensity = p.sunIntensity;

    hemiLight.color.set(p.hemiSky);
    hemiLight.groundColor.set(p.hemiGround);
    hemiLight.intensity = p.ambientIntensity;

    ambientLight.color.set(p.ambientColor);

    buildingMat.emissiveIntensity = p.windowEmissive;
    beamMat.opacity = p.id === 'noon' ? 0.02 : p.id === 'night' ? 0.24 : 0.14;
    neonMaterials.forEach((m) => {
      m.emissiveIntensity = p.id === 'noon' ? 0.7 : 2.3;
    });

    scene.fog = new THREE.FogExp2(p.fogColor, p.fogDensity * 0.88);
    return p;
  }

  applyPreset(0);

  return {
    getPreset: () => LIGHTING_PRESETS[currentPresetIndex],
    cycleTimeOfDay() {
      return applyPreset(currentPresetIndex + 1);
    },
    update(time, dt, cameraPos) {
      skyDome.position.copy(cameraPos);
      ferrisWheel.rotation.x = time * 0.22;
      lighthousePivot.rotation.y = time * 0.85;

      const blink = Math.sin(time * 4.5) > 0.2;
      for (let i = 0; i < buoys.length; i++) {
        const b = buoys[i];
        const w = sampleOcean(b.x, b.z, time);
        b.group.position.y = w.height;
        b.group.rotation.z = w.normalX * 0.65;
        b.group.rotation.x = -w.normalZ * 0.65;
        b.beacon.visible = (i % 2 === 0) ? blink : !blink;
      }
    },
  };
}
