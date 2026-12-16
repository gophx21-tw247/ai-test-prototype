// Vice Bay 地形高度場、特技跳台與海灣區域定義
// 座標系：+X 東、-X 西 (Ocean Drive 天際線)、-Z 北、+Z 南、+Y 上

export const MAP_HALF_SIZE = 860;

// 特技跳台清單 (船頭方向使用與遊艇一致的 yaw：世界前方向量為 (-sin(yaw), 0, -cos(yaw)))
export const STUNT_RAMPS = [
  {
    id: 'ramp_star_north',
    x: 45,
    z: -155,
    yaw: -Math.PI * 0.35, // 朝東北飛越水道
    width: 15,
    length: 28,
    topHeight: 5.4,
  },
  {
    id: 'ramp_sandbar_gap',
    x: 108,
    z: 248,
    yaw: -Math.PI * 0.72, // 飛躍翡翠沙洲海峽
    width: 16,
    length: 30,
    topHeight: 5.8,
  },
  {
    id: 'ramp_marina_pier',
    x: -245,
    z: 55,
    yaw: -Math.PI * 0.5, // 從摩天輪碼頭往東飛向海灣中央
    width: 15,
    length: 26,
    topHeight: 5.0,
  },
  {
    id: 'ramp_smuggler_arch',
    x: 332,
    z: 274,
    yaw: -Math.PI * 0.25, // 穿越走私者雙子岩峽谷跳台
    width: 14,
    length: 28,
    topHeight: 6.2,
  },
];

export const ZONES = [
  { name: 'OCEAN DRIVE MARINA', x: -340, z: -40, radius: 190 },
  { name: 'VICE PIER & WHEEL', x: -320, z: 135, radius: 135 },
  { name: 'STAR ISLAND', x: 125, z: -75, radius: 150 },
  { name: 'EMERALD SANDBARS', x: 110, z: 250, radius: 175 },
  { name: 'LIGHTHOUSE POINT', x: 370, z: -225, radius: 165 },
  { name: "SMUGGLER'S ARCH", x: 345, z: 290, radius: 150 },
  { name: 'CORAL KEY', x: -140, z: -310, radius: 125 },
];

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

// 簡易確定性 2D 雜訊，讓島嶼海岸線自然不死板
function hashNoise(x, z) {
  return (
    Math.sin(x * 0.037 + z * 0.021) * 0.5 +
    Math.cos(x * 0.019 - z * 0.043) * 0.35 +
    Math.sin((x + z) * 0.071) * 0.15
  );
}

/**
 * 查詢任意世界座標 (x, z) 的海底/陸地高度 (水面基準為 y = 0)
 */
export function getGroundHeight(x, z) {
  let h = -14.0; // 深海基準

  const coastWobble = Math.sin(z * 0.014) * 18 + Math.cos(z * 0.033) * 8;
  const coastX = -435 + coastWobble;

  // 1. 西側 Ocean Drive 海岸線與沙灘
  if (x < -280) {
    const tShelf = smoothstep(-320, coastX + 26, x);
    // 注意 smoothstep(a, b, x) 當 a > b 時需反向計算
    const westProgress = smoothstep(-320, -490, x + coastWobble * 0.65);
    const coastH = -13.5 + westProgress * 18.5;
    h = Math.max(h, coastH);

    // 挖深遊艇碼頭港池 (Marina Basin)，確保停泊區水深足夠行駛
    const inBasinX = smoothstep(-445, -415, x) * (1 - smoothstep(-320, -290, x));
    const inBasinZ = smoothstep(-165, -135, z) * (1 - smoothstep(10, 40, z));
    const basinMask = inBasinX * inBasinZ;
    if (basinMask > 0.001) {
      h = h * (1 - basinMask) + -6.2 * basinMask;
    }
  }

  // 2. Star Island (海灣中央豪宅島)
  {
    const dx = (x - 125) / 86;
    const dz = (z + 75) / 74;
    const d = Math.sqrt(dx * dx + dz * dz) + hashNoise(x, z) * 0.06;
    if (d < 1.65) {
      const shelf = 1 - smoothstep(0.65, 1.58, d);
      const plateau = 1 - smoothstep(0.28, 0.92, d);
      const islandH = -13.0 + shelf * 13.4 + plateau * 5.2;
      h = Math.max(h, islandH);
    }
  }

  // 3. Emerald Sandbars (翡翠淺灘雙沙洲 + 中間可通行深水航道)
  {
    // 大片淺水綠松石潟湖基座
    const ldx = (x - 108) / 165;
    const ldz = (z - 250) / 120;
    const ld = Math.sqrt(ldx * ldx + ldz * ldz);
    if (ld < 1.3) {
      const lagoonH = -13.0 + (1 - smoothstep(0.25, 1.25, ld)) * 10.7; // 約 -2.3m 淺灘
      h = Math.max(h, lagoonH);
    }

    // 西沙洲島
    const s1 = Math.hypot((x - 46) / 46, (z - 236) / 34) + hashNoise(x, z) * 0.08;
    if (s1 < 1.35) {
      h = Math.max(h, -2.5 + (1 - smoothstep(0.25, 1.2, s1)) * 4.7);
    }

    // 東沙洲島
    const s2 = Math.hypot((x - 172) / 50, (z - 266) / 36) + hashNoise(x * 1.1, z) * 0.08;
    if (s2 < 1.35) {
      h = Math.max(h, -2.5 + (1 - smoothstep(0.25, 1.2, s2)) * 5.0);
    }

    // 中間衝刺水道挖深至 -5.2m，方便高速飛躍跳台
    const chDist = Math.abs((x - 108) * 0.78 + (z - 248) * -0.62);
    const chAlong = Math.abs((x - 108) * -0.62 + (z - 248) * -0.78);
    if (chDist < 30 && chAlong < 95) {
      const cut = (1 - smoothstep(14, 30, chDist)) * (1 - smoothstep(65, 95, chAlong));
      h = h * (1 - cut) + Math.min(h, -5.2) * cut;
    }
  }

  // 4. Lighthouse Point (東北燈塔岩島)
  {
    const dx = (x - 370) / 76;
    const dz = (z + 225) / 68;
    const d = Math.sqrt(dx * dx + dz * dz) + hashNoise(x * 0.9, z * 1.1) * 0.09;
    if (d < 1.6) {
      const base = 1 - smoothstep(0.6, 1.55, d);
      const peak = 1 - smoothstep(0.12, 0.85, d);
      h = Math.max(h, -13.5 + base * 14.5 + peak * 15.0);
    }
  }

  // 5. Smuggler's Twin Rocks (東南走私者雙子礁岩峽谷)
  {
    const r1 = Math.hypot((x - 296) / 42, (z - 248) / 38) + hashNoise(x, z) * 0.09;
    if (r1 < 1.45) {
      h = Math.max(h, -12.5 + (1 - smoothstep(0.15, 1.35, r1)) * 25.5);
    }
    const r2 = Math.hypot((x - 372) / 45, (z - 306) / 40) + hashNoise(x + 30, z) * 0.09;
    if (r2 < 1.45) {
      h = Math.max(h, -12.5 + (1 - smoothstep(0.15, 1.35, r2)) * 23.5);
    }
  }

  // 6. Coral Key (北灣珊瑚小島)
  {
    const d = Math.hypot((x + 140) / 54, (z + 310) / 46) + hashNoise(x - 20, z) * 0.08;
    if (d < 1.5) {
      h = Math.max(h, -13.0 + (1 - smoothstep(0.35, 1.42, d)) * 17.4);
    }
  }

  return h;
}

/**
 * 查詢座標 (x, z) 是否位於特技跳台斜面上；若是則回傳跳台表面高度與跳台資訊
 */
export function queryStuntRamp(x, z) {
  for (let i = 0; i < STUNT_RAMPS.length; i++) {
    const r = STUNT_RAMPS[i];
    const fwdX = -Math.sin(r.yaw);
    const fwdZ = -Math.cos(r.yaw);
    const rightX = Math.cos(r.yaw);
    const rightZ = -Math.sin(r.yaw);

    const relX = x - r.x;
    const relZ = z - r.z;

    const along = relX * fwdX + relZ * fwdZ; // -length/2 (入水端) -> +length/2 (起跳頂端)
    const side = relX * rightX + relZ * rightZ;

    const halfL = r.length * 0.5;
    const halfW = r.width * 0.5;

    if (along >= -halfL - 1.5 && along <= halfL + 1.0 && Math.abs(side) <= halfW) {
      const t = Math.max(0, Math.min(1, (along + halfL) / r.length));
      // 微弧形拋物斜坡，入水端 -0.9m 平順接水面，頂端仰角約 14 度俐落起飛
      const surfaceY = -0.9 + Math.pow(t, 1.18) * (r.topHeight + 0.9);
      const slopeAngle = Math.atan2(r.topHeight + 0.9, r.length) * 1.15;
      return {
        onRamp: true,
        surfaceY,
        slopeAngle,
        ramp: r,
        progress: t,
        sideOffset: side,
        halfW,
      };
    }
  }
  return null;
}

export function getZoneName(x, z) {
  for (let i = 0; i < ZONES.length; i++) {
    const zone = ZONES[i];
    const d = Math.hypot(x - zone.x, z - zone.z);
    if (d <= zone.radius) return zone.name;
  }
  return 'LEONIDA OPEN BAY';
}
