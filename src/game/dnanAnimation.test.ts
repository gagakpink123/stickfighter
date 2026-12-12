import assert from 'node:assert/strict';
import test from 'node:test';
import { CHARACTERS } from './characters';
import {
  computeDnanNeckJunctionDeform,
  computeDnanProceduralPose,
  createDnanHeadSpringState,
  resolveDnanIdleMode,
  stepDnanHeadSpring,
} from './dnanAnimation';
import { createDisplayFighterRuntime } from './threeCharacters';
import { computeGlbProceduralTransform } from './threeGlbCharacters';

test('Dnan spring-damper head physics produces inertia, overshoot, smooth up-down coil bounce, and damped settling', () => {
  const spring = createDnanHeadSpringState();
  const f = createDisplayFighterRuntime(1, 'dnan');

  // Sudden forward dash acceleration causes heavy foam head to lag backward (negative pitch) then rebound
  f.state = 'dash';
  f.vx = 405;
  const dashPose = computeDnanProceduralPose(f);
  stepDnanHeadSpring(spring, f, dashPose.headDrive, 0.016);
  assert.ok(spring.pitchVel < -0.5, `Expected inertial backward pitch lag on sudden forward dash, got ${spring.pitchVel}`);

  // Calm idle vertical coil spring smoothly bounces head up and down clearly at the neck/shoulder junction
  const idleSpring = createDnanHeadSpringState();
  const fi = createDisplayFighterRuntime(1, 'dnan');
  fi.state = 'idle';
  let minBounce = Infinity;
  let maxBounce = -Infinity;
  for (let i = 0; i < 120; i++) {
    fi.animTime += 0.016;
    fi.idleTime += 0.016;
    const p = computeDnanProceduralPose(fi);
    stepDnanHeadSpring(idleSpring, fi, p.headDrive, 0.016);
    minBounce = Math.min(minBounce, idleSpring.bounceY);
    maxBounce = Math.max(maxBounce, idleSpring.bounceY);
  }
  assert.ok(maxBounce - minBounce > 0.09, `Expected unmistakable up-down coil bounce span > 0.09, got [${minBounce}, ${maxBounce}]`);
  assert.ok(maxBounce > 0.06 && minBounce < -0.02, `Expected head to lift above collar & dip onto shoulders, got [${minBounce}, ${maxBounce}]`);

  // Verify head remains 100% rigid (scale === 1) while Neck & Head offsets stay strictly within mesh overlap bounds (never detaching)
  const downDeform = computeDnanNeckJunctionDeform(
    { bounceY: -0.08, bounceVelY: -0.5, pitch: 0.2, roll: -0.2 },
    { neckBounceOffsetY: 0 }
  );
  const upDeform = computeDnanNeckJunctionDeform(
    { bounceY: 0.14, bounceVelY: 0.4, pitch: -0.1, roll: 0.15 },
    { neckBounceOffsetY: 0 }
  );
  assert.equal(downDeform.headScaleY, 1, 'Giant head must stay rigid (no vertical squash)');
  assert.equal(downDeform.headScaleXZ, 1, 'Giant head must stay rigid (no horizontal bulge)');
  assert.equal(downDeform.neckScaleY, 1, 'Neck scale stays 1 so parent scale never deforms rigid head');
  assert.equal(upDeform.headScaleY, 1, 'Giant head stays rigid on upward rebound');
  assert.equal(upDeform.neckScaleY, 1, 'Neck scale stays 1 on upward rebound');
  assert.equal(downDeform.shoulderSpreadX, 0, 'Shoulders stay attached horizontally');
  assert.ok(upDeform.neckOffsetY <= 0.035, 'Neck stays firmly inside Torso collar (never detached)');
  assert.ok(upDeform.headOffsetY <= 0.055 && upDeform.neckOffsetY + upDeform.headOffsetY > 0.075, 'Combined bounce lifts head clearly without pulling off neck');
  assert.ok(downDeform.shoulderDipY < -0.01 && downDeform.torsoDipY < -0.005, 'Shoulders & upper torso softly cushion downward head load');

  // Let spring settle while standing idle at rest with zero drive target
  f.state = 'idle';
  f.vx = 0;
  f.idleTime = 0.4;
  const peakVals: number[] = [];
  for (let i = 0; i < 90; i++) {
    f.animTime += 0.016;
    const p = computeDnanProceduralPose(f);
    stepDnanHeadSpring(spring, f, { ...p.headDrive, targetPitch: 0, targetYaw: 0, targetRoll: 0, targetBounceY: 0 }, 0.016);
    peakVals.push(Math.abs(spring.pitch));
  }
  const earlyMax = Math.max(...peakVals.slice(0, 20));
  const lateMax = Math.max(...peakVals.slice(-15));
  assert.ok(earlyMax > lateMax * 2.5, `Expected damped decay: earlyMax=${earlyMax}, lateMax=${lateMax}`);
  assert.ok(lateMax < 0.08, `Expected spring to settle close to center, got ${lateMax}`);
});

test('Dnan calm idle lowers relaxed arms with bent elbows, knee spring, and cycles all 3 Dangdut dances', () => {
  const f = createDisplayFighterRuntime(1, 'dnan');
  f.state = 'idle';
  f.animTime = 0.6;
  f.idleTime = 0.6;

  // 1) Calm idle
  assert.equal(resolveDnanIdleMode(f.idleTime).mode, 'calm_idle');
  const calm = computeDnanProceduralPose(f);
  assert.equal(calm.mode, 'calm_idle');
  assert.ok((calm.bones.UpperArm_L?.[0] ?? 0) >= 0, 'Calm idle keeps left upper arm lowered at side');
  assert.ok((calm.bones.LowerArm_L?.[0] ?? 0) < -0.4, 'Calm idle bends left elbow comically');
  assert.ok((calm.bones.Calf_L?.[0] ?? 0) > 0.25, 'Calm idle bends knees for gentle breathing bounce');

  // 2) Variasi 1 — Goyang Ngebor / Pinggul Patah-Patah (counter-phase giant head bounce + raised R chest hand)
  f.idleTime = 2.1;
  assert.equal(resolveDnanIdleMode(f.idleTime).mode, 'dangdut_ngebor');
  let sawCounterPhase = false;
  for (let k = 0; k < 20; k++) {
    f.idleTime = 1.6 + k * 0.08;
    const p = computeDnanProceduralPose(f);
    const hipYaw = p.bones.Root_Pelvis?.[1] ?? 0;
    const headRoll = p.headDrive.targetRoll;
    if (Math.abs(hipYaw) > 0.1 && hipYaw * headRoll < 0) {
      sawCounterPhase = true;
    }
    assert.ok((p.bones.UpperArm_R?.[0] ?? 0) < -0.6, 'Variasi 1 raises right arm to chest height');
  }
  assert.equal(sawCounterPhase, true, 'Variasi 1 giant head bounces opposite hip snap');

  // 3) Variasi 2 — Goyang Cendol Dawet / Geleng Kepala Khas (both hands in front of belly + wide head shake)
  f.idleTime = 5.6;
  assert.equal(resolveDnanIdleMode(f.idleTime).mode, 'dangdut_cendol');
  let maxYaw = 0;
  for (let k = 0; k < 25; k++) {
    f.idleTime = 5.2 + k * 0.08;
    const p = computeDnanProceduralPose(f);
    maxYaw = Math.max(maxYaw, Math.abs(p.headDrive.targetYaw));
    assert.ok((p.bones.UpperArm_L?.[0] ?? 0) < -0.4 && (p.bones.UpperArm_R?.[0] ?? 0) < -0.4);
    assert.ok((p.bones.LowerArm_L?.[0] ?? 0) < -0.9 && (p.bones.LowerArm_R?.[0] ?? 0) < -0.9);
  }
  assert.ok(maxYaw > 0.45, `Variasi 2 should shake head widely, got maxYaw=${maxYaw}`);

  // 4) Variasi 3 — Goyang Lompat Riang & Putar Badan (hops + raised waving arms + settles smoothly to center)
  f.idleTime = 9.4;
  assert.equal(resolveDnanIdleMode(f.idleTime).mode, 'dangdut_lompat');
  let maxHopY = 0;
  for (let k = 0; k < 20; k++) {
    f.idleTime = 9.0 + k * 0.08;
    const p = computeDnanProceduralPose(f);
    maxHopY = Math.max(maxHopY, p.pelvisOffsetY);
    assert.ok((p.bones.UpperArm_L?.[0] ?? 0) < -1.3 && (p.bones.UpperArm_R?.[0] ?? 0) < -1.3);
  }
  assert.ok(maxHopY > 0.025, `Variasi 3 should perform cheerful hops, got maxHopY=${maxHopY}`);
});

test('Dnan Super Ultra Sundulan Batu winds back then dives horizontally head-first with legs trailing behind', () => {
  const f = createDisplayFighterRuntime(1, 'dnan');
  f.state = 'attack';
  f.currentMove = CHARACTERS.dnan.moves.super;
  assert.equal(f.currentMove.name, 'SUNDULAN BATU');

  f.moveTimer = CHARACTERS.dnan.moves.super.startup * 0.75;
  const windup = computeDnanProceduralPose(f);
  assert.equal(windup.mode, 'headbutt_super');
  assert.ok(windup.headDrive.targetPitch < -0.2, 'Super windup pulls giant head back');

  f.moveTimer = CHARACTERS.dnan.moves.super.startup + 0.16;
  const impact = computeDnanProceduralPose(f);
  const diveTx = computeGlbProceduralTransform(f);
  const totalForwardPitch = Math.abs(diveTx.spinZ) + (impact.bones.Root_Pelvis?.[0] ?? 0) + (impact.bones.Abdomen?.[0] ?? 0) + (impact.bones.Torso?.[0] ?? 0);
  assert.ok(totalForwardPitch > 1.25 && totalForwardPitch < 1.75, `Expected clean horizontal torpedo pitch (~1.3-1.7 rad), got ${totalForwardPitch}`);
  assert.ok(impact.headDrive.targetPitch <= 0, 'Head aligns straight along flight path instead of pitching down into the floor');
  assert.ok((impact.bones.Thigh_L?.[0] ?? 0) > 0.3 && (impact.bones.Thigh_R?.[0] ?? 0) > 0.25, 'Both legs trail behind in flying headbutt');
  assert.ok(diveTx.spinZ < -1.1, `Expected horizontal head-first body tilt spinZ < -1.1, got ${diveTx.spinZ}`);
  assert.ok(diveTx.holderY > 20, `Expected elevated torso-level dive lift, got ${diveTx.holderY}`);
});

test('Dnan head bounces visibly up and down while descending from a jump', () => {
  const spring = createDnanHeadSpringState();
  const f = createDisplayFighterRuntime(1, 'dnan');
  f.state = 'jump';
  f.y = 48;
  f.vy = 180;

  // Ascent frame
  const upPose = computeDnanProceduralPose(f);
  stepDnanHeadSpring(spring, f, upPose.headDrive, 0.016);

  // Descent frames (vy < 0)
  let minBounce = Infinity;
  let maxBounce = -Infinity;
  for (let i = 0; i < 22; i++) {
    f.animTime += 0.016;
    f.vy = -120 - i * 18;
    f.y = Math.max(1, f.y - 2);
    const downPose = computeDnanProceduralPose(f);
    stepDnanHeadSpring(spring, f, downPose.headDrive, 0.016);
    minBounce = Math.min(minBounce, spring.bounceY);
    maxBounce = Math.max(maxBounce, spring.bounceY);
  }
  assert.ok(
    maxBounce - minBounce > 0.09,
    `Expected visible up-down head bounce while descending, got [${minBounce}, ${maxBounce}]`
  );
});
