const SOUND_PREF_KEY = 'orbito_sound_enabled';
const MUSIC_PREF_KEY = 'orbito_music_enabled';

class SoundEngine {
  private ctx: AudioContext | null = null;
  private soundEnabled: boolean;
  private musicEnabled: boolean;
  private musicGain: GainNode | null = null;
  private musicOscillators: OscillatorNode[] = [];
  private lfoOsc: OscillatorNode | null = null;

  constructor() {
    this.soundEnabled = this.readPref(SOUND_PREF_KEY, true);
    this.musicEnabled = this.readPref(MUSIC_PREF_KEY, true);
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (!this.ctx) return;
        if (document.hidden) {
          if (this.ctx.state === 'running') {
            void this.ctx.suspend().catch(() => {});
          }
        } else if (this.musicEnabled && this.ctx.state === 'suspended') {
          void this.ctx.resume().catch(() => {});
        }
      });
    }
  }

  private readPref(key: string, fallback: boolean): boolean {
    try {
      const val = localStorage.getItem(key);
      if (val === null) return fallback;
      return val === 'true';
    } catch {
      return fallback;
    }
  }

  private writePref(key: string, value: boolean): void {
    try {
      localStorage.setItem(key, String(value));
    } catch {
      // Ignore storage errors
    }
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    if (this.musicEnabled && !this.musicGain) {
      this.startAmbientPad();
    }
    return this.ctx;
  }

  public unlock(): void {
    this.ensureContext();
  }

  public setAppActive(active: boolean): void {
    if (!this.ctx) return;
    if (!active) {
      if (this.ctx.state === 'running') {
        void this.ctx.suspend().catch(() => {});
      }
    } else if (this.musicEnabled && this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
  }

  public isSoundEnabled(): boolean {
    return this.soundEnabled;
  }

  public isMusicEnabled(): boolean {
    return this.musicEnabled;
  }

  public setSoundEnabled(enabled: boolean): void {
    this.soundEnabled = enabled;
    this.writePref(SOUND_PREF_KEY, enabled);
    if (enabled) this.playUiTap();
  }

  public setMusicEnabled(enabled: boolean): void {
    this.musicEnabled = enabled;
    this.writePref(MUSIC_PREF_KEY, enabled);
    if (enabled) {
      this.ensureContext();
      this.startAmbientPad();
    } else {
      this.stopAmbientPad();
    }
  }

  private musicChordTimer: number | null = null;
  private musicNoteTimer: number | null = null;
  private musicDelayNode: DelayNode | null = null;
  private musicDelayFeedback: GainNode | null = null;
  private musicFilter: BiquadFilterNode | null = null;
  private chordIndex = 0;

  private static readonly CALM_CHORDS: number[][] = [
    // Warm Fmaj9 -> Dm9 -> Bbmaj7 -> C6/9
    [174.61, 220.0, 261.63, 329.63],
    [146.83, 220.0, 261.63, 329.63],
    [116.54, 174.61, 220.0, 293.66],
    [130.81, 196.0, 220.0, 293.66],
  ];

  private static readonly CALM_MELODY_NOTES: number[] = [
    349.23, // F4
    392.0,  // G4
    440.0,  // A4
    523.25, // C5
    587.33, // D5
    659.25, // E5
    698.46, // F5
  ];

  private startAmbientPad(): void {
    if (!this.ctx || this.musicGain || !this.musicEnabled) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(420, now);
    filter.Q.setValueAtTime(0.4, now);

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.0001, now);
    masterGain.gain.linearRampToValueAtTime(0.024, now + 2.8);

    // Subtle warm echo for gentle felt-bell notes
    const delay = ctx.createDelay(1.0);
    delay.delayTime.setValueAtTime(0.46, now);
    const feedback = ctx.createGain();
    feedback.gain.setValueAtTime(0.24, now);
    const delayFilter = ctx.createBiquadFilter();
    delayFilter.type = 'lowpass';
    delayFilter.frequency.setValueAtTime(680, now);

    delay.connect(delayFilter);
    delayFilter.connect(feedback);
    feedback.connect(delay);
    delayFilter.connect(masterGain);

    filter.connect(masterGain);
    masterGain.connect(ctx.destination);

    // Four smooth sine voices that glide calmly between warm chords
    const initialChord = SoundEngine.CALM_CHORDS[0];
    const oscs: OscillatorNode[] = initialChord.map((f, idx) => {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, now);
      osc.detune.setValueAtTime((idx - 1.5) * 2.2, now);
      const voiceGain = ctx.createGain();
      voiceGain.gain.setValueAtTime(idx === 0 ? 0.34 : 0.22, now);
      osc.connect(voiceGain);
      voiceGain.connect(filter);
      osc.start(now);
      return osc;
    });

    // Very slow breathing filter sweep (once every ~16s)
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(0.06, now);
    lfoGain.gain.setValueAtTime(75, now);
    lfo.connect(lfoGain);
    lfoGain.connect(filter.frequency);
    lfo.start(now);

    this.musicGain = masterGain;
    this.musicOscillators = oscs;
    this.lfoOsc = lfo;
    this.musicDelayNode = delay;
    this.musicDelayFeedback = feedback;
    this.musicFilter = filter;
    this.chordIndex = 0;

    // Gentle chord progression every 8.5s with smooth 3.5s pitch glide
    this.musicChordTimer = window.setInterval(() => {
      if (!this.ctx || !this.musicEnabled || this.musicOscillators.length === 0) return;
      this.chordIndex = (this.chordIndex + 1) % SoundEngine.CALM_CHORDS.length;
      const chord = SoundEngine.CALM_CHORDS[this.chordIndex];
      const t = this.ctx.currentTime;
      this.musicOscillators.forEach((osc, idx) => {
        const targetFreq = chord[idx];
        if (!targetFreq) return;
        osc.frequency.cancelScheduledValues(t);
        osc.frequency.setValueAtTime(osc.frequency.value, t);
        osc.frequency.linearRampToValueAtTime(targetFreq, t + 3.6);
      });
    }, 8500);

    // Sparse, tranquil felt-bell notes
    const scheduleNextNote = (initialDelayMs: number) => {
      this.musicNoteTimer = window.setTimeout(() => {
        this.playCalmPluck();
        if (this.musicEnabled && this.musicGain) {
          scheduleNextNote(2800 + Math.random() * 2400);
        }
      }, initialDelayMs);
    };
    scheduleNextNote(1400);
  }

  private playCalmPluck(): void {
    if (!this.ctx || !this.musicGain || !this.musicEnabled || this.ctx.state !== 'running') {
      return;
    }
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const notes = SoundEngine.CALM_MELODY_NOTES;
    const freq = notes[Math.floor(Math.random() * notes.length)];

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);

    const toneFilter = ctx.createBiquadFilter();
    toneFilter.type = 'lowpass';
    toneFilter.frequency.setValueAtTime(760, now);

    const noteGain = ctx.createGain();
    noteGain.gain.setValueAtTime(0.0001, now);
    noteGain.gain.linearRampToValueAtTime(0.38, now + 0.09);
    noteGain.gain.exponentialRampToValueAtTime(0.0001, now + 3.8);

    osc.connect(toneFilter);
    toneFilter.connect(noteGain);

    if (typeof ctx.createStereoPanner === 'function') {
      const pan = ctx.createStereoPanner();
      pan.pan.setValueAtTime((Math.random() - 0.5) * 0.55, now);
      noteGain.connect(pan);
      pan.connect(this.musicGain);
      if (this.musicDelayNode) pan.connect(this.musicDelayNode);
    } else {
      noteGain.connect(this.musicGain);
      if (this.musicDelayNode) noteGain.connect(this.musicDelayNode);
    }

    osc.start(now);
    osc.stop(now + 4.0);
  }

  private stopAmbientPad(): void {
    if (this.musicChordTimer !== null) {
      window.clearInterval(this.musicChordTimer);
      this.musicChordTimer = null;
    }
    if (this.musicNoteTimer !== null) {
      window.clearTimeout(this.musicNoteTimer);
      this.musicNoteTimer = null;
    }
    if (!this.ctx || !this.musicGain) return;
    const now = this.ctx.currentTime;
    const g = this.musicGain;
    const oscs = this.musicOscillators;
    const lfo = this.lfoOsc;
    const delay = this.musicDelayNode;
    const feedback = this.musicDelayFeedback;
    const filter = this.musicFilter;
    this.musicGain = null;
    this.musicOscillators = [];
    this.lfoOsc = null;
    this.musicDelayNode = null;
    this.musicDelayFeedback = null;
    this.musicFilter = null;

    g.gain.cancelScheduledValues(now);
    g.gain.setValueAtTime(Math.max(g.gain.value, 0.0001), now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.5);
    window.setTimeout(() => {
      oscs.forEach((o) => {
        try {
          o.stop();
          o.disconnect();
        } catch {
          // ignore
        }
      });
      try {
        lfo?.stop();
        lfo?.disconnect();
        delay?.disconnect();
        feedback?.disconnect();
        filter?.disconnect();
        g.disconnect();
      } catch {
        // ignore
      }
    }, 560);
  }

  public playUiTap(): void {
    if (!this.soundEnabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(620, now);
    osc.frequency.exponentialRampToValueAtTime(360, now + 0.045);

    gain.gain.setValueAtTime(0.06, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.05);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.06);
  }

  public playPlace(): void {
    if (!this.soundEnabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // 1. Glass-on-plastic "tink" when marble lands in slot
    const tinkOsc = ctx.createOscillator();
    const tinkHarm = ctx.createOscillator();
    const tinkGain = ctx.createGain();
    tinkOsc.type = 'sine';
    tinkOsc.frequency.setValueAtTime(1680, now + 0.04);
    tinkOsc.frequency.exponentialRampToValueAtTime(980, now + 0.11);

    tinkHarm.type = 'triangle';
    tinkHarm.frequency.setValueAtTime(3120, now + 0.04);
    tinkHarm.frequency.exponentialRampToValueAtTime(1850, now + 0.085);

    tinkGain.gain.setValueAtTime(0.0001, now + 0.04);
    tinkGain.gain.linearRampToValueAtTime(0.14, now + 0.045);
    tinkGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);

    tinkOsc.connect(tinkGain);
    tinkHarm.connect(tinkGain);
    tinkGain.connect(ctx.destination);
    tinkOsc.start(now + 0.04);
    tinkHarm.start(now + 0.04);
    tinkOsc.stop(now + 0.15);
    tinkHarm.stop(now + 0.15);

    // 2. Subtle spring flap compress micro-click as weight depresses hinge flap
    const springOsc = ctx.createOscillator();
    const springGain = ctx.createGain();
    springOsc.type = 'triangle';
    springOsc.frequency.setValueAtTime(420, now + 0.08);
    springOsc.frequency.exponentialRampToValueAtTime(190, now + 0.14);
    springGain.gain.setValueAtTime(0.0001, now + 0.08);
    springGain.gain.linearRampToValueAtTime(0.065, now + 0.085);
    springGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.15);
    springOsc.connect(springGain);
    springGain.connect(ctx.destination);
    springOsc.start(now + 0.08);
    springOsc.stop(now + 0.16);
  }

  public playSlide(): void {
    if (!this.soundEnabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const bufferSize = Math.floor(ctx.sampleRate * 0.28);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * 0.45;
    }

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(600, now);
    filter.frequency.exponentialRampToValueAtTime(1150, now + 0.14);
    filter.frequency.exponentialRampToValueAtTime(480, now + 0.28);
    filter.Q.value = 3.2;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.11, now + 0.05);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    noise.start(now);
    noise.stop(now + 0.29);

    // Subtle soft pop of vacated slot hinge flap springing back up
    const popOsc = ctx.createOscillator();
    const popGain = ctx.createGain();
    popOsc.type = 'sine';
    popOsc.frequency.setValueAtTime(240, now + 0.05);
    popOsc.frequency.exponentialRampToValueAtTime(460, now + 0.11);
    popGain.gain.setValueAtTime(0.0001, now + 0.05);
    popGain.gain.linearRampToValueAtTime(0.035, now + 0.06);
    popGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);
    popOsc.connect(popGain);
    popGain.connect(ctx.destination);
    popOsc.start(now + 0.05);
    popOsc.stop(now + 0.13);
  }

  public playOrbit(): void {
    if (!this.soundEnabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Step 1 (0.0s - 0.1s): Dual mechanical linkage "clunk" + ratchet release "click"
    const clunkOsc = ctx.createOscillator();
    const clunkGain = ctx.createGain();
    clunkOsc.type = 'triangle';
    clunkOsc.frequency.setValueAtTime(210, now);
    clunkOsc.frequency.exponentialRampToValueAtTime(82, now + 0.065);
    clunkGain.gain.setValueAtTime(0.12, now);
    clunkGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.075);
    clunkOsc.connect(clunkGain);
    clunkGain.connect(ctx.destination);
    clunkOsc.start(now);
    clunkOsc.stop(now + 0.08);

    const clickOsc = ctx.createOscillator();
    const clickGain = ctx.createGain();
    clickOsc.type = 'square';
    clickOsc.frequency.setValueAtTime(760, now + 0.025);
    clickOsc.frequency.exponentialRampToValueAtTime(290, now + 0.07);
    clickGain.gain.setValueAtTime(0.06, now + 0.025);
    clickGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.075);
    clickOsc.connect(clickGain);
    clickGain.connect(ctx.destination);
    clickOsc.start(now + 0.025);
    clickOsc.stop(now + 0.08);

    // Step 2-3 (0.1s - 0.5s): Smooth bearing whoosh, pitch rises slightly mid-rotation
    const rotStart = now + 0.1;
    const rotDur = 0.4;
    const bufferSize = Math.floor(ctx.sampleRate * rotDur);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(280, rotStart);
    filter.frequency.exponentialRampToValueAtTime(780, rotStart + 0.2);
    filter.frequency.exponentialRampToValueAtTime(340, rotStart + rotDur);
    filter.Q.value = 2.6;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, rotStart);
    gain.gain.linearRampToValueAtTime(0.11, rotStart + 0.12);
    gain.gain.exponentialRampToValueAtTime(0.0001, rotStart + rotDur);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    noise.start(rotStart);
    noise.stop(rotStart + rotDur + 0.02);

    // Step 3 end (0.50s): Satisfying ratchet "clack" lock into new tooth
    const clackT = now + 0.5;
    const clackOsc = ctx.createOscillator();
    const clackGain = ctx.createGain();
    clackOsc.type = 'triangle';
    clackOsc.frequency.setValueAtTime(920, clackT);
    clackOsc.frequency.exponentialRampToValueAtTime(240, clackT + 0.045);
    clackGain.gain.setValueAtTime(0.11, clackT);
    clackGain.gain.exponentialRampToValueAtTime(0.0001, clackT + 0.055);
    clackOsc.connect(clackGain);
    clackGain.connect(ctx.destination);
    clackOsc.start(clackT);
    clackOsc.stop(clackT + 0.06);

    // Step 4 (0.52s - 0.60s): Very subtle soft "pop" as empty slot flaps spring back up
    const popT = now + 0.53;
    const popOsc = ctx.createOscillator();
    const popGain = ctx.createGain();
    popOsc.type = 'sine';
    popOsc.frequency.setValueAtTime(220, popT);
    popOsc.frequency.exponentialRampToValueAtTime(420, popT + 0.055);
    popGain.gain.setValueAtTime(0.0001, popT);
    popGain.gain.linearRampToValueAtTime(0.025, popT + 0.015);
    popGain.gain.exponentialRampToValueAtTime(0.0001, popT + 0.065);
    popOsc.connect(popGain);
    popGain.connect(ctx.destination);
    popOsc.start(popT);
    popOsc.stop(popT + 0.07);
  }

  public playWin(): void {
    if (!this.soundEnabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.51];
    notes.forEach((freq, idx) => {
      const t = now + idx * 0.085;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.11, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.65);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.7);
    });
  }
}

export const soundEngine = new SoundEngine();
