import { SoundCue } from './combat';
import {
  clampAudioFrequency,
  clampAudioVolume,
  clampStereoPan,
  computeSlowMoFilterTargets,
  createSoftLimiterCurve,
  DEFAULT_AUDIO_SAMPLE_RATE,
  sanitizeAudioDuration,
  sanitizeAudioGain,
} from './audioMath';

type AudioBusTarget = 'sfx' | 'bgm';

interface OutputRoutingOptions {
  pan?: number;
  wetAmount?: number;
  echoAmount?: number;
  bus?: AudioBusTarget;
}

interface PendingCueItem {
  cue: SoundCue;
  pan: number;
  atMs: number;
}

const BGM_STEP_SEC = 0.155;
const BGM_LOOKAHEAD_SEC = 0.095;
const BGM_POLL_MS = 20;
const SFX_LEAD_SEC = 0.002;
const BGM_LEAD_SEC = 0.008;
const MAX_ACTIVE_VOICES = 36;
const BGM_BUS_GAIN_SCALE = 1.45;
const SFX_BUS_GAIN_SCALE = 1.65;
const MASTER_MAKEUP_GAIN = 1.6;

/**
 * CinemaAudioEngine (keeps RetroAudioEngine export name for drop-in compatibility).
 * 100% procedural Web Audio stereo synthesis with interactive low-latency scheduling,
 * strong calibrated gain staging + makeup gain, 2x oversampled soft-clipping limiter,
 * dual BGM/SFX filter buses, zero-click voice envelopes, and lightweight damped hall reverb.
 */
export class RetroAudioEngine {
  private ctx: AudioContext | null = null;
  private muted = false;
  private bgmVolume = 0.82;
  private sfxVolume = 1.0;

  private bgmTimer: number | null = null;
  private bgmRequested = false;
  private bgmIntense = false;
  private bgmStep = 0;
  private nextBgmTime = 0;

  private slowMoFactor = 1;
  private isOrbitingCam = false;
  private destroyed = false;

  private masterGain: GainNode | null = null;
  private makeupGain: GainNode | null = null;
  private limiterNode: WaveShaperNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private bgmFilter: BiquadFilterNode | null = null;
  private bgmGain: GainNode | null = null;
  private sfxFilter: BiquadFilterNode | null = null;
  private sfxGain: GainNode | null = null;
  private reverbNode: ConvolverNode | null = null;
  private reverbGain: GainNode | null = null;

  private echoSendL: GainNode | null = null;
  private echoSendR: GainNode | null = null;
  private echoDelayL: DelayNode | null = null;
  private echoDelayR: DelayNode | null = null;
  private echoGain: GainNode | null = null;

  private noiseBuffer: AudioBuffer | null = null;
  private whiteNoiseBuffer: AudioBuffer | null = null;
  private gestureBound = false;
  private visibilityBound = false;
  private activeVoices = 0;
  private recentCueTimes = new Map<string, number>();

  private pendingUiClick: { confirm: boolean; atMs: number } | null = null;
  private pendingCues: PendingCueItem[] = [];

  private readonly handleGesture = (): void => {
    if (this.destroyed) return;
    this.unlock(true);
    if (this.ctx && this.ctx.state === 'running') {
      this.unbindGestureListeners();
    }
  };

  private readonly handleVisibilityChange = (): void => {
    if (this.destroyed || typeof document === 'undefined') return;
    if (!document.hidden && !this.muted && this.ctx && this.ctx.state === 'suspended') {
      this.ctx
        .resume()
        .then(() => {
          if (this.destroyed || !this.ctx) return;
          this.nextBgmTime = this.ctx.currentTime + 0.02;
          if (this.bgmRequested && !this.muted && this.bgmTimer === null) {
            this.startBgmLoop();
          }
        })
        .catch(() => {});
    }
  };

  public isMuted(): boolean {
    return this.muted;
  }

  public getBgmVolume(): number {
    return this.bgmVolume;
  }

  public getSfxVolume(): number {
    return this.sfxVolume;
  }

  public isBgmActive(): boolean {
    return !this.muted && this.bgmRequested && this.bgmTimer !== null;
  }

  public isBgmRequested(): boolean {
    return this.bgmRequested;
  }

  public setBgmVolume(volume: number): void {
    this.bgmVolume = clampAudioVolume(volume, this.bgmVolume);
    if (this.bgmGain && this.ctx && this.ctx.state !== 'closed') {
      try {
        this.bgmGain.gain.setTargetAtTime(
          this.bgmVolume * BGM_BUS_GAIN_SCALE,
          this.ctx.currentTime,
          0.025
        );
      } catch {
        // Ignore AudioParam errors during shutdown
      }
    }
  }

  public setSfxVolume(volume: number): void {
    this.sfxVolume = clampAudioVolume(volume, this.sfxVolume);
    if (this.sfxGain && this.ctx && this.ctx.state !== 'closed') {
      try {
        this.sfxGain.gain.setTargetAtTime(
          this.sfxVolume * SFX_BUS_GAIN_SCALE,
          this.ctx.currentTime,
          0.025
        );
      } catch {
        // Ignore AudioParam errors during shutdown
      }
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx && this.ctx.state !== 'closed') {
      try {
        this.masterGain.gain.setTargetAtTime(muted ? 0 : 1.0, this.ctx.currentTime, 0.02);
      } catch {
        // Ignore AudioParam state errors during shutdown
      }
    }
    if (muted) {
      this.pendingUiClick = null;
      this.pendingCues = [];
      // Pause scheduler while preserving bgmRequested so unmuting resumes BGM cleanly
      this.clearBgmTimer();
    } else if (this.bgmRequested && !this.destroyed) {
      this.unlock(false);
      this.startBgmLoop();
    }
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  /**
   * Switches battle score into high-adrenaline climax layering (low HP, Final Round, Super active).
   */
  public setBgmIntensity(intense: boolean): void {
    this.bgmIntense = intense;
  }

  /**
   * Sculpted dual-bus filtering during Bullet-Time slow-motion or Dynamic Orbit camera:
   * warms BGM cleanly without muffling/choking brief 70ms heavy hitstop impact SFX.
   */
  public setSlowMoFactor(scale: number, isOrbiting = false): void {
    const clamped = Math.max(0, Math.min(1.6, Number.isFinite(scale) ? scale : 1));
    if (Math.abs(clamped - this.slowMoFactor) < 0.02 && isOrbiting === this.isOrbitingCam) return;
    this.slowMoFactor = clamped;
    this.isOrbitingCam = isOrbiting;
    if (this.ctx && this.ctx.state !== 'closed') {
      const sr = this.ctx.sampleRate || DEFAULT_AUDIO_SAMPLE_RATE;
      const targets = computeSlowMoFilterTargets(clamped, isOrbiting, sr);
      const now = this.ctx.currentTime;
      try {
        if (this.bgmFilter) {
          this.bgmFilter.frequency.setTargetAtTime(targets.bgmCutoffHz, now, 0.04);
          this.bgmFilter.Q.setTargetAtTime(targets.bgmQ, now, 0.045);
        }
        if (this.sfxFilter) {
          this.sfxFilter.frequency.setTargetAtTime(targets.sfxCutoffHz, now, 0.03);
          this.sfxFilter.Q.setTargetAtTime(targets.sfxQ, now, 0.035);
        }
      } catch {
        // Ignore AudioParam transition errors
      }
    }
  }

  private bindGestureListeners(): void {
    if (typeof window === 'undefined' || this.gestureBound || this.destroyed) return;
    this.gestureBound = true;
    window.addEventListener('pointerdown', this.handleGesture, { passive: true });
    window.addEventListener('click', this.handleGesture, { passive: true });
    window.addEventListener('keydown', this.handleGesture, { passive: true });
    window.addEventListener('touchstart', this.handleGesture, { passive: true });
  }

  private unbindGestureListeners(): void {
    if (typeof window === 'undefined' || !this.gestureBound) return;
    this.gestureBound = false;
    window.removeEventListener('pointerdown', this.handleGesture);
    window.removeEventListener('click', this.handleGesture);
    window.removeEventListener('keydown', this.handleGesture);
    window.removeEventListener('touchstart', this.handleGesture);
  }

  private bindVisibilityListener(): void {
    if (typeof document === 'undefined' || this.visibilityBound || this.destroyed) return;
    this.visibilityBound = true;
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
  }

  private unbindVisibilityListener(): void {
    if (typeof document === 'undefined' || !this.visibilityBound) return;
    this.visibilityBound = false;
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
  }

  private flushPendingOnRunning(): void {
    if (this.destroyed || this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const nowMs = Date.now();
    if (this.pendingUiClick) {
      const clickReq = this.pendingUiClick;
      this.pendingUiClick = null;
      if (nowMs - clickReq.atMs < 650) {
        this.emitUiClick(clickReq.confirm);
      }
    }
    if (this.pendingCues.length > 0) {
      const queued = this.pendingCues;
      this.pendingCues = [];
      for (const item of queued) {
        if (nowMs - item.atMs < 280) {
          this.emitCue(item.cue, item.pan);
        }
      }
    }
  }

  public unlock(fromGesture = false): void {
    if (this.destroyed || typeof window === 'undefined') return;
    this.bindVisibilityListener();

    if (!this.ctx || this.ctx.state === 'closed') {
      const userActivation = (
        navigator as unknown as { userActivation?: { hasBeenActive: boolean } } | undefined
      )?.userActivation;
      if (!fromGesture && userActivation && !userActivation.hasBeenActive) {
        this.bindGestureListeners();
        return;
      }
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;

      try {
        try {
          this.ctx = new AudioCtx({ latencyHint: 'interactive' });
        } catch {
          this.ctx = new AudioCtx();
        }
        this.buildAudioBus();
      } catch {
        this.ctx = null;
        return;
      }
    }

    if (this.ctx && this.ctx.state === 'suspended') {
      this.bindGestureListeners();
      this.ctx
        .resume()
        .then(() => {
          if (this.destroyed || !this.ctx) return;
          if (this.ctx.state === 'running') {
            this.unbindGestureListeners();
            this.nextBgmTime = this.ctx.currentTime + 0.018;
            this.flushPendingOnRunning();
          }
          if (this.bgmRequested && !this.muted && this.bgmTimer === null) {
            this.startBgmLoop();
          }
        })
        .catch(() => {
          this.bindGestureListeners();
        });
    } else if (this.ctx && this.ctx.state === 'running') {
      this.unbindGestureListeners();
      this.flushPendingOnRunning();
    }
  }

  private buildAudioBus(): void {
    if (!this.ctx) return;

    try {
      const sr = this.ctx.sampleRate || DEFAULT_AUDIO_SAMPLE_RATE;

      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -16;
      this.compressor.knee.value = 12;
      this.compressor.ratio.value = 3.8;
      this.compressor.attack.value = 0.003;
      this.compressor.release.value = 0.14;

      this.bgmFilter = this.ctx.createBiquadFilter();
      this.bgmFilter.type = 'lowpass';
      this.bgmFilter.frequency.value = clampAudioFrequency(18500, sr);
      this.bgmFilter.Q.value = 0.8;

      this.bgmGain = this.ctx.createGain();
      this.bgmGain.gain.value = this.bgmVolume * BGM_BUS_GAIN_SCALE;

      this.sfxFilter = this.ctx.createBiquadFilter();
      this.sfxFilter.type = 'lowpass';
      this.sfxFilter.frequency.value = clampAudioFrequency(19800, sr);
      this.sfxFilter.Q.value = 0.75;

      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = this.sfxVolume * SFX_BUS_GAIN_SCALE;

      this.makeupGain = this.ctx.createGain();
      this.makeupGain.gain.value = MASTER_MAKEUP_GAIN;

      if (typeof this.ctx.createWaveShaper === 'function') {
        this.limiterNode = this.ctx.createWaveShaper();
        this.limiterNode.curve = createSoftLimiterCurve(1025);
        try {
          this.limiterNode.oversample = '2x';
        } catch {
          this.limiterNode.oversample = 'none';
        }
      }

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 1.0;

      // Fast, punchy 0.85s stereo hall impulse response (lightweight CPU, zero metallic hiss)
      const irLen = Math.max(128, Math.floor(sr * 0.85));
      const irBuf = this.ctx.createBuffer(2, irLen, sr);
      const earlyClusterSamples = Math.max(12, Math.floor(sr * 0.0025));
      const earlyL1 = Math.floor(sr * 0.015);
      const earlyL2 = Math.floor(sr * 0.028);
      const earlyR1 = Math.floor(sr * 0.02);
      const earlyR2 = Math.floor(sr * 0.035);

      for (let ch = 0; ch < 2; ch++) {
        const data = irBuf.getChannelData(ch);
        let lp = 0;
        for (let i = 0; i < irLen; i++) {
          const t = i / irLen;
          const env = Math.pow(1 - t, 2.8);
          const damp = 0.44 + 0.44 * t;
          const white = Math.random() * 2 - 1;
          lp = lp * damp + white * (1 - damp);
          const phaseMod = 0.72 + 0.28 * Math.sin(i * 0.0021 + ch * 1.7);
          data[i] = lp * env * phaseMod * 0.72;
        }
        const addSmoothCluster = (center: number, peak: number) => {
          for (let k = 0; k < earlyClusterSamples; k++) {
            const idx = center + k;
            if (idx < irLen) {
              const win = Math.sin((Math.PI * (k + 0.5)) / earlyClusterSamples);
              data[idx] +=
                (win * peak * (0.45 + 0.55 * (Math.random() * 0.4 + 0.6))) /
                (earlyClusterSamples * 0.28);
            }
          }
        };
        if (ch === 0) {
          addSmoothCluster(earlyL1, 0.22);
          addSmoothCluster(earlyL2, 0.14);
        } else {
          addSmoothCluster(earlyR1, 0.21);
          addSmoothCluster(earlyR2, 0.15);
        }
      }

      this.reverbNode = this.ctx.createConvolver();
      this.reverbNode.buffer = irBuf;

      this.reverbGain = this.ctx.createGain();
      this.reverbGain.gain.value = 0.22;

      this.bgmFilter.connect(this.bgmGain);
      this.bgmGain.connect(this.compressor);

      this.sfxFilter.connect(this.sfxGain);
      this.sfxGain.connect(this.compressor);

      this.compressor.connect(this.makeupGain);
      if (this.limiterNode) {
        this.makeupGain.connect(this.limiterNode);
        this.limiterNode.connect(this.masterGain);
      } else {
        this.makeupGain.connect(this.masterGain);
      }
      this.masterGain.connect(this.ctx.destination);

      this.reverbNode.connect(this.reverbGain);
      this.reverbGain.connect(this.sfxFilter);

      // True stereo ping-pong delay bus
      if (
        typeof this.ctx.createDelay === 'function' &&
        typeof this.ctx.createChannelMerger === 'function'
      ) {
        this.echoSendL = this.ctx.createGain();
        this.echoSendR = this.ctx.createGain();
        this.echoDelayL = this.ctx.createDelay(1.0);
        this.echoDelayR = this.ctx.createDelay(1.0);
        this.echoDelayL.delayTime.value = 0.15;
        this.echoDelayR.delayTime.value = 0.225;

        const echoFilterL = this.ctx.createBiquadFilter();
        echoFilterL.type = 'lowpass';
        echoFilterL.frequency.value = clampAudioFrequency(2400, sr);

        const echoFilterR = this.ctx.createBiquadFilter();
        echoFilterR.type = 'lowpass';
        echoFilterR.frequency.value = clampAudioFrequency(2150, sr);

        const echoFeedbackLR = this.ctx.createGain();
        echoFeedbackLR.gain.value = 0.22;
        const echoFeedbackRL = this.ctx.createGain();
        echoFeedbackRL.gain.value = 0.2;

        const merger = this.ctx.createChannelMerger(2);
        this.echoGain = this.ctx.createGain();
        this.echoGain.gain.value = 0.2;

        this.echoSendL.connect(this.echoDelayL);
        this.echoDelayL.connect(echoFilterL);
        echoFilterL.connect(merger, 0, 0);
        echoFilterL.connect(echoFeedbackLR);
        echoFeedbackLR.connect(this.echoDelayR);

        this.echoSendR.connect(this.echoDelayR);
        this.echoDelayR.connect(echoFilterR);
        echoFilterR.connect(merger, 0, 1);
        echoFilterR.connect(echoFeedbackRL);
        echoFeedbackRL.connect(this.echoDelayL);

        merger.connect(this.echoGain);
        this.echoGain.connect(this.sfxFilter);
      }

      // Generate strong, zero-click Pink & White noise buffers with fade-in/out edges
      const nLen = Math.max(128, Math.floor(sr * 1.4));
      const nBuf = this.ctx.createBuffer(1, nLen, sr);
      const nData = nBuf.getChannelData(0);
      const wBuf = this.ctx.createBuffer(1, nLen, sr);
      const wData = wBuf.getChannelData(0);
      let b0 = 0;
      let b1 = 0;
      let b2 = 0;
      const edgeFade = Math.min(64, Math.floor(nLen * 0.05));
      for (let i = 0; i < nLen; i++) {
        const edge =
          i < edgeFade ? i / edgeFade : i > nLen - edgeFade ? (nLen - i) / edgeFade : 1;
        const white = (Math.random() * 2 - 1) * edge;
        wData[i] = white;
        b0 = 0.99765 * b0 + white * 0.099046;
        b1 = 0.963 * b1 + white * 0.2965164;
        b2 = 0.57 * b2 + white * 1.0526913;
        nData[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + white * 0.1848) * 0.42));
      }
      this.noiseBuffer = nBuf;
      this.whiteNoiseBuffer = wBuf;
    } catch {
      // Defensive fallback if any optional Web Audio node fails on restricted hosts
    }
  }

  private registerVoiceLifecycle(
    primary: AudioScheduledSourceNode,
    cleanupNodes: AudioNode[]
  ): void {
    this.activeVoices += 1;
    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      this.activeVoices = Math.max(0, this.activeVoices - 1);
      for (const n of cleanupNodes) {
        try {
          if (typeof n.disconnect === 'function') n.disconnect();
        } catch {
          // Ignore disconnect error on already torn-down node
        }
      }
    };
    try {
      primary.onended = cleanup;
    } catch {
      this.activeVoices = Math.max(0, this.activeVoices - 1);
    }
  }

  private connectOutput(
    node: AudioNode,
    options: number | OutputRoutingOptions = 0.3,
    cleanupNodes?: AudioNode[]
  ): void {
    if (!this.compressor || !this.ctx || this.ctx.state === 'closed') return;

    const pan = typeof options === 'number' ? 0 : clampStereoPan(options.pan ?? 0);
    const wetAmount = typeof options === 'number' ? options : (options.wetAmount ?? 0.3);
    const echoAmount = typeof options === 'number' ? 0 : (options.echoAmount ?? 0);
    const bus: AudioBusTarget = typeof options === 'number' ? 'sfx' : (options.bus ?? 'sfx');

    const busTarget: AudioNode =
      bus === 'bgm'
        ? this.bgmFilter || this.compressor
        : this.sfxFilter || this.compressor;

    try {
      let sourceOut: AudioNode = node;
      if (Math.abs(pan) > 0.015 && typeof this.ctx.createStereoPanner === 'function') {
        const panner = this.ctx.createStereoPanner();
        panner.pan.setValueAtTime(pan, this.ctx.currentTime);
        node.connect(panner);
        cleanupNodes?.push(panner);
        sourceOut = panner;
      }

      sourceOut.connect(busTarget);

      if (this.reverbNode && wetAmount > 0.01) {
        const wet = this.ctx.createGain();
        const busScale =
          bus === 'bgm' ? this.bgmVolume * BGM_BUS_GAIN_SCALE : this.sfxVolume * SFX_BUS_GAIN_SCALE;
        wet.gain.value = sanitizeAudioGain(wetAmount * busScale * 0.72, 0.95);
        sourceOut.connect(wet);
        wet.connect(this.reverbNode);
        cleanupNodes?.push(wet);
      }

      if (this.echoSendL && this.echoSendR && echoAmount > 0.01) {
        const busScale =
          bus === 'bgm' ? this.bgmVolume * BGM_BUS_GAIN_SCALE : this.sfxVolume * SFX_BUS_GAIN_SCALE;
        const safeEcho = sanitizeAudioGain(echoAmount * busScale * 0.72, 0.85);
        const leftWeight = pan >= 0 ? safeEcho * (0.45 + 0.55 * (1 - pan)) : safeEcho * 0.85;
        const rightWeight = pan <= 0 ? safeEcho * (0.45 + 0.55 * (1 + pan)) : safeEcho * 0.85;

        const gL = this.ctx.createGain();
        gL.gain.value = leftWeight;
        sourceOut.connect(gL);
        gL.connect(this.echoSendL);
        cleanupNodes?.push(gL);

        const gR = this.ctx.createGain();
        gR.gain.value = rightWeight;
        sourceOut.connect(gR);
        gR.connect(this.echoSendR);
        cleanupNodes?.push(gR);
      }
    } catch {
      try {
        node.connect(busTarget);
      } catch {
        // Ignore teardown connection failure
      }
    }
  }

  private clearBgmTimer(): void {
    if (this.bgmTimer !== null && typeof window !== 'undefined') {
      window.clearInterval(this.bgmTimer);
      this.bgmTimer = null;
    }
  }

  private scheduleBgmStep(stepIndex: number, delaySec: number): void {
    // 32-step epic action-cinema score in D Minor (loud, punchy Taiko, brass, strings, ostinato)
    const chords = [
      { root: 73.42, tones: [146.83, 220.0, 261.63, 349.23] }, // Dm7
      { root: 58.27, tones: [116.54, 174.61, 220.0, 293.66] }, // Bbmaj7
      { root: 65.41, tones: [130.81, 196.0, 246.94, 329.63] }, // Cmaj7
      { root: 55.0, tones: [110.0, 164.81, 220.0, 277.18] }, // A7
    ];

    const brassLead = [
      587.33, 0, 523.25, 440.0,
      587.33, 0, 659.25, 698.46,
      523.25, 0, 440.0, 392.0,
      440.0, 493.88, 523.25, 554.37,
      587.33, 0, 698.46, 659.25,
      587.33, 0, 783.99, 698.46,
      659.25, 0, 587.33, 523.25,
      440.0, 523.25, 554.37, 659.25,
    ];

    const spiccatoCounter = [
      293.66, 440.0, 587.33, 440.0,
      233.08, 349.23, 466.16, 349.23,
      261.63, 392.0, 523.25, 392.0,
      220.0, 329.63, 440.0, 554.37,
    ];

    const step = stepIndex % 32;
    const chordIdx = Math.floor(step / 8) % chords.length;
    const chord = chords[chordIdx];
    const slowScale = this.slowMoFactor > 0.02 && this.slowMoFactor < 0.7 ? 0.62 : 1;
    const intense = this.bgmIntense;

    // 1. Wide stereo brass & string harmonic bed on chord changes
    if (step % 8 === 0) {
      chord.tones.forEach((f, idx) => {
        const pan = idx % 2 === 0 ? -0.46 : 0.46;
        this.playEnsembleVoice(f, 1.18, 0.045 * slowScale, 1650, pan, delaySec, 0.08, 'bgm');
      });
      this.playEnsembleVoice(chord.root, 1.1, 0.105, 380, 0, delaySec, 0, 'bgm');
    }

    // 2. Driving centered low-end synth/cello pulse
    if (step % 2 === 0 || (intense && step % 2 === 1)) {
      const pulseGain = step % 2 === 0 ? 0.068 : 0.042;
      this.playFilteredTone(
        chord.root * 2,
        'sawtooth',
        0.14,
        pulseGain * slowScale,
        chord.root * 1.98,
        intense ? 820 : 640,
        0.18,
        step % 2 === 0 ? 0 : (step % 4 === 1 ? -0.22 : 0.22),
        delaySec,
        0,
        'bgm'
      );
    }

    // 3. Cinema Taiko drums & stereo tom fills
    if (step === 0 || step === 6 || step === 10 || step === 16 || step === 22 || step === 26) {
      this.playDrumHit(86, 32, 0.26, 0.26, 0, delaySec, 'bgm');
    } else if (intense && (step === 14 || step === 30)) {
      this.playDrumHit(98, 36, 0.18, 0.19, -0.35, delaySec, 'bgm');
      this.playDrumHit(86, 34, 0.18, 0.19, 0.35, delaySec + 0.04, 'bgm');
    }

    if (step === 15 || step === 31) {
      this.playDrumHit(128, 48, 0.14, 0.15, step === 15 ? -0.4 : 0.4, delaySec, 'bgm');
    }

    // 4. Stereo Snare / Anvil & Alternating Hi-Hat Groove
    if (step === 4 || step === 12 || step === 20 || step === 28) {
      this.playNoiseBurst(0.16, 0.095 * slowScale, 1650, 900, 1.15, 0.38, 0, delaySec, 0.08, 'bgm');
      this.playDrumHit(145, 58, 0.12, 0.12, 0, delaySec, 'bgm');
    } else if (step % 2 === 1 || intense) {
      const hatPan = step % 2 === 1 ? -0.36 : 0.36;
      const hatGain = step % 2 === 1 ? 0.034 : 0.024;
      this.playNoiseBurst(0.045, hatGain * slowScale, 3600, 2600, 1.45, 0.1, hatPan, delaySec, 0, 'bgm');
    }

    // 5. Soaring Heroic Lead Brass/Strings + Intense Stereo Spiccato Ostinato
    const melody = brassLead[step];
    if (melody > 0 && slowScale > 0.7) {
      const leadPan = step % 4 === 0 ? -0.2 : 0.22;
      this.playEnsembleVoice(melody, 0.36, 0.058, 2500, leadPan, delaySec, 0.15, 'bgm');
    }

    if (intense && slowScale > 0.7) {
      const ostFreq = spiccatoCounter[step % spiccatoCounter.length];
      const ostPan = step % 2 === 0 ? -0.56 : 0.56;
      this.playFilteredTone(ostFreq, 'sawtooth', 0.1, 0.038, ostFreq * 0.995, 2200, 0.2, ostPan, delaySec, 0, 'bgm');
    }
  }

  private startBgmLoop(): void {
    if (this.destroyed || this.muted || this.bgmTimer !== null) return;
    if (typeof window === 'undefined') return;

    this.nextBgmTime = this.ctx && this.ctx.state === 'running' ? this.ctx.currentTime + 0.018 : 0;

    this.bgmTimer = window.setInterval(() => {
      if (this.destroyed || this.muted || !this.ctx || this.ctx.state !== 'running') return;

      const ctxNow = this.ctx.currentTime;
      if (this.nextBgmTime <= 0 || this.nextBgmTime < ctxNow - 0.16) {
        this.nextBgmTime = ctxNow + 0.014;
      }

      let stepsScheduled = 0;
      while (this.nextBgmTime < ctxNow + BGM_LOOKAHEAD_SEC && stepsScheduled < 4) {
        const delaySec = Math.max(BGM_LEAD_SEC, this.nextBgmTime - ctxNow);
        this.scheduleBgmStep(this.bgmStep, delaySec);
        this.bgmStep += 1;
        this.nextBgmTime += BGM_STEP_SEC;
        stepsScheduled += 1;
      }
    }, BGM_POLL_MS);
  }

  public startBgm(resetStep = false): void {
    if (this.destroyed) return;
    if (resetStep) {
      this.bgmStep = 0;
      this.nextBgmTime = 0;
    }
    this.bgmRequested = true;
    if (this.muted || this.bgmTimer !== null) return;
    if (typeof window === 'undefined') return;
    this.unlock(false);
    this.startBgmLoop();
  }

  public stopBgm(): void {
    this.bgmRequested = false;
    this.nextBgmTime = 0;
    this.clearBgmTimer();
  }

  public destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.stopBgm();
    this.unbindGestureListeners();
    this.unbindVisibilityListener();
    this.recentCueTimes.clear();
    this.pendingUiClick = null;
    this.pendingCues = [];

    if (this.ctx && this.ctx.state !== 'closed') {
      try {
        this.ctx.close().catch(() => {});
      } catch {
        // Ignore close error
      }
    }
    this.ctx = null;
    this.masterGain = null;
    this.makeupGain = null;
    this.limiterNode = null;
    this.compressor = null;
    this.bgmFilter = null;
    this.bgmGain = null;
    this.sfxFilter = null;
    this.sfxGain = null;
    this.reverbNode = null;
    this.reverbGain = null;
    this.echoSendL = null;
    this.echoSendR = null;
    this.echoDelayL = null;
    this.echoDelayR = null;
    this.echoGain = null;
    this.noiseBuffer = null;
    this.whiteNoiseBuffer = null;
  }

  private emitUiClick(confirm: boolean): void {
    if (!this.ctx || this.ctx.state !== 'running') return;
    if (confirm) {
      this.playFilteredTone(440, 'triangle', 0.14, 0.17, 440, 2500, 0.28, -0.18, 0, 0.08);
      this.playFilteredTone(659.25, 'sine', 0.18, 0.16, 659.25, 3200, 0.32, 0.18, 0.025, 0.1);
      this.playNoiseBurst(0.045, 0.08, 2200, 1200, 1.2, 0.16, 0);
    } else {
      this.playFilteredTone(320, 'sine', 0.06, 0.12, 240, 1800, 0.12, 0.1);
      this.playNoiseBurst(0.025, 0.065, 2600, 1800, 1.5, 0.08, -0.1);
    }
  }

  public playUiClick(confirm = false): void {
    if (this.destroyed || this.muted) return;
    this.pendingUiClick = { confirm, atMs: Date.now() };
    this.unlock(true);
    if (!this.ctx || this.ctx.state !== 'running') return;
    this.pendingUiClick = null;
    this.emitUiClick(confirm);
  }

  private shouldThrottleCue(cue: SoundCue, pan: number): boolean {
    if (!this.ctx) return false;
    const now = this.ctx.currentTime;
    const key = `${cue}:${Math.round(pan * 4)}`;
    const prev = this.recentCueTimes.get(key);
    if (prev !== undefined && now - prev < 0.022) {
      return true;
    }
    this.recentCueTimes.set(key, now);
    if (this.recentCueTimes.size > 48) {
      for (const [k, t] of this.recentCueTimes.entries()) {
        if (now - t > 0.5) this.recentCueTimes.delete(k);
      }
    }
    return false;
  }

  public playCue(cue: SoundCue, worldPan = 0): void {
    if (this.destroyed || this.muted) return;
    const pan = clampStereoPan(worldPan);
    if (!this.ctx || this.ctx.state !== 'running') {
      if (this.pendingCues.length < 3) {
        this.pendingCues.push({ cue, pan, atMs: Date.now() });
      }
      this.unlock(false);
      return;
    }
    this.emitCue(cue, pan);
  }

  private emitCue(cue: SoundCue, pan: number): void {
    if (this.destroyed || this.muted || !this.ctx || this.ctx.state !== 'running') return;
    if (this.shouldThrottleCue(cue, pan)) return;

    const isPriorityCue =
      cue === 'ko_call' ||
      cue === 'super_activate' ||
      cue === 'super_flash' ||
      cue === 'victory_call' ||
      cue === 'hit_heavy' ||
      cue === 'parry';
    if (!isPriorityCue && this.activeVoices >= MAX_ACTIVE_VOICES) return;

    const jitter = 0.94 + Math.random() * 0.12;
    const oppPan = clampStereoPan(-pan * 0.55);

    switch (cue) {
      case 'punch_swing':
        this.playWhiteNoiseSweep(0.11, 0.16, 680 * jitter, 3900 * jitter, 2.0, 0.2, pan);
        this.playFilteredTone(165 * jitter, 'sine', 0.08, 0.085, 76, 480, 0.1, pan);
        break;

      case 'kick_swing':
        this.playWhiteNoiseSweep(0.15, 0.19, 440 * jitter, 2950 * jitter, 1.8, 0.24, pan);
        this.playFilteredTone(140 * jitter, 'triangle', 0.11, 0.11, 58, 420, 0.14, pan);
        break;

      case 'heavy_swing':
        this.playWhiteNoiseSweep(0.2, 0.24, 390 * jitter, 5400 * jitter, 2.1, 0.28, pan, 0, 0.1);
        this.playFilteredTone(190 * jitter, 'sawtooth', 0.14, 0.12, 60, 760, 0.18, pan);
        this.playFilteredTone(285 * jitter, 'triangle', 0.11, 0.085, 110, 1250, 0.2, clampStereoPan(pan * 0.4));
        break;

      case 'hit_light':
        this.playSubBassDrop(155 * jitter, 46, 0.15, 0.34, pan * 0.35);
        this.playWhiteNoiseSweep(0.085, 0.25, 2500 * jitter, 600, 1.15, 0.24, pan);
        this.playNoiseBurst(0.055, 0.13, 1800, 750, 1.4, 0.16, oppPan);
        break;

      case 'hit_heavy':
        this.playSubBassDrop(160, 28, 0.36, 0.54, pan * 0.25);
        this.playWhiteNoiseSweep(0.18, 0.36, 3400 * jitter, 260, 0.9, 0.38, pan, 0, 0.16);
        this.playFilteredTone(225 * jitter, 'sawtooth', 0.13, 0.18, 50, 980, 0.28, pan, 0, 0.12);
        this.playNoiseBurst(0.15, 0.16, 1400, 320, 1.05, 0.32, oppPan, 0.015, 0.14);
        break;

      case 'block':
        this.playDrumHit(265 * jitter, 108, 0.09, 0.24, pan);
        this.playFilteredTone(780 * jitter, 'triangle', 0.11, 0.16, 420, 2000, 0.26, pan);
        this.playNoiseBurst(0.07, 0.17, 2600, 900, 1.6, 0.22, oppPan);
        break;

      case 'parry':
        this.playFilteredTone(1180 * jitter, 'triangle', 0.16, 0.22, 1760, 4800, 0.34, clampStereoPan(pan - 0.24), 0, 0.2);
        this.playFilteredTone(1960 * jitter, 'sine', 0.2, 0.18, 2640, 6200, 0.38, clampStereoPan(pan + 0.24), 0.01, 0.22);
        this.playNoiseBurst(0.06, 0.16, 3600, 1800, 1.8, 0.24, pan, 0, 0.14);
        break;

      case 'dash':
        this.playNoiseBurst(0.095, 0.15, 820 * jitter, 2300, 1.3, 0.15, pan);
        break;

      case 'throw_grab':
        this.playDrumHit(145 * jitter, 48, 0.14, 0.29, pan);
        this.playNoiseBurst(0.09, 0.16, 1200, 460, 1.25, 0.2, pan);
        break;

      case 'tantrum_cry':
        this.playFilteredTone(660 * jitter, 'sawtooth', 0.28, 0.17, 980, 2800, 0.34, clampStereoPan(pan - 0.18), 0, 0.12);
        this.playFilteredTone(520 * jitter, 'triangle', 0.34, 0.15, 410, 2200, 0.3, clampStereoPan(pan + 0.18), 0.02, 0.12);
        this.playNoiseBurst(0.24, 0.16, 1800, 650, 1.1, 0.26, pan);
        break;

      case 'jump':
        this.playNoiseBurst(0.12, 0.14, 480, 1480 * jitter, 1.5, 0.18, pan);
        this.playFilteredTone(145, 'sine', 0.11, 0.12, 275, 760, 0.15, pan);
        break;

      case 'land':
        this.playDrumHit(104 * jitter, 40, 0.11, 0.22, pan * 0.5);
        this.playNoiseBurst(0.07, 0.11, 420, 160, 1.0, 0.15, pan);
        break;

      case 'body_slam':
        this.playSubBassDrop(160, 28, 0.42, 0.52, pan * 0.2);
        this.playWhiteNoiseSweep(0.26, 0.32, 1020, 175, 0.9, 0.4, pan, 0, 0.16);
        this.playNoiseBurst(0.2, 0.17, 680, 180, 0.9, 0.32, oppPan, 0.02);
        break;

      case 'bullet_time':
        this.playSubBassDrop(155, 28, 0.7, 0.5, 0);
        this.playFilteredTone(320, 'sawtooth', 0.65, 0.14, 46, 860, 0.44, -0.35, 0, 0.16);
        this.playFilteredTone(325, 'sawtooth', 0.65, 0.14, 47, 860, 0.44, 0.35, 0, 0.16);
        this.playWhiteNoiseSweep(0.52, 0.24, 3400, 220, 1.3, 0.42, 0, 0, 0.18);
        break;

      case 'sp_sapu':
        this.playWhiteNoiseSweep(0.21, 0.22, 700, 3500, 1.7, 0.28, pan, 0, 0.12);
        this.playFilteredTone(265, 'triangle', 0.18, 0.15, 430, 1500, 0.24, pan);
        break;

      case 'sp_serbet':
        this.playWhiteNoiseSweep(0.08, 0.22, 650, 4800, 2.1, 0.3, clampStereoPan(pan - 0.18));
        this.playWhiteNoiseSweep(0.065, 0.3, 4800, 1200, 1.8, 0.36, clampStereoPan(pan + 0.2), 0.036, 0.16);
        this.playFilteredTone(980, 'sawtooth', 0.06, 0.14, 260, 3400, 0.26, pan, 0.036, 0.14);
        break;

      case 'sp_buku':
        this.playNoiseBurst(0.15, 0.18, 2600, 1100, 1.8, 0.26, pan, 0, 0.1);
        this.playDrumHit(175, 78, 0.14, 0.22, pan);
        break;

      case 'sp_kelereng':
        this.playFilteredTone(2150 * jitter, 'sine', 0.14, 0.18, 1680, 5200, 0.36, clampStereoPan(pan - 0.15), 0, 0.16);
        this.playFilteredTone(3420 * jitter, 'triangle', 0.09, 0.11, 2900, 6200, 0.34, clampStereoPan(pan + 0.18), 0.015, 0.18);
        this.playNoiseBurst(0.06, 0.11, 3800, 1800, 2.2, 0.2, pan);
        break;

      case 'sp_wheel_roll':
        this.playFilteredTone(98 * jitter, 'sawtooth', 0.24, 0.15, 215, 860, 0.22, pan, 0, 0.08);
        this.playWhiteNoiseSweep(0.22, 0.2, 360, 2200, 1.5, 0.28, pan);
        this.playWhiteNoiseSweep(0.16, 0.16, 2100, 680, 1.4, 0.22, clampStereoPan(pan * 0.5), 0.09);
        break;

      case 'sp_ballet_spin':
        this.playWhiteNoiseSweep(0.19, 0.19, 820, 4200, 1.85, 0.3, clampStereoPan(pan - 0.22), 0, 0.18);
        this.playWhiteNoiseSweep(0.17, 0.17, 3800, 950, 1.85, 0.28, clampStereoPan(pan + 0.24), 0.06, 0.16);
        this.playFilteredTone(880 * jitter, 'sine', 0.22, 0.13, 1320, 4600, 0.36, clampStereoPan(pan - 0.25), 0, 0.2);
        this.playFilteredTone(1320 * jitter, 'triangle', 0.2, 0.11, 1760, 5200, 0.36, clampStereoPan(pan + 0.25), 0.03, 0.2);
        break;

      case 'super_activate':
        this.playDrumHit(115, 26, 0.56, 0.44, 0);
        this.playEnsembleVoice(110, 0.62, 0.145, 2000, -0.45, 0, 0.18);
        this.playEnsembleVoice(164.81, 0.62, 0.13, 2300, 0.45, 0, 0.18);
        this.playEnsembleVoice(220, 0.62, 0.12, 2600, pan * 0.5, 0.02, 0.2);
        this.playNoiseBurst(0.46, 0.22, 360, 2800, 1.2, 0.4, pan, 0, 0.18);
        break;

      case 'super_flash':
        this.playSubBassDrop(165, 24, 0.52, 0.56, 0);
        this.playWhiteNoiseSweep(0.28, 0.36, 4600, 240, 0.9, 0.42, pan, 0, 0.2);
        this.playEnsembleVoice(146.83, 0.48, 0.125, 2400, -0.5, 0, 0.2);
        this.playEnsembleVoice(220.0, 0.48, 0.12, 2600, 0.5, 0, 0.2);
        this.playFilteredTone(1046.5, 'triangle', 0.24, 0.14, 523.25, 4800, 0.36, pan, 0, 0.2);
        break;

      case 'round_call':
        this.playDrumHit(98, 40, 0.4, 0.32, 0);
        this.playEnsembleVoice(146.83, 0.46, 0.12, 1750, -0.38, 0, 0.14);
        this.playEnsembleVoice(220.0, 0.46, 0.105, 1950, 0.38, 0, 0.14);
        break;

      case 'countdown_tick':
        this.playDrumHit(145, 60, 0.16, 0.26, 0);
        this.playFilteredTone(587.33, 'triangle', 0.18, 0.14, 587.33, 2800, 0.28, -0.2, 0, 0.12);
        this.playFilteredTone(880.0, 'sine', 0.13, 0.09, 880.0, 3200, 0.24, 0.2, 0, 0.12);
        break;

      case 'fight_call':
        this.playDrumHit(135, 36, 0.35, 0.38, 0);
        this.playEnsembleVoice(293.66, 0.42, 0.14, 2600, -0.4, 0, 0.16);
        this.playEnsembleVoice(440.0, 0.42, 0.12, 3000, 0.4, 0, 0.16);
        this.playNoiseBurst(0.36, 0.2, 3400, 1400, 0.9, 0.38, 0, 0, 0.16);
        break;

      case 'ko_call':
        this.playSubBassDrop(135, 22, 0.82, 0.54, 0);
        this.playEnsembleVoice(146.83, 0.76, 0.14, 1400, -0.46, 0, 0.18);
        this.playEnsembleVoice(155.56, 0.76, 0.11, 1300, 0.46, 0, 0.18);
        this.playNoiseBurst(0.64, 0.28, 1900, 260, 0.8, 0.48, 0, 0, 0.2);
        break;

      case 'victory_call':
        this.playDrumHit(98, 36, 0.34, 0.3, 0, 0);
        this.playEnsembleVoice(261.63, 0.36, 0.12, 2200, -0.4, 0, 0.16);
        this.playEnsembleVoice(329.63, 0.36, 0.105, 2400, 0.4, 0, 0.16);

        this.playEnsembleVoice(293.66, 0.36, 0.12, 2400, -0.35, 0.16, 0.18);
        this.playEnsembleVoice(392.0, 0.36, 0.11, 2600, 0.35, 0.16, 0.18);

        this.playDrumHit(115, 32, 0.52, 0.36, 0, 0.33);
        this.playEnsembleVoice(293.66, 0.92, 0.13, 2500, -0.5, 0.33, 0.2);
        this.playEnsembleVoice(440.0, 0.92, 0.125, 2800, 0, 0.33, 0.18);
        this.playEnsembleVoice(587.33, 0.92, 0.12, 3200, 0.5, 0.33, 0.22);
        break;
    }
  }

  private playDrumHit(
    startFreq: number,
    endFreq: number,
    duration: number,
    gainLevel: number,
    pan = 0,
    delaySec = 0,
    bus: AudioBusTarget = 'sfx'
  ): void {
    if (!this.ctx || this.ctx.state !== 'running') return;
    try {
      const sr = this.ctx.sampleRate || DEFAULT_AUDIO_SAMPLE_RATE;
      const lead = bus === 'bgm' ? BGM_LEAD_SEC : SFX_LEAD_SEC;
      const now = this.ctx.currentTime + Math.max(lead, delaySec);
      const dur = sanitizeAudioDuration(duration);
      const safeGain = sanitizeAudioGain(gainLevel);

      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(clampAudioFrequency(startFreq, sr, 24), now);
      osc.frequency.exponentialRampToValueAtTime(
        clampAudioFrequency(endFreq, sr, 20),
        now + Math.max(0.01, dur * 0.55)
      );

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(safeGain, now + Math.min(0.006, dur * 0.25));
      gain.gain.exponentialRampToValueAtTime(0.0008, now + dur);
      gain.gain.linearRampToValueAtTime(0, now + dur + 0.012);

      osc.connect(gain);
      const cleanupNodes: AudioNode[] = [osc, gain];
      this.connectOutput(gain, { pan, wetAmount: 0.24, bus }, cleanupNodes);
      this.registerVoiceLifecycle(osc, cleanupNodes);
      osc.start(now);
      osc.stop(now + dur + 0.02);
    } catch {
      // Ignore synthesis error on state transition
    }
  }

  private playEnsembleVoice(
    freq: number,
    duration: number,
    gainLevel: number,
    cutoffHz: number,
    pan = 0,
    delaySec = 0,
    echoAmount = 0.08,
    bus: AudioBusTarget = 'sfx'
  ): void {
    if (!this.ctx || this.ctx.state !== 'running') return;
    try {
      const sr = this.ctx.sampleRate || DEFAULT_AUDIO_SAMPLE_RATE;
      const lead = bus === 'bgm' ? BGM_LEAD_SEC : SFX_LEAD_SEC;
      const now = this.ctx.currentTime + Math.max(lead, delaySec);
      const dur = sanitizeAudioDuration(duration, 0.04);
      const safeGain = sanitizeAudioGain(gainLevel);

      const oscA = this.ctx.createOscillator();
      const oscB = this.ctx.createOscillator();
      oscA.type = 'sawtooth';
      oscB.type = 'sawtooth';
      oscA.frequency.setValueAtTime(clampAudioFrequency(freq * 0.9955, sr), now);
      oscB.frequency.setValueAtTime(clampAudioFrequency(freq * 1.0045, sr), now);

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      const peakCutoff = clampAudioFrequency(cutoffHz, sr, 180);
      filter.frequency.setValueAtTime(clampAudioFrequency(peakCutoff * 0.45, sr, 120), now);
      filter.frequency.linearRampToValueAtTime(peakCutoff, now + Math.min(0.12, dur * 0.3));
      filter.frequency.exponentialRampToValueAtTime(
        clampAudioFrequency(peakCutoff * 0.4, sr, 140),
        now + dur
      );

      const gain = this.ctx.createGain();
      const attack = Math.min(0.09, dur * 0.22);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(safeGain, now + attack);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + dur);
      gain.gain.linearRampToValueAtTime(0, now + dur + 0.014);

      oscA.connect(filter);
      oscB.connect(filter);
      filter.connect(gain);
      const cleanupNodes: AudioNode[] = [oscA, oscB, filter, gain];
      this.connectOutput(gain, { pan, wetAmount: 0.35, echoAmount, bus }, cleanupNodes);
      this.registerVoiceLifecycle(oscA, cleanupNodes);

      oscA.start(now);
      oscB.start(now);
      oscA.stop(now + dur + 0.02);
      oscB.stop(now + dur + 0.02);
    } catch {
      // Ignore synthesis error on state transition
    }
  }

  private playFilteredTone(
    startFreq: number,
    type: OscillatorType,
    duration: number,
    gainLevel: number,
    endFreq: number,
    filterHz: number,
    wetAmount = 0.25,
    pan = 0,
    delaySec = 0,
    echoAmount = 0,
    bus: AudioBusTarget = 'sfx'
  ): void {
    if (!this.ctx || this.ctx.state !== 'running') return;
    try {
      const sr = this.ctx.sampleRate || DEFAULT_AUDIO_SAMPLE_RATE;
      const lead = bus === 'bgm' ? BGM_LEAD_SEC : SFX_LEAD_SEC;
      const now = this.ctx.currentTime + Math.max(lead, delaySec);
      const dur = sanitizeAudioDuration(duration);
      const safeGain = sanitizeAudioGain(gainLevel);

      const osc = this.ctx.createOscillator();
      const filter = this.ctx.createBiquadFilter();
      const gain = this.ctx.createGain();

      osc.type = type;
      osc.frequency.setValueAtTime(clampAudioFrequency(startFreq, sr, 25), now);
      osc.frequency.exponentialRampToValueAtTime(clampAudioFrequency(endFreq, sr, 25), now + dur);

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(clampAudioFrequency(filterHz, sr, 60), now);

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(safeGain, now + Math.min(0.008, dur * 0.3));
      gain.gain.exponentialRampToValueAtTime(0.0008, now + dur);
      gain.gain.linearRampToValueAtTime(0, now + dur + 0.012);

      osc.connect(filter);
      filter.connect(gain);
      const cleanupNodes: AudioNode[] = [osc, filter, gain];
      this.connectOutput(gain, { pan, wetAmount, echoAmount, bus }, cleanupNodes);
      this.registerVoiceLifecycle(osc, cleanupNodes);
      osc.start(now);
      osc.stop(now + dur + 0.02);
    } catch {
      // Ignore synthesis error
    }
  }

  private playNoiseBurst(
    duration: number,
    gainLevel: number,
    startFilterHz: number,
    endFilterHz: number,
    q: number,
    wetAmount = 0.3,
    pan = 0,
    delaySec = 0,
    echoAmount = 0,
    bus: AudioBusTarget = 'sfx'
  ): void {
    if (!this.ctx || this.ctx.state !== 'running' || !this.noiseBuffer) return;
    try {
      const sr = this.ctx.sampleRate || DEFAULT_AUDIO_SAMPLE_RATE;
      const lead = bus === 'bgm' ? BGM_LEAD_SEC : SFX_LEAD_SEC;
      const now = this.ctx.currentTime + Math.max(lead, delaySec);
      const dur = sanitizeAudioDuration(duration);
      const safeGain = sanitizeAudioGain(gainLevel);

      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.Q.value = Math.max(0.4, Math.min(8, q));
      filter.frequency.setValueAtTime(clampAudioFrequency(startFilterHz, sr, 60), now);
      filter.frequency.exponentialRampToValueAtTime(clampAudioFrequency(endFilterHz, sr, 60), now + dur);

      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(safeGain, now + Math.min(0.012, dur * 0.25));
      gain.gain.exponentialRampToValueAtTime(0.0008, now + dur);
      gain.gain.linearRampToValueAtTime(0, now + dur + 0.012);

      src.connect(filter);
      filter.connect(gain);
      const cleanupNodes: AudioNode[] = [src, filter, gain];
      this.connectOutput(gain, { pan, wetAmount, echoAmount, bus }, cleanupNodes);
      this.registerVoiceLifecycle(src, cleanupNodes);
      src.start(now);
      src.stop(now + dur + 0.02);
    } catch {
      // Ignore synthesis error
    }
  }

  /**
   * Procedural 155Hz -> 24Hz thunderous sub-bass drop for dramatic heavy hits.
   */
  private playSubBassDrop(
    startFreq: number,
    endFreq: number,
    duration: number,
    gainLevel: number,
    pan = 0,
    delaySec = 0
  ): void {
    if (!this.ctx || this.ctx.state !== 'running') return;
    try {
      const sr = this.ctx.sampleRate || DEFAULT_AUDIO_SAMPLE_RATE;
      const now = this.ctx.currentTime + Math.max(SFX_LEAD_SEC, delaySec);
      const dur = sanitizeAudioDuration(duration, 0.04);
      const safeGain = sanitizeAudioGain(gainLevel);

      const subOsc = this.ctx.createOscillator();
      const punchOsc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();

      subOsc.type = 'sine';
      subOsc.frequency.setValueAtTime(clampAudioFrequency(startFreq, sr, 40), now);
      subOsc.frequency.exponentialRampToValueAtTime(clampAudioFrequency(endFreq, sr, 24), now + dur);

      punchOsc.type = 'triangle';
      punchOsc.frequency.setValueAtTime(clampAudioFrequency(startFreq * 1.4, sr, 60), now);
      punchOsc.frequency.exponentialRampToValueAtTime(
        clampAudioFrequency(endFreq, sr, 28),
        now + Math.max(0.02, Math.min(0.14, dur * 0.5))
      );

      const punchGain = this.ctx.createGain();
      punchGain.gain.setValueAtTime(0.45, now);
      punchGain.gain.exponentialRampToValueAtTime(0.001, now + Math.max(0.02, Math.min(0.15, dur)));

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(safeGain, now + 0.005);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + dur);
      gain.gain.linearRampToValueAtTime(0, now + dur + 0.014);

      subOsc.connect(gain);
      punchOsc.connect(punchGain);
      punchGain.connect(gain);
      const cleanupNodes: AudioNode[] = [subOsc, punchOsc, punchGain, gain];
      this.connectOutput(gain, { pan, wetAmount: 0.25, bus: 'sfx' }, cleanupNodes);
      this.registerVoiceLifecycle(subOsc, cleanupNodes);

      subOsc.start(now);
      punchOsc.start(now);
      subOsc.stop(now + dur + 0.02);
      punchOsc.stop(now + dur + 0.02);
    } catch {
      // Ignore synthesis error
    }
  }

  /**
   * Procedural filtered white-noise sweep for razor-sharp blade/ink wind slashes & hit bursts.
   */
  private playWhiteNoiseSweep(
    duration: number,
    gainLevel: number,
    startFilterHz: number,
    endFilterHz: number,
    q: number,
    wetAmount = 0.28,
    pan = 0,
    delaySec = 0,
    echoAmount = 0
  ): void {
    const buf = this.whiteNoiseBuffer || this.noiseBuffer;
    if (!this.ctx || this.ctx.state !== 'running' || !buf) return;
    try {
      const sr = this.ctx.sampleRate || DEFAULT_AUDIO_SAMPLE_RATE;
      const now = this.ctx.currentTime + Math.max(SFX_LEAD_SEC, delaySec);
      const dur = sanitizeAudioDuration(duration);
      const safeGain = sanitizeAudioGain(gainLevel);

      const src = this.ctx.createBufferSource();
      src.buffer = buf;

      const hp = this.ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.setValueAtTime(clampAudioFrequency(180, sr, 60), now);

      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = Math.max(0.4, Math.min(8, q));
      bp.frequency.setValueAtTime(clampAudioFrequency(startFilterHz, sr, 80), now);
      bp.frequency.exponentialRampToValueAtTime(clampAudioFrequency(endFilterHz, sr, 80), now + dur);

      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(safeGain, now + Math.min(0.01, dur * 0.25));
      gain.gain.exponentialRampToValueAtTime(0.0008, now + dur);
      gain.gain.linearRampToValueAtTime(0, now + dur + 0.012);

      src.connect(hp);
      hp.connect(bp);
      bp.connect(gain);
      const cleanupNodes: AudioNode[] = [src, hp, bp, gain];
      this.connectOutput(gain, { pan, wetAmount, echoAmount, bus: 'sfx' }, cleanupNodes);
      this.registerVoiceLifecycle(src, cleanupNodes);
      src.start(now);
      src.stop(now + dur + 0.02);
    } catch {
      // Ignore synthesis error
    }
  }
}
