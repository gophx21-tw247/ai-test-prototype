import { getGroundHeight, getZoneName, STUNT_RAMPS } from './terrain.js';

/**
 * GTA 6 風格即時雷達小地圖與數位航海儀表 HUD 更新器
 */
export function createHudController() {
  const minimapCanvas = document.getElementById('minimap');
  const ctx = minimapCanvas.getContext('2d');

  const els = {
    hud: document.getElementById('hud'),
    speedKts: document.getElementById('speed-kts'),
    speedKmh: document.getElementById('speed-kmh'),
    rpmFill: document.getElementById('rpm-fill'),
    hullState: document.getElementById('hull-state'),
    lightChip: document.getElementById('light-chip'),
    hullBar: document.getElementById('hull-bar'),
    boostBar: document.getElementById('boost-bar'),
    locationLabel: document.getElementById('location-label'),
    radarNorth: document.getElementById('radar-north'),
    cashValue: document.getElementById('cash-value'),
    cashDelta: document.getElementById('cash-delta'),
    wantedRow: document.getElementById('wanted-row'),
    stars: Array.from(document.querySelectorAll('#wanted-row .star')),
    eventBanner: document.getElementById('event-banner'),
    eventTitle: document.getElementById('event-title'),
    eventDetail: document.getElementById('event-detail'),
    radioBanner: document.getElementById('radio-banner'),
    radioName: document.getElementById('radio-name'),
    radioTrack: document.getElementById('radio-track'),
    raceHud: document.getElementById('race-hud'),
    raceProgress: document.getElementById('race-progress'),
    raceTimer: document.getElementById('race-timer'),
    timeBtn: document.getElementById('time-btn'),
    boatBtn: document.getElementById('boat-btn'),
    boatSlots: Array.from(document.querySelectorAll('.boat-slot')),
    camLabel: document.getElementById('cam-label'),
    helpPanel: document.getElementById('help-panel'),
    boundaryWarning: document.getElementById('boundary-warning'),
  };

  // 預先烘焙 512x512 海灣雷達底圖 (深海、翡翠淺灘、金黃沙灘、島嶼綠地、碼頭棧橋)
  const mapTexSize = 512;
  const worldSpan = 1900; // [-950, +950]
  const offscreen = document.createElement('canvas');
  offscreen.width = mapTexSize;
  offscreen.height = mapTexSize;
  const octx = offscreen.getContext('2d');
  const imgData = octx.createImageData(mapTexSize, mapTexSize);

  for (let py = 0; py < mapTexSize; py++) {
    const wz = ((py + 0.5) / mapTexSize - 0.5) * worldSpan;
    for (let px = 0; px < mapTexSize; px++) {
      const wx = ((px + 0.5) / mapTexSize - 0.5) * worldSpan;
      const h = getGroundHeight(wx, wz);
      const idx = (py * mapTexSize + px) * 4;

      let r, g, b;
      if (h < -4.2) {
        // 深海雷達藍
        r = 12; g = 30; b = 52;
      } else if (h < 0.05) {
        // 綠松石淺灘礁盤
        const t = (h + 4.2) / 4.25;
        r = Math.round(14 + t * 20);
        g = Math.round(48 + t * 68);
        b = Math.round(74 + t * 58);
      } else if (h < 2.2) {
        // 海岸沙灘
        r = 216; g = 192; b = 138;
      } else if (h < 8.5) {
        // 熱帶島嶼綠地
        r = 56; g = 126; b = 86;
      } else {
        // 礁岩高地
        r = 112; g = 116; b = 122;
      }

      imgData.data[idx] = r;
      imgData.data[idx + 1] = g;
      imgData.data[idx + 2] = b;
      imgData.data[idx + 3] = 255;
    }
  }
  octx.putImageData(imgData, 0, 0);

  // 在雷達底圖畫上碼頭棧橋與摩天輪碼頭輪廓
  function worldToRadarPx(wx, wz) {
    return [
      (wx / worldSpan + 0.5) * mapTexSize,
      (wz / worldSpan + 0.5) * mapTexSize,
    ];
  }

  octx.fillStyle = '#cbd5e1';
  for (const pz of [-115, -57, 1]) {
    const [x0, y0] = worldToRadarPx(-412, pz - 3);
    octx.fillRect(x0, y0, 22, 3);
  }
  const [vpX, vpY] = worldToRadarPx(-435, 120);
  octx.fillRect(vpX, vpY, 28, 7);

  let bannerTimer = 0;
  let radioTimer = 0;
  let cashPopupTimer = 0;

  function showBanner(title, detail, duration = 3.6) {
    els.eventTitle.textContent = title;
    els.eventDetail.textContent = detail;
    els.eventBanner.classList.remove('hidden');
    bannerTimer = duration;
  }

  function showRadioToast(stationName, trackName) {
    els.radioName.textContent = stationName;
    els.radioTrack.textContent = trackName;
    els.radioBanner.classList.remove('hidden');
    radioTimer = 3.2;
  }

  function updateCash(totalCash, delta) {
    els.cashValue.textContent = totalCash.toLocaleString();
    if (delta) {
      const sign = delta > 0 ? '+' : '-';
      els.cashDelta.textContent = `${sign}$${Math.abs(delta).toLocaleString()}`;
      els.cashDelta.style.color = delta > 0 ? '#ffd363' : '#ff6b8b';
      els.cashDelta.classList.remove('hidden');
      cashPopupTimer = 2.4;
    }
  }

  function setVesselUI(spec, index) {
    els.boatBtn.textContent = spec.name;
    els.boatSlots.forEach((btn, idx) => {
      btn.classList.toggle('active', idx === index);
    });
  }

  function toggleHelp() {
    els.helpPanel.classList.toggle('hidden');
  }

  function formatRaceTime(sec) {
    const mins = Math.floor(sec / 60);
    const rem = (sec % 60).toFixed(1);
    return `${String(mins).padStart(2, '0')}:${rem.padStart(4, '0')}`;
  }

  function renderMinimap(yacht, gameplay, cameraYaw, time) {
    const w = minimapCanvas.width;
    const h = minimapCanvas.height;
    const cx = w * 0.5;
    const cy = h * 0.56;
    const pxPerMeter = 0.27; // 雷達視野約涵蓋前方 420m 海域

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#0c1e34';
    ctx.fillRect(0, 0, w, h);

    const px = yacht.state.pos.x;
    const pz = yacht.state.pos.z;

    // 雷達隨視角旋轉：玩家視角正前方朝向雷達上方 (-Y)
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(cameraYaw);

    // 繪製烘焙好的海灣地形底圖
    const mapDrawSize = worldSpan * pxPerMeter;
    const offsetX = -px * pxPerMeter - mapDrawSize * 0.5;
    const offsetY = -pz * pxPerMeter - mapDrawSize * 0.5;
    ctx.drawImage(offscreen, offsetX, offsetY, mapDrawSize, mapDrawSize);

    // 若正在進行計時賽，畫出前往下一檢查點的 GPS 導航虛線
    const activeCp = gameplay.raceCheckpoints[gameplay.state.raceActive ? gameplay.state.raceIndex : 0];
    if (gameplay.state.raceActive && activeCp) {
      ctx.save();
      ctx.strokeStyle = '#ffd166';
      ctx.lineWidth = 2.2;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo((activeCp.x - px) * pxPerMeter, (activeCp.z - pz) * pxPerMeter);
      ctx.stroke();
      ctx.restore();
    }

    // 特技跳台標記 (橘色箭頭方塊)
    for (let i = 0; i < STUNT_RAMPS.length; i++) {
      const r = STUNT_RAMPS[i];
      const rx = (r.x - px) * pxPerMeter;
      const rz = (r.z - pz) * pxPerMeter;
      ctx.save();
      ctx.translate(rx, rz);
      ctx.rotate(-r.yaw);
      ctx.fillStyle = '#ff9f1c';
      ctx.strokeStyle = '#09101d';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(0, -5);
      ctx.lineTo(4.2, 4);
      ctx.lineTo(-4.2, 4);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // 走私空投箱標記 (粉青色閃爍菱形)
    const pulse = 1 + Math.sin(time * 6) * 0.22;
    for (let i = 0; i < gameplay.crates.length; i++) {
      const c = gameplay.crates[i];
      if (!c.active) continue;
      const gx = (c.x - px) * pxPerMeter;
      const gz = (c.z - pz) * pxPerMeter;
      ctx.save();
      ctx.translate(gx, gz);
      ctx.rotate(Math.PI * 0.25);
      ctx.fillStyle = '#ff4da6';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1;
      const s = 4.2 * pulse;
      ctx.fillRect(-s * 0.5, -s * 0.5, s, s);
      ctx.strokeRect(-s * 0.5, -s * 0.5, s, s);
      ctx.restore();
    }

    // 計時賽起點 / 下一檢查點光環標記
    if (activeCp) {
      const gx = (activeCp.x - px) * pxPerMeter;
      const gz = (activeCp.z - pz) * pxPerMeter;
      ctx.beginPath();
      ctx.arc(gx, gz, 5.5, 0, Math.PI * 2);
      ctx.strokeStyle = gameplay.state.raceActive ? '#ffb84d' : '#36f5a3';
      ctx.lineWidth = 2.4;
      ctx.stroke();
    }

    // 民用 AI 船隻 (白色小圓點)
    ctx.fillStyle = 'rgba(240, 248, 255, 0.85)';
    for (let i = 0; i < gameplay.civilianBoats.length; i++) {
      const b = gameplay.civilianBoats[i];
      ctx.beginPath();
      ctx.arc((b.x - px) * pxPerMeter, (b.z - pz) * pxPerMeter, 2.3, 0, Math.PI * 2);
      ctx.fill();
    }

    // 海岸巡防隊快艇 (紅藍交替閃爍警戒圓點)
    const copRed = Math.sin(time * 15) > 0;
    for (let i = 0; i < gameplay.policeBoats.length; i++) {
      const pb = gameplay.policeBoats[i];
      if (!pb.active) continue;
      const bx = (pb.x - px) * pxPerMeter;
      const bz = (pb.z - pz) * pxPerMeter;
      ctx.beginPath();
      ctx.arc(bx, bz, 11, 0, Math.PI * 2);
      ctx.fillStyle = copRed ? 'rgba(255, 50, 80, 0.22)' : 'rgba(45, 160, 255, 0.22)';
      ctx.fill();

      ctx.beginPath();
      ctx.arc(bx, bz, 3.6, 0, Math.PI * 2);
      ctx.fillStyle = copRed ? '#ff3355' : '#2ea8ff';
      ctx.fill();
    }

    ctx.restore();

    // 視角扇形錐 (固定朝向雷達正上方)
    ctx.save();
    ctx.translate(cx, cy);
    const grad = ctx.createRadialGradient(0, 0, 2, 0, 0, 56);
    grad.addColorStop(0, 'rgba(255, 255, 255, 0.24)');
    grad.addColorStop(1, 'rgba(255, 255, 255, 0.0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, 56, -Math.PI * 0.72, -Math.PI * 0.28);
    ctx.closePath();
    ctx.fill();

    // 玩家船頭箭頭 (依船頭相對相機角度旋轉)
    ctx.rotate(cameraYaw - yacht.state.yaw);
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#09101e';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(0, -8.5);
    ctx.lineTo(5.8, 6.5);
    ctx.lineTo(0, 3.5);
    ctx.lineTo(-5.8, 6.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // 更新指北針角度提示
    els.radarNorth.style.transform = `rotate(${cameraYaw}rad)`;
  }

  function update(dt, time, yacht, gameplay, cameraYaw) {
    if (bannerTimer > 0) {
      bannerTimer -= dt;
      if (bannerTimer <= 0) els.eventBanner.classList.add('hidden');
    }
    if (radioTimer > 0) {
      radioTimer -= dt;
      if (radioTimer <= 0) els.radioBanner.classList.add('hidden');
    }
    if (cashPopupTimer > 0) {
      cashPopupTimer -= dt;
      if (cashPopupTimer <= 0) els.cashDelta.classList.add('hidden');
    }

    // 航速與轉速表
    els.speedKts.textContent = String(yacht.state.knots).padStart(2, '0');
    els.speedKmh.textContent = `${yacht.state.kmh} km/h`;
    els.rpmFill.style.width = `${Math.round(yacht.state.rpm * 100)}%`;

    els.hullState.textContent = yacht.state.modeLabel;
    els.hullState.classList.toggle('airborne', yacht.state.isAirborne);

    els.lightChip.textContent = yacht.state.lightsOn ? 'NEON ON' : 'NEON OFF';
    els.lightChip.classList.toggle('on', yacht.state.lightsOn);

    els.hullBar.style.width = `${Math.round(yacht.state.hullHealth * 100)}%`;
    els.boostBar.style.width = `${Math.round(yacht.state.boostEnergy * 100)}%`;

    els.locationLabel.textContent = getZoneName(yacht.state.pos.x, yacht.state.pos.z);
    els.boundaryWarning.classList.toggle('hidden', !yacht.state.onBoundary);

    // 通緝星數閃爍狀態
    const wl = gameplay.state.wantedLevel;
    els.stars.forEach((s, idx) => {
      s.classList.toggle('active', idx < wl);
    });
    if (wl > 0) {
      const flashRed = Math.sin(time * (gameplay.state.isEvading ? 7 : 12)) > 0;
      els.wantedRow.classList.toggle('flashing-red', flashRed && !gameplay.state.isEvading);
      els.wantedRow.classList.toggle('flashing-blue', !flashRed || gameplay.state.isEvading);
    } else {
      els.wantedRow.classList.remove('flashing-red', 'flashing-blue');
    }

    // 環島計時賽面板
    if (gameplay.state.raceActive) {
      els.raceHud.classList.remove('hidden');
      els.raceProgress.textContent = `${gameplay.state.raceIndex} / ${gameplay.raceCheckpoints.length - 1}`;
      els.raceTimer.textContent = formatRaceTime(gameplay.state.raceTime);
    } else {
      els.raceHud.classList.add('hidden');
    }

    renderMinimap(yacht, gameplay, cameraYaw, time);
  }

  return {
    els,
    show() {
      els.hud.classList.remove('hidden');
    },
    showBanner,
    showRadioToast,
    updateCash,
    setVesselUI,
    toggleHelp,
    update,
  };
}
