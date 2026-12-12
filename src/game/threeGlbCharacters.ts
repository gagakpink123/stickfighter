import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { CHARACTERS } from './characters';
import {
  computeDnanNeckJunctionDeform,
  computeDnanProceduralPose,
  createDnanHeadSpringState,
  DnanBoneName,
  DnanHeadSpringState,
  stepDnanHeadSpring,
} from './dnanAnimation';
import { clamp, damp } from './math3d';
import { CharacterId, FighterRuntime, MoveId } from './types';

export type GlbClipName =
  | 'Idle'
  | 'Walk'
  | 'Run'
  | 'Jump'
  | 'Punch'
  | 'Uppercut'
  | 'Kick'
  | 'Roundhouse'
  | 'Karate'
  | 'Combo'
  | 'Roll'
  | 'Somersault'
  | 'Guard';

export const GLB_CHARACTER_PATHS: Partial<Record<CharacterId, string>> = {
  chibi: '/assets/models/chibi-character-rigged.glb',
  wiras: '/assets/models/wiras-character-rigged.glb',
  dnan: '/assets/models/Dnan-character-rigged.glb',
};

const KNOWN_RAW_BOUNDS: Partial<Record<CharacterId, { minY: number; height: number }>> = {
  chibi: { minY: -0.0029, height: 2.0374 },
  wiras: { minY: -0.0404, height: 1.7027 },
  dnan: { minY: -0.0025, height: 1.8892 },
};

export function isGlbCharacter(charId: CharacterId): boolean {
  return Boolean(GLB_CHARACTER_PATHS[charId]);
}

export interface GlbAnimationDirective {
  clip: GlbClipName;
  loop: boolean;
  timeScale: number;
  attackToken: string;
}

const MOVE_TO_CLIP_CHIBI: Record<MoveId, { clip: GlbClipName; speed: number }> = {
  p1: { clip: 'Punch', speed: 1.85 },
  p2: { clip: 'Karate', speed: 1.9 },
  p3: { clip: 'Uppercut', speed: 1.55 },
  p4: { clip: 'Combo', speed: 1.7 },
  k1: { clip: 'Kick', speed: 1.75 },
  k2: { clip: 'Roundhouse', speed: 1.65 },
  k3: { clip: 'Roundhouse', speed: 1.5 },
  k4: { clip: 'Somersault', speed: 1.55 },
  crouch_p: { clip: 'Punch', speed: 1.9 },
  crouch_k: { clip: 'Roll', speed: 1.85 },
  air_p: { clip: 'Punch', speed: 1.6 },
  air_k: { clip: 'Kick', speed: 1.55 },
  throw: { clip: 'Roll', speed: 1.7 },
  sp_neutral: { clip: 'Combo', speed: 2.2 },
  sp_up_fwd: { clip: 'Somersault', speed: 1.65 },
  sp_back: { clip: 'Roll', speed: 1.95 },
  sp_down: { clip: 'Roll', speed: 2.1 },
  parry_counter: { clip: 'Uppercut', speed: 1.85 },
  counter_slash: { clip: 'Uppercut', speed: 1.85 },
  super: { clip: 'Somersault', speed: 1.65 },
};

const MOVE_TO_CLIP_WIRAS: Record<MoveId, { clip: GlbClipName; speed: number }> = {
  p1: { clip: 'Punch', speed: 1.7 },
  p2: { clip: 'Karate', speed: 1.85 },
  p3: { clip: 'Roundhouse', speed: 1.55 },
  p4: { clip: 'Roundhouse', speed: 1.65 },
  k1: { clip: 'Kick', speed: 1.65 },
  k2: { clip: 'Kick', speed: 1.55 },
  k3: { clip: 'Roundhouse', speed: 1.6 },
  k4: { clip: 'Roundhouse', speed: 1.5 },
  crouch_p: { clip: 'Punch', speed: 1.75 },
  crouch_k: { clip: 'Roll', speed: 1.75 },
  air_p: { clip: 'Punch', speed: 1.55 },
  air_k: { clip: 'Roundhouse', speed: 1.6 },
  throw: { clip: 'Karate', speed: 1.65 },
  sp_neutral: { clip: 'Roundhouse', speed: 2.0 },
  sp_up_fwd: { clip: 'Roundhouse', speed: 1.85 },
  sp_back: { clip: 'Roundhouse', speed: 1.7 },
  sp_down: { clip: 'Roll', speed: 2.0 },
  parry_counter: { clip: 'Roundhouse', speed: 1.9 },
  counter_slash: { clip: 'Roundhouse', speed: 1.9 },
  super: { clip: 'Roundhouse', speed: 2.25 },
};

const MOVE_TO_CLIP_DNAN: Record<MoveId, { clip: GlbClipName; speed: number }> = {
  p1: { clip: 'Punch', speed: 1.38 },
  p2: { clip: 'Karate', speed: 1.42 },
  p3: { clip: 'Uppercut', speed: 1.25 },
  p4: { clip: 'Combo', speed: 1.32 },
  k1: { clip: 'Kick', speed: 1.35 },
  k2: { clip: 'Roundhouse', speed: 1.28 },
  k3: { clip: 'Roundhouse', speed: 1.22 },
  k4: { clip: 'Combo', speed: 1.25 },
  crouch_p: { clip: 'Punch', speed: 1.42 },
  crouch_k: { clip: 'Roundhouse', speed: 1.45 },
  air_p: { clip: 'Punch', speed: 1.28 },
  air_k: { clip: 'Kick', speed: 1.28 },
  throw: { clip: 'Uppercut', speed: 1.35 },
  sp_neutral: { clip: 'Combo', speed: 1.48 },
  sp_up_fwd: { clip: 'Uppercut', speed: 1.38 },
  sp_back: { clip: 'Karate', speed: 1.36 },
  sp_down: { clip: 'Roll', speed: 1.45 },
  parry_counter: { clip: 'Uppercut', speed: 1.45 },
  counter_slash: { clip: 'Uppercut', speed: 1.45 },
  super: { clip: 'Idle', speed: 0.9 },
};

function isPunchMoveId(moveId: MoveId): boolean {
  return (
    moveId === 'p1' ||
    moveId === 'p2' ||
    moveId === 'p3' ||
    moveId === 'p4' ||
    moveId === 'crouch_p' ||
    moveId === 'air_p'
  );
}

function isKickMoveId(moveId: MoveId): boolean {
  return (
    moveId === 'k1' ||
    moveId === 'k2' ||
    moveId === 'k3' ||
    moveId === 'k4' ||
    moveId === 'air_k'
  );
}

/**
 * Pure clip selection helper (unit-tested via node:test without browser/WebGL).
 */
export function resolveGlbAnimationDirective(f: FighterRuntime): GlbAnimationDirective {
  if (f.state === 'attack' && f.currentMove) {
    const moveId = f.currentMove.id;
    if (f.charId === 'wiras') {
      if (moveId === 'super') {
        if (f.moveTimer > f.currentMove.startup + f.currentMove.active * 0.85) {
          return {
            clip: 'Kick',
            loop: false,
            timeScale: 1.7,
            attackToken: 'wiras_ballet_finisher',
          };
        }
        return {
          clip: 'Roundhouse',
          loop: true,
          timeScale: 2.25,
          attackToken: 'wiras_ballet_spin',
        };
      }
      if (moveId === 'sp_neutral' || moveId === 'sp_up_fwd') {
        return {
          clip: 'Roundhouse',
          loop: true,
          timeScale: moveId === 'sp_neutral' ? 2.0 : 1.85,
          attackToken: moveId,
        };
      }
    }

    if (f.charId === 'chibi') {
      if (moveId === 'super') {
        if (f.moveTimer > f.currentMove.startup + f.currentMove.active * 0.82) {
          return {
            clip: 'Uppercut',
            loop: false,
            timeScale: 1.8,
            attackToken: 'chibi_slam_finisher',
          };
        }
        return {
          clip: 'Somersault',
          loop: true,
          timeScale: 2.25,
          attackToken: 'chibi_slam_flurry',
        };
      }
      if (moveId === 'sp_down') {
        return {
          clip: 'Roll',
          loop: true,
          timeScale: 2.45,
          attackToken: 'sp_down',
        };
      }
    }

    if (f.charId === 'dnan') {
      if (moveId === 'super') {
        return {
          clip: 'Idle',
          loop: false,
          timeScale: 0.85,
          attackToken: 'dnan_sundulan_super',
        };
      }
      if (isPunchMoveId(moveId)) {
        const v = f.activeStrikeVariant % 4;
        const clip: GlbClipName = v === 0 ? 'Punch' : v === 1 ? 'Karate' : 'Uppercut';
        return {
          clip,
          loop: false,
          timeScale: v >= 2 ? 1.4 : 1.36,
          attackToken: `${moveId}_v${v}`,
        };
      }
      if (isKickMoveId(moveId)) {
        const v = f.activeStrikeVariant % 6;
        const clip: GlbClipName = v <= 1 ? 'Kick' : v <= 3 ? 'Roundhouse' : 'Combo';
        return {
          clip,
          loop: false,
          timeScale: v >= 4 ? 1.42 : v >= 2 ? 1.3 : 1.36,
          attackToken: `${moveId}_v${v}`,
        };
      }
      if (moveId === 'crouch_k') {
        const side = f.activeStrikeVariant % 2;
        return {
          clip: 'Roundhouse',
          loop: false,
          timeScale: 1.45,
          attackToken: `crouch_k_v${side}`,
        };
      }
      const spec = MOVE_TO_CLIP_DNAN[moveId] || { clip: 'Punch' as GlbClipName, speed: 1.35 };
      return {
        clip: spec.clip,
        loop: false,
        timeScale: spec.speed,
        attackToken: moveId,
      };
    }

    if (isPunchMoveId(moveId)) {
      const v = f.activeStrikeVariant % 4;
      const clip: GlbClipName = v === 0 ? 'Punch' : v === 1 ? 'Karate' : 'Uppercut';
      return {
        clip,
        loop: false,
        timeScale: v >= 2 ? 1.85 : 1.8,
        attackToken: `${moveId}_v${v}`,
      };
    }

    if (isKickMoveId(moveId)) {
      const v = f.activeStrikeVariant % 6;
      const clip: GlbClipName = v <= 1 ? 'Kick' : v <= 3 ? 'Roundhouse' : 'Combo';
      return {
        clip,
        loop: false,
        timeScale: v >= 4 ? 1.85 : v >= 2 ? 1.65 : 1.75,
        attackToken: `${moveId}_v${v}`,
      };
    }

    if (moveId === 'crouch_k') {
      const side = f.activeStrikeVariant % 2;
      return {
        clip: 'Roundhouse',
        loop: false,
        timeScale: 1.85,
        attackToken: `crouch_k_v${side}`,
      };
    }

    const table = f.charId === 'wiras' ? MOVE_TO_CLIP_WIRAS : MOVE_TO_CLIP_CHIBI;
    const spec = table[moveId] || { clip: 'Punch' as GlbClipName, speed: 1.6 };
    return {
      clip: spec.clip,
      loop: false,
      timeScale: spec.speed,
      attackToken: moveId,
    };
  }

  switch (f.state) {
    case 'walk_fwd':
      return { clip: 'Walk', loop: true, timeScale: f.charId === 'dnan' ? 0.92 : 1.25, attackToken: '' };
    case 'walk_back':
      return { clip: 'Walk', loop: true, timeScale: f.charId === 'dnan' ? -0.78 : -1.0, attackToken: '' };
    case 'dash':
      if (f.charId === 'chibi') {
        return { clip: 'Roll', loop: true, timeScale: 2.4, attackToken: 'chibi_wheel_dash' };
      }
      return { clip: 'Run', loop: true, timeScale: f.charId === 'dnan' ? 1.08 : 1.45, attackToken: '' };
    case 'backstep':
      return { clip: 'Roll', loop: false, timeScale: f.charId === 'dnan' ? 1.35 : 1.75, attackToken: 'backstep' };
    case 'jump':
      if (f.charId === 'dnan') {
        return { clip: 'Jump', loop: false, timeScale: 0.78, attackToken: 'jump' };
      }
      if (f.jumpDir !== 0) {
        return {
          clip: 'Somersault',
          loop: true,
          timeScale: 1.55,
          attackToken: f.jumpDir > 0 ? 'somersault_right' : 'somersault_left',
        };
      }
      return { clip: 'Jump', loop: false, timeScale: 1.1, attackToken: 'jump' };
    case 'crouch':
      return { clip: 'Guard', loop: true, timeScale: 0.75, attackToken: '' };
    case 'block':
    case 'counter_stance':
      return { clip: 'Guard', loop: true, timeScale: f.charId === 'dnan' ? 0.85 : 1.0, attackToken: '' };
    case 'burnout':
    case 'tantrum':
    case 'hitstun':
      return { clip: 'Guard', loop: false, timeScale: 1.25, attackToken: '' };
    case 'knockdown':
    case 'ko':
      return { clip: 'Jump', loop: false, timeScale: 0.5, attackToken: 'ko' };
    case 'wakeup':
      return { clip: 'Roll', loop: false, timeScale: f.charId === 'dnan' ? 1.4 : 1.85, attackToken: 'wakeup' };
    case 'victory':
      return {
        clip: f.charId === 'chibi' ? 'Somersault' : f.charId === 'dnan' ? 'Idle' : 'Roundhouse',
        loop: true,
        timeScale: 0.95,
        attackToken: '',
      };
    case 'idle':
    default:
      return { clip: 'Idle', loop: true, timeScale: f.charId === 'dnan' ? 0.82 : 1.0, attackToken: '' };
  }
}

export interface GlbProceduralTransform {
  spinX: number;
  spinY: number;
  spinZ: number;
  holderX: number;
  holderY: number;
  scaleX: number;
  scaleY: number;
  showHoverRing: boolean;
}

/**
 * Pure procedural spin/hover/reach transform for special 3D character abilities
 * (Chibi floor wheel roll & multi-slam; Wiras anti-gravity hover & ballet pirouette)
 * plus forward strike drive (`holderX`) for zero-gap melee contact.
 */
export function computeGlbProceduralTransform(f: FighterRuntime): GlbProceduralTransform {
  let spinX = 0;
  let spinY = 0;
  let spinZ = 0;
  let holderX = 0;
  let holderY = 0;
  let scaleX = 1;
  let scaleY = 1;
  let showHoverRing = false;

  if (f.state === 'attack' && f.currentMove) {
    const m = f.currentMove;
    const total = Math.max(0.01, m.startup + m.active + m.recovery);
    const prog = clamp(f.moveTimer / total, 0, 1);
    const spinEase = prog < 0.5 ? 2 * prog * prog : 1 - Math.pow(-2 * prog + 2, 2) / 2;

    if (!m.projectileType && !m.isCounterStance) {
      const windup = clamp(f.moveTimer / Math.max(0.01, m.startup), 0, 1);
      const inStartup = f.moveTimer < m.startup;
      const inActive = f.moveTimer >= m.startup && f.moveTimer <= m.startup + m.active;
      const recProg = clamp((f.moveTimer - m.startup - m.active) / Math.max(0.01, m.recovery), 0, 1);
      const ext = inActive
        ? 1
        : inStartup
          ? windup > 0.72
            ? ((windup - 0.72) / 0.28) * 0.4
            : -0.25 * Math.sin(windup * Math.PI)
          : 1 - recProg * recProg;
      const isHeavyOrThrow =
        m.id === 'p3' || m.id === 'p4' || m.id === 'k3' || m.id === 'k4' || m.id === 'throw' || m.id === 'super';
      holderX = ext * (isHeavyOrThrow ? 16 : 12);
    }

    if (isKickMoveId(m.id)) {
      const v = f.activeStrikeVariant % 6;
      if (v === 2 || v === 3) {
        // Spinning roundhouse kick: right spins one way, left spins opposite way
        spinY = spinEase * Math.PI * 2 * (v === 2 ? -1 : 1);
      }
    } else if (m.id === 'crouch_k') {
      // Menjegal berputar: low spinning floor sweep alternating right & left legs
      const side = f.activeStrikeVariant % 2;
      holderY = -22;
      scaleY = 0.78;
      spinY = spinEase * Math.PI * 2 * (side === 0 ? -1 : 1);
    }
  } else if (f.state === 'block') {
    holderX = -4 * clamp(f.hitFlashTimer / 0.08, 0, 1);
  } else if (f.state === 'dash') {
    holderX = 6;
  } else if (f.state === 'jump' && f.charId === 'dnan') {
    // Dnan cannot somersault: short heavy jump leans only slightly into movement direction
    spinZ = clamp(-f.vx * f.facing * 0.00085, -0.14, 0.14) || 0;
  } else if (f.state === 'jump' && f.jumpDir !== 0) {
    // Diagonal somersault jump (atas-kanan / atas-kiri); straight up (jumpDir === 0) keeps normal jump
    spinZ = -f.jumpDir * f.facing * (f.animTime * 12.5);
  }

  if (f.charId === 'chibi') {
    const moveId = f.state === 'attack' ? f.currentMove?.id : null;
    const isWheelRoll = f.state === 'dash' || moveId === 'sp_down' || moveId === 'sp_back';
    if (isWheelRoll) {
      const spinSign = moveId === 'sp_back' ? 1 : -1;
      spinZ = spinSign * (f.animTime * 21);
      scaleX = 0.9;
      scaleY = 0.84;
      holderY = -20;
    } else if (f.state === 'attack' && f.currentMove?.isMultiSlam) {
      const slamPhase = Math.max(0, f.moveTimer - f.currentMove.startup);
      const slamFreq = (Math.PI * 5) / Math.max(0.2, f.currentMove.active);
      spinY = Math.sin(slamPhase * slamFreq * 0.5) * 1.25;
      spinZ = -Math.sin(slamPhase * slamFreq) * 0.62;
      holderY = Math.abs(Math.sin(slamPhase * slamFreq)) * 24;
    }
  } else if (f.charId === 'wiras') {
    const canHoverPose = f.state !== 'knockdown' && f.state !== 'ko' && f.state !== 'hitstun';
    if (f.y > 4 && canHoverPose) {
      showHoverRing = true;
      holderY = Math.sin(f.animTime * 6.5) * 6;
      if (f.state !== 'jump' || f.jumpDir === 0) {
        spinZ = clamp(-f.vx * f.facing * 0.00065, -0.22, 0.22) || 0;
      }
    }
    if (f.state === 'attack' && f.currentMove) {
      const mid = f.currentMove.id;
      if (mid === 'super' || mid === 'sp_up_fwd' || mid === 'sp_back' || mid === 'sp_neutral') {
        showHoverRing = true;
        const spinRate = mid === 'super' ? 22 : mid === 'sp_neutral' ? 16 : 14;
        spinY = f.moveTimer * spinRate;
        spinX = mid === 'super' ? 0.14 : 0.08;
      }
    }
  } else if (f.charId === 'dnan') {
    if (f.state === 'attack' && f.currentMove?.id === 'super') {
      const m = f.currentMove;
      const mt = f.moveTimer;
      const startup = Math.max(0.05, m.startup);
      const activeEnd = startup + m.active;
      const total = activeEnd + m.recovery;
      if (mt < startup) {
        const w = clamp(mt / startup, 0, 1);
        holderY = -12 * w;
        scaleY = 1 - 0.12 * w;
        spinZ = 0.22 * w;
      } else if (mt <= activeEnd) {
        const aProg = clamp((mt - startup) / Math.max(0.05, m.active), 0, 1);
        const dive = Math.sin(clamp(aProg * 3.2, 0, 1) * Math.PI * 0.5);
        // Horizontal flying head-first dive: giant head leads forward (+X), legs trail behind (-X)!
        spinZ = -1.28 * dive;
        holderX = 28 * dive;
        holderY = 32 * dive;
        scaleX = 1 + 0.06 * dive;
        scaleY = 1 - 0.04 * dive;
      } else {
        const rProg = clamp((mt - activeEnd) / Math.max(0.05, total - activeEnd), 0, 1);
        const easeBack = 1 - Math.pow(rProg, 2);
        spinZ = -1.28 * easeBack;
        holderX = 20 * easeBack;
        holderY = 24 * easeBack;
      }
    }
  }

  return { spinX, spinY, spinZ, holderX, holderY, scaleX, scaleY, showHoverRing };
}

export type GlbBoneName =
  | 'Torso'
  | 'UpperArm_L'
  | 'LowerArm_L'
  | 'UpperArm_R'
  | 'LowerArm_R'
  | 'Thigh_L'
  | 'Calf_L'
  | 'Thigh_R'
  | 'Calf_R';

export type UnarmedStrikeLabel =
  | 'right_punch'
  | 'left_punch'
  | 'right_elbow'
  | 'left_elbow'
  | 'right_kick'
  | 'left_kick'
  | 'right_spin_kick'
  | 'left_spin_kick'
  | 'right_knee'
  | 'left_knee'
  | 'right_sweep'
  | 'left_sweep';

export interface GlbBoneOverlayPose {
  weight: number;
  label: UnarmedStrikeLabel;
  bones: Partial<Record<GlbBoneName, [number, number, number]>>;
}

/**
 * Pure bone articulation overlay for unarmed fighters (Chibi & Wiras) ensuring unmistakable
 * anatomical clarity for right/left punches, right/left elbows, normal/spinning kicks, knee strikes,
 * and alternating right/left spinning sweeps.
 */
export function computeGlbUnarmedBoneOverlay(f: FighterRuntime): GlbBoneOverlayPose | null {
  if (f.state !== 'attack' || !f.currentMove) return null;
  const m = f.currentMove;
  if (f.charId === 'dnan' && m.id === 'super') return null;

  const windup = clamp(f.moveTimer / Math.max(0.01, m.startup), 0, 1);
  const inStartup = f.moveTimer < m.startup;
  const inActive = f.moveTimer >= m.startup && f.moveTimer <= m.startup + m.active;
  const recProg = clamp((f.moveTimer - m.startup - m.active) / Math.max(0.01, m.recovery), 0, 1);
  const weight = inActive
    ? 0.94
    : inStartup
      ? clamp((windup - 0.35) / 0.65, 0, 1) * 0.65
      : (1 - recProg) * 0.85;

  if (weight <= 0.02) return null;

  if (isPunchMoveId(m.id)) {
    const v = f.activeStrikeVariant % 4;
    if (v === 0) {
      return {
        weight,
        label: 'right_punch',
        bones: {
          Torso: [0.22, 0.48, 0],
          UpperArm_R: [-1.56, 0.08, 0.14],
          LowerArm_R: [-0.08, 0, 0],
          UpperArm_L: [-0.84, 0.35, 0.14],
          LowerArm_L: [-1.88, -0.25, -0.14],
        },
      };
    }
    if (v === 1) {
      return {
        weight,
        label: 'left_punch',
        bones: {
          Torso: [0.22, -0.48, 0],
          UpperArm_L: [-1.56, -0.08, -0.14],
          LowerArm_L: [-0.08, 0, 0],
          UpperArm_R: [-0.84, -0.35, -0.14],
          LowerArm_R: [-1.88, 0.25, 0.14],
        },
      };
    }
    if (v === 2) {
      return {
        weight,
        label: 'right_elbow',
        bones: {
          Torso: [0.26, 0.62, -0.08],
          UpperArm_R: [-1.38, 0.58, 0.42],
          LowerArm_R: [-2.18, 0.42, 0.25],
          UpperArm_L: [-0.88, 0.36, 0.16],
          LowerArm_L: [-1.92, -0.25, -0.12],
        },
      };
    }
    return {
      weight,
      label: 'left_elbow',
      bones: {
        Torso: [0.26, -0.62, 0.08],
        UpperArm_L: [-1.38, -0.58, -0.42],
        LowerArm_L: [-2.18, -0.42, -0.25],
        UpperArm_R: [-0.88, -0.36, -0.16],
        LowerArm_R: [-1.92, 0.25, 0.12],
      },
    };
  }

  if (isKickMoveId(m.id)) {
    const v = f.activeStrikeVariant % 6;
    if (v === 0 || v === 2) {
      const isSpin = v === 2;
      return {
        weight,
        label: isSpin ? 'right_spin_kick' : 'right_kick',
        bones: {
          Torso: [-0.18, isSpin ? 0.42 : 0.28, 0.08],
          Thigh_R: [isSpin ? -1.78 : -1.58, isSpin ? -0.32 : 0, 0.14],
          Calf_R: [0.06, 0, 0],
          Thigh_L: [-0.22, 0.1, 0.12],
          Calf_L: [0.34, 0, -0.08],
        },
      };
    }
    if (v === 1 || v === 3) {
      const isSpin = v === 3;
      return {
        weight,
        label: isSpin ? 'left_spin_kick' : 'left_kick',
        bones: {
          Torso: [-0.18, isSpin ? -0.42 : -0.28, -0.08],
          Thigh_L: [isSpin ? -1.78 : -1.58, isSpin ? 0.32 : 0, -0.14],
          Calf_L: [0.06, 0, 0],
          Thigh_R: [-0.22, -0.1, -0.12],
          Calf_R: [0.34, 0, 0.08],
        },
      };
    }
    if (v === 4) {
      return {
        weight,
        label: 'right_knee',
        bones: {
          Torso: [-0.22, 0.24, 0],
          UpperArm_L: [-1.15, 0.25, 0.15],
          LowerArm_L: [-1.15, -0.18, -0.1],
          UpperArm_R: [-1.15, -0.25, -0.15],
          LowerArm_R: [-1.15, 0.18, 0.1],
          Thigh_R: [-1.92, 0, 0.06],
          Calf_R: [1.98, 0, 0],
          Thigh_L: [-0.22, 0.1, 0.12],
          Calf_L: [0.36, 0, -0.08],
        },
      };
    }
    return {
      weight,
      label: 'left_knee',
      bones: {
        Torso: [-0.22, -0.24, 0],
        UpperArm_L: [-1.15, 0.25, 0.15],
        LowerArm_L: [-1.15, -0.18, -0.1],
        UpperArm_R: [-1.15, -0.25, -0.15],
        LowerArm_R: [-1.15, 0.18, 0.1],
        Thigh_L: [-1.92, 0, -0.06],
        Calf_L: [1.98, 0, 0],
        Thigh_R: [-0.22, -0.1, -0.12],
        Calf_R: [0.36, 0, 0.08],
      },
    };
  }

  if (m.id === 'crouch_k') {
    const isRight = f.activeStrikeVariant % 2 === 0;
    return {
      weight,
      label: isRight ? 'right_sweep' : 'left_sweep',
      bones: isRight
        ? {
            Torso: [-0.32, 0.38, 0.12],
            Thigh_R: [-1.12, -0.48, 0.38],
            Calf_R: [0.08, 0, 0],
            Thigh_L: [-0.95, 0.15, 0.18],
            Calf_L: [1.55, 0, -0.1],
          }
        : {
            Torso: [-0.32, -0.38, -0.12],
            Thigh_L: [-1.12, 0.48, -0.38],
            Calf_L: [0.08, 0, 0],
            Thigh_R: [-0.95, -0.15, -0.18],
            Calf_R: [1.55, 0, 0.1],
          },
    };
  }

  return null;
}

interface LoadedGlbTemplate {
  scene: THREE.Object3D;
  clips: Partial<Record<GlbClipName, THREE.AnimationClip>>;
  rawMinY: number;
  rawHeight: number;
}

const CLIP_NAME_LOOKUP: Record<string, GlbClipName> = {
  idle: 'Idle',
  walk: 'Walk',
  run: 'Run',
  jump: 'Jump',
  punch: 'Punch',
  uppercut: 'Uppercut',
  kick: 'Kick',
  roundhouse: 'Roundhouse',
  karate: 'Karate',
  combo: 'Combo',
  roll: 'Roll',
  somersault: 'Somersault',
  guard: 'Guard',
};

const templateCache = new Map<CharacterId, Promise<LoadedGlbTemplate | null>>();
let sharedGltfLoader: GLTFLoader | null = null;

function computeTemplateBounds(
  charId: CharacterId,
  scene: THREE.Object3D
): { minY: number; height: number } {
  scene.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(scene);
  if (!box.isEmpty()) {
    const h = box.max.y - box.min.y;
    if (Number.isFinite(h) && h > 0.25 && h < 20) {
      return { minY: box.min.y, height: h };
    }
  }
  return KNOWN_RAW_BOUNDS[charId] ?? { minY: 0, height: 1.8 };
}

export function preloadGlbCharacter(charId: CharacterId): Promise<LoadedGlbTemplate | null> {
  const url = GLB_CHARACTER_PATHS[charId];
  if (!url || typeof window === 'undefined') {
    return Promise.resolve(null);
  }
  const existing = templateCache.get(charId);
  if (existing) return existing;

  if (!sharedGltfLoader) {
    sharedGltfLoader = new GLTFLoader();
  }

  const promise = sharedGltfLoader
    .loadAsync(url)
    .then((gltf) => {
      const clips: Partial<Record<GlbClipName, THREE.AnimationClip>> = {};
      for (const clip of gltf.animations) {
        const key = CLIP_NAME_LOOKUP[clip.name.trim().toLowerCase()];
        if (key) {
          clips[key] = clip;
        }
      }
      const bounds = computeTemplateBounds(charId, gltf.scene);
      return {
        scene: gltf.scene,
        clips,
        rawMinY: bounds.minY,
        rawHeight: bounds.height,
      };
    })
    .catch((err) => {
      console.error(`Failed to load GLB character '${charId}' from ${url}:`, err);
      templateCache.delete(charId);
      return null;
    });

  templateCache.set(charId, promise);
  return promise;
}

export function preloadAllGlbCharacters(): void {
  if (typeof window === 'undefined') return;
  for (const cid of Object.keys(GLB_CHARACTER_PATHS) as CharacterId[]) {
    void preloadGlbCharacter(cid);
  }
}

export interface GlbRigController {
  charId: CharacterId;
  holder: THREE.Group;
  spinPivot: THREE.Group;
  mixer: THREE.AnimationMixer | null;
  actions: Partial<Record<GlbClipName, THREE.AnimationAction>>;
  activeAction: THREE.AnimationAction | null;
  activeClip: GlbClipName | null;
  activeAttackToken: string;
  lastMoveTimer: number;
  lastAnimTime: number;
  smoothedTilt: number;
  smoothedLift: number;
  smoothedCrouchScaleY: number;
  lastUpdateStamp: number;
  loaded: boolean;
  disposed: boolean;
  bones: Partial<Record<GlbBoneName, THREE.Object3D>>;
  dnanBones: Partial<Record<DnanBoneName, THREE.Object3D>>;
  baseNodePositions: Partial<Record<DnanBoneName, [number, number, number]>>;
  headSpring: DnanHeadSpringState;
  materials: THREE.MeshStandardMaterial[];
  baseEmissives: Array<{ color: number; intensity: number }>;
  disposables: Array<{ dispose: () => void }>;
}

const BONE_NAMES: ReadonlyArray<GlbBoneName> = [
  'Torso',
  'UpperArm_L',
  'LowerArm_L',
  'UpperArm_R',
  'LowerArm_R',
  'Thigh_L',
  'Calf_L',
  'Thigh_R',
  'Calf_R',
];

const DNAN_BONE_NAMES: ReadonlySet<DnanBoneName> = new Set<DnanBoneName>([
  'Root_Pelvis',
  'Abdomen',
  'Torso',
  'Neck',
  'Head',
  'Shoulder_L',
  'UpperArm_L',
  'LowerArm_L',
  'Wrist_L',
  'Fist_L',
  'Fingers_L',
  'Shoulder_R',
  'UpperArm_R',
  'LowerArm_R',
  'Wrist_R',
  'Fist_R',
  'Fingers_R',
  'Thigh_L',
  'Calf_L',
  'Ankle_L',
  'Thigh_R',
  'Calf_R',
  'Ankle_R',
]);

function attachTemplateToController(ctrl: GlbRigController, template: LoadedGlbTemplate): void {
  if (ctrl.disposed) return;

  const clone = SkeletonUtils.clone(template.scene);
  // GLB models face +Z; game characters face +X in local fighter space
  clone.rotation.y = Math.PI / 2;

  const targetHeight = CHARACTERS[ctrl.charId].standingHeight;
  const spinCenterY = targetHeight * 0.44;
  ctrl.spinPivot.position.set(0, spinCenterY, 0);

  const modelWrap = new THREE.Group();
  const scale = targetHeight / Math.max(0.1, template.rawHeight);
  modelWrap.scale.setScalar(scale);
  modelWrap.position.set(0, -spinCenterY - template.rawMinY * scale, 0);
  modelWrap.add(clone);

  clone.traverse((obj) => {
    if (BONE_NAMES.includes(obj.name as GlbBoneName)) {
      ctrl.bones[obj.name as GlbBoneName] = obj;
    }
    if (DNAN_BONE_NAMES.has(obj.name as DnanBoneName)) {
      const bName = obj.name as DnanBoneName;
      ctrl.dnanBones[bName] = obj;
      ctrl.baseNodePositions[bName] = [obj.position.x, obj.position.y, obj.position.z];
    }
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.frustumCulled = false;
    mesh.castShadow = false;
    mesh.receiveShadow = false;

    const cloneMat = (m: THREE.Material): THREE.Material => {
      const cloned = m.clone();
      if ((cloned as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
        const std = cloned as THREE.MeshStandardMaterial;
        std.envMapIntensity = 0.55;
        ctrl.materials.push(std);
        ctrl.baseEmissives.push({
          color: std.emissive.getHex(),
          intensity: std.emissiveIntensity,
        });
      }
      ctrl.disposables.push(cloned);
      return cloned;
    };

    if (Array.isArray(mesh.material)) {
      mesh.material = mesh.material.map(cloneMat);
    } else if (mesh.material) {
      mesh.material = cloneMat(mesh.material);
    }
  });

  const mixer = new THREE.AnimationMixer(clone);
  ctrl.mixer = mixer;
  for (const [clipName, clip] of Object.entries(template.clips) as Array<
    [GlbClipName, THREE.AnimationClip | undefined]
  >) {
    if (!clip) continue;
    ctrl.actions[clipName] = mixer.clipAction(clip);
  }

  const idle = ctrl.actions.Idle || Object.values(ctrl.actions)[0] || null;
  if (idle) {
    idle.setLoop(THREE.LoopRepeat, Infinity);
    idle.play();
    ctrl.activeAction = idle;
    ctrl.activeClip = 'Idle';
    mixer.update(0);
  }

  ctrl.spinPivot.add(modelWrap);
  ctrl.loaded = true;
}

export function createGlbRigController(
  charId: CharacterId,
  bodyPivot: THREE.Group
): GlbRigController {
  const holder = new THREE.Group();
  const spinPivot = new THREE.Group();
  holder.add(spinPivot);
  bodyPivot.add(holder);

  const ctrl: GlbRigController = {
    charId,
    holder,
    spinPivot,
    mixer: null,
    actions: {},
    activeAction: null,
    activeClip: null,
    activeAttackToken: '',
    lastMoveTimer: 0,
    lastAnimTime: -1,
    smoothedTilt: 0,
    smoothedLift: 0,
    smoothedCrouchScaleY: 1,
    lastUpdateStamp: -1,
    loaded: false,
    disposed: false,
    bones: {},
    dnanBones: {},
    baseNodePositions: {},
    headSpring: createDnanHeadSpringState(),
    materials: [],
    baseEmissives: [],
    disposables: [],
  };

  void preloadGlbCharacter(charId).then((tpl) => {
    if (tpl && !ctrl.disposed) {
      attachTemplateToController(ctrl, tpl);
    }
  });

  return ctrl;
}

export function updateGlbRigController(
  ctrl: GlbRigController,
  bodyPivot: THREE.Group,
  f: FighterRuntime,
  elapsedTime: number,
  overrideYaw?: number
): void {
  const baseYaw = f.facing >= 0 ? -0.22 : Math.PI + 0.22;
  const blockYawOffset = f.state === 'block' ? (f.facing >= 0 ? -0.34 : 0.34) : 0;
  const targetYaw = overrideYaw !== undefined ? overrideYaw : baseYaw + blockYawOffset;
  bodyPivot.rotation.y = targetYaw;

  const wallDt =
    ctrl.lastUpdateStamp >= 0 && elapsedTime >= ctrl.lastUpdateStamp
      ? Math.min(0.05, Math.max(0.001, elapsedTime - ctrl.lastUpdateStamp))
      : 0.016;
  ctrl.lastUpdateStamp = elapsedTime;

  // Outer procedural tilt & crouch compression for knockdown/KO/hitstun/crouch/block
  let targetTilt = 0;
  let targetLift = 0;
  let targetScaleY = f.squashY;

  if (f.state === 'knockdown' || f.state === 'ko') {
    targetTilt = 1.48;
    targetLift = 14;
  } else if (f.state === 'hitstun' || f.state === 'burnout') {
    targetTilt = 0.26;
  } else if (f.state === 'block') {
    // Athletic forward guard brace & shock compression when hit lands on block
    targetTilt = f.hitFlashTimer > 0 ? 0.08 : -0.07;
    targetLift = f.hitFlashTimer > 0 ? -9 : -6;
    targetScaleY = f.squashY * (f.hitFlashTimer > 0 ? 0.88 : 0.92);
  } else if (f.state === 'dash') {
    targetTilt = -0.18;
  } else if (f.state === 'backstep') {
    targetTilt = 0.16;
  } else if (f.state === 'crouch' || f.currentMove?.id === 'crouch_p' || f.currentMove?.id === 'crouch_k') {
    targetScaleY = f.squashY * 0.72;
  }

  const isSnap =
    f.state === 'knockdown' || f.state === 'ko' || f.state === 'hitstun' || f.state === 'attack';
  ctrl.smoothedTilt = damp(ctrl.smoothedTilt, targetTilt, isSnap ? 24 : 18, wallDt);
  ctrl.smoothedLift = damp(ctrl.smoothedLift, targetLift, isSnap ? 24 : 18, wallDt);
  ctrl.smoothedCrouchScaleY = damp(ctrl.smoothedCrouchScaleY, targetScaleY, 20, wallDt);

  bodyPivot.rotation.z = ctrl.smoothedTilt;
  bodyPivot.position.y = ctrl.smoothedLift;
  bodyPivot.scale.set(f.squashX, ctrl.smoothedCrouchScaleY, 1);

  const procTx = computeGlbProceduralTransform(f);
  ctrl.spinPivot.rotation.set(procTx.spinX, procTx.spinY, procTx.spinZ);
  ctrl.spinPivot.scale.set(procTx.scaleX, procTx.scaleY, 1);
  ctrl.holder.position.set(procTx.holderX, procTx.holderY, 0);

  // White emissive hit-flash feedback matching doodle hit feel
  const flashing = f.hitFlashTimer > 0;
  for (let i = 0; i < ctrl.materials.length; i++) {
    const mat = ctrl.materials[i];
    const base = ctrl.baseEmissives[i];
    if (flashing) {
      mat.emissive.setHex(0xffffff);
      mat.emissiveIntensity = 0.65;
    } else {
      mat.emissive.setHex(base.color);
      mat.emissiveIntensity = base.intensity;
    }
  }

  if (!ctrl.mixer || !ctrl.loaded) {
    ctrl.lastAnimTime = f.animTime;
    ctrl.lastMoveTimer = f.moveTimer;
    return;
  }

  // Advance mixer strictly by f.animTime delta so hitstop freezes frame & slow-mo scales naturally
  let simDt = 0;
  if (ctrl.lastAnimTime < 0 || f.animTime < ctrl.lastAnimTime) {
    simDt = 0.016;
  } else {
    simDt = Math.min(0.05, f.animTime - ctrl.lastAnimTime);
  }
  ctrl.lastAnimTime = f.animTime;

  const directive = resolveGlbAnimationDirective(f);
  const desiredAction = ctrl.actions[directive.clip] || ctrl.actions.Idle || null;

  const attackRestarted =
    directive.attackToken !== '' &&
    (directive.attackToken !== ctrl.activeAttackToken ||
      (f.state === 'attack' && f.moveTimer < ctrl.lastMoveTimer - 0.02));
  ctrl.lastMoveTimer = f.moveTimer;

  if (desiredAction && (desiredAction !== ctrl.activeAction || attackRestarted)) {
    const prev = ctrl.activeAction;
    if (directive.loop) {
      desiredAction.setLoop(THREE.LoopRepeat, Infinity);
      desiredAction.clampWhenFinished = false;
    } else {
      desiredAction.setLoop(THREE.LoopOnce, 1);
      desiredAction.clampWhenFinished = true;
    }
    desiredAction.enabled = true;
    desiredAction.setEffectiveWeight(1);
    desiredAction.setEffectiveTimeScale(directive.timeScale);
    desiredAction.reset().play();

    if (prev && prev !== desiredAction) {
      const fadeDur = directive.clip === 'Idle' || directive.clip === 'Walk' ? 0.14 : 0.055;
      desiredAction.crossFadeFrom(prev, fadeDur, false);
    }

    ctrl.activeAction = desiredAction;
    ctrl.activeClip = directive.clip;
    ctrl.activeAttackToken = directive.attackToken;
  } else if (ctrl.activeAction) {
    ctrl.activeAction.setEffectiveTimeScale(directive.timeScale);
  }

  if (simDt > 0) {
    ctrl.mixer.update(simDt);
  }

  if (ctrl.charId === 'dnan') {
    const dnanPose = computeDnanProceduralPose(f);
    if (simDt > 0) {
      stepDnanHeadSpring(ctrl.headSpring, f, dnanPose.headDrive, simDt);
    }

    if (dnanPose.weight > 0.01) {
      for (const [boneName, euler] of Object.entries(dnanPose.bones) as Array<
        [DnanBoneName, [number, number, number] | undefined]
      >) {
        if (!euler) continue;
        const bone = ctrl.dnanBones[boneName];
        if (!bone) continue;
        overlayEuler.set(euler[0], euler[1], euler[2], 'XYZ');
        overlayQuat.setFromEuler(overlayEuler);
        bone.quaternion.slerp(overlayQuat, dnanPose.weight);
      }
    }

    const pelvis = ctrl.dnanBones.Root_Pelvis;
    const basePelvis = ctrl.baseNodePositions.Root_Pelvis;
    if (pelvis && basePelvis) {
      pelvis.position.set(
        basePelvis[0] + dnanPose.pelvisOffsetX,
        basePelvis[1] + dnanPose.pelvisOffsetY,
        basePelvis[2] + dnanPose.pelvisOffsetZ
      );
    }

    // Pivot giant head at bottom-center neck cavity right above shoulders via spring-damper physics.
    // The giant head stays 100% rigid (scale = 1); flexibility lives strictly at the neck/shoulder seam!
    const junction = computeDnanNeckJunctionDeform(ctrl.headSpring, dnanPose);
    const torsoNode = ctrl.dnanBones.Torso;
    const baseTorso = ctrl.baseNodePositions.Torso;
    if (torsoNode && baseTorso) {
      torsoNode.position.set(baseTorso[0], baseTorso[1] + junction.torsoDipY, baseTorso[2]);
    }

    const shL = ctrl.dnanBones.Shoulder_L;
    const baseShL = ctrl.baseNodePositions.Shoulder_L;
    if (shL && baseShL) {
      shL.position.set(
        baseShL[0] + junction.shoulderSpreadX,
        baseShL[1] + junction.shoulderDipY,
        baseShL[2]
      );
      overlayEuler.set(0, 0, junction.shoulderRollZ, 'XYZ');
      overlayQuat.setFromEuler(overlayEuler);
      shL.quaternion.multiply(overlayQuat);
    }
    const shR = ctrl.dnanBones.Shoulder_R;
    const baseShR = ctrl.baseNodePositions.Shoulder_R;
    if (shR && baseShR) {
      shR.position.set(
        baseShR[0] - junction.shoulderSpreadX,
        baseShR[1] + junction.shoulderDipY,
        baseShR[2]
      );
      overlayEuler.set(0, 0, -junction.shoulderRollZ, 'XYZ');
      overlayQuat.setFromEuler(overlayEuler);
      shR.quaternion.multiply(overlayQuat);
    }

    const neck = ctrl.dnanBones.Neck;
    const baseNeck = ctrl.baseNodePositions.Neck;
    if (neck) {
      overlayEuler.set(
        ctrl.headSpring.pitch,
        ctrl.headSpring.yaw,
        ctrl.headSpring.roll,
        'XYZ'
      );
      overlayQuat.setFromEuler(overlayEuler);
      neck.quaternion.slerp(overlayQuat, 0.94);
      neck.scale.set(junction.neckScaleXZ, junction.neckScaleY, junction.neckScaleXZ);
      if (baseNeck) {
        neck.position.set(
          baseNeck[0] + junction.neckOffsetX,
          baseNeck[1] + junction.neckOffsetY,
          baseNeck[2] + junction.neckOffsetZ
        );
      }
    }
    const headNode = ctrl.dnanBones.Head;
    const baseHead = ctrl.baseNodePositions.Head;
    if (headNode) {
      headNode.scale.set(junction.headScaleXZ, junction.headScaleY, junction.headScaleXZ);
      if (baseHead) {
        headNode.position.set(
          baseHead[0],
          baseHead[1] + junction.headOffsetY,
          baseHead[2]
        );
      }
    }
  }

  const overlay = computeGlbUnarmedBoneOverlay(f);
  if (overlay) {
    for (const [boneName, euler] of Object.entries(overlay.bones) as Array<
      [GlbBoneName, [number, number, number] | undefined]
    >) {
      if (!euler) continue;
      const bone = ctrl.bones[boneName];
      if (!bone) continue;
      overlayEuler.set(euler[0], euler[1], euler[2], 'XYZ');
      overlayQuat.setFromEuler(overlayEuler);
      bone.quaternion.slerp(overlayQuat, overlay.weight);
    }
  }
}

const overlayEuler = new THREE.Euler();
const overlayQuat = new THREE.Quaternion();

export function disposeGlbRigController(ctrl: GlbRigController): void {
  ctrl.disposed = true;
  if (ctrl.mixer) {
    ctrl.mixer.stopAllAction();
  }
  for (const d of ctrl.disposables) {
    d.dispose();
  }
  ctrl.materials.length = 0;
  ctrl.baseEmissives.length = 0;
  ctrl.disposables.length = 0;
}
