import { clamp } from './math3d';
import { FighterRuntime } from './types';

export type DnanIdleMode =
  | 'calm_idle'
  | 'dangdut_ngebor'
  | 'dangdut_cendol'
  | 'dangdut_lompat';

export type DnanBoneName =
  | 'Root_Pelvis'
  | 'Abdomen'
  | 'Torso'
  | 'Neck'
  | 'Head'
  | 'Shoulder_L'
  | 'UpperArm_L'
  | 'LowerArm_L'
  | 'Wrist_L'
  | 'Fist_L'
  | 'Fingers_L'
  | 'Shoulder_R'
  | 'UpperArm_R'
  | 'LowerArm_R'
  | 'Wrist_R'
  | 'Fist_R'
  | 'Fingers_R'
  | 'Thigh_L'
  | 'Calf_L'
  | 'Ankle_L'
  | 'Thigh_R'
  | 'Calf_R'
  | 'Ankle_R';

export interface DnanHeadSpringState {
  pitch: number;
  pitchVel: number;
  yaw: number;
  yawVel: number;
  roll: number;
  rollVel: number;
  bounceY: number;
  bounceVelY: number;
  prevVx: number;
  prevVy: number;
  prevWalkPhase: number;
  prevState: string;
}

export interface DnanHeadDriveTarget {
  targetPitch: number;
  targetYaw: number;
  targetRoll: number;
  targetBounceY: number;
  impulsePitch: number;
  impulseYaw: number;
  impulseRoll: number;
  impulseBounceY: number;
}

export interface DnanProceduralPose {
  mode: DnanIdleMode | 'locomotion' | 'block' | 'headbutt_super' | 'hit' | 'victory';
  weight: number;
  pelvisOffsetY: number;
  pelvisOffsetX: number;
  pelvisOffsetZ: number;
  neckBounceOffsetY: number;
  bones: Partial<Record<DnanBoneName, [number, number, number]>>;
  headDrive: DnanHeadDriveTarget;
}

const CALM_DUR = 1.45;
const DANCE_DUR = 3.6;
const CYCLE_DUR = CALM_DUR + DANCE_DUR * 3;

export function createDnanHeadSpringState(): DnanHeadSpringState {
  return {
    pitch: 0,
    pitchVel: 0,
    yaw: 0,
    yawVel: 0,
    roll: 0,
    rollVel: 0,
    bounceY: 0,
    bounceVelY: 0,
    prevVx: 0,
    prevVy: 0,
    prevWalkPhase: 0,
    prevState: 'idle',
  };
}

/**
 * Selects Dnan's idle gesture phase from idleTime (starts calm & limp, then cycles smoothly
 * through all 3 Dangdut Jalanan variations).
 */
export function resolveDnanIdleMode(idleTime: number): {
  mode: DnanIdleMode;
  localTime: number;
  blendIn: number;
} {
  const t = Math.max(0, idleTime) % CYCLE_DUR;
  const fade = 0.28;
  if (t < CALM_DUR) {
    return {
      mode: 'calm_idle',
      localTime: t,
      blendIn: clamp(t / fade, 0, 1),
    };
  }
  const d1 = t - CALM_DUR;
  if (d1 < DANCE_DUR) {
    return {
      mode: 'dangdut_ngebor',
      localTime: d1,
      blendIn: clamp(d1 / fade, 0, 1),
    };
  }
  const d2 = d1 - DANCE_DUR;
  if (d2 < DANCE_DUR) {
    return {
      mode: 'dangdut_cendol',
      localTime: d2,
      blendIn: clamp(d2 / fade, 0, 1),
    };
  }
  const d3 = d2 - DANCE_DUR;
  return {
    mode: 'dangdut_lompat',
    localTime: d3,
    blendIn: clamp(d3 / fade, 0, 1),
  };
}

function easeOutCubic(x: number): number {
  const t = clamp(x, 0, 1);
  return 1 - Math.pow(1 - t, 3);
}

/**
 * Computes Badut Mampang procedural body + limb pose & giant-head spring drive targets.
 */
export function computeDnanProceduralPose(f: FighterRuntime): DnanProceduralPose {
  const t = f.animTime;

  // 1) Super Ultra: "SUNDULAN BATU MAUT" — heavy giant-head lunge & slam
  if (f.state === 'attack' && f.currentMove?.id === 'super') {
    const m = f.currentMove;
    const mt = f.moveTimer;
    const startup = Math.max(0.05, m.startup);
    const activeEnd = startup + m.active;
    const total = activeEnd + m.recovery;

    if (mt < startup) {
      const p = clamp(mt / startup, 0, 1);
      const w = easeOutCubic(p);
      return {
        mode: 'headbutt_super',
        weight: 0.96,
        pelvisOffsetY: -0.095 * w,
        pelvisOffsetX: 0,
        pelvisOffsetZ: -0.08 * w,
        neckBounceOffsetY: -0.028 * w,
        bones: {
          Root_Pelvis: [-0.24 * w, 0, 0],
          Abdomen: [-0.24 * w, 0, 0],
          Torso: [-0.36 * w, 0, 0],
          Shoulder_L: [0, 0, 0.25 * w],
          UpperArm_L: [0.85 * w, 0.2, 0.48],
          LowerArm_L: [-1.15, 0, 0],
          Shoulder_R: [0, 0, -0.25 * w],
          UpperArm_R: [0.85 * w, -0.2, -0.48],
          LowerArm_R: [-1.15, 0, 0],
          Thigh_L: [-0.62 * w, 0, 0.08],
          Calf_L: [1.05 * w, 0, 0],
          Thigh_R: [-0.42 * w, 0, -0.08],
          Calf_R: [0.88 * w, 0, 0],
        },
        headDrive: {
          targetPitch: -0.58 * w,
          targetYaw: 0,
          targetRoll: 0.06 * Math.sin(mt * 18),
          targetBounceY: -0.045 * w,
          impulsePitch: -0.95 * w,
          impulseYaw: 0,
          impulseRoll: 0,
          impulseBounceY: -0.06 * w,
        },
      };
    }

    if (mt <= activeEnd) {
      const aProg = clamp((mt - startup) / Math.max(0.05, m.active), 0, 1);
      const slam = Math.sin(clamp(aProg * 2.2, 0, 1) * Math.PI * 0.5);
      // Horizontal flying torpedo pose: outer spinZ (-1.28 rad) already pitches ~73° forward,
      // so keep spine gently arched (+0.26 rad total -> ~88° horizontal) and giant head aimed forward!
      return {
        mode: 'headbutt_super',
        weight: 0.98,
        pelvisOffsetY: 0.04,
        pelvisOffsetX: 0,
        pelvisOffsetZ: 0.14 * slam,
        neckBounceOffsetY: 0.036 * slam,
        bones: {
          Root_Pelvis: [0.06 * slam, 0, 0],
          Abdomen: [0.08 * slam, 0, 0],
          Torso: [0.12 * slam, 0, 0],
          Shoulder_L: [0.16, 0, -0.22],
          UpperArm_L: [1.24 * slam, 0.14, 0.52],
          LowerArm_L: [-0.22, 0, 0],
          Shoulder_R: [0.16, 0, 0.22],
          UpperArm_R: [1.24 * slam, -0.14, -0.52],
          LowerArm_R: [-0.22, 0, 0],
          // Both legs trailing straight behind Dnan along his horizontal flight path
          Thigh_L: [0.38 * slam, 0, 0.06],
          Calf_L: [0.16 * slam, 0, 0],
          Thigh_R: [0.3 * slam, 0, -0.06],
          Calf_R: [0.22 * slam, 0, 0],
        },
        headDrive: {
          // Slight negative pitch lifts forehead straight along horizontal flight vector into the opponent
          targetPitch: -0.18 * slam,
          targetYaw: 0,
          targetRoll: 0.07 * Math.sin(aProg * Math.PI * 4),
          targetBounceY: 0.075 * slam,
          impulsePitch: aProg < 0.2 ? 0.55 : 0,
          impulseYaw: 0,
          impulseRoll: aProg < 0.2 ? 0.35 : 0,
          impulseBounceY: aProg < 0.2 ? 0.24 : 0,
        },
      };
    }

    const rProg = clamp((mt - activeEnd) / Math.max(0.05, total - activeEnd), 0, 1);
    const fade = 1 - easeOutCubic(rProg);
    return {
      mode: 'headbutt_super',
      weight: 0.85 * fade,
      pelvisOffsetY: -0.02 * fade,
      pelvisOffsetX: 0,
      pelvisOffsetZ: 0.05 * fade,
      neckBounceOffsetY: 0,
      bones: {
        Root_Pelvis: [0.06 * fade, 0, 0],
        Torso: [0.1 * fade, 0, 0],
        UpperArm_L: [0.65 * fade, 0, 0.35],
        LowerArm_L: [-0.65, 0, 0],
        UpperArm_R: [0.65 * fade, 0, -0.35],
        LowerArm_R: [-0.65, 0, 0],
        Thigh_L: [0.2 * fade, 0, 0.06],
        Thigh_R: [0.16 * fade, 0, -0.06],
      },
      headDrive: {
        targetPitch: -0.18 * fade,
        targetYaw: 0,
        targetRoll: Math.sin(rProg * Math.PI * 3) * 0.16 * fade,
        targetBounceY: Math.sin(rProg * Math.PI * 4) * 0.045 * fade,
        impulsePitch: 0,
        impulseYaw: 0,
        impulseRoll: 0,
        impulseBounceY: 0,
      },
    };
  }

  // 2) Victory celebration: cheerful Dangdut Hop + Wave
  if (f.state === 'victory') {
    const hopBeat = t * 5.8;
    const hop = Math.abs(Math.sin(hopBeat));
    const sway = Math.sin(t * 2.4);
    return {
      mode: 'victory',
      weight: 0.9,
      pelvisOffsetY: hop * 0.055,
      pelvisOffsetX: sway * 0.03,
      pelvisOffsetZ: 0,
      neckBounceOffsetY: 0,
      bones: {
        Root_Pelvis: [0.05, sway * 0.42, sway * 0.08],
        Abdomen: [0.04, sway * 0.25, -sway * 0.06],
        Torso: [-0.04, sway * 0.22, -sway * 0.08],
        Shoulder_L: [0, 0, -0.18 + Math.sin(hopBeat) * 0.08],
        UpperArm_L: [-1.85, 0.1, 0.95 + Math.sin(t * 6.5) * 0.25],
        LowerArm_L: [-0.55 + Math.sin(t * 9) * 0.22, 0, 0],
        Wrist_L: [Math.sin(t * 11) * 0.35, 0, Math.cos(t * 11) * 0.28],
        Shoulder_R: [0, 0, 0.18 - Math.sin(hopBeat) * 0.08],
        UpperArm_R: [-1.85, -0.1, -0.95 - Math.cos(t * 6.5) * 0.25],
        LowerArm_R: [-0.55 + Math.cos(t * 9) * 0.22, 0, 0],
        Wrist_R: [Math.cos(t * 11) * 0.35, 0, Math.sin(t * 11) * 0.28],
        Thigh_L: [-0.28 - hop * 0.24, 0.05, 0.08],
        Calf_L: [0.46 + hop * 0.36, 0, 0],
        Thigh_R: [-0.28 - hop * 0.24, -0.05, -0.08],
        Calf_R: [0.46 + hop * 0.36, 0, 0],
      },
      headDrive: {
        targetPitch: 0.06 + Math.sin(hopBeat * 2) * 0.12,
        targetYaw: sway * 0.42,
        targetRoll: -sway * 0.26,
        targetBounceY: 0.032 - Math.cos(hopBeat * 2) * 0.078,
        impulsePitch: 0,
        impulseYaw: 0,
        impulseRoll: 0,
        impulseBounceY: 0,
      },
    };
  }

  // 3) Idle State: Calm Limp Idle -> 3 Street Dangdut Variations!
  if (f.state === 'idle') {
    const idleInfo = resolveDnanIdleMode(f.idleTime);
    const lt = idleInfo.localTime;
    const blend = 0.88 * (0.35 + 0.65 * idleInfo.blendIn);

    if (idleInfo.mode === 'calm_idle') {
      // Calm Idle: Relaxed lowered arms with comically bent elbows, light knee spring,
      // alternating shoulders, subtle hip shift, gentle giant-head nod & occasional tilt.
      const breath = Math.sin(t * 2.5);
      const kneeBounce = Math.sin(t * 5.0);
      const hipShift = Math.sin(t * 1.9);
      const shAlt = Math.sin(t * 2.5);
      const headNod = Math.sin(t * 2.2) * 0.11;
      const occasionalTilt = Math.pow(Math.max(0, Math.sin(t * 1.15)), 3) * 0.22 * (Math.sin(t * 0.55) >= 0 ? 1 : -1);

      return {
        mode: 'calm_idle',
        weight: blend,
        pelvisOffsetY: -0.022 + kneeBounce * 0.016,
        pelvisOffsetX: hipShift * 0.026,
        pelvisOffsetZ: 0,
        neckBounceOffsetY: 0,
        bones: {
          Root_Pelvis: [0.04, hipShift * 0.06, hipShift * 0.045],
          Abdomen: [0.05 + breath * 0.03, -hipShift * 0.04, -hipShift * 0.03],
          Torso: [0.07 + breath * 0.04, 0, -hipShift * 0.035],
          Shoulder_L: [0, 0, 0.05 + Math.max(0, shAlt) * 0.12],
          UpperArm_L: [0.06 + breath * 0.05, 0.12, 0.22],
          LowerArm_L: [-0.62 - breath * 0.06, 0, -0.18],
          Wrist_L: [0.12, 0, -0.14],
          Fingers_L: [-0.28, 0, 0],
          Shoulder_R: [0, 0, -0.05 - Math.max(0, -shAlt) * 0.12],
          UpperArm_R: [0.06 - breath * 0.05, -0.12, -0.22],
          LowerArm_R: [-0.62 + breath * 0.06, 0, 0.18],
          Wrist_R: [0.12, 0, 0.14],
          Fingers_R: [-0.28, 0, 0],
          Thigh_L: [-0.24 - kneeBounce * 0.06, 0.06, 0.07],
          Calf_L: [0.46 + kneeBounce * 0.12, 0, -0.03],
          Thigh_R: [-0.24 - kneeBounce * 0.06, -0.06, -0.07],
          Calf_R: [0.46 + kneeBounce * 0.12, 0, 0.03],
        },
        headDrive: {
          targetPitch: 0.06 + headNod,
          targetYaw: Math.sin(t * 1.4) * 0.09,
          targetRoll: occasionalTilt,
          // Clear smooth up-and-down coil spring bounce visible right at the bottom-head/neck/shoulder junction!
          targetBounceY: 0.032 + Math.sin(t * 5.2 - 0.45) * 0.072,
          impulsePitch: 0,
          impulseYaw: 0,
          impulseRoll: 0,
          impulseBounceY: 0,
        },
      };
    }

    if (idleInfo.mode === 'dangdut_ngebor') {
      // Variasi 1 — Goyang Ngebor / Pinggul Patah-Patah:
      // Snappy left-right hip beats, rhythmic knee bends, R hand raised bent at chest height with rotating palm,
      // giant head bouncing strongly opposite to hip snaps!
      const beat = lt * 8.6;
      const snap = Math.tanh(Math.sin(beat) * 2.6);
      const doubleBeat = Math.abs(Math.sin(beat));
      const palmSpin = lt * 7.5;
      return {
        mode: 'dangdut_ngebor',
        weight: blend,
        pelvisOffsetY: -0.036 + doubleBeat * 0.028,
        pelvisOffsetX: snap * 0.068,
        pelvisOffsetZ: Math.cos(beat * 2) * 0.018,
        neckBounceOffsetY: 0,
        bones: {
          Root_Pelvis: [0.08 + doubleBeat * 0.06, snap * 0.44, snap * 0.24],
          Abdomen: [-0.04, -snap * 0.26, -snap * 0.18],
          Torso: [-0.02, -snap * 0.22, -snap * 0.16],
          // Right hand raised bent at chest height with rotating palm
          Shoulder_R: [-0.06, 0, -0.14],
          UpperArm_R: [-0.88, -0.32, -0.44],
          LowerArm_R: [-1.42, 0.15, 0.22],
          Wrist_R: [Math.sin(palmSpin) * 0.48, Math.cos(palmSpin) * 0.65, Math.sin(palmSpin * 0.5) * 0.35],
          Fist_R: [0, Math.sin(palmSpin) * 0.32, 0],
          Fingers_R: [-0.22 + Math.sin(palmSpin) * 0.18, 0, 0],
          // Left hand relaxed counterbalance at hip
          Shoulder_L: [0.04, 0, 0.1],
          UpperArm_L: [0.14, 0.15, 0.36 + snap * 0.08],
          LowerArm_L: [-0.95, 0, -0.35],
          Wrist_L: [0.15, 0, -0.18],
          // Rhythmic knee bends
          Thigh_L: [-0.36 - doubleBeat * 0.18, 0.08, 0.12 - snap * 0.08],
          Calf_L: [0.72 + doubleBeat * 0.28, 0, 0],
          Thigh_R: [-0.36 - doubleBeat * 0.18, -0.08, -0.12 - snap * 0.08],
          Calf_R: [0.72 + doubleBeat * 0.28, 0, 0],
        },
        headDrive: {
          // Giant head bounces strongly opposite hip snap & bobs smoothly up-down on neck coil spring!
          targetPitch: 0.08 - doubleBeat * 0.22,
          targetYaw: -snap * 0.28,
          targetRoll: -snap * 0.36,
          targetBounceY: 0.032 + (doubleBeat - 0.4) * 0.095,
          impulsePitch: 0,
          impulseYaw: 0,
          impulseRoll: 0,
          impulseBounceY: 0,
        },
      };
    }

    if (idleInfo.mode === 'dangdut_cendol') {
      // Variasi 2 — Goyang Cendol Dawet / Geleng Kepala Khas:
      // Both hands raised in front of belly with fluid swaying hands/fingers (nyawer),
      // alternating forward-back shoulder shimmies, wide expressive left-right head shake!
      const beat = lt * 6.2;
      const headShake = Math.sin(beat);
      const shShimmy = Math.sin(beat * 2.0);
      const swayL = Math.sin(beat * 1.5);
      const swayR = Math.cos(beat * 1.5);
      const kneePulse = Math.abs(Math.sin(beat));

      return {
        mode: 'dangdut_cendol',
        weight: blend,
        pelvisOffsetY: -0.025 + kneePulse * 0.018,
        pelvisOffsetX: headShake * 0.022,
        pelvisOffsetZ: 0,
        neckBounceOffsetY: 0,
        bones: {
          Root_Pelvis: [0.06, -headShake * 0.12, headShake * 0.06],
          Abdomen: [0.06, shShimmy * 0.16, -headShake * 0.05],
          Torso: [0.08, shShimmy * 0.22, -headShake * 0.06],
          // Shoulders shimmying forward-back alternately
          Shoulder_L: [0, shShimmy * 0.24, 0.06],
          UpperArm_L: [-0.68 + shShimmy * 0.14, 0.36, 0.28],
          LowerArm_L: [-1.18, -0.22, -0.28],
          Wrist_L: [swayL * 0.42, swayR * 0.35, swayL * 0.28],
          Fist_L: [0, swayL * 0.24, 0],
          Fingers_L: [-0.2 + swayL * 0.28, 0, 0],
          Shoulder_R: [0, -shShimmy * 0.24, -0.06],
          UpperArm_R: [-0.68 - shShimmy * 0.14, -0.36, -0.28],
          LowerArm_R: [-1.18, 0.22, 0.28],
          Wrist_R: [swayR * 0.42, -swayL * 0.35, -swayR * 0.28],
          Fist_R: [0, swayR * 0.24, 0],
          Fingers_R: [-0.2 + swayR * 0.28, 0, 0],
          Thigh_L: [-0.26 - kneePulse * 0.1, 0.06, 0.08],
          Calf_L: [0.52 + kneePulse * 0.18, 0, 0],
          Thigh_R: [-0.26 - kneePulse * 0.1, -0.06, -0.08],
          Calf_R: [0.52 + kneePulse * 0.18, 0, 0],
        },
        headDrive: {
          // Wide expressive left-right head shake with spring tilt & smooth up-down coil bounce
          targetPitch: 0.04 + Math.cos(beat * 2.0) * 0.14,
          targetYaw: headShake * 0.56,
          targetRoll: -headShake * 0.28,
          targetBounceY: 0.03 + Math.sin(beat * 2.0 - 0.4) * 0.082,
          impulsePitch: 0,
          impulseYaw: 0,
          impulseRoll: 0,
          impulseBounceY: 0,
        },
      };
    }

    // Variasi 3 — Goyang Lompat Riang & Putar Badan:
    // Small cheerful hops in place while turning body slowly left & right,
    // both arms raised/spread upward waving cheerfully to crowd,
    // giant head swings wildly yet returns smoothly to center at end of phase!
    const hopBeat = lt * 6.8;
    const hop = Math.abs(Math.sin(hopBeat));
    const settleFactor = lt > DANCE_DUR - 0.5 ? clamp((DANCE_DUR - lt) / 0.5, 0, 1) : 1;
    const bodyTurn = Math.sin(lt * 2.3) * 0.58 * settleFactor;
    const waveL = Math.sin(lt * 8.5);
    const waveR = Math.cos(lt * 8.5);

    return {
      mode: 'dangdut_lompat',
      weight: blend,
      pelvisOffsetY: hop * 0.062 * settleFactor,
      pelvisOffsetX: Math.sin(lt * 3.4) * 0.032 * settleFactor,
      pelvisOffsetZ: 0,
      neckBounceOffsetY: 0,
      bones: {
        Root_Pelvis: [0.03, bodyTurn * 0.72, Math.sin(hopBeat) * 0.08 * settleFactor],
        Abdomen: [0.02, bodyTurn * 0.22, 0],
        Torso: [-0.04, bodyTurn * 0.24, -Math.sin(hopBeat) * 0.08 * settleFactor],
        Shoulder_L: [0, 0, -0.14],
        UpperArm_L: [-1.72, 0.1, 0.92 + waveL * 0.22 * settleFactor],
        LowerArm_L: [-0.45 + waveL * 0.28 * settleFactor, 0, 0],
        Wrist_L: [waveL * 0.32 * settleFactor, 0, waveR * 0.28 * settleFactor],
        Fingers_L: [-0.12 + waveL * 0.2 * settleFactor, 0, 0],
        Shoulder_R: [0, 0, 0.14],
        UpperArm_R: [-1.72, -0.1, -0.92 - waveR * 0.22 * settleFactor],
        LowerArm_R: [-0.45 + waveR * 0.28 * settleFactor, 0, 0],
        Wrist_R: [waveR * 0.32 * settleFactor, 0, -waveL * 0.28 * settleFactor],
        Fingers_R: [-0.12 + waveR * 0.2 * settleFactor, 0, 0],
        Thigh_L: [-0.26 - hop * 0.24 * settleFactor, 0.06, 0.08],
        Calf_L: [0.46 + hop * 0.38 * settleFactor, 0, 0],
        Thigh_R: [-0.26 - hop * 0.24 * settleFactor, -0.06, -0.08],
        Calf_R: [0.46 + hop * 0.38 * settleFactor, 0, 0],
      },
      headDrive: {
        targetPitch: (0.04 + Math.sin(hopBeat * 2) * 0.18) * settleFactor,
        targetYaw: (Math.sin(lt * 5.4) * 0.44 - bodyTurn * 0.35) * settleFactor,
        targetRoll: Math.cos(hopBeat) * 0.34 * settleFactor,
        targetBounceY: 0.03 + (hop - 0.35) * 0.115 * settleFactor,
        impulsePitch: 0,
        impulseYaw: 0,
        impulseRoll: 0,
        impulseBounceY: 0,
      },
    };
  }

  // 4) Blocking: hunched guard with big head tucked slightly down
  if (f.state === 'block' || f.state === 'crouch') {
    const bracing = f.hitFlashTimer > 0 ? 1 : 0;
    return {
      mode: 'block',
      weight: 0.72,
      pelvisOffsetY: f.state === 'crouch' ? -0.04 : -0.02,
      pelvisOffsetX: 0,
      pelvisOffsetZ: 0,
      neckBounceOffsetY: 0,
      bones: {
        Torso: [0.22 + bracing * 0.08, -0.24, 0],
        UpperArm_L: [-1.05, 0.35, 0.2],
        LowerArm_L: [-1.45, -0.2, -0.15],
        UpperArm_R: [-1.05, -0.35, -0.2],
        LowerArm_R: [-1.45, 0.2, 0.15],
      },
      headDrive: {
        targetPitch: 0.24 + bracing * 0.12,
        targetYaw: 0,
        targetRoll: bracing * 0.12,
        targetBounceY: -0.012,
        impulsePitch: 0,
        impulseYaw: 0,
        impulseRoll: 0,
        impulseBounceY: 0,
      },
    };
  }

  // 5) Hitstun / Knockdown / KO
  if (f.state === 'hitstun' || f.state === 'knockdown' || f.state === 'ko' || f.state === 'burnout') {
    return {
      mode: 'hit',
      weight: 0.45,
      pelvisOffsetY: 0,
      pelvisOffsetX: 0,
      pelvisOffsetZ: 0,
      neckBounceOffsetY: 0,
      bones: {
        UpperArm_L: [0.12, 0, 0.34],
        LowerArm_L: [-0.45, 0, 0],
        UpperArm_R: [0.12, 0, -0.34],
        LowerArm_R: [-0.45, 0, 0],
      },
      headDrive: {
        targetPitch: -0.26,
        targetYaw: Math.sin(t * 9) * 0.22,
        targetRoll: Math.cos(t * 7) * 0.24,
        targetBounceY: 0,
        impulsePitch: 0,
        impulseYaw: 0,
        impulseRoll: 0,
        impulseBounceY: 0,
      },
    };
  }

  // 6) Jump (heavy short hop: head lags down on takeoff, then bounces up-and-down repeatedly while descending!)
  if (f.state === 'jump') {
    const isFalling = f.vy < 0;
    const fallBob = Math.sin(t * 26);
    return {
      mode: 'locomotion',
      weight: 0.42,
      pelvisOffsetY: isFalling ? 0.01 : -0.02,
      pelvisOffsetX: 0,
      pelvisOffsetZ: 0,
      neckBounceOffsetY: 0,
      bones: {
        Root_Pelvis: [isFalling ? 0.08 : 0.12, 0, 0],
        Torso: [isFalling ? 0.1 : 0.14, 0, 0],
        Shoulder_L: [0, 0, isFalling ? -0.14 : 0.1],
        Shoulder_R: [0, 0, isFalling ? 0.14 : -0.1],
        UpperArm_L: isFalling ? [-0.38, 0.15, 0.56] : [0.22, 0.1, 0.34],
        LowerArm_L: [-0.72, 0, -0.16],
        UpperArm_R: isFalling ? [-0.38, -0.15, -0.56] : [0.22, -0.1, -0.34],
        LowerArm_R: [-0.72, 0, 0.16],
      },
      headDrive: {
        targetPitch: isFalling ? -0.06 + Math.cos(t * 26) * 0.14 : 0.16,
        targetYaw: 0,
        targetRoll: isFalling ? Math.sin(t * 13) * 0.12 : 0,
        // While falling, drive rapid up-and-down coil-spring bounce on the neck joint!
        targetBounceY: isFalling ? 0.036 + fallBob * 0.105 : -0.045,
        impulsePitch: 0,
        impulseYaw: 0,
        impulseRoll: 0,
        impulseBounceY: 0,
      },
    };
  }

  // 7) Locomotion (walk/dash/normal attacks): slightly heavier/limper carriage + inertial head targets
  const stepSwing = Math.sin(f.walkPhase * 1.8);
  const isWalking = f.state === 'walk_fwd' || f.state === 'walk_back' || f.state === 'dash';
  return {
    mode: 'locomotion',
    weight: isWalking ? 0.34 : 0.22,
    pelvisOffsetY: isWalking ? -0.015 + Math.abs(stepSwing) * 0.012 : 0,
    pelvisOffsetX: 0,
    pelvisOffsetZ: 0,
    neckBounceOffsetY: 0,
    bones: {
      // Slightly limp/drooped shoulders & forearms to convey heavy giant head
      Shoulder_L: [0, 0, 0.07],
      Shoulder_R: [0, 0, -0.07],
      UpperArm_L: isWalking ? [0.12 + stepSwing * 0.14, 0.08, 0.26] : [0.06, 0.08, 0.2],
      LowerArm_L: [-0.58, 0, -0.14],
      UpperArm_R: isWalking ? [0.12 - stepSwing * 0.14, -0.08, -0.26] : [0.06, -0.08, -0.2],
      LowerArm_R: [-0.58, 0, 0.14],
    },
    headDrive: {
      targetPitch: f.state === 'dash' ? 0.16 : isWalking ? 0.08 + Math.abs(stepSwing) * 0.08 : 0.03,
      targetYaw: isWalking ? stepSwing * 0.12 : 0,
      targetRoll: isWalking ? -stepSwing * 0.14 : 0,
      targetBounceY: isWalking
        ? 0.024 + Math.cos(f.walkPhase * 3.6) * 0.072
        : 0.02 + Math.sin(t * 4.8) * 0.05,
      impulsePitch: 0,
      impulseYaw: 0,
      impulseRoll: 0,
      impulseBounceY: 0,
    },
  };
}

export interface DnanNeckJunctionDeform {
  neckOffsetX: number;
  neckOffsetY: number;
  neckOffsetZ: number;
  headOffsetY: number;
  neckScaleY: number;
  neckScaleXZ: number;
  shoulderDipY: number;
  shoulderSpreadX: number;
  shoulderRollZ: number;
  torsoDipY: number;
  headScaleY: number;
  headScaleXZ: number;
}

/**
 * Computes spring-damper articulation strictly at the lower-head / neck / shoulder junction
 * while keeping every bone well inside its mesh overlap bounds (`Torso<->Neck` 7cm overlap,
 * `Neck<->Head` 21cm overlap) so the head, neck, and shoulders never visually detach or gap.
 * The giant head itself stays 100% rigid (scale = 1).
 */
export function computeDnanNeckJunctionDeform(
  spring: Pick<DnanHeadSpringState, 'bounceY' | 'bounceVelY' | 'pitch' | 'roll'>,
  pose: Pick<DnanProceduralPose, 'neckBounceOffsetY'>
): DnanNeckJunctionDeform {
  const totalBounce = pose.neckBounceOffsetY + spring.bounceY;
  // Split bounce across Neck (stays anchored inside Torso collar) and Head (slides along 21cm Neck core)
  const neckOffsetY = clamp(totalBounce * 0.42, -0.028, 0.034);
  const headOffsetY = clamp(totalBounce * 0.58, -0.036, 0.052);
  const collarLoad = clamp(totalBounce + spring.bounceVelY * 0.025, -0.1, 0.11);
  return {
    neckOffsetX: 0,
    neckOffsetY,
    neckOffsetZ: 0,
    headOffsetY,
    // Keep head & neck bone scale strictly 1.0 so the giant head never squashes or stretches
    neckScaleY: 1,
    neckScaleXZ: 1,
    shoulderDipY: clamp(collarLoad * 0.22, -0.022, 0.018),
    shoulderSpreadX: 0,
    shoulderRollZ: clamp(-collarLoad * 0.9, -0.11, 0.11),
    torsoDipY: clamp(collarLoad * 0.1, -0.012, 0.01),
    headScaleY: 1,
    headScaleXZ: 1,
  };
}

/**
 * Second-order damped spring-damper simulation for Dnan's giant head pivoting at the bottom-center
 * neck cavity right above the shoulders. Creates secondary motion & inertia from movement, footsteps,
 * jumps/landings, hits, and dangdut choreography.
 */
export function stepDnanHeadSpring(
  spring: DnanHeadSpringState,
  f: FighterRuntime,
  drive: DnanHeadDriveTarget,
  dt: number
): void {
  const safeDt = clamp(dt, 0.001, 0.045);

  // Inertial impulses from horizontal/vertical acceleration & footstep cadence
  const wasRising = spring.prevVy >= 0;
  const ax = clamp((f.vx - spring.prevVx) / safeDt, -2600, 2600);
  const ay = clamp((f.vy - spring.prevVy) / safeDt, -3400, 3400);
  spring.prevVx = f.vx;
  spring.prevVy = f.vy;

  // Apex-to-descent transition kicks off a crisp upward/downward spring bob as Dnan drops
  if (wasRising && f.vy < 0 && f.y > 0) {
    spring.bounceVelY += 1.15;
  }

  // Heavy foam mask lags opposite to body acceleration (secondary follow-through!)
  const facingAccX = ax * (f.facing >= 0 ? 1 : -1);
  const accPitchForce = -facingAccX * 0.00042 + clamp(-ay * 0.00024, -0.6, 0.6);
  const accBounceForce = clamp(-ay * 0.000075, -0.22, 0.22);

  // Footstep & landing impulses
  const prevStep = Math.floor(spring.prevWalkPhase / Math.PI);
  const curStep = Math.floor(f.walkPhase / Math.PI);
  spring.prevWalkPhase = f.walkPhase;
  if (curStep !== prevStep && f.y === 0) {
    const dir = curStep % 2 === 0 ? 1 : -1;
    spring.bounceVelY -= 0.72;
    spring.rollVel += dir * 1.45;
    spring.pitchVel += 0.85;
  }

  // Hitstun / impact / landing shock to the giant head coil spring
  if (f.state !== spring.prevState) {
    if (f.state === 'hitstun' || f.state === 'knockdown' || f.state === 'ko') {
      spring.pitchVel -= 4.2;
      spring.rollVel += (Math.sin(f.animTime * 19) >= 0 ? 1 : -1) * 3.1;
      spring.bounceVelY += 0.75;
    } else if (f.state === 'jump') {
      spring.bounceVelY -= 0.85;
    } else if (f.state === 'idle' && (spring.prevState === 'jump' || spring.prevState === 'attack')) {
      // Landing thud makes giant head compress down onto neck/shoulders & rebound smoothly on its coil spring!
      spring.bounceVelY -= 1.35;
      spring.pitchVel += 2.2;
    }
    spring.prevState = f.state;
  }

  // Apply instantaneous attack/action impulses (e.g. Sundulan Batu)
  spring.pitchVel += drive.impulsePitch;
  spring.yawVel += drive.impulseYaw;
  spring.rollVel += drive.impulseRoll;
  spring.bounceVelY += drive.impulseBounceY;

  // Heavy foam mask spring-damper constants: underdamped vertical coil spring so head bobs up/down cleanly
  // with unmistakable elastic overshoot & damped rebound at the neck/shoulder junction!
  const kRot = 72;
  const cRot = 8.4;
  const kBounce = 54;
  const cBounce = 2.65;

  const pitchAcc = (drive.targetPitch - spring.pitch) * kRot - spring.pitchVel * cRot + accPitchForce * kRot;
  const yawAcc = (drive.targetYaw - spring.yaw) * kRot - spring.yawVel * cRot;
  const rollAcc =
    (drive.targetRoll - spring.roll) * kRot - spring.rollVel * cRot + clamp(-facingAccX * 0.00018, -0.4, 0.4) * kRot;
  const bounceAcc = (drive.targetBounceY - spring.bounceY) * kBounce - spring.bounceVelY * cBounce + accBounceForce * kBounce;

  spring.pitchVel += pitchAcc * safeDt;
  spring.yawVel += yawAcc * safeDt;
  spring.rollVel += rollAcc * safeDt;
  spring.bounceVelY += bounceAcc * safeDt;

  spring.pitch = clamp(spring.pitch + spring.pitchVel * safeDt, -0.82, 0.88);
  spring.yaw = clamp(spring.yaw + spring.yawVel * safeDt, -0.85, 0.85);
  spring.roll = clamp(spring.roll + spring.rollVel * safeDt, -0.68, 0.68);
  spring.bounceY = clamp(spring.bounceY + spring.bounceVelY * safeDt, -0.12, 0.16);
}
