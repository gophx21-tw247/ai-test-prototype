import * as THREE from 'three';
import { getGroundHeight } from './terrain.js';

// 4 組 Gerstner 波浪參數 (CPU 浮力物理與 GPU Vertex Shader 完全同步)
// [dirX, dirZ, steepness, wavelength, speedMultiplier]
export const WAVE_COMPONENTS = [
  [0.82, 0.57, 0.16, 46.0, 1.05],
  [0.36, -0.93, 0.13, 27.0, 1.15],
  [-0.91, 0.41, 0.10, 16.5, 1.25],
  [0.62, 0.78, 0.07, 9.2, 1.35],
];

// 根據海底深度衰減近岸與港池浪高，讓碼頭停泊更平穩、外海浪湧更有體感
export function getDepthWaveScale(groundY) {
  // groundY = -12m -> 1.0；groundY = -1.5m -> 0.25
  const t = Math.max(0, Math.min(1, (-groundY - 0.8) / 9.5));
  return 0.22 + 0.78 * (t * t * (3 - 2 * t));
}

/**
 * CPU 端計算任意世界座標 (x, z) 在時間 time 的波浪高度與法線
 * 與下方 GLSL vertex shader 使用相同相位方程
 */
export function sampleOcean(x, z, time) {
  const groundY = getGroundHeight(x, z);
  const ampScale = getDepthWaveScale(groundY);

  let y = 0;
  let dYdX = 0;
  let dYdZ = 0;

  for (let i = 0; i < WAVE_COMPONENTS.length; i++) {
    const w = WAVE_COMPONENTS[i];
    const dx = w[0];
    const dz = w[1];
    const steep = w[2] * ampScale;
    const wavelength = w[3];
    const k = (Math.PI * 2) / wavelength;
    const c = Math.sqrt(9.81 / k) * w[4];
    const a = steep / k;
    const phase = k * (dx * x + dz * z - c * time);

    const sinP = Math.sin(phase);
    const cosP = Math.cos(phase);

    y += a * sinP;
    dYdX += dx * k * a * cosP;
    dYdZ += dz * k * a * cosP;
  }

  // 法線近似 normalize(-dYdX, 1, -dYdZ)
  const invLen = 1 / Math.hypot(dYdX, 1, dYdZ);
  return {
    height: y,
    groundY,
    normalX: -dYdX * invLen,
    normalY: invLen,
    normalZ: -dYdZ * invLen,
  };
}

/**
 * 建立預烘焙海底高度貼圖 (DataTexture)，讓水面 Shader 即時呈現淺灘綠松石色、海岸白浪花與淺水消波
 */
function createBathymetryTexture() {
  const size = 256;
  const span = 2000; // 涵蓋 [-1000, +1000]
  const data = new Float32Array(size * size);

  for (let iy = 0; iy < size; iy++) {
    const wz = ((iy + 0.5) / size - 0.5) * span;
    for (let ix = 0; ix < size; ix++) {
      const wx = ((ix + 0.5) / size - 0.5) * span;
      data[iy * size + ix] = getGroundHeight(wx, wz);
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RedFormat, THREE.FloatType);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

export function createOceanSystem(scene) {
  const bathymetryTex = createBathymetryTexture();

  // 高密度水面網格 (中心跟隨船隻或覆蓋整個海灣 2200x2200)
  const geometry = new THREE.PlaneGeometry(2200, 2200, 260, 260);
  geometry.rotateX(-Math.PI / 2);

  const uniforms = {
    uTime: { value: 0 },
    uBathymetry: { value: bathymetryTex },
    uMapSpan: { value: 2000.0 },
    uSunDir: { value: new THREE.Vector3(-0.62, 0.24, -0.74).normalize() },
    uSunColor: { value: new THREE.Color(0xff9e5e) },
    uSkyHorizon: { value: new THREE.Color(0xff6a95) },
    uSkyZenith: { value: new THREE.Color(0x1f2d68) },
    uDeepColor: { value: new THREE.Color(0x06294a) },
    uShallowColor: { value: new THREE.Color(0x17d4c8) },
    uNeonGlow: { value: 0.45 },
    uBoatPos: { value: new THREE.Vector3(0, 0, 0) },
    uBoatVel: { value: new THREE.Vector2(0, 0) },
    uFogColor: { value: new THREE.Color(0xd97596) },
    uFogDensity: { value: 0.00058 },
  };

  const vertexShader = /* glsl */ `
    uniform float uTime;
    uniform sampler2D uBathymetry;
    uniform float uMapSpan;

    varying vec3 vWorldPos;
    varying vec3 vNormalW;
    varying float vGroundY;
    varying float vWaveCrest;

    float getDepthScale(float groundY) {
      float t = clamp((-groundY - 0.8) / 9.5, 0.0, 1.0);
      return 0.22 + 0.78 * (t * t * (3.0 - 2.0 * t));
    }

    void main() {
      vec3 worldBase = (modelMatrix * vec4(position, 1.0)).xyz;
      vec2 bathUV = worldBase.xz / uMapSpan + 0.5;
      float groundY = texture2D(uBathymetry, clamp(bathUV, 0.002, 0.998)).r;
      float ampScale = getDepthScale(groundY);

      vec4 waves[4];
      waves[0] = vec4(0.82, 0.57, 0.16, 46.0);
      waves[1] = vec4(0.36, -0.93, 0.13, 27.0);
      waves[2] = vec4(-0.91, 0.41, 0.10, 16.5);
      waves[3] = vec4(0.62, 0.78, 0.07, 9.2);
      float speeds[4];
      speeds[0] = 1.05;
      speeds[1] = 1.15;
      speeds[2] = 1.25;
      speeds[3] = 1.35;

      vec3 displaced = worldBase;
      float dYdX = 0.0;
      float dYdZ = 0.0;
      float crestAccum = 0.0;

      for (int i = 0; i < 4; i++) {
        vec2 d = waves[i].xy;
        float steep = waves[i].z * ampScale;
        float wl = waves[i].w;
        float k = 6.2831853 / wl;
        float c = sqrt(9.81 / k) * speeds[i];
        float a = steep / k;
        float phase = k * (dot(d, worldBase.xz) - c * uTime);

        float s = sin(phase);
        float co = cos(phase);

        // 水平微幅 Gerstner 位移讓浪尖更立體
        displaced.x += d.x * (a * 0.55) * co;
        displaced.z += d.y * (a * 0.55) * co;
        displaced.y += a * s;

        dYdX += d.x * k * a * co;
        dYdZ += d.y * k * a * co;
        crestAccum += s * steep;
      }

      vWorldPos = displaced;
      vNormalW = normalize(vec3(-dYdX, 1.0, -dYdZ));
      vGroundY = groundY;
      vWaveCrest = crestAccum;

      gl_Position = projectionMatrix * viewMatrix * vec4(displaced, 1.0);
    }
  `;

  const fragmentShader = /* glsl */ `
    uniform float uTime;
    uniform vec3 uSunDir;
    uniform vec3 uSunColor;
    uniform vec3 uSkyHorizon;
    uniform vec3 uSkyZenith;
    uniform vec3 uDeepColor;
    uniform vec3 uShallowColor;
    uniform float uNeonGlow;
    uniform vec3 uBoatPos;
    uniform vec2 uBoatVel;
    uniform vec3 uFogColor;
    uniform float uFogDensity;

    varying vec3 vWorldPos;
    varying vec3 vNormalW;
    varying float vGroundY;
    varying float vWaveCrest;

    // 細緻高頻水波紋法線擾動
    vec2 rippleGrad(vec2 p, float t) {
      float r1 = sin(p.x * 1.4 + p.y * 0.9 + t * 2.4);
      float r2 = cos(p.x * 2.7 - p.y * 2.1 - t * 3.1);
      float r3 = sin(p.x * 5.3 + p.y * 4.7 + t * 4.2);
      return vec2(r1 * 0.032 + r2 * 0.022 + r3 * 0.012, r2 * 0.028 - r1 * 0.024 + r3 * 0.014);
    }

    void main() {
      vec3 viewVec = cameraPosition - vWorldPos;
      float dist = length(viewVec);
      vec3 V = viewVec / max(dist, 0.001);

      // 距離淡出細微波紋避免遠處摩爾紋
      float detailFade = 1.0 - smoothstep(45.0, 420.0, dist);
      vec2 rip = rippleGrad(vWorldPos.xz, uTime) * (0.35 + 0.65 * detailFade);
      vec3 N = normalize(vNormalW + vec3(rip.x, 0.0, rip.y));

      // 水深顏色漸層：外海深藍 -> 翡翠綠松石淺灘
      float waterDepth = max(0.0, vWorldPos.y - vGroundY);
      float shallowFactor = 1.0 - smoothstep(0.4, 7.5, waterDepth);
      vec3 baseWater = mix(uDeepColor, uShallowColor, pow(shallowFactor, 1.25));

      // 浪峰透光感 (Subsurface scattering 模擬)
      float sss = pow(clamp(dot(V, -uSunDir) * 0.5 + 0.5, 0.0, 1.0), 3.0) * clamp(vWaveCrest * 2.4 + 0.15, 0.0, 1.0);
      baseWater += uShallowColor * sss * 0.28;

      // Fresnel 天空反射
      float NoV = clamp(dot(N, V), 0.0, 1.0);
      float fresnel = 0.03 + 0.97 * pow(1.0 - NoV, 4.6);

      vec3 R = reflect(-V, N);
      float skyT = clamp(R.y * 1.6 + 0.1, 0.0, 1.0);
      vec3 skyRefl = mix(uSkyHorizon, uSkyZenith, skyT);

      // 西側 Ocean Drive 霓虹天際線水面倒影染色 (Vice Pink / Cyan)
      float westNeonMask = smoothstep(-50.0, -420.0, vWorldPos.x) * uNeonGlow;
      float neonBands = 0.5 + 0.5 * sin(vWorldPos.z * 0.08 + N.x * 7.0);
      vec3 viceNeon = mix(vec3(1.0, 0.18, 0.58), vec3(0.12, 0.92, 1.0), neonBands);
      skyRefl += viceNeon * westNeonMask * 0.55;

      vec3 color = mix(baseWater, skyRefl, fresnel * 0.78);

      // 陽光 / 月光高光粼粼反射
      vec3 H = normalize(uSunDir + V);
      float specTight = pow(max(dot(N, H), 0.0), 260.0);
      float specWide = pow(max(dot(N, H), 0.0), 28.0);
      color += uSunColor * (specTight * 2.4 + specWide * 0.22);

      // 海岸線拍岸白浪花 (Shoreline Foam)
      float shoreZone = 1.0 - smoothstep(0.0, 1.55, waterDepth);
      float surfWave = 0.5 + 0.5 * sin(waterDepth * 7.5 - uTime * 3.4 + sin(vWorldPos.z * 0.15) * 1.5);
      float shoreFoam = shoreZone * smoothstep(0.32, 0.82, surfWave + shoreZone * 0.45);

      // 外海高浪白頭浪花
      float crestFoam = smoothstep(0.24, 0.42, vWaveCrest + rip.x * 1.4) * 0.55;

      // 船隻周圍即時 V 字船首破浪白沫
      vec2 toBoat = vWorldPos.xz - uBoatPos.xz;
      float boatSpeed = length(uBoatVel);
      float boatFoam = 0.0;
      if (boatSpeed > 1.5) {
        vec2 bDir = uBoatVel / boatSpeed;
        float along = dot(toBoat, -bDir); // 船後方為正
        float side = abs(dot(toBoat, vec2(-bDir.y, bDir.x)));
        if (along > -3.5 && along < 42.0) {
          float wakeHalfW = 1.4 + max(0.0, along) * 0.24;
          float edgeFoam = 1.0 - smoothstep(wakeHalfW * 0.55, wakeHalfW, side);
          float vArm = 1.0 - smoothstep(0.0, 1.6, abs(side - wakeHalfW * 0.78));
          float fadeBack = 1.0 - smoothstep(2.0, 42.0, along);
          float speedGain = clamp(boatSpeed / 22.0, 0.0, 1.0);
          float churn = 0.65 + 0.35 * sin(along * 1.9 - uTime * 12.0 + side * 2.3);
          boatFoam = clamp((edgeFoam * 0.45 + vArm * 0.75) * fadeBack * speedGain * churn, 0.0, 0.92);
        }
      }

      float totalFoam = clamp(shoreFoam + crestFoam + boatFoam, 0.0, 1.0);
      vec3 foamColor = mix(vec3(0.86, 0.95, 1.0), uSunColor * 0.35 + vec3(0.75), 0.35);
      color = mix(color, foamColor, totalFoam);

      // 遠景大氣霧效融合天際
      float fogFactor = 1.0 - exp(-pow(dist * uFogDensity, 1.65));
      color = mix(color, uFogColor, clamp(fogFactor, 0.0, 1.0));

      gl_FragColor = vec4(color, 1.0);
    }
  `;

  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader,
    fragmentShader,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  scene.add(mesh);

  return {
    mesh,
    uniforms,
    update(time, boatPos, boatVelXZ) {
      uniforms.uTime.value = time;
      uniforms.uBoatPos.value.copy(boatPos);
      uniforms.uBoatVel.value.set(boatVelXZ.x, boatVelXZ.z);
    },
    applyLightingPreset(preset) {
      uniforms.uSunDir.value.copy(preset.sunDir);
      uniforms.uSunColor.value.set(preset.sunColor);
      uniforms.uSkyHorizon.value.set(preset.skyHorizon);
      uniforms.uSkyZenith.value.set(preset.skyZenith);
      uniforms.uDeepColor.value.set(preset.deepWater);
      uniforms.uShallowColor.value.set(preset.shallowWater);
      uniforms.uNeonGlow.value = preset.neonGlow;
      uniforms.uFogColor.value.set(preset.fogColor);
      uniforms.uFogDensity.value = preset.fogDensity;
    },
  };
}
