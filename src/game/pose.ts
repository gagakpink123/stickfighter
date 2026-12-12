import { clamp } from './math3d';
import { FighterRuntime } from './types';

export interface PoseAngles {
  torsoLean: number;
  torsoTwist: number;
  hipDrop: number;
  hipSway: number;
  headNod: number;
  armFrontUpper: number;
  armFrontFore: number;
  armBackUpper: number;
  armBackFore: number;
  legFrontUpper: number;
  legFrontLower: number;
  legBackUpper: number;
  legBackLower: number;
  footFront: number;
  footBack: number;
  bodyTilt: number;
  bodyLift: number;
  bodyYaw: number;
  bodyReachX: number;
  shoulderTilt: number;
  weaponReach: number;
  weaponAngle: number;
}

function easeOutCubic(x: number): number {
  const t = clamp(x, 0, 1);
  return 1 - Math.pow(1 - t, 3);
}

function easeInOutQuad(x: number): number {
  const t = clamp(x, 0, 1);
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
}

export function computeFighterPose(f: FighterRuntime): PoseAngles {
  const t = f.animTime;
  const pose: PoseAngles = {
    torsoLean: 0.09,
    torsoTwist: 0.16,
    hipDrop: 3,
    hipSway: 0,
    headNod: -0.02,
    armFrontUpper: 0.72,
    armFrontFore: 1.38,
    armBackUpper: 0.18,
    armBackFore: 1.62,
    legFrontUpper: 0.28,
    legFrontLower: -0.32,
    legBackUpper: -0.3,
    legBackLower: -0.22,
    footFront: 0.06,
    footBack: 0.08,
    bodyTilt: 0,
    bodyLift: 0,
    bodyYaw: 0,
    bodyReachX: 0,
    shoulderTilt: 0,
    weaponReach: 0,
    weaponAngle: 0,
  };

  if (f.state === 'idle') {
    const breath = Math.sin(t * 4.2);
    const bounce = Math.sin(t * 8.4);
    pose.hipDrop = 4.5 + breath * 2.6 + bounce * 0.9;
    pose.hipSway = Math.sin(t * 2.1) * 0.045;
    pose.torsoLean = 0.09 + breath * 0.03;
    pose.torsoTwist = -0.14 + Math.sin(t * 2.1) * 0.055;
    pose.shoulderTilt = Math.cos(t * 2.1) * 0.035;
    pose.headNod = -0.03 - breath * 0.04;
    pose.armFrontUpper = 0.74 + breath * 0.075;
    pose.armFrontFore = 1.48 - breath * 0.06;
    pose.armBackUpper = 0.16 - breath * 0.06;
    pose.armBackFore = 1.66 + breath * 0.05;
    pose.legFrontUpper = 0.3 + breath * 0.03;
    pose.legFrontLower = -0.35 - breath * 0.045;
    pose.legBackUpper = -0.32 - breath * 0.025;
    pose.legBackLower = -0.24 - breath * 0.035;
    pose.footFront = 0.08;
    pose.footBack = 0.1;

    if (f.charId === 'adnan') {
      // Lazy slouch with relaxed hands; sleepier in Mode Mager
      pose.torsoLean = f.magerArmorHits > 0 ? 0.22 + breath * 0.03 : 0.14 + breath * 0.03;
      pose.headNod = f.magerArmorHits > 0 ? -0.18 + Math.sin(t * 2.2) * 0.06 : -0.05;
      pose.armFrontUpper = 0.42 + breath * 0.05;
      pose.armFrontFore = 1.02;
      pose.armBackUpper = -0.08;
      pose.armBackFore = 1.24;
    } else if (f.charId === 'tika') {
      // Crisp, intimidating upright martial stance
      pose.torsoLean = 0.06 + breath * 0.025;
      pose.torsoTwist = -0.24 + Math.sin(t * 2.4) * 0.04;
      pose.armFrontUpper = 0.88 + breath * 0.06;
      pose.armFrontFore = 1.62;
      pose.armBackUpper = 0.32;
      pose.armBackFore = 1.82;
    } else if (f.charId === 'dhira') {
      // Hugging book at chest level with cheerful bounce (keeps face clear)
      pose.hipDrop = 3.5 + Math.abs(Math.sin(t * 4.8)) * 3.8;
      pose.armFrontUpper = 0.62 + breath * 0.05;
      pose.armFrontFore = 1.34;
      pose.armBackUpper = 0.42;
      pose.armBackFore = 1.44;
    } else if (f.charId === 'iyen') {
      // Toddler cute side-to-side bounce
      pose.hipSway = Math.sin(t * 4.4) * 0.13;
      pose.shoulderTilt = Math.cos(t * 4.4) * 0.06;
      pose.headNod = Math.sin(t * 3.1) * 0.08;
      pose.armFrontUpper = 0.84 + breath * 0.08;
      pose.armFrontFore = 1.15;
    }
  } else if (f.state === 'walk_fwd' || f.state === 'walk_back') {
    const dir = f.state === 'walk_fwd' ? 1 : -1;
    const s = Math.sin(f.walkPhase);
    const c = Math.cos(f.walkPhase);
    pose.hipDrop = 5 + Math.abs(s) * 4.8;
    pose.hipSway = c * 0.075;
    pose.shoulderTilt = s * 0.055 * dir;
    pose.bodyReachX = Math.max(0, Math.abs(s)) * 2.5 * dir;
    pose.torsoLean = dir > 0 ? 0.16 + Math.abs(c) * 0.045 : 0.04;
    pose.torsoTwist = -0.14 - s * 0.28 * dir;
    pose.headNod = -0.04 + Math.abs(s) * 0.035;

    pose.legFrontUpper = s * 0.62 * dir;
    const frontSwing = Math.max(0, c * dir);
    pose.legFrontLower = -0.18 - frontSwing * 0.74 - Math.max(0, -s * dir) * 0.24;
    pose.footFront = s * dir > 0 ? 0.24 * s * dir : -0.28 * (-s * dir);

    pose.legBackUpper = -s * 0.62 * dir;
    const backSwing = Math.max(0, -c * dir);
    pose.legBackLower = -0.18 - backSwing * 0.74 - Math.max(0, s * dir) * 0.24;
    pose.footBack = -s * dir > 0 ? 0.24 * (-s * dir) : -0.28 * (s * dir);

    pose.armFrontUpper = 0.62 - s * 0.44 * dir;
    pose.armFrontFore = 1.24 + Math.max(0, -s * dir) * 0.36;
    pose.armBackUpper = 0.14 + s * 0.44 * dir;
    pose.armBackFore = 1.34 + Math.max(0, s * dir) * 0.36;

    if (f.charId === 'adnan') {
      // Lazy sandal-dragging shuffle
      pose.torsoLean = 0.22;
      pose.legFrontUpper = s * 0.42 * dir;
      pose.legFrontLower = -0.2 - frontSwing * 0.36;
      pose.legBackUpper = -s * 0.42 * dir;
      pose.legBackLower = -0.2 - backSwing * 0.36;
    } else if (f.charId === 'dhira') {
      // Cheerful book-hug stroll
      pose.armFrontUpper = 0.88;
      pose.armFrontFore = 1.62;
      pose.hipSway = c * 0.12;
    } else if (f.charId === 'iyen') {
      // Toddler waddle
      pose.hipSway = c * 0.17;
      pose.armFrontUpper = 0.94 + s * 0.34;
      pose.armBackUpper = -0.74 - s * 0.34;
    }
  } else if (f.state === 'dash') {
    const s = Math.sin(f.walkPhase * 1.45);
    pose.bodyReachX = 9;
    if (f.charId === 'adnan') {
      // Stumble sprint forward
      pose.torsoLean = 0.5;
      pose.shoulderTilt = 0.08;
      pose.hipDrop = 16;
      pose.armFrontUpper = 1.22;
      pose.armFrontFore = 1.15;
      pose.armBackUpper = -0.88;
      pose.armBackFore = 0.65;
      pose.legFrontUpper = 0.68;
      pose.legFrontLower = -0.84;
      pose.legBackUpper = -0.72;
    } else if (f.charId === 'iyen') {
      // Fast toddler crawl / low scurry!
      pose.hipDrop = 34;
      pose.torsoLean = 0.96;
      pose.headNod = 0.42;
      pose.armFrontUpper = 1.24 + s * 0.48;
      pose.armFrontFore = 0.38;
      pose.armBackUpper = 1.12 - s * 0.48;
      pose.legFrontUpper = 0.88 - s * 0.46;
      pose.legFrontLower = -1.38;
      pose.legBackUpper = 0.78 + s * 0.46;
      pose.legBackLower = -1.38;
    } else if (f.charId === 'dhira') {
      // Agile tip-toe dash
      pose.torsoLean = 0.34;
      pose.shoulderTilt = s * 0.07;
      pose.bodyLift = 5 + Math.abs(s) * 5;
      pose.footFront = -0.4;
      pose.footBack = -0.4;
      pose.legFrontUpper = s * 0.72;
      pose.legFrontLower = -0.58;
      pose.legBackUpper = -s * 0.72;
      pose.armFrontUpper = 0.82;
      pose.armFrontFore = 1.55;
    } else {
      // Tika stomping blitz dash
      pose.torsoLean = 0.42;
      pose.torsoTwist = -0.26;
      pose.shoulderTilt = 0.08;
      pose.hipDrop = 12;
      pose.legFrontUpper = s * 0.78;
      pose.legFrontLower = -0.72;
      pose.legBackUpper = -s * 0.78;
      pose.armFrontUpper = 0.9 - s * 0.54;
      pose.armFrontFore = 1.45;
      pose.armBackUpper = -0.45 + s * 0.54;
    }
  } else if (f.state === 'backstep') {
    const arc = Math.sin(clamp(f.dashTimer / 0.26, 0, 1) * Math.PI);
    pose.bodyLift = arc * 22;
    pose.bodyReachX = -5 * arc;
    if (f.charId === 'adnan') {
      pose.torsoLean = 0.06;
      pose.headNod = 0.12;
      pose.armFrontUpper = 1.55;
      pose.armFrontFore = 1.45;
      pose.legFrontUpper = 0.52;
      pose.legFrontLower = -0.82;
      pose.legBackUpper = -0.54;
    } else if (f.charId === 'tika') {
      pose.torsoLean = 0.08;
      pose.torsoTwist = -0.32;
      pose.armFrontUpper = 0.82;
      pose.armFrontFore = 1.85;
      pose.armBackUpper = -0.4;
      pose.armBackFore = 1.65;
      pose.legFrontUpper = 0.62;
      pose.legFrontLower = -0.95;
    } else if (f.charId === 'dhira') {
      pose.torsoLean = 0.04;
      pose.hipSway = 0.16;
      pose.armFrontUpper = 1.75;
      pose.armFrontFore = 1.05;
      pose.legFrontUpper = 0.65;
      pose.legFrontLower = -0.98;
    } else {
      pose.bodyTilt = -0.36 * arc;
      pose.hipDrop = 22;
      pose.legFrontUpper = 1.1;
      pose.legBackUpper = 0.8;
    }
  } else if (f.state === 'crouch') {
    const subtle = Math.sin(t * 4.2) * 1.6;
    pose.hipDrop = 40 + subtle;
    pose.torsoLean = 0.28;
    pose.torsoTwist = -0.22;
    pose.headNod = -0.1;
    pose.legFrontUpper = 0.98;
    pose.legFrontLower = -1.58;
    pose.legBackUpper = 0.56;
    pose.legBackLower = -1.38;
    pose.footFront = 0.24;
    pose.footBack = 0.32;
    pose.armFrontUpper = 0.86;
    pose.armFrontFore = 1.54;
    pose.armBackUpper = 0.52;
    pose.armBackFore = 1.72;

    if (f.charId === 'adnan') {
      pose.torsoLean = 0.32;
      pose.armFrontUpper = 1.05;
      pose.armFrontFore = 0.48;
      pose.weaponReach = 0.6;
      pose.weaponAngle = -1.1;
    } else if (f.charId === 'dhira') {
      pose.hipDrop = 46 + subtle;
      pose.torsoLean = 0.44;
      pose.headNod = -0.2;
    } else if (f.charId === 'iyen') {
      pose.hipDrop = 44 + subtle;
      pose.torsoLean = 0.16;
      pose.legFrontUpper = 1.25;
      pose.legFrontLower = -1.85;
      pose.legBackUpper = 1.15;
      pose.legBackLower = -1.85;
    }
  } else if (f.state === 'jump') {
    const vyNorm = clamp(f.vy / 520, -1, 1);
    if (vyNorm > 0.25) {
      pose.hipDrop = 10;
      pose.torsoLean = 0.18;
      pose.torsoTwist = -0.2;
      pose.headNod = 0.06;
      pose.legFrontUpper = 0.98;
      pose.legFrontLower = -1.42;
      pose.legBackUpper = -0.16;
      pose.legBackLower = -0.86;
      pose.footFront = -0.25;
      pose.footBack = -0.35;
      pose.armFrontUpper = 1.48;
      pose.armFrontFore = 0.75;
      pose.armBackUpper = -0.45;
      pose.armBackFore = 1.05;
    } else if (vyNorm < -0.25) {
      pose.hipDrop = 6;
      pose.torsoLean = 0.22;
      pose.torsoTwist = -0.18;
      pose.headNod = -0.1;
      pose.legFrontUpper = 0.56;
      pose.legFrontLower = -0.66;
      pose.legBackUpper = -0.24;
      pose.legBackLower = -0.54;
      pose.footFront = -0.18;
      pose.footBack = -0.22;
      pose.armFrontUpper = 0.98;
      pose.armFrontFore = 1.12;
      pose.armBackUpper = -0.68;
      pose.armBackFore = 0.95;
    } else {
      pose.hipDrop = 12;
      pose.torsoLean = 0.12;
      pose.legFrontUpper = 0.78;
      pose.legFrontLower = -1.12;
      pose.legBackUpper = 0.1;
      pose.legBackLower = -0.88;
      pose.footFront = -0.2;
      pose.footBack = -0.25;
      pose.armFrontUpper = 1.2;
      pose.armFrontFore = 1.08;
      pose.armBackUpper = -0.52;
    }
  } else if (f.state === 'block') {
    // Natural martial-arts guard: slightly crouched, leaning into brace, side-angled shoulders,
    // chin tucked behind raised vertical forearms + shock absorb compression on impact.
    const absorb = clamp(f.hitFlashTimer / 0.08, 0, 1);
    const breath = Math.sin(t * 5.2);
    pose.hipDrop = 16 + absorb * 5 + breath * 1.0;
    pose.hipSway = -0.05;
    pose.bodyReachX = -5 * absorb;
    pose.torsoLean = 0.18 + absorb * 0.09;
    pose.torsoTwist = -0.44 - absorb * 0.08;
    pose.shoulderTilt = 0.09;
    pose.headNod = -0.16 - absorb * 0.06;
    pose.legFrontUpper = 0.48 + absorb * 0.08;
    pose.legFrontLower = -0.68 - absorb * 0.12;
    pose.legBackUpper = -0.44 - absorb * 0.05;
    pose.legBackLower = -0.42 - absorb * 0.1;
    pose.footFront = 0.18;
    pose.footBack = 0.26;
    pose.armFrontUpper = 0.98 + absorb * 0.14;
    pose.armFrontFore = 2.02 + absorb * 0.16;
    pose.armBackUpper = 0.72 + absorb * 0.12;
    pose.armBackFore = 2.12 + absorb * 0.12;

    if (f.charId === 'adnan') {
      // Two-handed diagonal broom guard stance
      pose.torsoLean = 0.22 + absorb * 0.08;
      pose.torsoTwist = -0.38;
      pose.armFrontUpper = 1.04 + absorb * 0.12;
      pose.armFrontFore = 1.88 + absorb * 0.12;
      pose.armBackUpper = 0.78 + absorb * 0.1;
      pose.armBackFore = 1.98;
      pose.weaponReach = 0.45;
      pose.weaponAngle = -0.58;
    } else if (f.charId === 'tika') {
      // Disciplined peek-a-boo Muay Thai / silat forearm shell
      pose.torsoLean = 0.16 + absorb * 0.08;
      pose.torsoTwist = -0.48;
      pose.armFrontUpper = 1.08 + absorb * 0.12;
      pose.armFrontFore = 2.08 + absorb * 0.14;
      pose.armBackUpper = 0.88 + absorb * 0.12;
      pose.armBackFore = 2.18;
    } else if (f.charId === 'dhira') {
      // Bracing textbook vertically at chest/jaw level with angled side step
      pose.hipDrop = 19 + absorb * 5;
      pose.torsoLean = 0.2 + absorb * 0.08;
      pose.torsoTwist = -0.4;
      pose.armFrontUpper = 1.24 + absorb * 0.12;
      pose.armFrontFore = 1.96;
      pose.armBackUpper = 1.04 + absorb * 0.1;
      pose.armBackFore = 2.02;
    } else if (f.charId === 'iyen') {
      // Compact low turtle shell protecting head
      pose.hipDrop = 30 + absorb * 4;
      pose.torsoLean = 0.26 + absorb * 0.07;
      pose.torsoTwist = -0.32;
      pose.legFrontUpper = 0.78;
      pose.legFrontLower = -1.18;
      pose.legBackUpper = -0.42;
      pose.legBackLower = -0.82;
      pose.armFrontUpper = 1.38 + absorb * 0.1;
      pose.armFrontFore = 2.1;
      pose.armBackUpper = 1.22;
      pose.armBackFore = 2.15;
    }
  } else if (f.state === 'counter_stance') {
    pose.hipDrop = 14;
    pose.hipSway = 0.2;
    pose.torsoLean = -0.06;
    pose.torsoTwist = -0.42;
    pose.headNod = 0.08;
    pose.armFrontUpper = 1.78;
    pose.armFrontFore = 0.95;
    pose.armBackUpper = -0.48;
    pose.armBackFore = 1.48;
    pose.legFrontUpper = 0.48;
    pose.legFrontLower = -0.68;
  } else if (f.state === 'burnout') {
    const pant = Math.sin(t * 11);
    pose.hipDrop = 18 + pant * 2.8;
    pose.torsoLean = 0.34 + pant * 0.04;
    pose.headNod = -0.28 + pant * 0.06;
    pose.armFrontUpper = f.charId === 'adnan' ? -0.32 : -0.38;
    pose.armFrontFore = 1.75;
    pose.armBackUpper = -0.48;
    pose.armBackFore = 1.75;
  } else if (f.state === 'tantrum') {
    const wail = Math.sin(t * 22);
    pose.hipDrop = 44;
    pose.torsoLean = -0.22 + wail * 0.14;
    pose.headNod = 0.36;
    pose.armFrontUpper = 2.0 + wail * 0.55;
    pose.armFrontFore = 0.4;
    pose.armBackUpper = -1.9 - wail * 0.55;
    pose.armBackFore = -0.4;
    pose.legFrontUpper = 1.35 + wail * 0.2;
    pose.legFrontLower = -0.2;
    pose.legBackUpper = 1.2 - wail * 0.2;
    pose.legBackLower = -0.2;
  } else if (f.state === 'hitstun') {
    if (f.coughTimer > 0) {
      const cough = Math.sin(t * 24);
      pose.torsoLean = 0.28 + cough * 0.12;
      pose.headNod = -0.32 + cough * 0.16;
      pose.armFrontUpper = 1.35;
      pose.armFrontFore = 1.55;
    } else {
      const recoil = Math.min(1, f.animTime * 9);
      pose.torsoLean = -0.4 * recoil;
      pose.headNod = -0.3 * recoil;
      pose.bodyReachX = -6 * recoil;
      pose.hipDrop = 8;
      pose.armFrontUpper = -0.45;
      pose.armFrontFore = 0.48;
      pose.armBackUpper = -0.75;
      pose.legFrontUpper = 0.38;
      pose.legFrontLower = -0.36;
    }
  } else if (f.state === 'knockdown' || f.state === 'ko') {
    pose.bodyTilt = -1.46;
    pose.hipDrop = 16;
    pose.headNod = -0.2;
    pose.armFrontUpper = -0.52;
    pose.armFrontFore = 0.35;
    pose.armBackUpper = 0.88;
    pose.legFrontUpper = 0.26;
    pose.legFrontLower = -0.22;
    pose.legBackUpper = -0.22;
    pose.legBackLower = -0.18;
  } else if (f.state === 'wakeup') {
    const upProg = clamp(1 - f.stateTimer / (f.charId === 'adnan' ? 0.44 : 0.36), 0, 1);
    const e = easeInOutQuad(upProg);
    if (f.backRiseActive && f.charId === 'dhira') {
      pose.bodyTilt = -Math.PI * 2 * (1 - e);
      pose.bodyLift = Math.sin(e * Math.PI) * 26;
      pose.hipDrop = 24 * (1 - e) + 4;
      pose.armFrontUpper = 2.05;
      pose.armFrontFore = 1.55;
    } else {
      pose.bodyTilt = -0.65 * (1 - e);
      pose.hipDrop = 34 * (1 - e) + 6;
      pose.torsoLean = 0.35 * (1 - e) + 0.09 * e;
      pose.legFrontUpper = 0.78 * (1 - e) + 0.28 * e;
      pose.legFrontLower = -1.25 * (1 - e) - 0.3 * e;
      pose.armFrontUpper = 0.45 + (1 - e) * 0.4;
      pose.armBackUpper = -0.25;
    }
  } else if (f.state === 'victory') {
    if (f.charId === 'adnan') {
      const groove = Math.sin(t * 7.4);
      const stepAlt = Math.sin(t * 3.7);
      pose.hipDrop = 10 + Math.abs(groove) * 12;
      pose.hipSway = groove * 0.42;
      pose.torsoLean = Math.sin(t * 3.7) * 0.24;
      pose.torsoTwist = Math.sin(t * 5.2) * 0.56;
      pose.headNod = groove * 0.22;
      pose.armFrontUpper = 1.5 + groove * 1.05;
      pose.armFrontFore = 0.85 + Math.cos(t * 14.8) * 0.62;
      pose.armBackUpper = -1.1 + Math.cos(t * 7.4) * 1.05;
      pose.armBackFore = 1.1 + Math.sin(t * 14.8) * 0.62;
      pose.legFrontUpper = 0.28 + Math.max(0, stepAlt) * 0.68;
      pose.legFrontLower = -0.34 - Math.max(0, stepAlt) * 0.72;
      pose.legBackUpper = -0.26 + Math.max(0, -stepAlt) * 0.68;
      pose.legBackLower = -0.24 - Math.max(0, -stepAlt) * 0.72;
      pose.footFront = Math.sin(t * 7.4) * 0.24;
      pose.footBack = -Math.sin(t * 7.4) * 0.24;
      pose.weaponReach = 1;
      pose.weaponAngle = Math.sin(t * 9.5) * 0.65;
    } else if (f.charId === 'tika') {
      const breath = Math.sin(t * 2.8);
      pose.bodyYaw = t * 4.6;
      pose.bodyLift = 4 + Math.abs(Math.sin(t * 2.3)) * 5;
      pose.hipDrop = 2;
      pose.torsoLean = -0.05;
      pose.torsoTwist = 0.08 * breath;
      pose.headNod = 0.06 + breath * 0.05;
      pose.armFrontUpper = 2.24 + breath * 0.16;
      pose.armFrontFore = 0.68;
      pose.armBackUpper = -2.24 - breath * 0.16;
      pose.armBackFore = -0.68;
      pose.legFrontUpper = 0.84;
      pose.legFrontLower = -1.48;
      pose.footFront = -0.46;
      pose.legBackUpper = -0.06;
      pose.legBackLower = -0.08;
      pose.footBack = -0.42;
    } else if (f.charId === 'dhira') {
      const cycleRate = 0.92;
      const totalCycles = Math.floor(t * cycleRate);
      const cyc = (t * cycleRate) % 1;
      if (cyc < 0.15) {
        const prep = cyc / 0.15;
        pose.hipDrop = 34 * prep;
        pose.torsoLean = 0.36 * prep;
        pose.bodyTilt = totalCycles * Math.PI * 2;
        pose.bodyLift = 0;
        pose.legFrontUpper = 0.85 * prep;
        pose.legFrontLower = -1.45 * prep;
        pose.legBackUpper = 0.65 * prep;
        pose.legBackLower = -1.35 * prep;
        pose.armFrontUpper = 0.85;
        pose.armBackUpper = -0.55;
      } else if (cyc < 0.82) {
        const flipProg = (cyc - 0.15) / 0.67;
        const flipEase = easeInOutQuad(flipProg);
        const airArc = Math.sin(flipProg * Math.PI);
        pose.bodyTilt = (totalCycles + flipEase) * Math.PI * 2;
        pose.bodyLift = airArc * 68;
        pose.hipDrop = 18;
        pose.torsoLean = 0.32;
        pose.armFrontUpper = 1.15;
        pose.armFrontFore = 1.48;
        pose.armBackUpper = 0.95;
        pose.armBackFore = 1.48;
        pose.legFrontUpper = 1.45;
        pose.legFrontLower = -2.05;
        pose.legBackUpper = 1.28;
        pose.legBackLower = -1.98;
      } else {
        const landProg = (cyc - 0.82) / 0.18;
        const rebound = Math.sin(landProg * Math.PI);
        pose.bodyTilt = (totalCycles + 1) * Math.PI * 2;
        pose.bodyLift = 0;
        pose.hipDrop = 16 * rebound + 4;
        pose.torsoLean = -0.06;
        pose.armFrontUpper = 2.45;
        pose.armFrontFore = 0.2;
        pose.armBackUpper = -2.25;
        pose.armBackFore = -0.2;
      }
    } else {
      const hopCycle = (t * 2.15) % 1;
      if (hopCycle < 0.2) {
        const sq = hopCycle / 0.2;
        pose.bodyLift = 0;
        pose.hipDrop = 16 * Math.sin(sq * Math.PI * 0.5);
        pose.torsoLean = 0.16;
        pose.legFrontUpper = 0.68;
        pose.legFrontLower = -1.15;
        pose.legBackUpper = 0.38;
        pose.legBackLower = -0.95;
        pose.armFrontUpper = 0.4;
        pose.armBackUpper = -0.4;
      } else if (hopCycle < 0.84) {
        const airProg = (hopCycle - 0.2) / 0.64;
        const arc = Math.sin(airProg * Math.PI);
        pose.bodyLift = arc * 64;
        pose.hipDrop = 4;
        pose.torsoLean = -0.06;
        pose.bodyTilt = Math.sin(t * 4.5) * 0.08;
        pose.headNod = Math.sin(t * 12) * 0.14;
        pose.armFrontUpper = 2.38 + Math.sin(t * 14) * 0.34;
        pose.armFrontFore = 0.35;
        pose.armBackUpper = -2.28 - Math.sin(t * 14) * 0.34;
        pose.armBackFore = -0.35;
        pose.legFrontUpper = 0.85 * arc + 0.2;
        pose.legFrontLower = -1.25 * arc - 0.2;
        pose.legBackUpper = -0.22 + 0.45 * arc;
        pose.legBackLower = -0.82 * arc - 0.2;
      } else {
        const land = (hopCycle - 0.84) / 0.16;
        pose.bodyLift = 0;
        pose.hipDrop = 14 * (1 - land);
        pose.armFrontUpper = 1.9;
        pose.armBackUpper = -1.9;
      }
    }
  } else if (f.state === 'attack' && f.currentMove) {
    const m = f.currentMove;
    const total = Math.max(0.01, m.startup + m.active + m.recovery);
    const p = Math.min(1, f.moveTimer / total);
    const windup = clamp(f.moveTimer / Math.max(0.01, m.startup), 0, 1);
    const inStartup = f.moveTimer < m.startup;
    const activeMid = f.moveTimer >= m.startup && f.moveTimer <= m.startup + m.active;
    const recProg = clamp((f.moveTimer - m.startup - m.active) / Math.max(0.01, m.recovery), 0, 1);

    // 3-phase envelope: coil back -> snap explosion -> weighted follow-through recovery
    const coil = inStartup ? Math.sin(windup * Math.PI) : 0;
    const ext = activeMid
      ? 1
      : inStartup
        ? windup > 0.72
          ? easeOutCubic((windup - 0.72) / 0.28) * 0.45
          : 0
        : 1 - easeInOutQuad(recProg);

    pose.hipDrop = 7 * ext + 4 * coil;
    pose.legFrontUpper = 0.42 * ext + 0.24 * (1 - ext);
    pose.legFrontLower = -0.48 * ext - 0.26 * (1 - ext);
    pose.legBackUpper = -0.44 * ext - 0.22 * (1 - ext);
    pose.legBackLower = -0.22 * ext - 0.18 * (1 - ext);
    pose.footFront = 0.14 * ext;
    pose.footBack = 0.2 * ext;

    if (m.id === 'throw') {
      pose.bodyReachX = 20 * ext - 6 * coil;
      pose.torsoLean = 0.36 * ext - 0.16 * coil;
      pose.torsoTwist = p > 0.52 ? -0.65 * (1 - recProg) : 0.38 * ext;
      pose.shoulderTilt = 0.1 * ext;
      pose.armFrontUpper = 1.62 * ext + 0.35 * (1 - ext);
      pose.armFrontFore = 0.22 + (1 - ext) * 1.1;
      pose.armBackUpper = 1.44 * ext + 0.2 * (1 - ext);
      pose.armBackFore = 0.26 + (1 - ext) * 1.1;
      pose.weaponReach = ext;
    } else if (m.id === 'p1' || m.id === 'p2' || m.id === 'p3' || m.id === 'crouch_p' || m.id === 'air_p') {
      const isCross = m.id === 'p2';
      const isHeavy = m.id === 'p3' || m.isOverhead;
      const lungeDrive = isHeavy ? 17 : isCross ? 16 : 14;
      pose.bodyReachX = lungeDrive * ext - 5 * coil;
      if (m.id === 'crouch_p') {
        pose.hipDrop = 40;
        pose.legFrontUpper = 0.98;
        pose.legFrontLower = -1.58;
      }
      pose.torsoTwist = (isCross ? -0.78 : 0.74) * ext + (isCross ? 0.36 : -0.34) * coil;
      pose.shoulderTilt = (isCross ? -0.1 : 0.12) * ext;
      pose.torsoLean = (isHeavy ? 0.3 : 0.24) * ext - 0.1 * coil;
      pose.headNod = f.charId === 'adnan' && m.id === 'p1' ? -0.26 : -0.08 * ext;
      if (isCross) {
        // Rear power cross with lead hand guarding jaw
        pose.armBackUpper = (1.64 + pose.torsoLean * 0.7) * ext + 0.18 * (1 - ext);
        pose.armBackFore = 0.05 + (1 - ext) * 1.45;
        pose.armFrontUpper = 0.96 * ext + 0.65 * (1 - ext);
        pose.armFrontFore = 1.98;
      } else {
        pose.armFrontUpper =
          (m.isOverhead ? 2.28 : 1.62 + pose.torsoLean * 0.7) * ext + 0.42 * (1 - ext) - 0.35 * coil;
        pose.armFrontFore = 0.04 + (1 - ext) * 1.35 + coil * 0.45;
        pose.armBackUpper = 0.56 * ext;
        pose.armBackFore = 1.96;
      }
      pose.weaponReach = ext;
      pose.weaponAngle = m.isOverhead ? -0.75 + ext * 1.48 : 0;
    } else if (m.id === 'p4') {
      pose.bodyReachX = 18 * ext - 6 * coil;
      pose.torsoLean = m.height === 'low' ? 0.46 * ext : -0.14 * ext;
      pose.torsoTwist = 0.82 * ext - 0.4 * coil;
      pose.shoulderTilt = 0.15 * ext;
      pose.bodyLift = m.height === 'low' ? 0 : 10 * ext;
      pose.headNod = 0.14 * ext;
      pose.armFrontUpper = m.height === 'low' ? 0.98 * ext : 2.58 * ext;
      pose.armFrontFore = 0.08 + (1 - ext) * 1.1;
      pose.armBackUpper = -0.35 * ext;
      pose.armBackFore = 1.75;
      pose.weaponReach = ext;
    } else if (m.id.startsWith('k') || m.id === 'crouch_k' || m.id === 'air_k') {
      pose.bodyReachX = (m.id === 'k3' || m.id === 'k4' ? 16 : 14) * ext - 4 * coil;
      if (m.id === 'crouch_k') {
        pose.hipDrop = 46;
        pose.torsoLean = -0.34 * ext;
        pose.torsoTwist = -0.45 * ext;
        pose.legFrontUpper = 1.56 * ext;
        pose.legFrontLower = 0.04;
        pose.footFront = -0.28 * ext;
        pose.armFrontUpper = 0.84;
        pose.armFrontFore = 1.65;
      } else if (m.id === 'k3') {
        pose.torsoTwist = Math.PI * 2 * easeInOutQuad(p);
        pose.torsoLean = -0.24 * ext;
        pose.shoulderTilt = 0.18 * ext;
        pose.bodyLift = 12 * Math.sin(clamp(ext, 0, 1) * Math.PI * 0.5);
        pose.legFrontUpper = 1.88 * ext + 0.65 * coil;
        pose.legFrontLower = 0.04 + (1 - ext) * 1.1;
        pose.footFront = -0.28 * ext;
        pose.armFrontUpper = 0.92;
        pose.armFrontFore = 1.72;
        pose.armBackUpper = 0.62;
        pose.armBackFore = 1.85;
      } else if (m.id === 'k4') {
        pose.hipDrop = 38 * ext;
        pose.torsoLean = -0.42 * ext;
        pose.torsoTwist = -0.52 * ext;
        pose.legFrontUpper = 1.62 * ext;
        pose.legFrontLower = 0.04;
        pose.footFront = -0.32 * ext;
        pose.armFrontUpper = 0.78;
        pose.armFrontFore = 1.62;
      } else {
        const isK2 = m.id === 'k2';
        pose.torsoLean = (isK2 ? -0.28 : -0.22) * ext;
        pose.torsoTwist = (isK2 ? -0.58 : -0.36) * ext + 0.25 * coil;
        pose.shoulderTilt = (isK2 ? 0.16 : 0.1) * ext;
        pose.legFrontUpper = (isK2 ? 1.68 : 1.55) * ext + 0.55 * coil;
        pose.legFrontLower = 0.04 + (1 - ext) * 1.15;
        pose.footFront = -0.26 * ext;
        pose.armFrontUpper = 0.96;
        pose.armFrontFore = 1.78;
        pose.armBackUpper = 0.45 * ext;
        pose.armBackFore = 1.82;
      }
      pose.weaponReach = ext;
    } else if (
      m.id.startsWith('sp') ||
      m.id === 'super' ||
      m.id === 'parry_counter' ||
      m.id === 'counter_slash'
    ) {
      if (f.charId === 'iyen' && m.id === 'sp_down') {
        pose.hipDrop = 34;
        pose.bodyReachX = 12 * ext;
        pose.bodyTilt = p * Math.PI * 4;
        pose.legFrontUpper = 1.32;
        pose.legFrontLower = -1.92;
        pose.armFrontUpper = 1.18;
      } else if (
        (f.charId === 'adnan' && m.id === 'sp_back') ||
        (f.charId === 'dhira' && m.id === 'sp_down')
      ) {
        pose.bodyReachX = 12 * ext;
        pose.bodyYaw = p * Math.PI * 2;
        pose.armFrontUpper = 1.54;
        pose.armFrontFore = 0.08;
        pose.armBackUpper = -1.54;
        pose.armBackFore = -0.08;
        pose.weaponReach = 1;
      } else {
        pose.bodyReachX = (m.id === 'super' ? 18 : 16) * ext - 5 * coil;
        pose.torsoLean = 0.34 * ext - 0.14 * coil;
        pose.torsoTwist = m.id === 'super' ? Math.sin(t * 26) * 0.78 : 0.62 * ext;
        pose.shoulderTilt = 0.14 * ext;
        pose.armFrontUpper = m.id === 'sp_up_fwd' ? 2.38 * ext : 1.58 * ext;
        pose.armFrontFore = 0.08 + (1 - ext) * 1.1;
        pose.armBackUpper = 0.42;
        pose.armBackFore = 1.85;
        pose.weaponReach = ext;
        pose.weaponAngle = m.id === 'sp_up_fwd' ? -0.92 + ext * 1.66 : m.id === 'sp_down' ? 0.48 : 0;
        if (m.id === 'sp_down' && m.weapon === 'belly') {
          pose.bodyReachX = 18 * ext;
          pose.torsoLean = 0.48 * ext;
          pose.armFrontUpper = -0.45;
          pose.armBackUpper = -0.55;
        }
      }
    }
  }
  return pose;
}
