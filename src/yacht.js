import * as THREE from 'three';
import { sampleOcean } from './ocean.js';
import { getGroundHeight, queryStuntRamp, MAP_HALF_SIZE } from './terrain.js';

export const YACHT_SPECS = [
  {
    id: 'pegassi38',
    name: '🚤 Pegassi 38 運動快艇',
    shortName: '運動快艇',
    length: 11.6,
    beam: 3.45,
    height: 1.45,
    maxThrust: 38.0,
    boostMultiplier: 1.38,
    turnRate: 1.65,
    dragLinear: 0.52,
    mass: 1.0,
    hullColor: 0xf4f7fc,
    stripeColor: 0xff3e9d,
    neonColor: 0x23f0ff,
    deckColor: 0xc9935b,
    outboards: 2,
  },
  {
    id: 'grotti62',
    name: '🛥️ Grotti 62 豪華雙層遊艇',
    shortName: '豪華遊艇',
    length: 18.4,
    beam: 5.15,
    height: 2.05,
    maxThrust: 33.5,
    boostMultiplier: 1.34,
    turnRate: 1.16,
    dragLinear: 0.56,
    mass: 1.75,
    hullColor: 0xfaf6ee,
    stripeColor: 0x16294a,
    neonColor: 0x2cf5ff,
    deckColor: 0xd19c64,
    outboards: 0, // 內置雙軸推進 + 船尾水下燈
  },
  {
    id: 'nagasaki44',
    name: '⚡ Nagasaki 44 外海競速賽艇',
    shortName: '競速賽艇',
    length: 14.2,
    beam: 2.88,
    height: 1.25,
    maxThrust: 48.5,
    boostMultiplier: 1.42,
    turnRate: 1.52,
    dragLinear: 0.46,
    mass: 0.88,
    hullColor: 0x1a2030,
    stripeColor: 0xff4da6,
    neonColor: 0xff3e9d,
    deckColor: 0x2d3548,
    outboards: 3,
  },
];

/**
 * 參數化深 V 流線船殼幾何體 (船頭朝向 Local -Z，船尾朝向 +Z)
 */
export function buildLoftedHullGeometry(length, beam, depth, bowSharpness = 1.45) {
  const stations = 22;
  // 每個橫斷面 9 個頂點：
  // 0: 龍骨 (Keel) -> 1: 右下舭線 -> 2: 右上舷側 -> 3: 右甲板邊 -> 4: 甲板中線
  // -> 5: 左甲板邊 -> 6: 左上舷側 -> 7: 左下舭線 -> 8: 龍骨封閉
  const ringVerts = 9;
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let i = 0; i <= stations; i++) {
    const u = i / stations; // 0 = 船尾 (+L/2), 1 = 船頭尖端 (-L/2)
    const z = (0.5 - u) * length;

    // 船寬曲線：船尾略收、中段飽滿、船首銳利破浪收尖
    let widthProfile;
    if (u < 0.25) {
      widthProfile = 0.86 + 0.14 * Math.sin((u / 0.25) * (Math.PI * 0.5));
    } else {
      const t = (u - 0.25) / 0.75;
      widthProfile = Math.pow(Math.max(0, 1 - Math.pow(t, bowSharpness)), 0.78);
    }
    const halfW = (beam * 0.5) * widthProfile;

    // 龍骨深度曲線：深 V 船底往船首上揚 (Raked Stem)
    const bowRise = u > 0.62 ? Math.pow((u - 0.62) / 0.38, 1.7) : 0;
    const keelY = -depth * 0.52 * (1 - bowRise * 0.92) + bowRise * depth * 0.58;

    // 舷弧線 (Sheer line)：船首微揚破浪
    const sheerY = depth * (0.44 + 0.26 * Math.pow(u, 1.5) - 0.05 * Math.sin(u * Math.PI));
    const chineY = keelY + (sheerY - keelY) * 0.38;
    const midSideY = keelY + (sheerY - keelY) * 0.74;
    const crownY = sheerY + 0.08 * widthProfile;

    const ring = [
      [0, keelY, z],
      [halfW * 0.72, chineY, z],
      [halfW * 0.96, midSideY, z],
      [halfW, sheerY, z],
      [0, crownY, z],
      [-halfW, sheerY, z],
      [-halfW * 0.96, midSideY, z],
      [-halfW * 0.72, chineY, z],
      [0, keelY, z],
    ];

    for (let j = 0; j < ringVerts; j++) {
      positions.push(ring[j][0], ring[j][1], ring[j][2]);
      uvs.push(j / (ringVerts - 1), u);
    }
  }

  for (let i = 0; i < stations; i++) {
    for (let j = 0; j < ringVerts - 1; j++) {
      const a = i * ringVerts + j;
      const b = (i + 1) * ringVerts + j;
      const c = (i + 1) * ringVerts + (j + 1);
      const d = i * ringVerts + (j + 1);
      indices.push(a, d, b);
      indices.push(b, d, c);
    }
  }

  // 船尾封板 (Transom, i = 0)
  const transomCenterIdx = positions.length / 3;
  positions.push(0, depth * 0.1, length * 0.5);
  uvs.push(0.5, 0);
  for (let j = 0; j < ringVerts - 1; j++) {
    indices.push(transomCenterIdx, j + 1, j);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * 根據規格組裝精緻 3D 遊艇模型與可動舷外機
 */
export function buildYachtMesh(spec) {
  const root = new THREE.Group();
  const L = spec.length;
  const B = spec.beam;
  const H = spec.height;

  const hullMat = new THREE.MeshStandardMaterial({
    color: spec.hullColor,
    roughness: 0.2,
    metalness: 0.18,
  });

  const stripeMat = new THREE.MeshStandardMaterial({
    color: spec.stripeColor,
    roughness: 0.25,
    metalness: 0.3,
  });

  const deckMat = new THREE.MeshStandardMaterial({
    color: spec.deckColor,
    roughness: 0.65,
    metalness: 0.05,
  });

  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x091322,
    roughness: 0.08,
    metalness: 0.85,
    emissive: 0x102544,
    emissiveIntensity: 0.35,
  });

  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xdce6f7,
    roughness: 0.15,
    metalness: 0.92,
  });

  const neonMat = new THREE.MeshStandardMaterial({
    color: spec.neonColor,
    emissive: spec.neonColor,
    emissiveIntensity: 2.2,
    roughness: 0.2,
  });

  // 主流線船體
  const sharp = spec.id === 'nagasaki44' ? 1.75 : 1.42;
  const hullGeo = buildLoftedHullGeometry(L, B, H, sharp);
  const hullMesh = new THREE.Mesh(hullGeo, hullMat);
  hullMesh.castShadow = true;
  hullMesh.receiveShadow = true;
  root.add(hullMesh);

  // 側舷撞色飾條
  const stripeGeo = buildLoftedHullGeometry(L * 0.97, B * 1.018, H * 0.48, sharp);
  const stripeMesh = new THREE.Mesh(stripeGeo, stripeMat);
  stripeMesh.position.y = H * 0.15;
  root.add(stripeMesh);

  // 船尾親水柚木平台 (Swim Platform)
  const swimGeo = new THREE.BoxGeometry(B * 0.82, 0.16, L * 0.12);
  const swimPlatform = new THREE.Mesh(swimGeo, deckMat);
  swimPlatform.position.set(0, H * 0.06, L * 0.49);
  root.add(swimPlatform);

  // 船體兩側霓虹燈帶
  const neonStripGeo = new THREE.BoxGeometry(0.07, 0.07, L * 0.72);
  const portNeon = new THREE.Mesh(neonStripGeo, neonMat);
  portNeon.position.set(-B * 0.47, H * 0.36, L * 0.05);
  const stbdNeon = portNeon.clone();
  stbdNeon.position.x = B * 0.47;
  root.add(portNeon, stbdNeon);

  // 根據船型打造專屬上層建築
  if (spec.id === 'grotti62') {
    // 豪華雙層遊艇：全景主沙龍艙 + 二樓飛橋甲板 (Flybridge) + 雷達拱架
    const salonGeo = new THREE.BoxGeometry(B * 0.74, H * 0.62, L * 0.46);
    const salon = new THREE.Mesh(salonGeo, hullMat);
    salon.position.set(0, H * 0.76, L * 0.04);
    root.add(salon);

    const salonGlass = new THREE.Mesh(
      new THREE.BoxGeometry(B * 0.77, H * 0.36, L * 0.42),
      new THREE.MeshStandardMaterial({
        color: 0x16263d,
        emissive: 0xffb969,
        emissiveIntensity: 0.55,
        roughness: 0.1,
        metalness: 0.7,
      })
    );
    salonGlass.position.set(0, H * 0.8, L * 0.03);
    root.add(salonGlass);

    // 前傾弧形擋風玻璃
    const frontWindshield = new THREE.Mesh(
      new THREE.BoxGeometry(B * 0.71, H * 0.44, L * 0.14),
      glassMat
    );
    frontWindshield.position.set(0, H * 0.78, -L * 0.21);
    frontWindshield.rotation.x = 0.52;
    root.add(frontWindshield);

    // 二層飛橋 (Flybridge)
    const flyDeck = new THREE.Mesh(
      new THREE.BoxGeometry(B * 0.64, 0.16, L * 0.34),
      hullMat
    );
    flyDeck.position.set(0, H * 1.12, L * 0.06);
    root.add(flyDeck);

    const flyWindshield = new THREE.Mesh(
      new THREE.BoxGeometry(B * 0.56, 0.32, 0.08),
      glassMat
    );
    flyWindshield.position.set(0, H * 1.28, -L * 0.08);
    flyWindshield.rotation.x = 0.38;
    root.add(flyWindshield);

    // 雷達塔與白色雷達球
    const arch = new THREE.Mesh(
      new THREE.BoxGeometry(B * 0.58, 0.75, 0.32),
      hullMat
    );
    arch.position.set(0, H * 1.48, L * 0.16);
    arch.rotation.x = -0.22;
    root.add(arch);

    const radarDome = new THREE.Mesh(
      new THREE.CylinderGeometry(0.42, 0.45, 0.26, 16),
      hullMat
    );
    radarDome.position.set(0, H * 1.96, L * 0.18);
    root.add(radarDome);

    // 船頭日光浴軟墊
    const sunPad = new THREE.Mesh(
      new THREE.BoxGeometry(B * 0.46, 0.14, L * 0.18),
      new THREE.MeshStandardMaterial({ color: 0xebd9c5, roughness: 0.7 })
    );
    sunPad.position.set(0, H * 0.58, -L * 0.31);
    root.add(sunPad);
  } else if (spec.id === 'nagasaki44') {
    // 外海競速賽艇：低風阻雙戰鬥機式座艙罩 + 尾翼進氣口
    const deckCowl = new THREE.Mesh(
      new THREE.BoxGeometry(B * 0.62, H * 0.34, L * 0.52),
      stripeMat
    );
    deckCowl.position.set(0, H * 0.56, -L * 0.02);
    root.add(deckCowl);

    const canopyGeo = new THREE.SphereGeometry(B * 0.28, 16, 12);
    canopyGeo.scale(0.95, 0.62, 2.4);
    const canopy = new THREE.Mesh(canopyGeo, glassMat);
    canopy.position.set(0, H * 0.74, -L * 0.04);
    root.add(canopy);

    // 雙進氣渦輪風道
    for (const sx of [-1, 1]) {
      const scoop = new THREE.Mesh(
        new THREE.BoxGeometry(0.32, 0.32, 1.6),
        hullMat
      );
      scoop.position.set(sx * B * 0.2, H * 0.8, L * 0.18);
      root.add(scoop);
    }
  } else {
    // Pegassi 38 運動快艇：環繞式深色擋風玻璃 + 運動防滾架 + 白色真皮沙發艙
    const cockpitRecess = new THREE.Mesh(
      new THREE.BoxGeometry(B * 0.72, 0.14, L * 0.44),
      deckMat
    );
    cockpitRecess.position.set(0, H * 0.46, L * 0.12);
    root.add(cockpitRecess);

    const windshield = new THREE.Mesh(
      new THREE.BoxGeometry(B * 0.74, 0.46, L * 0.18),
      glassMat
    );
    windshield.position.set(0, H * 0.7, -L * 0.08);
    windshield.rotation.x = 0.58;
    root.add(windshield);

    // 運動型後傾雷達拱架
    const sportArch = new THREE.Mesh(
      new THREE.TorusGeometry(B * 0.36, 0.09, 10, 20, Math.PI),
      hullMat
    );
    sportArch.position.set(0, H * 0.56, L * 0.14);
    sportArch.rotation.x = -0.28;
    root.add(sportArch);

    // 船尾白色日光浴躺墊
    const aftLounge = new THREE.Mesh(
      new THREE.BoxGeometry(B * 0.68, 0.24, L * 0.18),
      new THREE.MeshStandardMaterial({ color: 0xf7f2eb, roughness: 0.6 })
    );
    aftLounge.position.set(0, H * 0.58, L * 0.33);
    root.add(aftLounge);
  }

  // 船首不鏽鋼護欄
  for (const sx of [-1, 1]) {
    const rail = new THREE.Mesh(
      new THREE.CylinderGeometry(0.025, 0.025, L * 0.36, 8),
      chromeMat
    );
    rail.rotation.x = Math.PI * 0.51;
    rail.rotation.z = sx * -0.14;
    rail.position.set(sx * B * 0.36, H * 0.68, -L * 0.25);
    root.add(rail);
  }

  // 左紅右綠航海燈 (Navigation Lights)
  const portNav = new THREE.Mesh(
    new THREE.SphereGeometry(0.09, 8, 8),
    new THREE.MeshBasicMaterial({ color: 0xff2e4c })
  );
  portNav.position.set(-B * 0.45, H * 0.62, -L * 0.12);
  const stbdNav = new THREE.Mesh(
    new THREE.SphereGeometry(0.09, 8, 8),
    new THREE.MeshBasicMaterial({ color: 0x29ff7a })
  );
  stbdNav.position.set(B * 0.45, H * 0.62, -L * 0.12);
  root.add(portNav, stbdNav);

  // 可隨方向舵擺動的舷外機組 (Outboard V8 Motors)
  const outboards = [];
  if (spec.outboards > 0) {
    const count = spec.outboards;
    const spacing = 0.68;
    for (let i = 0; i < count; i++) {
      const offset = (i - (count - 1) * 0.5) * spacing;
      const motorPivot = new THREE.Group();
      motorPivot.position.set(offset, H * 0.16, L * 0.54);

      const cowling = new THREE.Mesh(
        new THREE.BoxGeometry(0.42, 0.62, 0.54),
        new THREE.MeshStandardMaterial({ color: 0x121622, roughness: 0.18, metalness: 0.6 })
      );
      cowling.position.y = 0.24;

      const accent = new THREE.Mesh(
        new THREE.BoxGeometry(0.44, 0.1, 0.56),
        neonMat
      );
      accent.position.y = 0.32;

      const lowerUnit = new THREE.Mesh(
        new THREE.BoxGeometry(0.14, 0.68, 0.34),
        new THREE.MeshStandardMaterial({ color: 0x1d2436, roughness: 0.3, metalness: 0.7 })
      );
      lowerUnit.position.y = -0.34;

      motorPivot.add(cowling, accent, lowerUnit);
      root.add(motorPivot);
      outboards.push(motorPivot);
    }
  }

  // 水下船尾霓虹投射點光源 + 船頭探照燈
  const neonLight = new THREE.PointLight(spec.neonColor, 6.5, 22, 1.6);
  neonLight.position.set(0, 0.2, L * 0.52);
  root.add(neonLight);

  const headLight = new THREE.SpotLight(0xfff4dc, 8.0, 95, Math.PI * 0.22, 0.45, 1.2);
  headLight.position.set(0, H * 0.85, -L * 0.38);
  headLight.target.position.set(0, -1.2, -L * 0.38 - 35);
  root.add(headLight);
  root.add(headLight.target);

  return {
    root,
    outboards,
    neonMaterials: [neonMat],
    neonLight,
    headLight,
  };
}

/**
 * 浪花與船尾噴泉 (Rooster Tail & Splash) 粒子系統
 */
function createSprayParticleSystem(scene) {
  const maxParticles = 320;
  const positions = new Float32Array(maxParticles * 3);
  const scales = new Float32Array(maxParticles);
  const velocities = [];
  const ages = new Float32Array(maxParticles);
  const lifetimes = new Float32Array(maxParticles);

  for (let i = 0; i < maxParticles; i++) {
    positions[i * 3 + 1] = -999;
    velocities.push(new THREE.Vector3());
    ages[i] = 99;
    lifetimes[i] = 1;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aScale', new THREE.BufferAttribute(scales, 1));

  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uColor: { value: new THREE.Color(0xeaf8ff) },
    },
    vertexShader: /* glsl */ `
      attribute float aScale;
      varying float vAlpha;
      void main() {
        vAlpha = clamp(aScale, 0.0, 1.0);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = (18.0 * aScale + 4.0) * (120.0 / max(-mvPos.z, 1.0));
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      varying float vAlpha;
      void main() {
        vec2 uv = gl_PointCoord - 0.5;
        float r = length(uv);
        if (r > 0.5) discard;
        float soft = pow(1.0 - r * 2.0, 1.5);
        gl_FragColor = vec4(uColor, soft * vAlpha * 0.72);
      }
    `,
  });

  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  scene.add(points);

  let cursor = 0;

  return {
    spawn(x, y, z, vx, vy, vz, life = 0.75) {
      const i = cursor;
      cursor = (cursor + 1) % maxParticles;
      positions[i * 3] = x;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = z;
      velocities[i].set(vx, vy, vz);
      ages[i] = 0;
      lifetimes[i] = life;
      scales[i] = 1.0;
    },
    burstSplash(x, y, z, intensity = 1.0) {
      const count = Math.min(48, Math.floor(24 * intensity));
      for (let k = 0; k < count; k++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = (3 + Math.random() * 10) * intensity;
        this.spawn(
          x + (Math.random() - 0.5) * 3.5,
          y + 0.3,
          z + (Math.random() - 0.5) * 3.5,
          Math.cos(ang) * spd,
          (4.5 + Math.random() * 8.5) * intensity,
          Math.sin(ang) * spd,
          0.65 + Math.random() * 0.55
        );
      }
    },
    update(dt) {
      for (let i = 0; i < maxParticles; i++) {
        if (ages[i] >= lifetimes[i]) continue;
        ages[i] += dt;
        if (ages[i] >= lifetimes[i]) {
          positions[i * 3 + 1] = -999;
          scales[i] = 0;
          continue;
        }
        const v = velocities[i];
        v.y -= 17.5 * dt;
        v.multiplyScalar(1 - 0.9 * dt);
        positions[i * 3] += v.x * dt;
        positions[i * 3 + 1] += v.y * dt;
        positions[i * 3 + 2] += v.z * dt;
        scales[i] = 1 - ages[i] / lifetimes[i];
      }
      geo.attributes.position.needsUpdate = true;
      geo.attributes.aScale.needsUpdate = true;
    },
  };
}

/**
 * 建立玩家遊艇控制器 (水動力學、浮力、滑行抬頭、跳台飛躍、船型切換)
 */
export function createYachtController(scene, callbacks = {}) {
  const container = new THREE.Group();
  container.rotation.order = 'YXZ';
  scene.add(container);

  const spray = createSprayParticleSystem(scene);

  let currentSpecIdx = 0;
  let spec = YACHT_SPECS[0];
  let visual = buildYachtMesh(spec);
  container.add(visual.root);

  // 初始位置：Ocean Drive 遊艇碼頭外海面，面向東南方星島與海灣
  const state = {
    pos: new THREE.Vector3(-295, 0.2, -55),
    vel: new THREE.Vector3(0, 0, 0),
    yaw: -Math.PI * 0.56, // 面向東北偏東開闊海灣
    angularVelY: 0,
    pitch: 0,
    roll: 0,
    rpm: 0.12,
    boostEnergy: 1.0,
    isBoosting: false,
    hullHealth: 1.0,
    lightsOn: true,
    isAirborne: false,
    airTime: 0,
    airStartPos: new THREE.Vector2(),
    speedMS: 0,
    forwardSpeed: 0,
    knots: 0,
    kmh: 0,
    modeLabel: 'IDLE',
    onBoundary: false,
  };

  function setVessel(index) {
    const idx = Math.max(0, Math.min(YACHT_SPECS.length - 1, index));
    if (idx === currentSpecIdx && visual) return spec;
    currentSpecIdx = idx;
    spec = YACHT_SPECS[idx];

    container.remove(visual.root);
    visual = buildYachtMesh(spec);
    visual.neonLight.visible = state.lightsOn;
    visual.headLight.visible = state.lightsOn;
    visual.neonMaterials.forEach((m) => {
      m.emissiveIntensity = state.lightsOn ? 2.2 : 0.05;
    });
    container.add(visual.root);

    spray.burstSplash(state.pos.x, state.pos.y, state.pos.z, 0.7);
    return spec;
  }

  function toggleLights() {
    state.lightsOn = !state.lightsOn;
    visual.neonLight.visible = state.lightsOn;
    visual.headLight.visible = state.lightsOn;
    visual.neonMaterials.forEach((m) => {
      m.emissiveIntensity = state.lightsOn ? 2.2 : 0.05;
    });
    return state.lightsOn;
  }

  function resetToMarina() {
    state.pos.set(-295, 0.4, -55);
    state.vel.set(0, 0, 0);
    state.yaw = -Math.PI * 0.56;
    state.angularVelY = 0;
    state.pitch = 0;
    state.roll = 0;
    state.hullHealth = 1.0;
    state.boostEnergy = 1.0;
    state.isAirborne = false;
    state.airTime = 0;
    spray.burstSplash(state.pos.x, 0, state.pos.z, 0.8);
  }

  function update(dt, time, input) {
    const fwdX = -Math.sin(state.yaw);
    const fwdZ = -Math.cos(state.yaw);
    const rightX = Math.cos(state.yaw);
    const rightZ = -Math.sin(state.yaw);

    const halfL = spec.length * 0.42;
    const halfB = spec.beam * 0.42;

    // 4 點波浪採樣 (船首、船尾、左舷、右舷)
    const centerWave = sampleOcean(state.pos.x, state.pos.z, time);
    const bowWave = sampleOcean(state.pos.x + fwdX * halfL, state.pos.z + fwdZ * halfL, time);
    const sternWave = sampleOcean(state.pos.x - fwdX * halfL, state.pos.z - fwdZ * halfL, time);
    const portWave = sampleOcean(state.pos.x - rightX * halfB, state.pos.z - rightZ * halfB, time);
    const stbdWave = sampleOcean(state.pos.x + rightX * halfB, state.pos.z + rightZ * halfB, time);

    const avgWaterY =
      centerWave.height * 0.4 +
      (bowWave.height + sternWave.height + portWave.height + stbdWave.height) * 0.15;

    // 檢查是否行駛在特技跳台斜坡上
    const rampHit = queryStuntRamp(state.pos.x, state.pos.z);

    // 計算前進與橫向速度分量
    const forwardSpeed = state.vel.x * fwdX + state.vel.z * fwdZ;
    const lateralSpeed = state.vel.x * rightX + state.vel.z * rightZ;
    const planingFactor = Math.max(0, Math.min(1, forwardSpeed / 16.0));

    // 水面支撐基準高度 (高速滑行時船體抬升減阻)
    const waterSupportY = avgWaterY + 0.12 + planingFactor * 0.32;
    const supportY = rampHit ? Math.max(waterSupportY, rampHit.surfaceY + 0.35) : waterSupportY;

    const wasAirborne = state.isAirborne;
    const clearance = state.pos.y - supportY;
    state.isAirborne = clearance > 0.46;

    // 滯空與特技飛躍偵測
    if (state.isAirborne) {
      if (!wasAirborne) {
        state.airTime = 0;
        state.airStartPos.set(state.pos.x, state.pos.z);
      }
      state.airTime += dt;
    } else if (wasAirborne) {
      const jumpDist = Math.hypot(
        state.pos.x - state.airStartPos.x,
        state.pos.z - state.airStartPos.y
      );
      const impactIntensity = Math.min(1.6, Math.abs(state.vel.y) / 9.0 + 0.35);
      spray.burstSplash(state.pos.x, avgWaterY, state.pos.z, impactIntensity);
      if (callbacks.onSplashdown) {
        callbacks.onSplashdown(impactIntensity, jumpDist, state.airTime);
      }
      state.airTime = 0;
    }

    // 渦輪增壓能量管理
    const throttle = (input.forward ? 1 : 0) - (input.backward ? 0.58 : 0);
    const wantsBoost = input.boost && throttle > 0 && state.boostEnergy > 0.04;
    state.isBoosting = wantsBoost;
    if (wantsBoost) {
      state.boostEnergy = Math.max(0, state.boostEnergy - dt * 0.28);
    } else {
      state.boostEnergy = Math.min(1, state.boostEnergy + dt * 0.16);
    }

    // 引擎轉速表 (離水空轉時 RPM 飆高，重現 GTA 快艇飛躍聲浪)
    const targetRpm = state.isAirborne
      ? 0.25 + Math.abs(throttle) * 0.75
      : 0.12 + Math.abs(throttle) * (state.isBoosting ? 0.88 : 0.68) + planingFactor * 0.15;
    state.rpm += (Math.min(1, targetRpm) - state.rpm) * Math.min(1, dt * 8.5);

    // 推進力與舵向控制 (螺旋槳需在水中或跳台表面才能提供完整推力)
    const propGrip = state.isAirborne ? 0.12 : 1.0;
    const boostMult = state.isBoosting ? spec.boostMultiplier : 1.0;
    const thrustAccel = throttle * spec.maxThrust * boostMult * propGrip;

    state.vel.x += fwdX * thrustAccel * dt;
    state.vel.z += fwdZ * thrustAccel * dt;

    // 壓浪急轉 (Space 鍵：類似 GTA 水上手煞車/壓船首甩尾)
    const carveBoost = input.handbrake && !state.isAirborne ? 1.55 : 1.0;
    const steerInput = (input.left ? 1 : 0) - (input.right ? 1 : 0);

    // 有速度或正在催油門時皆可靈敏轉向 (舷外機向量推力)
    const speedAuthority = Math.min(1.0, Math.abs(forwardSpeed) / 5.5 + Math.abs(throttle) * 0.55);
    const reverseFlip = forwardSpeed < -1.0 && throttle <= 0 ? -1 : 1;
    const targetTurnRate =
      steerInput *
      spec.turnRate *
      carveBoost *
      speedAuthority *
      reverseFlip *
      (state.isAirborne ? 0.28 : 1.0);

    state.angularVelY += (targetTurnRate - state.angularVelY) * Math.min(1, dt * 7.5);
    state.yaw += state.angularVelY * dt;

    // 舷外機視覺擺動角度
    for (let i = 0; i < visual.outboards.length; i++) {
      visual.outboards[i].rotation.y = -steerInput * 0.38;
    }

    // 水中龍骨橫向抓水力 (防止船隻像冰塊一樣無限側滑，壓浪急轉時允許適度帥氣橫移甩尾)
    if (!state.isAirborne) {
      const keelGrip = input.handbrake ? 2.1 : 4.8;
      const latDamp = Math.min(1, keelGrip * dt);
      state.vel.x -= rightX * lateralSpeed * latDamp;
      state.vel.z -= rightZ * lateralSpeed * latDamp;

      // 水阻 (高速滑行時減小線性水阻)
      const effectiveDrag = spec.dragLinear * (1 - planingFactor * 0.24) * (input.handbrake ? 1.45 : 1.0);
      const dragFactor = Math.max(0, 1 - effectiveDrag * dt);
      state.vel.x *= dragFactor;
      state.vel.z *= dragFactor;
    } else {
      // 空中低空氣阻力
      state.vel.x *= 1 - 0.08 * dt;
      state.vel.z *= 1 - 0.08 * dt;
    }

    // 垂直物理：跳台起跳斜率、波浪浮力彈簧與重力
    if (rampHit && state.pos.y <= rampHit.surfaceY + 0.65) {
      state.pos.y = rampHit.surfaceY + 0.35;
      // 沿斜坡切線賦予向上起跳速度！
      const climbVel = Math.max(0, forwardSpeed) * Math.tan(rampHit.slopeAngle);
      state.vel.y = Math.max(state.vel.y, climbVel);
    } else if (!state.isAirborne) {
      const submergence = supportY - state.pos.y;
      const springForce = submergence * 34.0 - state.vel.y * 7.2;
      state.vel.y += springForce * dt;

      // 高速衝過大浪浪峰時，波浪斜率賦予自然彈跳感
      const waveSlope = (bowWave.height - sternWave.height) / (halfL * 2);
      if (forwardSpeed > 12 && waveSlope > 0.035) {
        state.vel.y += waveSlope * forwardSpeed * 1.45 * dt;
      }
    } else {
      // 滯空重力
      state.vel.y -= 19.2 * dt;
    }

    // 更新位置
    state.pos.x += state.vel.x * dt;
    state.pos.y += state.vel.y * dt;
    state.pos.z += state.vel.z * dt;

    // 防止船底穿入水面過深
    if (!rampHit && state.pos.y < avgWaterY - 0.55) {
      state.pos.y = avgWaterY - 0.55;
      if (state.vel.y < 0) state.vel.y *= -0.2;
    }

    // 淺灘與島嶼海岸碰撞反彈 (柔和推回深水，不會卡死)
    const bowCheckX = state.pos.x + fwdX * (spec.length * 0.48);
    const bowCheckZ = state.pos.z + fwdZ * (spec.length * 0.48);
    const gCenter = centerWave.groundY;
    const gBow = getGroundHeight(bowCheckX, bowCheckZ);

    if (!rampHit && (gCenter > avgWaterY - 0.45 || gBow > avgWaterY - 0.4)) {
      const eps = 3.5;
      const gx = getGroundHeight(state.pos.x + eps, state.pos.z) - getGroundHeight(state.pos.x - eps, state.pos.z);
      const gz = getGroundHeight(state.pos.x, state.pos.z + eps) - getGroundHeight(state.pos.x, state.pos.z - eps);
      const gLen = Math.hypot(gx, gz) || 1;
      const pushOutX = -gx / gLen;
      const pushOutZ = -gz / gLen;

      const impactSpd = Math.hypot(state.vel.x, state.vel.z);
      state.pos.x += pushOutX * Math.max(0.35, impactSpd * dt * 1.2);
      state.pos.z += pushOutZ * Math.max(0.35, impactSpd * dt * 1.2);

      // 反彈並減速
      const intoShore = state.vel.x * -pushOutX + state.vel.z * -pushOutZ;
      if (intoShore > 0) {
        state.vel.x += pushOutX * intoShore * 1.35;
        state.vel.z += pushOutZ * intoShore * 1.35;
        if (intoShore > 7.0) {
          state.hullHealth = Math.max(0.25, state.hullHealth - intoShore * 0.004);
          if (callbacks.onCollision) callbacks.onCollision(intoShore);
        }
      }
    }

    // 外海軟性洋流邊界引導返航
    const maxDist = MAP_HALF_SIZE - 40;
    state.onBoundary = Math.abs(state.pos.x) > maxDist || Math.abs(state.pos.z) > maxDist;
    if (state.onBoundary) {
      const pullX = state.pos.x > maxDist ? -1 : state.pos.x < -maxDist ? 1 : 0;
      const pullZ = state.pos.z > maxDist ? -1 : state.pos.z < -maxDist ? 1 : 0;
      state.vel.x += pullX * 26 * dt;
      state.vel.z += pullZ * 26 * dt;
    }

    // 俯仰角 (Pitch) 與橫搖角 (Roll)：結合波浪法線、加速抬頭與過彎壓舷 (Banking)
    let targetPitch;
    let targetRoll;
    if (rampHit) {
      targetPitch = rampHit.slopeAngle;
      targetRoll = 0;
    } else if (state.isAirborne) {
      targetPitch = Math.max(-0.35, Math.min(0.42, state.vel.y * 0.024));
      targetRoll = state.roll * 0.98 + state.angularVelY * 0.04;
    } else {
      const wavePitch = Math.atan2(bowWave.height - sternWave.height, halfL * 2);
      const waveRoll = Math.atan2(portWave.height - stbdWave.height, halfB * 2);
      const squatTrim =
        planingFactor * 0.075 +
        (throttle > 0 ? 0.045 * (1 - planingFactor * 0.4) : 0) +
        (state.isBoosting ? 0.045 : 0);
      // 轉彎向內側帥氣壓彎 (Inward V-hull banking)
      const turnBank = state.angularVelY * Math.min(1, Math.abs(forwardSpeed) / 14) * 0.24;

      targetPitch = wavePitch + squatTrim;
      targetRoll = waveRoll + turnBank;
    }

    state.pitch += (targetPitch - state.pitch) * Math.min(1, dt * 8.0);
    state.roll += (targetRoll - state.roll) * Math.min(1, dt * 8.5);

    container.position.copy(state.pos);
    container.rotation.set(state.pitch, state.yaw, state.roll);

    // 高速行駛時生成船尾螺旋槳噴泉 (Rooster Tail) 與兩側破浪水花
    state.speedMS = Math.hypot(state.vel.x, state.vel.z);
    state.forwardSpeed = forwardSpeed;
    state.knots = Math.round(state.speedMS * 1.94384);
    state.kmh = Math.round(state.speedMS * 3.6);

    if (!state.isAirborne && state.speedMS > 4.5) {
      const sternX = state.pos.x - fwdX * (spec.length * 0.52);
      const sternZ = state.pos.z - fwdZ * (spec.length * 0.52);
      const sprayGain = Math.min(1.5, state.speedMS / 20);

      // 船尾水花
      const count = state.isBoosting ? 3 : 2;
      for (let k = 0; k < count; k++) {
        spray.spawn(
          sternX + (Math.random() - 0.5) * 1.2,
          avgWaterY + 0.25,
          sternZ + (Math.random() - 0.5) * 1.2,
          -fwdX * (4 + Math.random() * 5) + (Math.random() - 0.5) * 3,
          (2.8 + Math.random() * 4.5) * sprayGain * (state.isBoosting ? 1.35 : 1),
          -fwdZ * (4 + Math.random() * 5) + (Math.random() - 0.5) * 3,
          0.45 + Math.random() * 0.3
        );
      }

      // 船側破浪飛沫
      if (state.speedMS > 11) {
        for (const sideSign of [-1, 1]) {
          const chineX = state.pos.x + fwdX * (spec.length * 0.08) + rightX * sideSign * (spec.beam * 0.48);
          const chineZ = state.pos.z + fwdZ * (spec.length * 0.08) + rightZ * sideSign * (spec.beam * 0.48);
          spray.spawn(
            chineX,
            avgWaterY + 0.2,
            chineZ,
            rightX * sideSign * (3.2 + sprayGain * 2.5) + state.vel.x * 0.25,
            2.0 + Math.random() * 2.4,
            rightZ * sideSign * (3.2 + sprayGain * 2.5) + state.vel.z * 0.25,
            0.38
          );
        }
      }
    }

    spray.update(dt);

    // 更新儀表狀態標籤
    if (state.isAirborne) {
      state.modeLabel = 'AIRBORNE';
    } else if (state.isBoosting) {
      state.modeLabel = 'TURBO TRIM';
    } else if (forwardSpeed > 13.5) {
      state.modeLabel = 'PLANING';
    } else if (forwardSpeed < -1.2) {
      state.modeLabel = 'REVERSE';
    } else if (state.speedMS > 1.2) {
      state.modeLabel = 'CRUISING';
    } else {
      state.modeLabel = 'IDLE';
    }
  }

  return {
    container,
    state,
    getSpec: () => spec,
    getSpecIndex: () => currentSpecIdx,
    setVessel,
    toggleLights,
    resetToMarina,
    burstSplash: (x, y, z, intensity) => spray.burstSplash(x, y, z, intensity),
    update,
  };
}
