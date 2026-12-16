import * as THREE from 'three';
import { sampleOcean } from './ocean.js';
import { getGroundHeight } from './terrain.js';
import { buildLoftedHullGeometry } from './yacht.js';

// 環島計時賽 8 個海灣檢查點
const RACE_CHECKPOINTS = [
  { x: -185, z: -75 },  // 起點：碼頭外海航道
  { x: -35, z: -175 },  // 星島北側水道
  { x: 195, z: -205 },  // 往東北燈塔灣
  { x: 285, z: -85 },   // 燈塔南側外海
  { x: 335, z: 165 },   // 走私者海峽北口
  { x: 215, z: 325 },   // 翡翠沙洲東南外海
  { x: 15, z: 245 },    // 翡翠沙洲西口
  { x: -205, z: 95 },   // Vice Pier 摩天輪外海終點衝線
];

// 隨機走私空投箱候選海域座標 (皆位於水深充足處)
const CRATE_SPOTS = [
  [35, 35],
  [235, -35],
  [108, 195],
  [342, 286],
  [-85, -210],
  [-210, 175],
  [265, -285],
  [-195, -295],
  [165, 95],
  [-95, 130],
];

function createAIBoatMesh(hullHex, stripeHex, isPolice = false) {
  const g = new THREE.Group();
  g.rotation.order = 'YXZ';

  const hull = new THREE.Mesh(
    buildLoftedHullGeometry(isPolice ? 10.6 : 9.8, isPolice ? 3.2 : 3.0, 1.28, 1.45),
    new THREE.MeshStandardMaterial({ color: hullHex, roughness: 0.25, metalness: 0.15 })
  );
  g.add(hull);

  const cabin = new THREE.Mesh(
    new THREE.BoxGeometry(2.0, 0.72, 3.2),
    new THREE.MeshStandardMaterial({ color: stripeHex, roughness: 0.3 })
  );
  cabin.position.set(0, 0.72, 0.3);
  g.add(cabin);

  const glass = new THREE.Mesh(
    new THREE.BoxGeometry(1.9, 0.42, 0.9),
    new THREE.MeshStandardMaterial({ color: 0x0b1526, roughness: 0.1, metalness: 0.85 })
  );
  glass.position.set(0, 0.92, -1.1);
  glass.rotation.x = 0.5;
  g.add(glass);

  let sirenRed = null;
  let sirenBlue = null;
  if (isPolice) {
    const bar = new THREE.Mesh(
      new THREE.BoxGeometry(1.5, 0.15, 0.32),
      new THREE.MeshStandardMaterial({ color: 0x1e293b })
    );
    bar.position.set(0, 1.32, 0.2);
    sirenRed = new THREE.Mesh(
      new THREE.BoxGeometry(0.55, 0.22, 0.34),
      new THREE.MeshBasicMaterial({ color: 0xff2244 })
    );
    sirenRed.position.set(-0.42, 1.36, 0.2);
    sirenBlue = new THREE.Mesh(
      new THREE.BoxGeometry(0.55, 0.22, 0.34),
      new THREE.MeshBasicMaterial({ color: 0x2299ff })
    );
    sirenBlue.position.set(0.42, 1.36, 0.2);
    g.add(bar, sirenRed, sirenBlue);
  }

  return { group: g, sirenRed, sirenBlue };
}

export function createGameplayManager(scene, callbacks = {}) {
  const group = new THREE.Group();
  scene.add(group);

  const state = {
    cash: 15000,
    wantedLevel: 0,
    evadeTimer: 0,
    isEvading: false,
    bustedTimer: 0,
    raceActive: false,
    raceIndex: 0,
    raceTime: 0,
  };

  // 1. 海灣巡航 AI 民用遊艇 (6 艘沿環狀航線悠閒巡航)
  const civilianRoutes = [
    [[-180, -140], [10, -210], [210, -170], [230, 30], [20, 70], [-190, 20]],
    [[-230, 60], [-80, 180], [90, 150], [20, -10], [-160, -40]],
    [[240, -120], [310, 80], [230, 210], [80, 130], [210, -20]],
    [[-240, -220], [-60, -370], [120, -260], [-30, -160]],
    [[-140, 220], [40, 340], [230, 350], [260, 180], [-40, 150]],
  ];
  const palette = [0xffffff, 0xffe5d9, 0xd8f3dc, 0xe0fbfc, 0xfdf0d5];

  const civilianBoats = civilianRoutes.map((waypoints, idx) => {
    const meshObj = createAIBoatMesh(palette[idx % palette.length], 0xff4da6, false);
    const start = waypoints[0];
    meshObj.group.position.set(start[0], 0, start[1]);
    group.add(meshObj.group);
    return {
      mesh: meshObj.group,
      waypoints,
      wpIndex: 1,
      x: start[0],
      z: start[1],
      yaw: 0,
      speed: 9.5 + (idx % 3) * 2.2,
    };
  });

  // 2. 海岸巡防隊攔截快艇池 (最多 3 艘，通緝星數 > 0 時出動)
  const policeBoats = Array.from({ length: 3 }, () => {
    const meshObj = createAIBoatMesh(0x0f1c36, 0xf8fafc, true);
    meshObj.group.visible = false;
    group.add(meshObj.group);
    return {
      active: false,
      mesh: meshObj.group,
      sirenRed: meshObj.sirenRed,
      sirenBlue: meshObj.sirenBlue,
      x: 0,
      z: 0,
      vx: 0,
      vz: 0,
      yaw: 0,
    };
  });

  // 3. 海上漂流走私空投補給箱 (5 個同時在海灣閃爍霓虹信號燈)
  const crates = [];
  const usedSpotIndices = new Set();

  function pickFreeCrateSpot() {
    const candidates = CRATE_SPOTS.map((_, i) => i).filter((i) => !usedSpotIndices.has(i));
    const pick = candidates[Math.floor(Math.random() * candidates.length)] ?? 0;
    usedSpotIndices.add(pick);
    return pick;
  }

  for (let i = 0; i < 5; i++) {
    const spotIdx = pickFreeCrateSpot();
    const [cx, cz] = CRATE_SPOTS[spotIdx];

    const cg = new THREE.Group();
    const box = new THREE.Mesh(
      new THREE.BoxGeometry(2.2, 1.5, 2.2),
      new THREE.MeshStandardMaterial({
        color: 0xffb84d,
        roughness: 0.35,
        metalness: 0.25,
      })
    );
    const strap = new THREE.Mesh(
      new THREE.BoxGeometry(2.3, 0.3, 2.3),
      new THREE.MeshStandardMaterial({
        color: 0xff3e9d,
        emissive: 0xff3e9d,
        emissiveIntensity: 1.8,
      })
    );
    const flareRing = new THREE.Mesh(
      new THREE.TorusGeometry(2.6, 0.12, 8, 24),
      new THREE.MeshBasicMaterial({ color: 0x23f0ff })
    );
    flareRing.rotation.x = Math.PI * 0.5;

    const beaconColumn = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.65, 18, 10, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0xff4da6,
        transparent: true,
        opacity: 0.22,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    beaconColumn.position.y = 9;

    cg.add(box, strap, flareRing, beaconColumn);
    cg.position.set(cx, 0, cz);
    group.add(cg);

    crates.push({
      group: cg,
      flareRing,
      spotIdx,
      x: cx,
      z: cz,
      active: true,
      respawnTimer: 0,
    });
  }

  // 4. 環島計時賽發光拱門光環 (平時顯示於起點，進入即開賽！)
  const gateGroup = new THREE.Group();
  const gateRing = new THREE.Mesh(
    new THREE.TorusGeometry(10.5, 0.55, 12, 36),
    new THREE.MeshBasicMaterial({ color: 0x36f5a3 })
  );
  gateRing.position.y = 3.5;
  const gatePillarMat = new THREE.MeshBasicMaterial({
    color: 0x36f5a3,
    transparent: true,
    opacity: 0.22,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const gateBeam = new THREE.Mesh(
    new THREE.CylinderGeometry(10.5, 10.5, 22, 24, 1, true),
    gatePillarMat
  );
  gateBeam.position.y = 11;
  gateGroup.add(gateRing, gateBeam);
  gateGroup.position.set(RACE_CHECKPOINTS[0].x, 0, RACE_CHECKPOINTS[0].z);
  group.add(gateGroup);

  function addCash(amount, reasonTitle, reasonSub) {
    state.cash = Math.max(0, state.cash + amount);
    if (callbacks.onCashChange) callbacks.onCashChange(state.cash, amount);
    if (reasonTitle && callbacks.onBanner) callbacks.onBanner(reasonTitle, reasonSub);
  }

  function spawnPoliceNearPlayer(playerPos, slotIdx) {
    const p = policeBoats[slotIdx];
    for (let attempt = 0; attempt < 10; attempt++) {
      const ang = Math.random() * Math.PI * 2;
      const dist = 135 + Math.random() * 55;
      const sx = playerPos.x + Math.cos(ang) * dist;
      const sz = playerPos.z + Math.sin(ang) * dist;
      if (getGroundHeight(sx, sz) < -3.0) {
        p.x = sx;
        p.z = sz;
        p.vx = 0;
        p.vz = 0;
        p.yaw = Math.atan2(-(playerPos.x - sx), -(playerPos.z - sz));
        p.active = true;
        p.mesh.visible = true;
        p.mesh.position.set(sx, 0, sz);
        return;
      }
    }
  }

  function setWanted(level, playerPos) {
    const clamped = Math.max(0, Math.min(5, level));
    state.wantedLevel = clamped;
    state.evadeTimer = 0;
    state.isEvading = false;

    const desiredPolice = clamped === 0 ? 0 : Math.min(3, Math.ceil(clamped * 0.65));
    for (let i = 0; i < policeBoats.length; i++) {
      if (i < desiredPolice) {
        if (!policeBoats[i].active && playerPos) {
          spawnPoliceNearPlayer(playerPos, i);
        }
      } else {
        policeBoats[i].active = false;
        policeBoats[i].mesh.visible = false;
      }
    }
  }

  function cancelRace() {
    if (!state.raceActive) return;
    state.raceActive = false;
    state.raceIndex = 0;
    gateGroup.position.set(RACE_CHECKPOINTS[0].x, 0, RACE_CHECKPOINTS[0].z);
    gateRing.material.color.setHex(0x36f5a3);
    gatePillarMat.color.setHex(0x36f5a3);
  }

  function registerStuntJump(distance, airTime) {
    if (airTime < 0.62 || distance < 15) return;
    const reward = Math.round((distance * 16 + airTime * 240) / 10) * 10;
    addCash(
      reward,
      '🌊 INSANE STUNT BONUS!',
      `飛躍距離 ${Math.round(distance)}m • 滯空 ${airTime.toFixed(1)}s • +$${reward.toLocaleString()}`
    );
  }

  function update(dt, time, yacht) {
    const pPos = yacht.state.pos;

    // 1. 更新民用巡航遊艇與碰撞
    for (let i = 0; i < civilianBoats.length; i++) {
      const b = civilianBoats[i];
      const target = b.waypoints[b.wpIndex];
      const dx = target[0] - b.x;
      const dz = target[1] - b.z;
      const dist = Math.hypot(dx, dz);

      if (dist < 18) {
        b.wpIndex = (b.wpIndex + 1) % b.waypoints.length;
      }

      const desiredYaw = Math.atan2(-dx, -dz);
      let diff = desiredYaw - b.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      b.yaw += Math.max(-1.2, Math.min(1.2, diff)) * dt;

      const fx = -Math.sin(b.yaw);
      const fz = -Math.cos(b.yaw);
      b.x += fx * b.speed * dt;
      b.z += fz * b.speed * dt;

      const w = sampleOcean(b.x, b.z, time);
      b.mesh.position.set(b.x, w.height + 0.14, b.z);
      b.mesh.rotation.set(-w.normalZ * 0.45 + 0.05, b.yaw, w.normalX * 0.45);

      // 玩家撞擊民用遊艇判定
      const pDist = Math.hypot(pPos.x - b.x, pPos.z - b.z);
      if (pDist < 6.8) {
        const nx = (pPos.x - b.x) / (pDist || 1);
        const nz = (pPos.z - b.z) / (pDist || 1);
        pPos.x += nx * (6.9 - pDist);
        pPos.z += nz * (6.9 - pDist);
        const relSpd = yacht.state.speedMS;
        yacht.state.vel.x += nx * Math.max(5, relSpd * 0.55);
        yacht.state.vel.z += nz * Math.max(5, relSpd * 0.55);
        yacht.burstSplash((pPos.x + b.x) * 0.5, w.height, (pPos.z + b.z) * 0.5, 1.0);

        if (relSpd > 11 && state.wantedLevel < 1) {
          setWanted(1, pPos);
          if (callbacks.onBanner) {
            callbacks.onBanner('🚨 肇事通報 WANTED ★', '撞擊海灣遊艇！甩開海岸巡防隊即可消星');
          }
        }
        if (callbacks.onImpactSound) callbacks.onImpactSound();
      }
    }

    // 2. 更新走私空投箱拾取與重生
    for (let i = 0; i < crates.length; i++) {
      const c = crates[i];
      if (!c.active) {
        c.respawnTimer -= dt;
        if (c.respawnTimer <= 0) {
          usedSpotIndices.delete(c.spotIdx);
          const nextIdx = pickFreeCrateSpot();
          c.spotIdx = nextIdx;
          c.x = CRATE_SPOTS[nextIdx][0];
          c.z = CRATE_SPOTS[nextIdx][1];
          c.group.position.x = c.x;
          c.group.position.z = c.z;
          c.active = true;
          c.group.visible = true;
        }
        continue;
      }

      const w = sampleOcean(c.x, c.z, time);
      c.group.position.y = w.height + 0.35;
      c.group.rotation.y = time * 0.9 + i;
      c.flareRing.scale.setScalar(0.92 + Math.sin(time * 4 + i) * 0.14);

      if (Math.hypot(pPos.x - c.x, pPos.z - c.z) < 8.5) {
        c.active = false;
        c.group.visible = false;
        c.respawnTimer = 14.0;

        const reward = 1500 + Math.floor(Math.random() * 8) * 150;
        const triggerHeat = Math.random() < 0.65;
        if (triggerHeat && state.wantedLevel < 3) {
          setWanted(state.wantedLevel + 1, pPos);
          addCash(
            reward,
            '📦 截獲走私空投箱!',
            `獲得私貨獎金 +$${reward.toLocaleString()} • 驚動海岸巡防隊 ★`
          );
        } else {
          addCash(
            reward,
            '📦 海上空投補給入手!',
            `獲得獎金 +$${reward.toLocaleString()}`
          );
        }
        if (callbacks.onPickupSound) callbacks.onPickupSound();
      }
    }

    // 3. 更新海岸巡防隊追逐邏輯與逃脫判定
    if (state.wantedLevel > 0) {
      const sirenFlash = Math.sin(time * 16) > 0;
      let anyClose = false;
      let cornered = false;

      for (let i = 0; i < policeBoats.length; i++) {
        const pb = policeBoats[i];
        if (!pb.active) continue;

        pb.sirenRed.visible = sirenFlash;
        pb.sirenBlue.visible = !sirenFlash;

        const toPX = pPos.x - pb.x;
        const toPZ = pPos.z - pb.z;
        const dist = Math.hypot(toPX, toPZ);

        if (dist < 165) anyClose = true;
        if (dist > 440) {
          // 落後太遠時重新調度至玩家外圍海域
          spawnPoliceNearPlayer(pPos, i);
          continue;
        }

        // 前方淺灘避障探測
        let targetAngle = Math.atan2(-toPX, -toPZ);
        const lookX = pb.x - Math.sin(pb.yaw) * 22;
        const lookZ = pb.z - Math.cos(pb.yaw) * 22;
        if (getGroundHeight(lookX, lookZ) > -2.0) {
          targetAngle += 0.95;
        }

        let diff = targetAngle - pb.yaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        pb.yaw += Math.max(-1.85, Math.min(1.85, diff)) * dt;

        const maxSpd = 19.5 + state.wantedLevel * 1.8;
        const fx = -Math.sin(pb.yaw);
        const fz = -Math.cos(pb.yaw);
        pb.x += fx * maxSpd * dt;
        pb.z += fz * maxSpd * dt;

        // 若誤觸淺灘則推回深水
        if (getGroundHeight(pb.x, pb.z) > -1.2) {
          pb.x -= fx * maxSpd * dt * 1.5;
          pb.z -= fz * maxSpd * dt * 1.5;
          pb.yaw += 0.8;
        }

        const w = sampleOcean(pb.x, pb.z, time);
        pb.mesh.position.set(pb.x, w.height + 0.16, pb.z);
        pb.mesh.rotation.set(-w.normalZ * 0.4 + 0.06, pb.yaw, w.normalX * 0.4);

        if (dist < 7.0) {
          const nx = toPX / (dist || 1);
          const nz = toPZ / (dist || 1);
          pPos.x += nx * (7.1 - dist);
          pPos.z += nz * (7.1 - dist);
          yacht.state.vel.x += nx * 7.5;
          yacht.state.vel.z += nz * 7.5;
          yacht.burstSplash((pPos.x + pb.x) * 0.5, w.height, (pPos.z + pb.z) * 0.5, 0.9);
          if (callbacks.onImpactSound) callbacks.onImpactSound();
        }

        if (dist < 14 && yacht.state.speedMS < 3.2) {
          cornered = true;
        }
      }

      if (!anyClose) {
        state.isEvading = true;
        state.evadeTimer += dt;
        if (state.evadeTimer >= 11.5) {
          setWanted(0, pPos);
          addCash(1000, '😎 成功甩開海岸巡防隊!', '通緝解除 • 逃脫獎勵 +$1,000');
          if (callbacks.onPickupSound) callbacks.onPickupSound();
        }
      } else {
        state.isEvading = false;
        state.evadeTimer = Math.max(0, state.evadeTimer - dt * 0.5);
      }

      if (cornered) {
        state.bustedTimer += dt;
        if (state.bustedTimer > 3.2) {
          state.bustedTimer = 0;
          setWanted(0, pPos);
          addCash(-500, '🚓 海巡登船開單罰款', '繳納罰金 -$500 • 通緝已清除，繼續自由航行');
        }
      } else {
        state.bustedTimer = 0;
      }
    }

    // 4. 環島計時賽檢查點判定
    const cp = RACE_CHECKPOINTS[state.raceActive ? state.raceIndex : 0];
    gateRing.rotation.z = time * 1.2;
    const distToGate = Math.hypot(pPos.x - cp.x, pPos.z - cp.z);

    if (!state.raceActive) {
      // 玩家駛入綠色起點光環即自動開始環島計時賽
      if (distToGate < 12.5) {
        state.raceActive = true;
        state.raceIndex = 1;
        state.raceTime = 0;
        const nextCp = RACE_CHECKPOINTS[1];
        gateGroup.position.set(nextCp.x, 0, nextCp.z);
        gateRing.material.color.setHex(0xffb84d);
        gatePillarMat.color.setHex(0xffb84d);
        if (callbacks.onBanner) {
          callbacks.onBanner('🏁 海灣環島計時賽開始!', '依序穿越金色海灣光環 (隨時可按 X 取消)');
        }
        if (callbacks.onPickupSound) callbacks.onPickupSound();
      }
    } else {
      state.raceTime += dt;
      if (distToGate < 14.5) {
        if (callbacks.onPickupSound) callbacks.onPickupSound();
        state.raceIndex++;
        if (state.raceIndex >= RACE_CHECKPOINTS.length) {
          const finalSec = state.raceTime.toFixed(1);
          const prize = state.raceTime < 75 ? 6000 : 4000;
          cancelRace();
          addCash(
            prize,
            '🏆 環島計時賽完賽!',
            `完賽成績 ${finalSec} 秒 • 冠軍獎金 +$${prize.toLocaleString()}`
          );
        } else {
          const nextCp = RACE_CHECKPOINTS[state.raceIndex];
          gateGroup.position.set(nextCp.x, 0, nextCp.z);
        }
      }
    }
  }

  return {
    state,
    civilianBoats,
    policeBoats,
    crates,
    raceCheckpoints: RACE_CHECKPOINTS,
    registerStuntJump,
    cancelRace,
    setWanted,
    update,
  };
}
