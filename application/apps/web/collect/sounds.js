// Synthèse Web Audio des huit timbres de la maquette Collect.
export const PopSounds = (() => {
  const PRESETS = {
    ui_soft: {
      startFreq: 320,
      endFreq: 680,
      duration: 0.09,
      attack: 0.004,
      decay: 0.022,
      noise: 0.0,
      harmonic: 0.0,
      label: "Pop UI Doux",
    },
    bubble: {
      startFreq: 240,
      endFreq: 920,
      duration: 0.1,
      attack: 0.003,
      decay: 0.024,
      noise: 0.0,
      harmonic: 0.0,
      label: "Bulle d'Eau",
    },
    cork: {
      startFreq: 140,
      endFreq: 440,
      duration: 0.085,
      attack: 0.002,
      decay: 0.018,
      noise: 0.45,
      noiseFreq: 1600,
      harmonic: 0.0,
      label: "Bouchon",
    },
    droplet: {
      startFreq: 480,
      endFreq: 1350,
      duration: 0.115,
      attack: 0.003,
      decay: 0.028,
      noise: 0.0,
      harmonic: 0.0,
      label: "Goutte Liquide",
    },
    bloop: {
      startFreq: 180,
      endFreq: 520,
      duration: 0.135,
      attack: 0.006,
      decay: 0.036,
      noise: 0.0,
      harmonic: 0.15,
      label: "Bloop Rond",
    },
    bubble_wrap: {
      startFreq: 620,
      endFreq: 150,
      duration: 0.055,
      attack: 0.001,
      decay: 0.009,
      noise: 0.75,
      noiseFreq: 3500,
      harmonic: 0.0,
      label: "Papier Bulle",
    },
    suction: {
      startFreq: 160,
      endFreq: 760,
      duration: 0.095,
      attack: 0.004,
      decay: 0.022,
      noise: 0.25,
      noiseFreq: 2500,
      harmonic: 0.0,
      label: "Ventouse",
    },
    mouth_pop: {
      startFreq: 280,
      endFreq: 880,
      duration: 0.08,
      attack: 0.002,
      decay: 0.019,
      noise: 0.0,
      harmonic: 0.12,
      label: "Pop Bouche",
    },
  };

  let sharedCtx = null;

  function getAudioContext() {
    if (!sharedCtx || sharedCtx.state === "closed") {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      sharedCtx = new AudioCtx();
    }
    return sharedCtx;
  }

  function createNoiseBuffer(ctx, duration) {
    const length = Math.max(1, Math.floor(ctx.sampleRate * duration));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  const sounding = new Set();
  // All sounds share the same mute control, including a sweep still in flight.
  function output(ctx, volume, pan, until, endPan = pan) {
    const master = ctx.createGain();
    master.gain.setValueAtTime(volume, ctx.currentTime);
    let panner;
    if (ctx.destination.channelCount > 1 && typeof ctx.createStereoPanner === "function") {
      panner = ctx.createStereoPanner();
      const clamp = (x) => Math.max(-1, Math.min(1, x));
      panner.pan.setValueAtTime(clamp(pan), ctx.currentTime);
      if (pan !== endPan) panner.pan.linearRampToValueAtTime(clamp(endPan), until);
      master.connect(panner);
      panner.connect(ctx.destination);
    } else {
      master.connect(ctx.destination);
    }
    sounding.add(master);
    return {
      master,
      release() {
        sounding.delete(master);
        master.disconnect();
        panner?.disconnect();
      },
    };
  }
  const PopSounds = {
    label: (name) => PRESETS[name]?.label || PRESETS.bubble.label,
    prepare: getAudioContext,
    stop() {
      for (const node of sounding) {
        const ctx = node.context;
        if (ctx.state === "running") {
          const t = ctx.currentTime;
          node.gain.cancelScheduledValues(t);
          node.gain.setTargetAtTime(0, t, 0.003);
        } else node.disconnect();
      }
      sounding.clear();
    },
    presets: Object.keys(PRESETS),
    movement(samples, rate, volume, from, to) {
      const ctx = getAudioContext();
      if (ctx.state !== "running" || !samples.length || volume <= 0) return;
      const source = ctx.createBufferSource();
      source.buffer = ctx.createBuffer(1, samples.length, rate);
      source.buffer.copyToChannel(samples, 0);
      const bus = output(ctx, volume, from, ctx.currentTime + source.buffer.duration, to);
      source.connect(bus.master);
      source.onended = bus.release;
      source.start();
    },

    /**
     * Joue un son de pop.
     * @param {string} presetName - Nom du preset (ex: 'ui_soft', 'bubble', 'cork', 'droplet', 'bloop', 'bubble_wrap', 'suction', 'mouth_pop')
     * @param {object} [options] - Paramètres optionnels
     * @param {number} [options.pitchMultiplier=1] - Multiplicateur de hauteur (ex: 1.2 = plus aigu, 0.8 = plus grave)
     * @param {number} [options.durationMultiplier=1] - Multiplicateur de durée
     * @param {number} [options.volume=0.8] - Volume de 0 à 1
     * @param {number} [options.pan=0] - Balance stéréo, de -1 à gauche à +1 à droite
     * @param {number} [options.delay=0] - Délai avant lecture en secondes
     */
    play(presetName = "ui_soft", options = {}) {
      const p = PRESETS[presetName] || PRESETS.ui_soft;
      const ctx = getAudioContext();
      const now = ctx.currentTime + (options.delay || 0);

      const pitch = options.pitchMultiplier ?? 1;
      const durMult = options.durationMultiplier ?? 1;
      const volume = options.volume ?? 0.8;

      const dur = p.duration * durMult;
      const startF = Math.max(20, p.startFreq * pitch);
      const endF = Math.max(20, p.endFreq * pitch);

      const { master: masterGain, release } = output(ctx, volume, options.pan ?? 0, now);
      // Oscillateur principal (glissando exponentiel)
      const osc = ctx.createOscillator();
      const oscGain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(startF, now);
      osc.frequency.exponentialRampToValueAtTime(endF, now + dur);

      oscGain.gain.setValueAtTime(0.0001, now);
      oscGain.gain.linearRampToValueAtTime(1.0, now + p.attack);
      oscGain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

      osc.connect(oscGain);
      oscGain.connect(masterGain);
      osc.onended = release;
      osc.start(now);
      osc.stop(now + dur + 0.01);

      // Harmonique douce optionnelle (bloop, mouth_pop)
      if (p.harmonic > 0) {
        const hOsc = ctx.createOscillator();
        const hGain = ctx.createGain();
        hOsc.type = "sine";
        hOsc.frequency.setValueAtTime(startF * 2, now);
        hOsc.frequency.exponentialRampToValueAtTime(endF * 2, now + dur);

        hGain.gain.setValueAtTime(0.0001, now);
        hGain.gain.linearRampToValueAtTime(p.harmonic, now + p.attack);
        hGain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

        hOsc.connect(hGain);
        hGain.connect(masterGain);
        hOsc.start(now);
        hOsc.stop(now + dur + 0.01);
      }

      // Transitoire de bruit filtré optionnel (bouchon, papier bulle, ventouse)
      if (p.noise > 0) {
        const noiseSrc = ctx.createBufferSource();
        noiseSrc.buffer = createNoiseBuffer(ctx, Math.min(dur, 0.04));

        const filter = ctx.createBiquadFilter();
        filter.type = "bandpass";
        filter.frequency.setValueAtTime((p.noiseFreq || 2000) * pitch, now);
        filter.Q.setValueAtTime(1.8, now);

        const nGain = ctx.createGain();
        nGain.gain.setValueAtTime(p.noise, now);
        nGain.gain.exponentialRampToValueAtTime(0.0001, now + Math.min(dur * 0.5, 0.025));

        noiseSrc.connect(filter);
        filter.connect(nGain);
        nGain.connect(masterGain);
        noiseSrc.start(now);
      }
    },

    /**
     * Joue une cascade mélodique ascendante (idéal pour apparitions en série, scores, combos).
     */
    playCascade(presetName = "bubble", count = 5, options = {}) {
      const intervalSec = (options.intervalMs ?? 85) / 1000;
      const semitoneStep = options.semitoneStep ?? 2;
      const basePitch = options.pitchMultiplier ?? 1;

      for (let i = 0; i < count; i++) {
        const pitchMultiplier = basePitch * Math.pow(2, (i * semitoneStep) / 12);
        this.play(presetName, {
          ...options,
          pitchMultiplier,
          delay: i * intervalSec,
        });
      }
    },
  };
  return PopSounds;
})();
