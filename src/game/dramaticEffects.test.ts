import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  createEmptyInput,
  createMatchState,
  ROUND_END_VICTORY_DURATION,
  SPEED_RAMP_FASTMO_DUR,
  SPEED_RAMP_FASTMO_SCALE,
  SPEED_RAMP_SLOWMO_DUR,
  SPEED_RAMP_SLOWMO_SCALE,
  stepMatch,
} from './combat';
import { createCamera, triggerDirectionalCameraShake, updateCamera } from './math3d';
import {
  computeSpeedLineIntensity,
  createVfxPool,
  spawnVfxBurst,
  stepVfxPool,
} from './vfxOverlay';
import {
  computeSuperBannerTransform,
  getRoundVictoryWinnerSlot,
  SUPER_BANNER_BACK_WORLD_Z,
  SUPER_BANNER_WORLD_Z,
} from './threeScene';

describe('dramatic combat effects (speed ramp, orbit rig, directional shake, 2D VFX)', () => {
  it('progresses speed ramp slow-mo (0.15x, 0.2s) -> fast-mo (1.6x, 0.15s) -> normal (1.0x) on heavy attack without triggering dramatic orbit or attack swoop', () => {
    const state = createMatchState('adnan', 'tika', 'dojo', 'training', 'normal');
    state.p1.x = -200;
    state.p2.x = 200; // far apart so attack swings without instant hitstop interrupting startup ramp

    const p1In = createEmptyInput();
    p1In.moveY = -1;
    p1In.kickPressed = true; // crouch_k heavy sweep triggers heavy speed ramp
    const p2In = createEmptyInput();

    const cues = stepMatch(state, p1In, p2In, 0.016);
    assert.ok(cues.includes('heavy_swing'), 'Expected heavy_swing cue on heavy startup');
    assert.equal(state.speedRamp.phase, 'slowmo');
    assert.equal(state.timeScale, SPEED_RAMP_SLOWMO_SCALE);
    assert.equal(state.dramaticCam.active, false, 'Heavy attack startup must NOT activate dramaticCam orbit');
    assert.equal(state.speedRamp.attackSwoopTimer, 0, 'Attack swoop must remain disabled');

    // Step through slow-mo duration (0.2s) -> transitions to fast-mo (1.6x)
    const slowSteps = Math.ceil(SPEED_RAMP_SLOWMO_DUR / 0.016) + 1;
    let sawFastMo = false;
    for (let i = 0; i < slowSteps; i++) {
      stepMatch(state, createEmptyInput(), createEmptyInput(), 0.016);
      const currentPhase: string = state.speedRamp.phase;
      if (currentPhase === 'fastmo') {
        sawFastMo = true;
        assert.equal(state.timeScale, SPEED_RAMP_FASTMO_SCALE);
        break;
      }
    }
    assert.equal(sawFastMo, true, 'Expected transition from 0.15x slow-mo to 1.6x fast-mo');

    // Step through fast-mo duration (0.15s) -> settles back to 1.0x normal
    const fastSteps = Math.ceil(SPEED_RAMP_FASTMO_DUR / 0.016) + 2;
    for (let i = 0; i < fastSteps; i++) {
      stepMatch(state, createEmptyInput(), createEmptyInput(), 0.016);
    }
    assert.equal(state.speedRamp.phase, 'normal');
    assert.equal(state.timeScale, 1);
  });

  it('activates dramatic orbit camera [60deg, 120deg] and floor bounce only when a fighter is knocked down', () => {
    const state = createMatchState('adnan', 'tika', 'dojo', 'training', 'normal');
    state.p1.x = -35;
    state.p2.x = 35;

    const p1In = createEmptyInput();
    p1In.spPressed = true;
    p1In.moveY = -1; // Belly Bump knockdown

    let sawOrbit = false;
    let sawInitialLaunch = false;
    let sawFirstTouchdown = false;
    let sawFloorBounceRebound = false;
    let slamCount = 0;

    for (let i = 0; i < 160; i++) {
      const cues = stepMatch(state, p1In, createEmptyInput(), 0.016);
      p1In.spPressed = false;
      p1In.moveY = 0;

      if (state.dramaticCam.active && !sawOrbit) {
        sawOrbit = true;
        assert.ok(
          state.dramaticCam.orbitSweepRad >= Math.PI / 3 &&
            state.dramaticCam.orbitSweepRad <= (2 * Math.PI) / 3,
          `Expected knockdown orbit sweep in [60deg, 120deg], got ${state.dramaticCam.orbitSweepRad}`
        );
        assert.ok(Math.abs(state.dramaticCam.dutchAngleRad) > 0.05, 'Expected Dutch angle roll on knockdown');
      }

      if (cues.includes('body_slam')) {
        slamCount += 1;
      }
      if (state.p2.state === 'knockdown' && state.p2.y > 10) {
        if (!sawInitialLaunch) {
          sawInitialLaunch = true;
        } else if (sawFirstTouchdown) {
          sawFloorBounceRebound = true;
        }
      }
      if (sawInitialLaunch && state.p2.state === 'knockdown' && state.p2.y === 0 && state.p2.vy > 0) {
        sawFirstTouchdown = true;
      }
    }

    assert.equal(sawOrbit, true, 'Expected knockdown to activate dramaticCam orbit');
    assert.equal(sawInitialLaunch, true, 'Expected defender to launch airborne on knockdown');
    assert.equal(sawFirstTouchdown, true, 'Expected first touchdown to rebound with upward vy');
    assert.equal(sawFloorBounceRebound, true, 'Expected fighter to bounce back up off the floor');
    assert.ok(slamCount >= 2, `Expected body_slam cues on impact & bounce settlement, got ${slamCount}`);
  });

  it('triggers 0x hitstop (0.07s), emits impact callout, and snaps directional shake right after hitstop', () => {
    const state = createMatchState('adnan', 'tika', 'living_room', 'training', 'normal');
    state.p1.x = -32;
    state.p2.x = 32;
    state.p1.superMeter = 100;

    const p1In = createEmptyInput();
    p1In.superPressed = true;
    stepMatch(state, p1In, createEmptyInput(), 0.016);

    // Advance until super hits defender
    let sawHitstopZero = false;
    let sawShakeAfterHitstop = false;
    for (let i = 0; i < 60; i++) {
      stepMatch(state, createEmptyInput(), createEmptyInput(), 0.016);
      if (state.hitstopTimer > 0 && state.timeScale === 0) {
        sawHitstopZero = true;
      }
      if (sawHitstopZero && state.hitstopTimer === 0 && state.camera.dirShakeTimer > 0) {
        sawShakeAfterHitstop = true;
        assert.ok(
          Math.abs(state.camera.shakeOffsetX) > 0 || Math.abs(state.camera.shakeOffsetY) > 0,
          'Expected non-zero directional shake offset after hitstop'
        );
        break;
      }
    }

    assert.equal(sawHitstopZero, true, 'Expected 0x hitstop freeze on super impact');
    assert.equal(sawShakeAfterHitstop, true, 'Expected directional shake immediately after hitstop');
    assert.ok(state.impactEvents.length >= 1, 'Expected impact FX event to be queued');
    const lastEv = state.impactEvents[state.impactEvents.length - 1];
    assert.equal(lastEv.strongest, true);
    assert.equal(lastEv.text, 'SUPER!');
  });

  it('computes speed-line intensity and animates black+accent shards and shrinking impact text', () => {
    assert.equal(computeSpeedLineIntensity(1.0, 0, false), 0);
    assert.ok(computeSpeedLineIntensity(1.6, 0, false) >= 0.95);
    assert.ok(computeSpeedLineIntensity(0.15, 0.85, false) >= 0.7);
    assert.ok(computeSpeedLineIntensity(1.0, 0, true) >= 0.4);

    const pool = createVfxPool();
    spawnVfxBurst(
      pool,
      400,
      300,
      {
        seq: 1,
        x: 0,
        y: 80,
        dirX: 1,
        heavy: true,
        strongest: true,
        text: 'CRITICAL!',
        ownerSlot: 1,
      },
      '#00E0FF'
    );

    const activeShards = pool.shards.filter((s) => s.active);
    assert.equal(activeShards.length, 12);
    assert.ok(activeShards.some((s) => s.color === '#111111'), 'Expected black ink shards');
    assert.ok(activeShards.some((s) => s.color === '#00E0FF'), 'Expected character accent shards');

    const activeText = pool.texts.find((t) => t.active);
    assert.ok(activeText, 'Expected active impact callout text');
    assert.equal(activeText.text, 'CRITICAL!');
    const initialScale = activeText.currentScale;

    stepVfxPool(pool, 0.05);
    stepVfxPool(pool, 0.05);
    assert.ok(
      activeText.currentScale < initialScale,
      `Expected impact text scale to shrink rapidly (${initialScale} -> ${activeText.currentScale})`
    );
  });

  it('decays directional camera shake smoothly back to zero', () => {
    const cam = createCamera();
    triggerDirectionalCameraShake(cam, 1, 0.3, 1.2);
    updateCamera(cam, -60, 0, 60, 0, 0.016, 0.5);
    assert.ok(Math.abs(cam.shakeOffsetX) > 0.5, 'Expected directional shake impulse');

    for (let i = 0; i < 30; i++) {
      updateCamera(cam, -60, 0, 60, 0, 0.016, 0.5 + i * 0.016);
    }
    assert.equal(cam.dirShakeTimer, 0);
  });

  it('tracks Super Ultra callout direction and triggers impact flash sequence upon reaching opponent side', () => {
    const state = createMatchState('adnan', 'tika', 'dojo', 'training', 'normal');
    state.p1.x = -120;
    state.p2.x = 120;
    state.p1.superMeter = 100;

    const p1In = createEmptyInput();
    p1In.superPressed = true;
    stepMatch(state, p1In, createEmptyInput(), 0.016);

    assert.equal(state.pendingSuperOwnerSlot, 1);
    assert.equal(state.pendingSuperDir, 1);
    assert.ok(state.pendingSuperName.length > 0);
    assert.ok(state.pendingSuperBannerTimer >= 1.25 && state.pendingSuperBannerTimer <= 1.3);
    assert.equal(state.pendingSuperFlashSeq, 0);

    // Step across ~1.3s until callout finishes its flight into the opponent's side
    for (let i = 0; i < 86; i++) {
      stepMatch(state, createEmptyInput(), createEmptyInput(), 0.016);
    }
    assert.equal(state.pendingSuperBannerTimer, 0);
    assert.equal(state.pendingSuperFlashSeq, 1);
    assert.equal(state.pendingSuperFlashDir, 1);
    assert.equal(state.pendingSuperFlashOwnerSlot, 1);

    // Reverse sides: P2 on left (-120) or P1 on right (+120) triggers opposite direction (-1)
    state.hitstopTimer = 0;
    state.p1.x = 120;
    state.p2.x = -120;
    state.p1.state = 'idle';
    state.p1.currentMove = null;
    state.p1.superMeter = 100;
    const revIn = createEmptyInput();
    revIn.superPressed = true;
    stepMatch(state, revIn, createEmptyInput(), 0.016);
    assert.equal(state.pendingSuperDir, -1);
  });

  it('positions dual-layer Super Ultra notification banner behind fighters (z < 0), in front of background (z > -128), with slow parallax and zero shake', () => {
    assert.ok(SUPER_BANNER_WORLD_Z < 0, 'Foreground banner must sit behind fighters at z=0');
    assert.ok(SUPER_BANNER_BACK_WORLD_Z < SUPER_BANNER_WORLD_Z, 'Back parallax layer must sit behind main banner');
    assert.ok(SUPER_BANNER_BACK_WORLD_Z > -128, 'Back parallax layer must sit in front of background props at z<=-128');

    const state = createMatchState('wiras', 'chibi', 'dojo', 'training', 'normal');
    const idleTx = computeSuperBannerTransform(state, 0, 96);
    assert.equal(idleTx.visible, false);

    state.p1.x = -120;
    state.p2.x = 120;
    state.p1.superMeter = 100;
    const p1In = createEmptyInput();
    p1In.superPressed = true;
    stepMatch(state, p1In, createEmptyInput(), 0.016);

    const enterTx = computeSuperBannerTransform(state, 10, 96);
    assert.equal(enterTx.visible, true);
    assert.equal(enterTx.worldZ, SUPER_BANNER_WORLD_Z);
    assert.equal(enterTx.backWorldZ, SUPER_BANNER_BACK_WORLD_Z);
    assert.ok(enterTx.worldX < 10, `Expected enter from left owner side (< 10), got ${enterTx.worldX}`);

    // Hold phase behind fighters: smooth slow monotonic parallax (zero shake/jitter, zero rotation)
    state.pendingSuperBannerTimer = 0.95;
    const holdEarly = computeSuperBannerTransform(state, 10, 96);
    state.pendingSuperBannerTimer = 0.65;
    const holdTx = computeSuperBannerTransform(state, 10, 96);
    state.pendingSuperBannerTimer = 0.35;
    const holdLate = computeSuperBannerTransform(state, 10, 96);

    for (const sample of [holdEarly, holdTx, holdLate]) {
      assert.equal(sample.visible, true);
      assert.equal(sample.worldZ, SUPER_BANNER_WORLD_Z);
      assert.equal(sample.backWorldZ, SUPER_BANNER_BACK_WORLD_Z);
      assert.equal(sample.opacity, 1);
      assert.equal(sample.rotZ, 0);
      assert.ok(sample.worldY >= 122);
    }
    assert.equal(holdEarly.worldY, holdTx.worldY);
    assert.equal(holdTx.worldY, holdLate.worldY);
    assert.ok(holdEarly.worldX < holdTx.worldX && holdTx.worldX < holdLate.worldX, 'Expected slow monotonic parallax glide');
    assert.ok(
      Math.abs(holdLate.backWorldX - holdEarly.backWorldX) < Math.abs(holdLate.worldX - holdEarly.worldX),
      'Expected deeper back layer to parallax more slowly than main title layer'
    );
    assert.ok(holdEarly.scaleX < holdLate.scaleX, 'Expected subtle monotonic slow parallax zoom creep');

    // Camera-coupled depth parallax offsets foreground faster than back layer
    const camShifted = computeSuperBannerTransform(state, 10, 96, -30);
    assert.ok(Math.abs(camShifted.worldX - holdLate.worldX) > Math.abs(camShifted.backWorldX - holdLate.backWorldX));

    // Exit toward opponent side
    state.pendingSuperBannerTimer = 0.04;
    const exitTx = computeSuperBannerTransform(state, 10, 96);
    assert.equal(exitTx.visible, true);
    assert.equal(exitTx.rotZ, 0);
    assert.ok(exitTx.worldX > 10, `Expected exit toward right opponent side (> 10), got ${exitTx.worldX}`);
  });

  it('activates victory scene duration >= 4s and victory orbit camera at the end of every round', () => {
    assert.ok(ROUND_END_VICTORY_DURATION >= 4.0, 'Round-end victory scene should last >= 4s');

    const state = createMatchState('adnan', 'tika', 'dojo', 'cpu', 'normal');
    state.roundPhase = 'fight';
    state.p2.hp = 0;
    stepMatch(state, createEmptyInput(), createEmptyInput(), 0.016);

    assert.equal(state.roundPhase, 'ko');
    assert.equal(state.p1.state, 'victory');
    assert.ok(state.phaseTimer >= 4.0);

    // During dramatic KO slow-mo, dramaticCam stays focused on knockdown first
    state.dramaticCam.active = true;
    assert.equal(getRoundVictoryWinnerSlot(state), 0);

    // Once dramatic KO finishes, victory orbit camera activates even on Round 1!
    state.dramaticCam.active = false;
    assert.equal(getRoundVictoryWinnerSlot(state), 1);

    // Time Over round end for P2 also activates victory camera
    state.roundPhase = 'timeover';
    state.p1.state = 'idle';
    state.p2.state = 'victory';
    assert.equal(getRoundVictoryWinnerSlot(state), 2);

    // Match end continues victory camera seamlessly for winnerSlot
    state.roundPhase = 'match_end';
    state.winnerSlot = 2;
    assert.equal(getRoundVictoryWinnerSlot(state), 2);
  });
});

