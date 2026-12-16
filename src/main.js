import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

import { createOceanSystem } from './ocean.js';
import { createViceBayWorld } from './world.js';
import { createYachtController } from './yacht.js';
import { createGameplayManager } from './gameplay.js';
import { createHudController } from './hud.js';
import { createAudioSystem } from './audio.js';

// 1. 初始化 Three.js 場景、相機與 GTA 霓虹 Bloom 後處理管線
const containerEl = document.getElementById('canvas-container');
const scene = new THREE.Scene();

const camera = new THREE.PerspectiveCamera(
  62,
  window.innerWidth / window.innerHeight,
  0.5,
  3600
);

const renderer = new THREE.WebGLRenderer({
  antialias: true,
  powerPreference: 'high-performance',
});
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;
containerEl.appendChild(renderer.domElement);

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloomPass = new UnrealBloomPass(
  new THREE.Vector2(window.innerWidth, window.innerHeight),
  0.32, // 強度：讓霓虹大樓、摩天輪與水面日落波光呈現柔和光暈
  0.55,
  0.8
);
composer.addPass(bloomPass);
composer.addPass(new OutputPass());

// 2. 建立海灣世界、海洋 Shader、音效、HUD、遊艇與玩法管理器
const audio = createAudioSystem();
const hud = createHudController();
const world = createViceBayWorld(scene);
const ocean = createOceanSystem(scene);
ocean.applyLightingPreset(world.getPreset());

let gameplay = null;

const yacht = createYachtController(scene, {
  onSplashdown(intensity, jumpDist, airTime) {
    audio.playSplash(intensity);
    if (gameplay) {
      gameplay.registerStuntJump(jumpDist, airTime);
    }
  },
  onCollision(speed) {
    audio.playSplash(Math.min(1.3, speed / 12));
  },
});

gameplay = createGameplayManager(scene, {
  onCashChange(total, delta) {
    hud.updateCash(total, delta);
  },
  onBanner(title, detail) {
    hud.showBanner(title, detail);
  },
  onPickupSound() {
    audio.playPickup();
  },
  onImpactSound() {
    audio.playSplash(0.85);
  },
});

// 3. 攝影機系統 (支援 4 種視角 + 滑鼠自由環視 + 滾輪遠近)
const CAMERA_MODES = [
  { name: '追尾視角', dist: 19.5, height: 5.4, lookAhead: 7.5 },
  { name: '遠景全景', dist: 31.0, height: 9.2, lookAhead: 9.0 },
  { name: '駕駛艙視角', helm: true },
  { name: '電影特寫', cinematic: true },
];

let camModeIdx = 0;
let camYaw = yacht.state.yaw;
let orbitYawOffset = 0;
let orbitPitchOffset = 0.08;
let zoomScale = 1.0;
let isDragging = false;
let lastMouseX = 0;
let lastMouseY = 0;
let idleOrbitTimer = 99;

const camCurrentPos = new THREE.Vector3(-310, 7, -45);
const camCurrentLook = new THREE.Vector3(-295, 1.5, -55);

renderer.domElement.addEventListener('pointerdown', (e) => {
  isDragging = true;
  lastMouseX = e.clientX;
  lastMouseY = e.clientY;
});

window.addEventListener('pointermove', (e) => {
  if (!isDragging) return;
  const dx = e.clientX - lastMouseX;
  const dy = e.clientY - lastMouseY;
  lastMouseX = e.clientX;
  lastMouseY = e.clientY;
  orbitYawOffset -= dx * 0.0055;
  orbitPitchOffset = Math.max(-0.12, Math.min(0.65, orbitPitchOffset + dy * 0.004));
  idleOrbitTimer = 0;
});

window.addEventListener('pointerup', () => {
  isDragging = false;
});

window.addEventListener(
  'wheel',
  (e) => {
    zoomScale = Math.max(0.6, Math.min(1.65, zoomScale + e.deltaY * 0.0008));
  },
  { passive: true }
);

// 4. 鍵盤與按鈕控制綁定
const input = {
  forward: false,
  backward: false,
  left: false,
  right: false,
  boost: false,
  handbrake: false,
};

let gameStarted = false;

function startGame() {
  if (gameStarted) return;
  gameStarted = true;
  audio.init();
  document.getElementById('start-overlay').classList.add('hidden');
  hud.show();
  const st = audio.getCurrentStation();
  hud.showRadioToast(st.name, st.track);
}

document.getElementById('start-btn').addEventListener('click', startGame);

function selectVessel(idx) {
  const newSpec = yacht.setVessel(idx);
  hud.setVesselUI(newSpec, idx);
  hud.showBanner(newSpec.name, '船型已即時切換！感受不同的破浪加速與操控特性', 2.4);
}

function cycleTime() {
  const preset = world.cycleTimeOfDay();
  ocean.applyLightingPreset(preset);
  hud.els.timeBtn.textContent = preset.label;
  bloomPass.strength = preset.id === 'night' ? 0.48 : preset.id === 'sunset' ? 0.34 : 0.18;
}

hud.els.timeBtn.addEventListener('click', cycleTime);
hud.els.boatBtn.addEventListener('click', () => {
  selectVessel((yacht.getSpecIndex() + 1) % 3);
});
hud.els.boatSlots.forEach((btn) => {
  btn.addEventListener('click', () => {
    selectVessel(Number(btn.dataset.boat));
  });
});
document.getElementById('toggle-help-btn').addEventListener('click', () => {
  hud.toggleHelp();
});

window.addEventListener('keydown', (e) => {
  if (!gameStarted && (e.code === 'Enter' || e.code === 'Space')) {
    e.preventDefault();
    startGame();
    return;
  }

  switch (e.code) {
    case 'KeyW':
    case 'ArrowUp':
      input.forward = true;
      break;
    case 'KeyS':
    case 'ArrowDown':
      input.backward = true;
      break;
    case 'KeyA':
    case 'ArrowLeft':
      input.left = true;
      break;
    case 'KeyD':
    case 'ArrowRight':
      input.right = true;
      break;
    case 'ShiftLeft':
    case 'ShiftRight':
      input.boost = true;
      break;
    case 'Space':
      e.preventDefault();
      input.handbrake = true;
      break;
    case 'Digit1':
      selectVessel(0);
      break;
    case 'Digit2':
      selectVessel(1);
      break;
    case 'Digit3':
      selectVessel(2);
      break;
    case 'KeyC':
      camModeIdx = (camModeIdx + 1) % CAMERA_MODES.length;
      orbitYawOffset = 0;
      hud.els.camLabel.textContent = CAMERA_MODES[camModeIdx].name;
      break;
    case 'KeyL':
      yacht.toggleLights();
      break;
    case 'KeyH':
      audio.init();
      audio.playHorn(yacht.getSpecIndex() === 1);
      break;
    case 'KeyR': {
      audio.init();
      const st = audio.cycleRadio();
      hud.showRadioToast(st.name, st.track);
      break;
    }
    case 'KeyT':
      cycleTime();
      break;
    case 'KeyF':
      yacht.resetToMarina();
      hud.showBanner('⚓ 已返回遊艇碼頭航道', '船體耐久與渦輪能量已補滿', 2.2);
      break;
    case 'KeyX':
      gameplay.cancelRace();
      break;
    case 'Tab':
      e.preventDefault();
      hud.toggleHelp();
      break;
  }
});

window.addEventListener('keyup', (e) => {
  switch (e.code) {
    case 'KeyW':
    case 'ArrowUp':
      input.forward = false;
      break;
    case 'KeyS':
    case 'ArrowDown':
      input.backward = false;
      break;
    case 'KeyA':
    case 'ArrowLeft':
      input.left = false;
      break;
    case 'KeyD':
    case 'ArrowRight':
      input.right = false;
      break;
    case 'ShiftLeft':
    case 'ShiftRight':
      input.boost = false;
      break;
    case 'Space':
      input.handbrake = false;
      break;
  }
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  composer.setSize(window.innerWidth, window.innerHeight);
});

// 5. 更新動態攝影機位置與動態 FOV 速度感
function updateCamera(dt, time) {
  const mode = CAMERA_MODES[camModeIdx];
  const spec = yacht.getSpec();
  const p = yacht.state.pos;

  // 行駛中鬆開滑鼠 2.5 秒後柔和自動回正視角
  if (!isDragging) {
    idleOrbitTimer += dt;
    if (idleOrbitTimer > 2.4 && yacht.state.speedMS > 2.5) {
      orbitYawOffset *= Math.max(0, 1 - dt * 2.2);
    }
  }

  // 平滑追蹤船頭方向角
  let yawDiff = yacht.state.yaw - camYaw;
  while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
  while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
  camYaw += yawDiff * Math.min(1, dt * 5.2);

  const effectiveYaw = camYaw + orbitYawOffset;
  const fwdX = -Math.sin(effectiveYaw);
  const fwdZ = -Math.cos(effectiveYaw);

  if (mode.helm) {
    // 第一人稱甲板駕駛艙視角
    const helmY = spec.id === 'grotti62' ? spec.height * 1.52 : spec.height * 0.98;
    const helmZOffset = spec.id === 'grotti62' ? -0.4 : 0.6;
    const localEye = new THREE.Vector3(0, helmY, helmZOffset);
    localEye.applyEuler(yacht.container.rotation);
    camera.position.copy(p).add(localEye);

    const lookLocal = new THREE.Vector3(
      -Math.sin(orbitYawOffset) * 30,
      helmY - 0.6 - orbitPitchOffset * 14,
      -35
    );
    lookLocal.applyEuler(yacht.container.rotation);
    camera.lookAt(p.x + lookLocal.x, p.y + lookLocal.y, p.z + lookLocal.z);
    camera.fov += (68 - camera.fov) * Math.min(1, dt * 6);
    camera.updateProjectionMatrix();
    return effectiveYaw;
  }

  if (mode.cinematic) {
    // GTA 電影低角度船首破浪特寫視角
    const sideAngle = yacht.state.yaw + 0.68 + Math.sin(time * 0.35) * 0.22;
    const dist = (spec.length * 1.05 + 6) * zoomScale;
    const desiredPos = new THREE.Vector3(
      p.x - Math.sin(sideAngle) * dist,
      Math.max(1.8, p.y + 2.4),
      p.z - Math.cos(sideAngle) * dist
    );
    camCurrentPos.lerp(desiredPos, Math.min(1, dt * 5.5));
    camCurrentLook.lerp(new THREE.Vector3(p.x, p.y + 1.1, p.z), Math.min(1, dt * 8));
    camera.position.copy(camCurrentPos);
    camera.lookAt(camCurrentLook);
    camera.fov += (54 - camera.fov) * Math.min(1, dt * 6);
    camera.updateProjectionMatrix();
    return Math.atan2(-(p.x - camera.position.x), -(p.z - camera.position.z));
  }

  // GTA 經典動態追尾視角 (依船長與加速自動拉遠並擴展 FOV)
  const sizeScale = spec.length / 11.6;
  const speedPull = Math.min(5.5, yacht.state.speedMS * 0.14) + (yacht.state.isBoosting ? 2.6 : 0);
  const dist = (mode.dist * sizeScale + speedPull) * zoomScale;
  const height = (mode.height * Math.pow(sizeScale, 0.7) + orbitPitchOffset * 14) * zoomScale;

  const targetCamPos = new THREE.Vector3(
    p.x - fwdX * dist,
    Math.max(1.6, p.y + height),
    p.z - fwdZ * dist
  );

  const boatFwdX = -Math.sin(yacht.state.yaw);
  const boatFwdZ = -Math.cos(yacht.state.yaw);
  const targetLook = new THREE.Vector3(
    p.x + boatFwdX * mode.lookAhead,
    p.y + 1.35,
    p.z + boatFwdZ * mode.lookAhead
  );

  camCurrentPos.lerp(targetCamPos, Math.min(1, dt * 8.5));
  camCurrentLook.lerp(targetLook, Math.min(1, dt * 11.0));

  camera.position.copy(camCurrentPos);
  camera.lookAt(camCurrentLook);

  const targetFov =
    60 +
    Math.min(10, yacht.state.speedMS * 0.28) +
    (yacht.state.isBoosting ? 4.5 : 0) +
    (yacht.state.isAirborne ? 3.5 : 0);
  camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 6.0);
  camera.updateProjectionMatrix();

  return effectiveYaw;
}

// 6. 主遊戲迴圈
const clock = new THREE.Clock();
let elapsed = 0;

function animate() {
  requestAnimationFrame(animate);

  const rawDt = clock.getDelta();
  const dt = Math.min(0.05, rawDt);
  elapsed += dt;

  if (gameStarted) {
    yacht.update(dt, elapsed, input);
    gameplay.update(dt, elapsed, yacht);
    audio.update(yacht.state, yacht.getSpecIndex());
  } else {
    // 啟動畫面前：讓遊艇在碼頭海灣隨波浪自然搖曳並緩慢環繞展示天際線
    yacht.update(dt, elapsed, {
      forward: false,
      backward: false,
      left: false,
      right: false,
      boost: false,
      handbrake: false,
    });
    orbitYawOffset = Math.sin(elapsed * 0.22) * 0.85;
  }

  const activeCamYaw = updateCamera(dt, elapsed);
  ocean.update(elapsed, yacht.state.pos, yacht.state.vel);
  world.update(elapsed, dt, camera.position);

  if (gameStarted) {
    hud.update(dt, elapsed, yacht, gameplay, activeCamYaw);
  }

  composer.render();
}

//Expose debug state for automated verification if needed
window.__VICE_BAY__ = { yacht, gameplay, world, startGame, selectVessel, cycleTime };

animate();
