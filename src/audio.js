/**
 * Web Audio API 船用雙 V8 引擎聲浪、破浪白噪音、汽笛與 Vice FM 合成器電台 (零外部音檔依賴)
 */

export const RADIO_STATIONS = [
  {
    name: 'VICE SUNSET 86.4 FM',
    track: 'Neon Palm Horizon (Synthwave)',
    bpm: 104,
    mode: 'synthwave',
  },
  {
    name: 'OCEAN DRIVE 104.9 FM',
    track: 'Emerald Sandbar Groove (Tropical)',
    bpm: 118,
    mode: 'tropical',
  },
  {
    name: 'RADIO OFF',
    track: '純享海洋浪湧與 V8 引擎聲浪',
    bpm: 0,
    mode: 'off',
  },
];

export function createAudioSystem() {
  let ctx = null;
  let masterGain = null;
  let osc1 = null;
  let osc2 = null;
  let engineFilter = null;
  let engineGain = null;

  let wakeGain = null;
  let wakeFilter = null;
  let noiseBuffer = null;

  let stationIdx = 0;
  let stepCounter = 0;
  let nextNoteTime = 0;
  let radioTimerId = null;

  function createNoiseBuffer(audioCtx) {
    const length = audioCtx.sampleRate * 2;
    const buffer = audioCtx.createBuffer(1, length, audioCtx.sampleRate);
    const data = buffer.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      // 柔和粉紅/棕噪音混合，模擬真實海浪與破水聲
      data[i] = (lastOut + 0.06 * white) / 1.06;
      lastOut = data[i];
      data[i] *= 2.4;
    }
    return buffer;
  }

  function init() {
    if (ctx) {
      if (ctx.state === 'suspended') ctx.resume();
      return;
    }

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    ctx = new AudioCtx();
    masterGain = ctx.createGain();
    masterGain.gain.value = 0.72;
    masterGain.connect(ctx.destination);

    noiseBuffer = createNoiseBuffer(ctx);

    // 1. 雙 V8 船用引擎低頻共鳴合成器
    osc1 = ctx.createOscillator();
    osc2 = ctx.createOscillator();
    osc1.type = 'sawtooth';
    osc2.type = 'triangle';
    osc1.frequency.value = 42;
    osc2.frequency.value = 63;

    engineFilter = ctx.createBiquadFilter();
    engineFilter.type = 'lowpass';
    engineFilter.frequency.value = 160;
    engineFilter.Q.value = 2.2;

    engineGain = ctx.createGain();
    engineGain.gain.value = 0.08;

    osc1.connect(engineFilter);
    osc2.connect(engineFilter);
    engineFilter.connect(engineGain);
    engineGain.connect(masterGain);

    osc1.start();
    osc2.start();

    // 2. 船底破浪水花聲 (Continuous Wake Wash)
    const wakeSource = ctx.createBufferSource();
    wakeSource.buffer = noiseBuffer;
    wakeSource.loop = true;

    wakeFilter = ctx.createBiquadFilter();
    wakeFilter.type = 'bandpass';
    wakeFilter.frequency.value = 520;
    wakeFilter.Q.value = 0.75;

    wakeGain = ctx.createGain();
    wakeGain.gain.value = 0.005;

    wakeSource.connect(wakeFilter);
    wakeFilter.connect(wakeGain);
    wakeGain.connect(masterGain);
    wakeSource.start();

    // 啟動 Vice FM 音序器
    nextNoteTime = ctx.currentTime + 0.08;
    radioTimerId = window.setInterval(scheduleRadioSteps, 75);
  }

  function playSynthNote(freq, startTime, duration, type, peakGain, cutoff = 1600) {
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const filt = ctx.createBiquadFilter();
    const g = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, startTime);

    filt.type = 'lowpass';
    filt.frequency.setValueAtTime(cutoff, startTime);
    filt.frequency.exponentialRampToValueAtTime(Math.max(160, cutoff * 0.35), startTime + duration);

    g.gain.setValueAtTime(0.0001, startTime);
    g.gain.linearRampToValueAtTime(peakGain, startTime + 0.018);
    g.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(filt);
    filt.connect(g);
    g.connect(masterGain);

    osc.start(startTime);
    osc.stop(startTime + duration + 0.02);
  }

  function scheduleRadioSteps() {
    if (!ctx || ctx.state !== 'running') return;
    const st = RADIO_STATIONS[stationIdx];
    if (st.mode === 'off') {
      nextNoteTime = ctx.currentTime + 0.1;
      return;
    }

    const sixteenth = 60 / st.bpm / 4;
    while (nextNoteTime < ctx.currentTime + 0.2) {
      const step = stepCounter % 32;

      if (st.mode === 'synthwave') {
        // Am7 -> Fmaj7 -> Cmaj7 -> G6 經典邁阿密日落和弦進行
        const bar = Math.floor(step / 8);
        const bassRoots = [55.0, 43.65, 65.41, 49.0]; // A1, F1, C2, G1
        const arpChords = [
          [220.0, 261.63, 329.63, 392.0],
          [174.61, 220.0, 261.63, 329.63],
          [261.63, 329.63, 392.0, 493.88],
          [196.0, 246.94, 293.66, 329.63],
        ];

        // 八分音符滾動合成器貝斯
        if (step % 2 === 0) {
          const octaveJump = step % 4 === 2 ? 2 : 1;
          playSynthNote(
            bassRoots[bar] * octaveJump,
            nextNoteTime,
            sixteenth * 1.8,
            'sawtooth',
            0.052,
            680
          );
        }

        // 夢幻琶音
        const chord = arpChords[bar];
        const note = chord[step % 4];
        playSynthNote(note * 2, nextNoteTime, sixteenth * 2.2, 'triangle', 0.028, 1950);
      } else if (st.mode === 'tropical') {
        // 熱帶海岸木琴 Pluck 律動 (Fm9 -> DbMaj7 -> AbMaj7 -> Eb)
        const bar = Math.floor(step / 8);
        const bassRoots = [43.65, 69.3, 51.91, 77.78];
        const pluckNotes = [
          [349.23, 415.3, 523.25, 622.25],
          [277.18, 349.23, 415.3, 523.25],
          [415.3, 523.25, 622.25, 783.99],
          [311.13, 392.0, 466.16, 622.25],
        ];

        if (step % 4 === 0 || step % 8 === 6) {
          playSynthNote(bassRoots[bar], nextNoteTime, sixteenth * 2.4, 'sine', 0.075, 420);
        }
        // 切分音 Tropical Pluck
        if (step % 8 === 0 || step % 8 === 3 || step % 8 === 6) {
          const chord = pluckNotes[bar];
          const pick = chord[(step + bar) % chord.length];
          playSynthNote(pick, nextNoteTime, sixteenth * 2.1, 'sine', 0.036, 2400);
          playSynthNote(pick * 1.5, nextNoteTime, sixteenth * 1.1, 'triangle', 0.015, 2200);
        }
      }

      nextNoteTime += sixteenth;
      stepCounter++;
    }
  }

  function update(yachtState, vesselIndex) {
    if (!ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;

    // 船型基礎音高差異：豪華大遊艇更渾厚低沉，競速賽艇更高亢侵略
    const pitchBase = vesselIndex === 1 ? 33 : vesselIndex === 2 ? 49 : 41;
    const rpm = yachtState.rpm;

    const f1 = pitchBase + rpm * 92 + (yachtState.isAirborne ? 24 : 0);
    const f2 = f1 * 1.495; // 五度共鳴模擬多缸 V8 排氣脈衝
    osc1.frequency.setTargetAtTime(f1, now, 0.05);
    osc2.frequency.setTargetAtTime(f2, now, 0.05);

    const cutoff = 135 + rpm * 520 + (yachtState.isBoosting ? 240 : 0);
    engineFilter.frequency.setTargetAtTime(cutoff, now, 0.06);
    engineGain.gain.setTargetAtTime(0.055 + rpm * 0.075, now, 0.06);

    // 水花環境聲：滯空時瞬間安靜，落水滑行時隨船速增強
    const speedFactor = yachtState.isAirborne
      ? 0.002
      : Math.min(1, yachtState.speedMS / 26);
    wakeGain.gain.setTargetAtTime(0.006 + speedFactor * 0.11, now, 0.08);
    wakeFilter.frequency.setTargetAtTime(380 + speedFactor * 950, now, 0.08);
  }

  function playSplash(intensity = 1.0) {
    if (!ctx || !noiseBuffer) return;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;

    const filt = ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.setValueAtTime(950 * Math.min(1.5, intensity), now);
    filt.frequency.exponentialRampToValueAtTime(160, now + 0.48);

    const g = ctx.createGain();
    g.gain.setValueAtTime(Math.min(0.28, 0.14 * intensity), now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.5);

    src.connect(filt);
    filt.connect(g);
    g.connect(masterGain);
    src.start(now);
    src.stop(now + 0.52);
  }

  function playHorn(isSuperyacht = false) {
    if (!ctx) return;
    const now = ctx.currentTime;
    const freqs = isSuperyacht ? [130.81, 164.81] : [311.13, 392.0];
    freqs.forEach((f) => {
      playSynthNote(f, now, 0.58, 'sawtooth', 0.095, isSuperyacht ? 650 : 1350);
    });
  }

  function playPickup() {
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, idx) => {
      playSynthNote(n, now + idx * 0.065, 0.24, 'triangle', 0.075, 2800);
    });
  }

  function cycleRadio() {
    stationIdx = (stationIdx + 1) % RADIO_STATIONS.length;
    return RADIO_STATIONS[stationIdx];
  }

  function getCurrentStation() {
    return RADIO_STATIONS[stationIdx];
  }

  return {
    init,
    update,
    playSplash,
    playHorn,
    playPickup,
    cycleRadio,
    getCurrentStation,
  };
}
