import type { SoundCue } from './combat';
import type { MatchState } from './types';

export const DEFAULT_AUDIO_SAMPLE_RATE = 48000;
export const MAX_STEREO_PAN = 0.84;

export function clampAudioVolume(volume: number, fallback = 0.85): number {
  if (!Number.isFinite(volume)) return fallback;
  return Math.max(0, Math.min(1, volume));
}

/**
 * Clamps a target frequency against [20Hz, min(20kHz, sampleRate * 0.45)]
 * so Web Audio filters & exponential ramps never throw RangeError on 16kHz–48kHz hardware.
 */
export function clampAudioFrequency(
  hz: number,
  sampleRate = DEFAULT_AUDIO_SAMPLE_RATE,
  minHz = 20
): number {
  const safeSampleRate =
    Number.isFinite(sampleRate) && sampleRate >= 8000 ? sampleRate : DEFAULT_AUDIO_SAMPLE_RATE;
  const nyquistSafeMax = Math.min(20000, safeSampleRate * 0.45);
  const safeMin = Math.max(10, Math.min(minHz, nyquistSafeMax));
  if (!Number.isFinite(hz)) return safeMin;
  return Math.max(safeMin, Math.min(nyquistSafeMax, hz));
}

export function sanitizeAudioGain(gain: number, maxGain = 1.2): number {
  if (!Number.isFinite(gain)) return 0.001;
  return Math.max(0.0005, Math.min(maxGain, gain));
}

export function sanitizeAudioDuration(
  duration: number,
  minDuration = 0.015,
  maxDuration = 8
): number {
  if (!Number.isFinite(duration)) return minDuration;
  return Math.max(minDuration, Math.min(maxDuration, duration));
}

export function clampStereoPan(pan: number): number {
  if (!Number.isFinite(pan)) return 0;
  return Math.max(-MAX_STEREO_PAN, Math.min(MAX_STEREO_PAN, pan));
}

/**
 * Transparent below 0.76 linear amplitude; gently saturates peaks toward +/-0.97
 * so boosted SFX/BGM sound loud and punchy without digital clipping or crackling.
 */
export function createSoftLimiterCurve(samples = 1025): Float32Array<ArrayBuffer> {
  const count = Math.max(33, samples % 2 === 1 ? samples : samples + 1);
  const curve = new Float32Array(new ArrayBuffer(count * 4));
  const knee = 0.76;
  const headroom = 1 - knee;
  for (let i = 0; i < count; i++) {
    const x = (i * 2) / (count - 1) - 1;
    const ax = Math.abs(x);
    if (ax <= knee) {
      curve[i] = x;
    } else {
      const over = (ax - knee) / headroom;
      const shaped = knee + headroom * 0.88 * Math.tanh(over);
      curve[i] = x < 0 ? -shaped : shaped;
    }
  }
  return curve;
}

export interface SlowMoFilterTargets {
  bgmCutoffHz: number;
  bgmQ: number;
  sfxCutoffHz: number;
  sfxQ: number;
}

/**
 * Computes separate BGM & SFX filter targets so brief 70ms hitstop freezes (scale === 0)
 * never choke/muffle impact cracks, while true Bullet-Time / Orbit camera warms the BGM cleanly.
 */
export function computeSlowMoFilterTargets(
  scale: number,
  isOrbiting: boolean,
  sampleRate = DEFAULT_AUDIO_SAMPLE_RATE
): SlowMoFilterTargets {
  const safeScale = Number.isFinite(scale) ? Math.max(0, Math.min(1.6, scale)) : 1;
  const isBriefHitstop = safeScale <= 0.02 && !isOrbiting;
  const isSlowMo = safeScale > 0.02 && safeScale < 0.72;

  if (isBriefHitstop) {
    return {
      bgmCutoffHz: clampAudioFrequency(4200, sampleRate),
      bgmQ: 0.88,
      sfxCutoffHz: clampAudioFrequency(19500, sampleRate),
      sfxQ: 0.78,
    };
  }

  if (isSlowMo || isOrbiting) {
    const bgmRaw = 780 + Math.min(1, safeScale) * 520;
    const sfxRaw = isOrbiting ? 7200 : 5200;
    return {
      bgmCutoffHz: clampAudioFrequency(bgmRaw, sampleRate),
      bgmQ: 1.25,
      sfxCutoffHz: clampAudioFrequency(sfxRaw, sampleRate),
      sfxQ: 0.85,
    };
  }

  const brightHz = safeScale > 1.15 ? 19800 : 18500;
  return {
    bgmCutoffHz: clampAudioFrequency(brightHz, sampleRate),
    bgmQ: 0.8,
    sfxCutoffHz: clampAudioFrequency(19800, sampleRate),
    sfxQ: 0.75,
  };
}

/**
 * Converts arena world X coordinate (symmetric around 0) into a balanced stereo pan [-0.84, 0.84].
 */
export function computeStereoPanFromWorldX(worldX: number, arenaHalfWidth = 460): number {
  if (!Number.isFinite(worldX) || !Number.isFinite(arenaHalfWidth) || arenaHalfWidth <= 0) {
    return 0;
  }
  return clampStereoPan((worldX / arenaHalfWidth) * MAX_STEREO_PAN);
}

/**
 * Estimates the natural stereo pan position for a combat cue based on current match actors & recent impacts.
 */
export function resolveCuePanFromMatch(cue: SoundCue, state: MatchState | null | undefined): number {
  if (!state) return 0;

  if (
    cue === 'round_call' ||
    cue === 'countdown_tick' ||
    cue === 'fight_call' ||
    cue === 'ko_call' ||
    cue === 'victory_call' ||
    cue === 'bullet_time' ||
    cue === 'super_flash'
  ) {
    return 0;
  }

  if (cue === 'super_activate') {
    const owner = state.pendingSuperOwnerSlot === 2 ? state.p2 : state.p1;
    return computeStereoPanFromWorldX(owner.x);
  }

  if (
    cue === 'hit_light' ||
    cue === 'hit_heavy' ||
    cue === 'block' ||
    cue === 'parry' ||
    cue === 'body_slam'
  ) {
    const latestImpact = state.impactEvents[state.impactEvents.length - 1];
    if (latestImpact) {
      return computeStereoPanFromWorldX(latestImpact.x);
    }
    if (state.p1.state === 'hitstun' || state.p1.state === 'knockdown' || state.p1.state === 'block') {
      return computeStereoPanFromWorldX(state.p1.x);
    }
    if (state.p2.state === 'hitstun' || state.p2.state === 'knockdown' || state.p2.state === 'block') {
      return computeStereoPanFromWorldX(state.p2.x);
    }
  }

  // Action/movement cues: check which fighter just started an attack or movement matching the cue
  const p1Attacking = state.p1.state === 'attack' || state.p1.state === 'counter_stance';
  const p2Attacking = state.p2.state === 'attack' || state.p2.state === 'counter_stance';

  if (p1Attacking && !p2Attacking) return computeStereoPanFromWorldX(state.p1.x);
  if (p2Attacking && !p1Attacking) return computeStereoPanFromWorldX(state.p2.x);
  if (p1Attacking && p2Attacking) {
    return state.p1.moveTimer <= state.p2.moveTimer
      ? computeStereoPanFromWorldX(state.p1.x)
      : computeStereoPanFromWorldX(state.p2.x);
  }

  if (cue === 'dash' || cue === 'sp_wheel_roll') {
    const p1Dash = state.p1.state === 'dash' || state.p1.state === 'backstep';
    const p2Dash = state.p2.state === 'dash' || state.p2.state === 'backstep';
    if (p1Dash && !p2Dash) return computeStereoPanFromWorldX(state.p1.x);
    if (p2Dash && !p1Dash) return computeStereoPanFromWorldX(state.p2.x);
  }

  if (cue === 'jump') {
    const p1Jump = state.p1.state === 'jump' && state.p1.vy > 100;
    const p2Jump = state.p2.state === 'jump' && state.p2.vy > 100;
    if (p1Jump && !p2Jump) return computeStereoPanFromWorldX(state.p1.x);
    if (p2Jump && !p1Jump) return computeStereoPanFromWorldX(state.p2.x);
  }

  return 0;
}

/**
 * Returns whether intense battle music layering should be active (low HP, final round, or active Super).
 */
export function shouldEnableIntenseBgm(state: MatchState | null | undefined): boolean {
  if (!state) return false;
  if (state.pendingSuperBannerTimer > 0) return true;
  if (state.roundNumber >= 3 && state.roundPhase === 'fight') return true;
  if (state.p1.maxHp > 0 && state.p1.hp / state.p1.maxHp <= 0.38) return true;
  if (state.p2.maxHp > 0 && state.p2.hp / state.p2.maxHp <= 0.38) return true;
  return false;
}
