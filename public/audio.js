// 修仙五域 · WebAudio 程序化音效与背景音乐（零外部音频文件，全部实时合成）
(function (global) {
  let ctx = null, master = null, enabled = true, bgmOn = true, bgmTimer = null, step = 0;
  const AC = global.AudioContext || global.webkitAudioContext;

  function ensure() {
    if (ctx) return ctx;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.55;
    master.connect(ctx.destination);
    return ctx;
  }
  function tone(o) {
    if (!enabled) return; const c = ensure(); if (!c) return;
    const t0 = c.currentTime + (o.delay || 0);
    const osc = c.createOscillator(), g = c.createGain();
    osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(o.f, t0);
    if (o.f2) osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.f2), t0 + o.dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(o.vol || 0.18, t0 + Math.min(0.02, o.dur * 0.25));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + o.dur);
    osc.connect(g).connect(master);
    osc.start(t0); osc.stop(t0 + o.dur + 0.03);
  }
  function noise(o) {
    if (!enabled) return; const c = ensure(); if (!c) return;
    const t0 = c.currentTime + (o.delay || 0);
    const len = Math.max(1, Math.floor(c.sampleRate * o.dur));
    const buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = c.createBufferSource(); src.buffer = buf;
    const f = c.createBiquadFilter(); f.type = o.type || 'lowpass';
    f.frequency.setValueAtTime(o.f || 900, t0);
    if (o.f2) f.frequency.exponentialRampToValueAtTime(o.f2, t0 + o.dur);
    const g = c.createGain();
    g.gain.setValueAtTime(o.vol || 0.2, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + o.dur);
    src.connect(f).connect(g).connect(master);
    src.start(t0); src.stop(t0 + o.dur + 0.03);
  }

  const SFX = {
    click() { tone({ f: 880, dur: 0.05, type: 'triangle', vol: 0.1 }); },
    hit() { tone({ f: 260, f2: 150, dur: 0.07, type: 'square', vol: 0.1 }); noise({ dur: 0.05, f: 2200, vol: 0.08 }); },
    crit() {
      tone({ f: 880, f2: 1320, dur: 0.1, type: 'square', vol: 0.12 });
      tone({ f: 1320, dur: 0.14, type: 'triangle', vol: 0.1, delay: 0.03 });
      noise({ dur: 0.08, f: 4000, vol: 0.1 });
    },
    skill() { tone({ f: 520, f2: 240, dur: 0.18, type: 'sawtooth', vol: 0.12 }); noise({ dur: 0.14, f: 1800, f2: 400, vol: 0.12 }); },
    ult() {
      tone({ f: 180, f2: 60, dur: 0.6, type: 'sawtooth', vol: 0.18 });
      noise({ dur: 0.7, f: 3000, f2: 200, vol: 0.22 });
      tone({ f: 660, f2: 1320, dur: 0.4, type: 'triangle', vol: 0.1, delay: 0.05 });
    },
    kill() { noise({ dur: 0.12, f: 900, f2: 200, vol: 0.16 }); tone({ f: 330, f2: 165, dur: 0.16, type: 'triangle', vol: 0.1 }); },
    loot() { [660, 880, 1100].forEach((f, i) => tone({ f, dur: 0.1, type: 'triangle', vol: 0.1, delay: i * 0.05 })); },
    rare() { [523, 659, 784, 1046].forEach((f, i) => tone({ f, dur: 0.16, type: 'triangle', vol: 0.12, delay: i * 0.06 })); },
    legend() {
      [523, 659, 784, 1046, 1318, 1568].forEach((f, i) => tone({ f, dur: 0.3, type: 'sine', vol: 0.14, delay: i * 0.08 }));
      noise({ dur: 0.6, f: 6000, vol: 0.06, delay: 0.1 });
    },
    levelup() { [523, 659, 784, 1046].forEach((f, i) => tone({ f, dur: 0.14, type: 'square', vol: 0.08, delay: i * 0.06 })); },
    trib() {
      noise({ dur: 1.1, f: 180, f2: 60, vol: 0.3, type: 'lowpass' });
      tone({ f: 55, f2: 40, dur: 1.0, type: 'sawtooth', vol: 0.18 });
      noise({ dur: 0.3, f: 5000, f2: 600, vol: 0.16, delay: 0.05 });
    },
    hurt() { tone({ f: 180, f2: 90, dur: 0.18, type: 'sawtooth', vol: 0.14 }); },
    announce() { tone({ f: 1046, dur: 0.5, type: 'sine', vol: 0.1 }); tone({ f: 1318, dur: 0.6, type: 'sine', vol: 0.08, delay: 0.12 }); },
  };

  const SCALE = [0, 2, 4, 7, 9, 12, 14, 16];
  function bgmTick() {
    if (!bgmOn || !enabled) return;
    const base = 196;
    const n = SCALE[(step * 3) % SCALE.length];
    const f = base * Math.pow(2, n / 12);
    tone({ f, dur: 0.9, type: 'sine', vol: 0.045 });
    if (step % 4 === 0) tone({ f: base / 2, dur: 1.6, type: 'triangle', vol: 0.05 });
    if (step % 8 === 0) tone({ f: f * 2, dur: 0.5, type: 'sine', vol: 0.025, delay: 0.25 });
    step++;
  }
  function startBgm() {
    if (bgmTimer) return;
    bgmTimer = setInterval(bgmTick, 430);
  }
  function stopBgm() { if (bgmTimer) { clearInterval(bgmTimer); bgmTimer = null; } }

  global.SFX = {
    play(name) { try { if (enabled && SFX[name]) SFX[name](); } catch { /* 忽略音频异常 */ } },
    unlock() { const c = ensure(); if (c && c.state === 'suspended') c.resume().catch(() => {}); startBgm(); },
    setEnabled(v) { enabled = !!v; if (!enabled) stopBgm(); else { ensure(); startBgm(); } return enabled; },
    isEnabled() { return enabled; },
    toggleBgm() { bgmOn = !bgmOn; if (bgmOn) startBgm(); return bgmOn; },
  };
})(window);
