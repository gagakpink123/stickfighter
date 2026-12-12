import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  computeMeleeContactDistance,
  createEmptyInput,
  createMatchState,
  getFighterHurtbox,
  getMoveHitboxWorld,
  isUnarmedCharacter,
  snapMeleeContact,
  stepMatch,
  WIRAS_HOVER_FUEL_MAX,
} from './combat';
import { CHARACTERS, CHARACTER_ORDER } from './characters';
import { shouldUseArenaDarkMode, STAGE_ORDER, STAGES } from './stages';
import { createVfxPool, spawnVfxBurst } from './vfxOverlay';
import { ARENA_HALF_WIDTH, createCamera, updateCamera } from './math3d';
import { computeFighterPose } from './pose';
import {
  buildHudOvalFrameSvg,
  DEFAULT_FACE_MASK_ENABLED,
  FACE_MASK_STORAGE_KEY,
  getHudFacePortraitSpec,
  readFaceMaskSetting,
  writeFaceMaskSetting,
} from './settings';
import { CHARACTER_COLOR_THEMES, FACE_MASK_PATHS } from './threeCharacters';
import {
  computeGlbProceduralTransform,
  computeGlbUnarmedBoneOverlay,
  GLB_CHARACTER_PATHS,
  isGlbCharacter,
  resolveGlbAnimationDirective,
} from './threeGlbCharacters';

test('Round 1 intro plays camera drone sweep then 3-2-1 countdown before FIGHT!', () => {
  const st = createMatchState('adnan', 'tika', 'living_room', 'cpu');
  assert.equal(st.roundPhase, 'intro');
  assert.equal(st.bannerText, 'ROUND 1');
  assert.ok(st.phaseTimer >= 4.5, `Expected Round 1 phaseTimer >= 4.5 for drone sweep + 3-2-1, got ${st.phaseTimer}`);

  const seenBanners: string[] = [];
  const seenCues = new Set<string>();
  const empty = createEmptyInput();
  for (let i = 0; i < 260 && st.roundPhase === 'intro'; i++) {
    const cues = stepMatch(st, empty, empty, 0.02);
    for (const c of cues) seenCues.add(c);
    if (st.bannerText && seenBanners[seenBanners.length - 1] !== st.bannerText) {
      seenBanners.push(st.bannerText);
    }
  }

  assert.equal(st.roundPhase, 'fight');
  assert.deepEqual(seenBanners, ['ROUND 1', '3', '2', '1', 'FIGHT!']);
  assert.equal(seenCues.has('countdown_tick'), true);
  assert.equal(seenCues.has('fight_call'), true);

  const tr = createMatchState('adnan', 'tika', 'living_room', 'training');
  assert.equal(tr.roundPhase, 'fight');
});

test('Natural motion pose outputs ankle, hipSway, headNod, and jump phase articulation', () => {
  const st = createMatchState('adnan', 'tika', 'dojo', 'training');
  st.p1.state = 'walk_fwd';
  st.p1.walkPhase = Math.PI * 0.5;
  const walkPose = computeFighterPose(st.p1);
  assert.ok(Number.isFinite(walkPose.footFront) && Number.isFinite(walkPose.footBack));
  assert.ok(Math.abs(walkPose.hipSway) > 0.1 || Math.abs(walkPose.headNod) > 0.001);

  st.p1.state = 'jump';
  st.p1.vy = 320; // Rising
  const risePose = computeFighterPose(st.p1);
  st.p1.vy = -320; // Falling
  const fallPose = computeFighterPose(st.p1);
  assert.ok(Number.isFinite(risePose.legFrontLower) && Number.isFinite(fallPose.legFrontLower));
  assert.notEqual(risePose.legFrontLower, fallPose.legFrontLower);
});

test('Dynamic camera zooms in when fighters are close and zooms out when apart', () => {
  const camClose = createCamera();
  const camApart = createCamera();
  for (let i = 0; i < 60; i++) {
    updateCamera(camClose, -50, 0, 50, 0, 0.03, i * 0.03);
    updateCamera(camApart, -380, 0, 380, 0, 0.03, i * 0.03);
  }
  assert.ok(camClose.z > camApart.z, `Expected close camZ (${camClose.z}) > apart camZ (${camApart.z})`);
});

test('Dik Iyen avoids Ayah Adnan & Ibu Tika standing High attacks due to toddler height hurtbox', () => {
  const state = createMatchState('adnan', 'iyen', 'living_room', 'training');
  state.p1.x = -30;
  state.p2.x = 30;
  const highJab = CHARACTERS.adnan.moves.p1;
  const jabBox = getMoveHitboxWorld(state.p1, highJab);
  const iyenHurt = getFighterHurtbox(state.p2);

  assert.ok(
    jabBox.bottom > iyenHurt.top,
    `Adnan high jab bottom (${jabBox.bottom}) should clear Dik Iyen top (${iyenHurt.top})`
  );

  // Confirm Ibu Tika standing Highs (p1 & k3) also clear Dik Iyen, while hitting Kak Dhira
  const tikaState = createMatchState('tika', 'iyen', 'kitchen', 'training');
  tikaState.p1.x = -30;
  tikaState.p2.x = 30;
  const tikaP1 = getMoveHitboxWorld(tikaState.p1, CHARACTERS.tika.moves.p1);
  const tikaK3 = getMoveHitboxWorld(tikaState.p1, CHARACTERS.tika.moves.k3);
  assert.ok(tikaP1.bottom > iyenHurt.top, `Tika p1 bottom (${tikaP1.bottom}) clears Iyen (${iyenHurt.top})`);
  assert.ok(tikaK3.bottom > iyenHurt.top, `Tika k3 bottom (${tikaK3.bottom}) clears Iyen (${iyenHurt.top})`);
  assert.ok(tikaP1.bottom < CHARACTERS.dhira.standingHeight, 'Tika p1 hits Kak Dhira');

  // Confirm Adnan's crouch_p CAN hit Dik Iyen
  const lowPunch = CHARACTERS.adnan.moves.crouch_p;
  const lowBox = getMoveHitboxWorld(state.p1, lowPunch);
  assert.ok(lowBox.bottom < iyenHurt.top && lowBox.top > iyenHurt.bottom);
});

test('Auto chain combo progresses p1 -> p2 -> p3 -> p4 on sequential punch presses', () => {
  const state = createMatchState('tika', 'adnan', 'dojo', 'training');
  state.p1.x = -35;
  state.p2.x = 35;

  const p1In = createEmptyInput();
  const p2In = createEmptyInput();

  // Start p1
  p1In.punchPressed = true;
  stepMatch(state, p1In, p2In, 0.016);
  assert.equal(state.p1.currentMove?.id, 'p1');

  // Advance until p1 active window & buffer p2
  p1In.punchPressed = false;
  for (let i = 0; i < 10; i++) {
    stepMatch(state, p1In, p2In, 0.016);
  }
  p1In.punchPressed = true;
  stepMatch(state, p1In, p2In, 0.016);
  p1In.punchPressed = false;

  // Step a few frames for chain transition to trigger
  let sawP2 = false;
  for (let i = 0; i < 15; i++) {
    stepMatch(state, p1In, p2In, 0.016);
    const curId: string | undefined = state.p1.currentMove?.id;
    if (curId === 'p2') {
      sawP2 = true;
      break;
    }
  }
  assert.equal(sawP2, true, 'Expected chain combo to advance from p1 to p2');
});

test('All 4 characters trigger Neutral+SP, Up/Fwd+SP, Down+SP, and Super Move cleanly', () => {
  const chars = ['adnan', 'tika', 'dhira', 'iyen'] as const;
  for (const ch of chars) {
    const state = createMatchState(ch, 'adnan', 'park', 'training');
    const p1In = createEmptyInput();
    const p2In = createEmptyInput();

    // Neutral + SP
    p1In.spPressed = true;
    stepMatch(state, p1In, p2In, 0.016);
    assert.equal(state.p1.currentMove?.id, 'sp_neutral', `${ch} neutral SP`);

    // Wait recovery
    p1In.spPressed = false;
    for (let i = 0; i < 45; i++) stepMatch(state, p1In, p2In, 0.02);

    // Up/Fwd + SP
    p1In.moveX = 1;
    p1In.spPressed = true;
    stepMatch(state, p1In, p2In, 0.016);
    assert.equal(state.p1.currentMove?.id, 'sp_up_fwd', `${ch} up/fwd SP`);

    // Wait land & recovery
    p1In.moveX = 0;
    p1In.spPressed = false;
    for (let i = 0; i < 65; i++) stepMatch(state, p1In, p2In, 0.02);

    // Down + SP
    p1In.moveY = -1;
    p1In.spPressed = true;
    stepMatch(state, p1In, p2In, 0.016);
    assert.equal(state.p1.currentMove?.id, 'sp_down', `${ch} down SP`);

    for (let i = 0; i < 55; i++) {
      p1In.moveY = 0;
      p1In.spPressed = false;
      stepMatch(state, p1In, p2In, 0.02);
    }

    // Super Move requires 100 meter
    state.p1.superMeter = 100;
    p1In.superPressed = true;
    stepMatch(state, p1In, p2In, 0.016);
    assert.equal(state.p1.currentMove?.id, 'super', `${ch} super move`);
    assert.equal(state.p1.superMeter, 0, `${ch} super consumes meter`);
  }
});

test('Arena boundaries clamp fighters and block reduces damage to chip', () => {
  const state = createMatchState('adnan', 'tika', 'living_room', 'cpu');
  state.roundPhase = 'fight';
  state.p1.x = -1000;
  state.p2.x = 1000;
  stepMatch(state, createEmptyInput(), createEmptyInput(), 0.016);
  assert.ok(state.p1.x >= -ARENA_HALF_WIDTH);
  assert.ok(state.p2.x <= ARENA_HALF_WIDTH);

  // Test blocking
  state.p1.x = -35;
  state.p2.x = 35;
  const p2StartHp = state.p2.hp;
  const p1In = createEmptyInput();
  const p2In = createEmptyInput();
  p2In.blockHeld = true;
  p1In.spPressed = true;
  p1In.moveY = -1; // Adnan Belly Bump (16 dmg, 4 chip)

  for (let i = 0; i < 20; i++) {
    stepMatch(state, p1In, p2In, 0.016);
    p1In.spPressed = false;
    p1In.moveY = 0;
  }
  const dmgTaken = p2StartHp - state.p2.hp;
  assert.equal(dmgTaken, CHARACTERS.adnan.moves.sp_down.chipDamage);
});

test('Best of 3 round transitions extend victory duration at the end of every round and reach match_end after 2 round wins', () => {
  const state = createMatchState('adnan', 'tika', 'dojo', 'cpu');
  state.roundPhase = 'fight';
  state.p2.hp = 0;

  // At 2.6s (130 * 0.02s), round-end victory scene is still playing (winner remains in victory pose)
  for (let i = 0; i < 130; i++) {
    stepMatch(state, createEmptyInput(), createEmptyInput(), 0.02);
  }
  assert.equal(state.roundPhase, 'ko');
  assert.equal(state.p1.state, 'victory');
  assert.equal(state.p1.roundsWon, 1);

  // Advance past ROUND_END_VICTORY_DURATION (4.5s total) -> transitions to Round 2
  for (let i = 0; i < 110; i++) {
    stepMatch(state, createEmptyInput(), createEmptyInput(), 0.02);
  }
  assert.equal(state.p1.roundsWon, 1);
  assert.equal(state.roundNumber, 2);

  // Win round 2 -> stays in extended ko/victory phase at 2.6s, then transitions to match_end
  state.roundPhase = 'fight';
  state.p2.hp = 0;
  for (let i = 0; i < 130; i++) {
    stepMatch(state, createEmptyInput(), createEmptyInput(), 0.02);
  }
  assert.equal(state.roundPhase, 'ko');
  assert.equal(state.p1.state, 'victory');

  for (let i = 0; i < 110; i++) {
    stepMatch(state, createEmptyInput(), createEmptyInput(), 0.02);
  }
  assert.equal(state.p1.roundsWon, 2);
  assert.equal(state.roundPhase, 'match_end');
  assert.equal(state.winnerSlot, 1);
});

test('All characters have extended maxHp for longer matches (>= 390)', () => {
  assert.equal(CHARACTERS.adnan.maxHp, 520);
  assert.equal(CHARACTERS.tika.maxHp, 460);
  assert.equal(CHARACTERS.dhira.maxHp, 420);
  assert.equal(CHARACTERS.iyen.maxHp, 390);
  for (const id of ['adnan', 'tika', 'dhira', 'iyen'] as const) {
    const state = createMatchState(id, 'adnan', 'dojo', 'cpu');
    assert.ok(state.p1.maxHp >= 390);
    assert.equal(state.p1.hp, state.p1.maxHp);
  }
});

test('Knockdown activates Bullet-Time slow-mo & Dramatic Close-up camera then recovers cleanly', () => {
  const state = createMatchState('adnan', 'tika', 'dojo', 'training');
  state.p1.x = -35;
  state.p2.x = 35;

  const p1In = createEmptyInput();
  const p2In = createEmptyInput();
  p1In.spPressed = true;
  p1In.moveY = -1; // Ayah Adnan Belly Bump (knockdown = true)

  let sawBulletTimeCue = false;
  let sawDramaticSlowMo = false;

  for (let i = 0; i < 30; i++) {
    const cues = stepMatch(state, p1In, p2In, 0.016);
    p1In.spPressed = false;
    p1In.moveY = 0;
    if (cues.includes('bullet_time')) sawBulletTimeCue = true;
    if (state.dramaticCam.active && state.timeScale < 0.5) {
      sawDramaticSlowMo = true;
      break;
    }
  }

  assert.equal(sawBulletTimeCue, true, 'Expected bullet_time cue on knockdown');
  assert.equal(sawDramaticSlowMo, true, 'Expected dramaticCam.active and timeScale < 0.5');

  // Step forward in real time until dramatic camera completes & timeScale recovers to 1.0
  for (let i = 0; i < 80; i++) {
    stepMatch(state, createEmptyInput(), createEmptyInput(), 0.02);
  }
  assert.equal(state.dramaticCam.active, false);
  assert.ok(state.timeScale > 0.98, `Expected timeScale to recover near 1.0, got ${state.timeScale}`);
});

test('Wakeup protection blocks hits while knocked down or getting up, and anti-spam forces knockdown after 5 hits', () => {
  const state = createMatchState('adnan', 'tika', 'dojo', 'training');
  state.p1.x = -35;
  state.p2.x = 35;

  // Knockdown & wakeup invulnerability: hits must deal 0 damage until defender fully stands up
  state.p2.state = 'knockdown';
  state.p2.stateTimer = 0.25;
  const hpDuringKd = state.p2.hp;
  const p1Attack = createEmptyInput();
  p1Attack.punchPressed = true;
  for (let i = 0; i < 12; i++) {
    stepMatch(state, p1Attack, createEmptyInput(), 0.016);
    p1Attack.punchPressed = false;
  }
  assert.equal(state.p2.hp, hpDuringKd, 'Opponent must take 0 damage during knockdown/wakeup');

  // Reset P2 to standing with 4 prior combo hits -> 5th hit must trigger protective knockdown blowback
  state.p2.state = 'hitstun';
  state.p2.stateTimer = 0.6;
  state.p2.invulnTimer = 0;
  state.p2.comboCountReceived = 4;
  state.p1.state = 'idle';
  state.p1.currentMove = null;
  state.p1.x = -30;
  state.p2.x = 30;
  const p1Punch = createEmptyInput();
  p1Punch.punchPressed = true;
  for (let i = 0; i < 12; i++) {
    stepMatch(state, p1Punch, createEmptyInput(), 0.016);
    p1Punch.punchPressed = false;
    if ((state.p2.state as string) === 'knockdown') break;
  }
  assert.equal(state.p2.state, 'knockdown', '5th consecutive hit must trigger anti-spam knockdown blowback');
});

test('Each of the 4 characters has a distinct victory pose and winner enters victory state on match_end', () => {
  const poses = (['adnan', 'tika', 'dhira', 'iyen'] as const).map((charId) => {
    const st = createMatchState(charId, 'adnan', 'dojo', 'cpu');
    st.p1.state = 'victory';
    st.p1.animTime = 0.35;
    return { charId, pose: computeFighterPose(st.p1) };
  });

  // Verify every pair differs meaningfully across joints/weapon angles
  for (let i = 0; i < poses.length; i++) {
    for (let j = i + 1; j < poses.length; j++) {
      const a = poses[i].pose;
      const b = poses[j].pose;
      const diff =
        Math.abs(a.armFrontUpper - b.armFrontUpper) +
        Math.abs(a.armFrontFore - b.armFrontFore) +
        Math.abs(a.armBackUpper - b.armBackUpper) +
        Math.abs(a.hipDrop - b.hipDrop) +
        Math.abs(a.bodyTilt - b.bodyTilt) +
        Math.abs(a.torsoTwist - b.torsoTwist) +
        Math.abs(a.weaponReach - b.weaponReach);
      assert.ok(diff > 0.35, `Expected distinct victory poses for ${poses[i].charId} vs ${poses[j].charId}`);
    }
  }

  // Verify unique signature behaviors: Adnan goofy dance, Tika ballet pirouette, Dhira koprol, Iyen hopping
  const checkVictoryStyle = (charId: 'adnan' | 'tika' | 'dhira' | 'iyen', t: number) => {
    const m = createMatchState(charId, 'adnan', 'dojo', 'cpu');
    m.p1.state = 'victory';
    m.p1.animTime = t;
    return computeFighterPose(m.p1);
  };
  assert.ok(Math.abs(checkVictoryStyle('adnan', 0.25).hipSway) > 0.1, 'Adnan goofy dance hip sway');
  assert.ok(checkVictoryStyle('tika', 0.8).bodyYaw > 2.5, 'Tika ballet pirouette continuous yaw spin');
  assert.ok(checkVictoryStyle('dhira', 0.5).bodyTilt > 1.0 && checkVictoryStyle('dhira', 0.5).bodyLift > 20, 'Dhira koprol forward flip + lift');
  assert.ok(checkVictoryStyle('iyen', 0.24).bodyLift > 20, 'Iyen joyful hopping lift');

  // Winner remains in 'victory' state when roundPhase transitions to 'match_end'
  const match = createMatchState('iyen', 'dhira', 'park', 'cpu');
  match.roundPhase = 'fight';
  match.p1.roundsWon = 1;
  match.p2.hp = 0;
  for (let i = 0; i < 240; i++) {
    stepMatch(match, createEmptyInput(), createEmptyInput(), 0.02);
  }
  assert.equal(match.roundPhase, 'match_end');
  assert.equal(match.winnerSlot, 1);
  assert.equal(match.p1.state, 'victory');
});

test('Shockwave particles spawn on Super activation and heavy knockdown impacts', () => {
  const st = createMatchState('adnan', 'tika', 'dojo', 'training');
  st.p1.x = -35;
  st.p2.x = 35;
  st.p1.superMeter = 100;
  const p1In = createEmptyInput();
  p1In.superPressed = true;
  stepMatch(st, p1In, createEmptyInput(), 0.016);

  const hasAirShock = st.particles.some((p) => p.active && p.kind === 'shockwave');
  const hasGroundShock = st.particles.some((p) => p.active && p.kind === 'shockwave_ground');
  assert.equal(hasAirShock, true, 'Expected shockwave particle on Super activation');
  assert.equal(hasGroundShock, true, 'Expected ground shockwave particle on Super activation');
});

test('All 8 arenas and proportional character heights are configured cleanly', () => {
  assert.equal(STAGE_ORDER.length, 8);
  for (const stageId of STAGE_ORDER) {
    assert.ok(STAGES[stageId]);
    const st = createMatchState('adnan', 'tika', stageId, 'cpu');
    assert.equal(st.stageId, stageId);
  }
  assert.ok(CHARACTERS.adnan.standingHeight > CHARACTERS.tika.standingHeight);
  assert.ok(CHARACTERS.tika.standingHeight > CHARACTERS.dhira.standingHeight);
  assert.ok(CHARACTERS.dhira.standingHeight > CHARACTERS.iyen.standingHeight);
  const dhiraRatio = CHARACTERS.dhira.visual.heightScale / CHARACTERS.adnan.visual.heightScale;
  assert.ok(Math.abs(dhiraRatio - 2 / 3) < 0.02);
});

test('Double-tap dash, yawning backstep i-frames, and close throw breaking continuous block', () => {
  const st = createMatchState('adnan', 'tika', 'dojo', 'training');
  st.p1.x = -100;
  st.p2.x = 100;
  const p1In = createEmptyInput();
  const p2In = createEmptyInput();

  // Forward double-tap -> dash
  p1In.moveX = 1;
  stepMatch(st, p1In, p2In, 0.016);
  p1In.moveX = 0;
  stepMatch(st, p1In, p2In, 0.016);
  p1In.moveX = 1;
  stepMatch(st, p1In, p2In, 0.016);
  assert.equal(st.p1.state, 'dash');

  // Recover to idle, then backward double-tap -> backstep with i-frames
  p1In.moveX = 0;
  for (let i = 0; i < 20; i++) stepMatch(st, p1In, p2In, 0.02);
  assert.equal(st.p1.state, 'idle');

  p1In.moveX = -1;
  stepMatch(st, p1In, p2In, 0.016);
  p1In.moveX = 0;
  stepMatch(st, p1In, p2In, 0.016);
  p1In.moveX = -1;
  stepMatch(st, p1In, p2In, 0.016);
  assert.equal(st.p1.state, 'backstep');
  assert.ok(st.p1.invulnTimer >= 0.12, 'Backstep grants brief invulnerability');

  // Close throw breaks continuous block
  const throwState = createMatchState('tika', 'adnan', 'dojo', 'training');
  throwState.p1.x = -30;
  throwState.p2.x = 30;
  const tIn1 = createEmptyInput();
  const tIn2 = createEmptyInput();
  tIn2.blockHeld = true;
  tIn1.punchPressed = true;
  tIn1.kickHeld = true;

  const startHp = throwState.p2.hp;
  for (let i = 0; i < 16; i++) {
    stepMatch(throwState, tIn1, tIn2, 0.016);
    tIn1.punchPressed = false;
    tIn1.kickHeld = false;
  }
  assert.ok(throwState.p2.hp < startHp - 5, 'Throw must bypass block and deal full throw damage');
  assert.equal(throwState.p2.state, 'knockdown', 'Throw must knock down blocking opponent');
});

test('Ayah Adnan Mode Mager grants 1-hit Heavy armor & slow walk, Putaran Pemalas reflects projectiles', () => {
  const st = createMatchState('adnan', 'dhira', 'living_room', 'training');
  const p1In = createEmptyInput();
  const p2In = createEmptyInput();

  // Stand still for > 2.0s -> Mode Mager activates
  for (let i = 0; i < 110; i++) stepMatch(st, p1In, p2In, 0.02);
  assert.equal(st.p1.magerArmorHits, 1);
  assert.equal(st.p1.charFsmStatus, 'mager');

  // Walking in Mager is reduced to 0.72x walkSpeed
  p1In.moveX = 1;
  stepMatch(st, p1In, p2In, 0.016);
  assert.ok(
    Math.abs(st.p1.vx - CHARACTERS.adnan.walkSpeed * 0.72) < 1,
    `Expected Mager walk speed ~${CHARACTERS.adnan.walkSpeed * 0.72}, got ${st.p1.vx}`
  );

  // Heavy attack absorbs 1 hit without entering hitstun
  st.p1.x = -35;
  st.p2.x = 35;
  p1In.moveX = 0;
  p1In.moveY = -1;
  p1In.spPressed = true; // sp_down is a Heavy move
  p2In.punchPressed = true;
  stepMatch(st, p1In, p2In, 0.016);
  p1In.spPressed = false;
  p1In.moveY = 0;
  p2In.punchPressed = false;

  for (let i = 0; i < 12; i++) {
    stepMatch(st, p1In, p2In, 0.016);
  }
  assert.equal(st.p1.magerArmorHits, 0, 'Mager armor hit should be consumed on impact');
  assert.notEqual(st.p1.state, 'hitstun', 'Adnan should tank through hitstun using Mode Mager armor');

  // Putaran Pemalas (sp_back) reflects Kak Dhira origami projectile
  const reflState = createMatchState('adnan', 'dhira', 'living_room', 'training');
  reflState.p1.x = -190;
  reflState.p2.x = 190;
  const r1 = createEmptyInput();
  const r2 = createEmptyInput();
  r2.spPressed = true; // Dhira throws origami_arc toward P1
  stepMatch(reflState, r1, r2, 0.016);
  r2.spPressed = false;

  // Trigger Adnan sp_back (back + SP) while projectile travels across arena
  for (let i = 0; i < 16; i++) stepMatch(reflState, r1, r2, 0.016);
  r1.moveX = -1;
  r1.spPressed = true;
  stepMatch(reflState, r1, r2, 0.016);
  r1.moveX = 0;
  r1.spPressed = false;

  let reflected = false;
  for (let i = 0; i < 30; i++) {
    stepMatch(reflState, r1, r2, 0.016);
    if (reflState.projectiles.some((p) => p.active && p.ownerSlot === 1 && p.vx > 0)) {
      reflected = true;
      break;
    }
  }
  assert.equal(reflected, true, 'Putaran Pemalas should reflect incoming projectile back to owner 1');
});

test('Ibu Tika Perfect Parry, Mode Omelan recovery speedup, and Guard Burnout', () => {
  // Perfect Parry
  const parryState = createMatchState('adnan', 'tika', 'kitchen', 'training');
  parryState.p1.x = -35;
  parryState.p2.x = 35;
  const aIn = createEmptyInput();
  const tIn = createEmptyInput();

  aIn.punchPressed = true;
  stepMatch(parryState, aIn, tIn, 0.016);
  aIn.punchPressed = false;

  // Tap block right before active frames
  for (let i = 0; i < 4; i++) stepMatch(parryState, aIn, tIn, 0.016);
  tIn.blockHeld = true;
  for (let i = 0; i < 6; i++) {
    stepMatch(parryState, aIn, tIn, 0.016);
    if (parryState.p2.currentMove?.id === 'parry_counter') break;
  }
  assert.equal(parryState.p2.currentMove?.id, 'parry_counter', 'Fresh block press triggers Ibu Tika Perfect Parry');
  assert.ok(parryState.p2.omelanMeter >= 20, 'Perfect Parry increases Omelan meter');

  // Mode Omelan & Guard Burnout
  const omelanState = createMatchState('tika', 'adnan', 'kitchen', 'cpu');
  omelanState.roundPhase = 'fight';
  omelanState.p1.x = -40;
  omelanState.p2.x = 40;
  omelanState.p2.guardStamina = 10; // low stamina so blocked heavy triggers Burnout

  const p1In = createEmptyInput();
  const p2In = createEmptyInput();
  p2In.blockHeld = true;
  p1In.spPressed = true;
  p1In.moveY = -1; // Omelan Beruntun into guard

  for (let i = 0; i < 30; i++) {
    stepMatch(omelanState, p1In, p2In, 0.016);
    p1In.spPressed = false;
    p1In.moveY = 0;
  }
  assert.ok(omelanState.p1.omelanMeter >= 30, 'Blocking Tika attacks builds Mode Omelan');
  assert.equal(omelanState.p1.charFsmStatus, 'omelan');
  assert.ok(omelanState.p2.burnoutTimer > 0, 'Depleting guard stamina triggers Burnout');
  assert.equal(omelanState.p2.charFsmStatus, 'burnout');

  // Omelan Beruntun Low vs Overhead finisher mix-up: holding Down hits low through stand-back guard
  const mixState = createMatchState('tika', 'adnan', 'kitchen', 'training');
  mixState.p1.x = -40;
  mixState.p2.x = 40;
  const m1 = createEmptyInput();
  const m2 = createEmptyInput();
  m2.moveX = 1; // P2 (facing left) holds back = standing guard (blocked mid/overhead, vulnerable to low!)
  m1.moveY = -1;
  m1.spPressed = true;
  for (let i = 0; i < 35; i++) {
    stepMatch(mixState, m1, m2, 0.016);
    m1.spPressed = false;
    // Keep holding m1.moveY = -1 so final hit is LOW and breaks standing back-guard
  }
  assert.equal(mixState.p2.state, 'knockdown', 'Holding Down on Omelan Beruntun triggers Low finisher breaking standing guard');
});

test('Kak Dhira Pose Centil Counter Stance evades behind attacker and triggers Back Rise', () => {
  const st = createMatchState('adnan', 'dhira', 'library', 'training');
  st.p1.x = -35;
  st.p2.x = 35;
  const p1In = createEmptyInput();
  const p2In = createEmptyInput();

  // Dhira (P2, facing -1) holds forward/+1 (her back) + SP -> Pose Centil
  p2In.moveX = 1;
  p2In.spPressed = true;
  stepMatch(st, p1In, p2In, 0.016);
  p2In.moveX = 0;
  p2In.spPressed = false;
  assert.equal(st.p2.state, 'counter_stance');

  // Step through Dhira 4f startup so counter window is active, then Adnan punches
  for (let i = 0; i < 4; i++) stepMatch(st, p1In, p2In, 0.016);
  p1In.punchPressed = true;
  stepMatch(st, p1In, p2In, 0.016);
  p1In.punchPressed = false;

  let countered = false;
  for (let i = 0; i < 12; i++) {
    stepMatch(st, p1In, p2In, 0.016);
    if (st.p2.currentMove?.id === 'counter_slash') {
      countered = true;
      break;
    }
  }
  assert.equal(countered, true, 'Dhira Pose Centil should trigger counter_slash on hit');
  assert.ok(st.p2.x < st.p1.x, 'Dhira should evade behind Adnan during Pose Centil counter');

  // Back Rise wakeup moves backward (clear dramatic slow-mo from counter_slash first)
  st.dramaticCam.active = false;
  st.speedRamp.phase = 'normal';
  st.speedRamp.timer = 0;
  st.timeScale = 1;
  st.hitstopTimer = 0;
  st.p2.state = 'knockdown';
  st.p2.y = 0;
  st.p2.stateTimer = 0.01;
  st.p2.x = 80;
  st.p2.facing = -1;
  const beforeX = st.p2.x;
  stepMatch(st, createEmptyInput(), createEmptyInput(), 0.02);
  assert.equal(st.p2.state, 'wakeup');
  assert.equal(st.p2.backRiseActive, true);
  stepMatch(st, createEmptyInput(), createEmptyInput(), 0.05);
  assert.ok(st.p2.x > beforeX, 'Dhira Back Rise rolls backward away from opponent');

  // Low crouch hurtbox avoids high jab
  st.p2.state = 'crouch';
  const jabBox = getMoveHitboxWorld(st.p1, CHARACTERS.adnan.moves.p1);
  const crouchHurt = getFighterHurtbox(st.p2);
  assert.ok(jabBox.bottom > crouchHurt.top, 'Adnan high jab clears crouching Kak Dhira');
});

test('Dik Iyen kelereng traps trip moving opponent, Tantrum Roll dodges highs, and Mode Rewel pushes corner pressure', () => {
  const st = createMatchState('iyen', 'tika', 'park', 'training');
  st.p1.x = -110;
  st.p2.x = 60;
  const p1In = createEmptyInput();
  const p2In = createEmptyInput();

  // P1 Iyen back + SP -> spawns 3 floor kelereng_trap projectiles
  p1In.moveX = -1;
  p1In.spPressed = true;
  stepMatch(st, p1In, p2In, 0.016);
  p1In.moveX = 0;
  p1In.spPressed = false;
  assert.ok(st.projectiles.some((p) => p.active && p.type === 'kelereng_trap'));

  // P2 Tika walks forward onto the traps -> slips into knockdown
  p2In.moveX = -1;
  let slipped = false;
  for (let i = 0; i < 45; i++) {
    stepMatch(st, p1In, p2In, 0.016);
    if (st.p2.state === 'knockdown') {
      slipped = true;
      break;
    }
  }
  assert.equal(slipped, true, 'Walking onto kelereng_trap should trip opponent into knockdown');

  // Wait for Iyen sp_back recovery and clear hitstop/slow-mo from trap hit before testing sp_down
  st.hitstopTimer = 0;
  st.dramaticCam.active = false;
  st.timeScale = 1;
  p2In.moveX = 0;
  for (let i = 0; i < 30; i++) stepMatch(st, p1In, p2In, 0.02);
  p1In.moveY = -1;
  p1In.spPressed = true;
  stepMatch(st, p1In, p2In, 0.016);
  p1In.moveY = 0;
  p1In.spPressed = false;
  assert.equal(st.p1.currentMove?.id, 'sp_down');
  assert.equal(getFighterHurtbox(st.p1).top - getFighterHurtbox(st.p1).bottom, CHARACTERS.iyen.crouchingHeight);

  // Mode Rewel triggers on cumulative >= 85 damage and pushes nearby opponent away
  const rewelState = createMatchState('adnan', 'iyen', 'park', 'cpu');
  rewelState.roundPhase = 'fight';
  rewelState.p1.x = -35;
  rewelState.p2.x = 35;
  rewelState.p2.damageTakenSinceTantrum = 82;
  const aIn = createEmptyInput();
  aIn.punchPressed = true;
  aIn.moveY = -1; // low crouch_p hits Iyen for 7 dmg -> crosses 85 threshold
  let tantrumSeen = false;
  for (let i = 0; i < 20; i++) {
    const cues = stepMatch(rewelState, aIn, createEmptyInput(), 0.016);
    aIn.punchPressed = false;
    aIn.moveY = 0;
    if (cues.includes('tantrum_cry') || rewelState.p2.state === 'tantrum') {
      tantrumSeen = true;
      break;
    }
  }
  assert.equal(tantrumSeen, true, 'Crossing 85 cumulative damage triggers Dik Iyen Mode Rewel tantrum');
  assert.equal(rewelState.p2.charFsmStatus, 'rewel');
  assert.equal(rewelState.p1.state, 'hitstun', 'Tantrum shockwave pushes nearby attacker into hitstun');
});

test('Face mask and GLB model asset mappings exist for all 7 characters', () => {
  const expectedFiles: Record<string, string> = {
    adnan: '/assets/aistudio/Ayah_Adnan_fabd0a5b.png',
    tika: '/assets/aistudio/Ibu_TIka_4d5a6b7c.png',
    dhira: '/assets/aistudio/Kak_Dhira_4ca87974.png',
    iyen: '/assets/aistudio/Dik_Iyen_5d7e9c6f.png',
  };

  assert.deepEqual(CHARACTER_ORDER, ['adnan', 'tika', 'dhira', 'iyen', 'chibi', 'wiras', 'dnan']);

  for (const id of CHARACTER_ORDER) {
    assert.ok(CHARACTER_COLOR_THEMES[id], `Missing color theme for ${id}`);
    assert.ok(FACE_MASK_PATHS[id], `Missing portrait path for ${id}`);
    if (expectedFiles[id]) {
      assert.equal(FACE_MASK_PATHS[id], expectedFiles[id]);
      const diskPath = path.join(process.cwd(), 'public', FACE_MASK_PATHS[id].replace(/^\//, ''));
      assert.equal(fs.existsSync(diskPath), true, `Missing face mask file on disk: ${diskPath}`);
    } else {
      assert.ok(
        FACE_MASK_PATHS[id].startsWith('data:image/svg+xml'),
        `Expected inline SVG portrait for 3D character ${id}`
      );
      assert.equal(isGlbCharacter(id), true, `Expected GLB mapping for ${id}`);
      const glbRel = GLB_CHARACTER_PATHS[id]!;
      const glbDiskPath = path.join(process.cwd(), 'public', glbRel.replace(/^\//, ''));
      assert.equal(fs.existsSync(glbDiskPath), true, `Missing GLB file on disk: ${glbDiskPath}`);
    }
  }
});

test('Face mask defaults to enabled and HUD portrait preview activates by default', () => {
  assert.equal(DEFAULT_FACE_MASK_ENABLED, true);
  assert.equal(readFaceMaskSetting(null), true);

  const mem = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => {
      mem.set(k, v);
    },
  };

  assert.equal(readFaceMaskSetting(mockStorage), true);
  writeFaceMaskSetting(mockStorage, true);
  assert.equal(mem.get(FACE_MASK_STORAGE_KEY), '1');
  assert.equal(readFaceMaskSetting(mockStorage), true);
  writeFaceMaskSetting(mockStorage, false);
  assert.equal(mem.get(FACE_MASK_STORAGE_KEY), '0');
  assert.equal(readFaceMaskSetting(mockStorage), false);

  for (const id of CHARACTER_ORDER) {
    assert.equal(getHudFacePortraitSpec(id, false), null);
    assert.deepEqual(getHudFacePortraitSpec(id, true), {
      charId: id,
      src: FACE_MASK_PATHS[id],
    });
  }

  const p1Svg = buildHudOvalFrameSvg(1);
  const p2Svg = buildHudOvalFrameSvg(2);
  assert.ok(p1Svg.includes('viewBox="0 0 100 120"'));
  assert.ok(p1Svg.includes('<ellipse'));
  assert.ok(p1Svg.includes('data-slot="1"'));
  assert.ok(p2Svg.includes('data-slot="2"'));
  assert.ok(p1Svg.includes('stroke="#FFFFFF"'));
  assert.ok(p1Svg.includes('stroke="#111111"'));
  assert.ok(p1Svg.includes('#FF0000'));
  assert.ok(p1Svg.includes('<path'));
});

test('Chibi and Wiras GLB characters resolve animations and complete full combat movesets', () => {
  for (const cid of ['chibi', 'wiras'] as const) {
    const m = createMatchState(cid, cid === 'chibi' ? 'wiras' : 'chibi', 'dojo', 'training');
    const f = m.p1;
    assert.equal(resolveGlbAnimationDirective(f).clip, 'Idle');

    f.state = 'walk_fwd';
    assert.equal(resolveGlbAnimationDirective(f).clip, 'Walk');

    f.state = 'dash';
    assert.equal(resolveGlbAnimationDirective(f).clip, cid === 'chibi' ? 'Roll' : 'Run');

    f.state = 'jump';
    assert.equal(resolveGlbAnimationDirective(f).clip, 'Jump');

    f.state = 'block';
    assert.equal(resolveGlbAnimationDirective(f).clip, 'Guard');

    f.state = 'attack';
    f.currentMove = CHARACTERS[cid].moves.p1;
    assert.equal(resolveGlbAnimationDirective(f).clip, 'Punch');

    f.currentMove = CHARACTERS[cid].moves.super;
    f.moveTimer = 0.05;
    assert.equal(
      resolveGlbAnimationDirective(f).clip,
      cid === 'chibi' ? 'Somersault' : 'Roundhouse'
    );

    f.moveTimer = f.currentMove.startup + f.currentMove.active * 0.9;
    assert.equal(
      resolveGlbAnimationDirective(f).clip,
      cid === 'chibi' ? 'Uppercut' : 'Kick'
    );

    f.currentMove = null;
    f.state = 'victory';
    assert.equal(
      resolveGlbAnimationDirective(f).clip,
      cid === 'chibi' ? 'Somersault' : 'Roundhouse'
    );
  }

  // Verify Chibi and Wiras can fight a real match step and trigger specials + Super Ultra
  const duel = createMatchState('chibi', 'wiras', 'dojo', 'training');
  assert.equal(duel.roundPhase, 'fight');
  duel.p1.x = -55;
  duel.p2.x = 55;
  duel.p1.superMeter = 100;
  const p1In = createEmptyInput();
  p1In.superPressed = true;
  const cues = stepMatch(duel, p1In, createEmptyInput(), 0.016);
  assert.equal(duel.p1.state, 'attack');
  assert.equal(duel.p1.currentMove?.id, 'super');
  assert.ok(cues.includes('super_activate'));
});

test('Wiras anti-gravity flight sustains altitude and performs spinning flying ballet kick Super', () => {
  const st = createMatchState('wiras', 'adnan', 'rooftop', 'training');
  assert.equal(st.p1.hoverFuel, WIRAS_HOVER_FUEL_MAX);

  // Jump up and hold Up to engage anti-gravity hover
  const wIn = createEmptyInput();
  wIn.moveY = 1;
  stepMatch(st, wIn, createEmptyInput(), 0.016);
  assert.equal(st.p1.state, 'jump');

  for (let i = 0; i < 45; i++) {
    stepMatch(st, wIn, createEmptyInput(), 0.02);
  }
  assert.ok(st.p1.y > 110, `Expected Wiras anti-gravity hover altitude > 110, got ${st.p1.y}`);
  assert.ok(st.p1.hoverFuel < WIRAS_HOVER_FUEL_MAX, 'Hovering consumes hoverFuel');

  // Procedural transform shows hover ring during flight
  const hoverTx = computeGlbProceduralTransform(st.p1);
  assert.equal(hoverTx.showHoverRing, true);

  // Release Up and hold Down -> fast descent lands cleanly and refills hoverFuel
  wIn.moveY = -1;
  for (let i = 0; i < 60 && st.p1.y > 0; i++) {
    stepMatch(st, wIn, createEmptyInput(), 0.02);
  }
  assert.equal(st.p1.y, 0);
  assert.equal(st.p1.hoverFuel, WIRAS_HOVER_FUEL_MAX);

  // Trigger Super Ultra "TENDANGAN BALET TERBANG" close to opponent -> lifts off, spins 360 deg & lands multi-hit ballet kicks
  assert.equal(CHARACTERS.wiras.moves.super.name, 'TENDANGAN BALET TERBANG');
  st.p1.x = -50;
  st.p2.x = 45;
  st.p1.superMeter = 100;
  wIn.moveY = 0;
  wIn.superPressed = true;
  stepMatch(st, wIn, createEmptyInput(), 0.016);
  wIn.superPressed = false;
  assert.equal(st.p1.currentMove?.id, 'super');
  assert.equal(st.p1.currentMove?.isAerialHover, true);

  const startHp = st.p2.hp;
  let maxSpinY = 0;
  for (let i = 0; i < 60; i++) {
    st.hitstopTimer = 0;
    stepMatch(st, wIn, createEmptyInput(), 0.02);
    if (st.p1.currentMove?.id === 'super') {
      const tx = computeGlbProceduralTransform(st.p1);
      maxSpinY = Math.max(maxSpinY, Math.abs(tx.spinY));
      assert.equal(tx.showHoverRing, true);
    }
  }
  assert.ok(maxSpinY > 2.5, `Expected continuous 360 ballet pirouette spinY, got ${maxSpinY}`);
  assert.ok(st.p2.hp < startHp, 'Flying ballet kick Super should hit grounded opponent');
});

test('Chibi rolls like a wheel on the floor and executes alternating multi-slam Super', () => {
  const st = createMatchState('chibi', 'wiras', 'living_room', 'training');
  const cIn = createEmptyInput();

  // Trigger Chibi sp_down (Roda Guling Turbo)
  cIn.moveY = -1;
  cIn.spPressed = true;
  stepMatch(st, cIn, createEmptyInput(), 0.016);
  cIn.moveY = 0;
  cIn.spPressed = false;
  assert.equal(st.p1.currentMove?.id, 'sp_down');
  assert.equal(resolveGlbAnimationDirective(st.p1).clip, 'Roll');
  assert.equal(
    getFighterHurtbox(st.p1).top - getFighterHurtbox(st.p1).bottom,
    CHARACTERS.chibi.crouchingHeight
  );

  // Wheel roll procedural transform spins continuously along Z
  st.p1.animTime = 0.5;
  const wheelTx = computeGlbProceduralTransform(st.p1);
  assert.ok(Math.abs(wheelTx.spinZ) > 5, `Expected fast Z-axis wheel roll spin, got ${wheelTx.spinZ}`);
  assert.ok(wheelTx.holderY < 0, 'Wheel roll lowers body pivot flush to floor');

  // Reset and test Chibi Super Multi-Slam ("BANTINGAN BERTUBI-TUBI")
  const slamDuel = createMatchState('chibi', 'wiras', 'dojo', 'training');
  slamDuel.p1.x = -35;
  slamDuel.p2.x = 35;
  slamDuel.p1.superMeter = 100;
  const sIn = createEmptyInput();
  sIn.superPressed = true;
  stepMatch(slamDuel, sIn, createEmptyInput(), 0.016);
  sIn.superPressed = false;
  assert.equal(slamDuel.p1.currentMove?.name, 'BANTINGAN BERTUBI-TUBI');
  assert.equal(slamDuel.p1.currentMove?.isMultiSlam, true);

  let slamAudioCount = 0;
  let sawNegativeSideSlam = false;
  for (let i = 0; i < 85; i++) {
    slamDuel.hitstopTimer = 0;
    slamDuel.timeScale = 1;
    const cues = stepMatch(slamDuel, sIn, createEmptyInput(), 0.02);
    for (const c of cues) {
      if (c === 'body_slam') slamAudioCount += 1;
    }
    if (slamDuel.p2.x < slamDuel.p1.x) {
      sawNegativeSideSlam = true;
    }
  }
  assert.ok(slamAudioCount >= 4, `Expected >= 4 body_slam hits during multi-slam, got ${slamAudioCount}`);
  assert.equal(sawNegativeSideSlam, true, 'Expected Chibi to slam opponent back and forth across both sides');
  assert.ok(slamDuel.p2.hp <= slamDuel.p2.maxHp - 35, 'Expected full multi-slam damage to connect');
});

test('Strict arena dark mode triggers whenever Chibi, Wiras, or Dnan participates on any stage', () => {
  const lightRoster = CHARACTER_ORDER.filter((c) => c !== 'chibi' && c !== 'wiras' && c !== 'dnan');
  for (const p1 of CHARACTER_ORDER) {
    for (const p2 of CHARACTER_ORDER) {
      const expected =
        p1 === 'chibi' ||
        p1 === 'wiras' ||
        p1 === 'dnan' ||
        p2 === 'chibi' ||
        p2 === 'wiras' ||
        p2 === 'dnan';
      assert.equal(
        shouldUseArenaDarkMode(p1, p2),
        expected,
        `Unexpected dark mode result for ${p1} vs ${p2}`
      );
    }
  }
  for (const p1 of lightRoster) {
    for (const p2 of lightRoster) {
      assert.equal(shouldUseArenaDarkMode(p1, p2), false);
    }
  }
  assert.equal(STAGE_ORDER.length, 8);
  assert.equal(shouldUseArenaDarkMode('chibi', 'adnan'), true);
  assert.equal(shouldUseArenaDarkMode('tika', 'wiras'), true);
  assert.equal(shouldUseArenaDarkMode('dnan', 'adnan'), true);
  assert.equal(shouldUseArenaDarkMode('iyen', 'dnan'), true);
  assert.equal(shouldUseArenaDarkMode('wiras', 'chibi'), true);
});

test('Dramatic VFX burst shards switch to crisp light ink in arena dark mode', () => {
  const evt = {
    seq: 1,
    x: 0,
    y: 80,
    dirX: 1 as const,
    heavy: false,
    strongest: false,
    text: 'CRITICAL!' as const,
    ownerSlot: 1 as const,
  };
  const lightPool = createVfxPool();
  spawnVfxBurst(lightPool, 320, 240, evt, '#E11D48', false);
  const lightShards = lightPool.shards.filter((s) => s.active);
  assert.ok(lightShards.length > 0);
  assert.equal(lightShards.some((s) => s.color === '#111111'), true);
  assert.equal(lightShards.some((s) => s.color === '#F8FAFC'), false);

  const darkPool = createVfxPool();
  spawnVfxBurst(darkPool, 320, 240, evt, '#E11D48', true);
  const darkShards = darkPool.shards.filter((s) => s.active);
  assert.ok(darkShards.length > 0);
  assert.equal(darkShards.some((s) => s.color === '#F8FAFC'), true);
  assert.equal(darkShards.some((s) => s.color === '#111111'), false);
});

test('Natural blocking pose leans forward into an athletic forearm shell and absorbs impacts', () => {
  for (const cid of ['adnan', 'tika', 'dhira', 'iyen'] as const) {
    const st = createMatchState(cid, 'adnan', 'dojo', 'training');
    st.p1.state = 'block';
    st.p1.hitFlashTimer = 0;
    const guardPose = computeFighterPose(st.p1);
    assert.ok(guardPose.torsoLean > 0.1, `${cid} block torsoLean (${guardPose.torsoLean}) must lean slightly forward`);
    assert.ok(guardPose.torsoTwist < -0.25, `${cid} block torsoTwist (${guardPose.torsoTwist}) should angle lead shoulder`);
    assert.ok(guardPose.legFrontLower < -0.5, `${cid} block front knee should bend athletically`);
    assert.ok(guardPose.armFrontFore > 1.8 && guardPose.armBackFore > 1.8, `${cid} block forearms must guard head/chest`);

    st.p1.hitFlashTimer = 0.08;
    const absorbPose = computeFighterPose(st.p1);
    assert.ok(absorbPose.hipDrop > guardPose.hipDrop, `${cid} block impact should compress hips`);
    assert.ok(absorbPose.bodyReachX < 0, `${cid} block impact should show braced recoil`);
  }
});

test('Epic attacks drive forward bodyReachX and GLB holderX into target contact with zero air gap', () => {
  const st = createMatchState('adnan', 'tika', 'dojo', 'training');
  for (const mid of ['p1', 'p3', 'k2', 'throw'] as const) {
    const move = CHARACTERS.adnan.moves[mid];
    st.p1.state = 'attack';
    st.p1.currentMove = move;
    st.p1.moveTimer = move.startup + move.active * 0.5;
    const p = computeFighterPose(st.p1);
    assert.ok(p.bodyReachX > 8, `Expected ${mid} active bodyReachX > 8, got ${p.bodyReachX}`);
  }

  for (const cid of ['chibi', 'wiras'] as const) {
    const g = createMatchState(cid, 'adnan', 'dojo', 'training');
    const move = CHARACTERS[cid].moves.p3;
    g.p1.state = 'attack';
    g.p1.currentMove = move;
    g.p1.moveTimer = move.startup + move.active * 0.5;
    const tx = computeGlbProceduralTransform(g.p1);
    assert.ok(tx.holderX > 8, `Expected GLB ${cid} active holderX > 8, got ${tx.holderX}`);
  }

  // Zero-gap contact snapping brings long-range melee hits flush against defender body
  const pairs: Array<[typeof CHARACTER_ORDER[number], typeof CHARACTER_ORDER[number], 'p1' | 'k2' | 'p3']> = [
    ['adnan', 'tika', 'p1'],
    ['iyen', 'adnan', 'k2'],
    ['dhira', 'tika', 'p3'],
    ['chibi', 'wiras', 'p1'],
    ['wiras', 'chibi', 'k2'],
  ];
  for (const [attId, defId, mid] of pairs) {
    const m = createMatchState(attId, defId, 'dojo', 'training');
    const move = CHARACTERS[attId].moves[mid];
    m.p1.x = -75;
    m.p2.x = 75;
    const snapped = snapMeleeContact(m.p1, m.p2, move);
    assert.equal(snapped, true, `Expected ${attId} ${mid} at 150px dist to snap inward`);
    const maxDist = computeMeleeContactDistance(m.p1, m.p2, move);
    const minPush = (CHARACTERS[attId].hurtboxWidth + CHARACTERS[defId].hurtboxWidth) * 0.36;
    const distAfter = Math.abs(m.p2.x - m.p1.x);
    assert.ok(distAfter <= maxDist + 0.01, `${attId} vs ${defId} snapped dist (${distAfter}) <= max (${maxDist})`);
    assert.ok(distAfter >= minPush, `${attId} vs ${defId} snapped dist (${distAfter}) >= pushbox min (${minPush})`);
  }
});

test('Unarmed characters cycle punches (R punch, L punch, R elbow, L elbow) and kicks (R/L kick, R/L spin, R/L knee)', () => {
  assert.equal(isUnarmedCharacter('chibi'), true);
  assert.equal(isUnarmedCharacter('wiras'), true);
  assert.equal(isUnarmedCharacter('dnan'), true);
  for (const armedId of ['adnan', 'tika', 'dhira', 'iyen'] as const) {
    assert.equal(isUnarmedCharacter(armedId), false);
  }

  for (const cid of ['chibi', 'wiras', 'dnan'] as const) {
    // 1) Continuous punches cycle: right_punch -> left_punch -> right_elbow -> left_elbow -> right_punch
    const pMatch = createMatchState(cid, 'adnan', 'dojo', 'training');
    pMatch.p1.x = -55;
    pMatch.p2.x = 55;
    const punchLabels: string[] = [];
    const pInput = createEmptyInput();
    for (let tap = 0; tap < 5; tap++) {
      const expectedVariant = tap % 4;
      pInput.punchPressed = true;
      stepMatch(pMatch, pInput, createEmptyInput(), 0.016);
      pInput.punchPressed = false;
      // Wait for chain transition if needed, then advance into active frames
      for (
        let step = 0;
        step < 60 &&
        (pMatch.p1.state !== 'attack' ||
          pMatch.p1.activeStrikeVariant !== expectedVariant ||
          !pMatch.p1.currentMove ||
          pMatch.p1.moveTimer < pMatch.p1.currentMove.startup + pMatch.p1.currentMove.active * 0.4);
        step++
      ) {
        pMatch.hitstopTimer = 0;
        pMatch.timeScale = 1;
        stepMatch(pMatch, pInput, createEmptyInput(), 0.016);
      }
      const overlay = computeGlbUnarmedBoneOverlay(pMatch.p1);
      assert.ok(overlay, `Expected bone overlay during ${cid} punch tap ${tap}`);
      punchLabels.push(overlay.label);
      // After 4th hit finishes chain (p4), let fighter return to idle before 5th tap
      if (tap === 3) {
        for (let i = 0; i < 40 && pMatch.p1.state === 'attack'; i++) {
          pMatch.hitstopTimer = 0;
          stepMatch(pMatch, pInput, createEmptyInput(), 0.02);
        }
      }
    }
    assert.deepEqual(punchLabels, [
      'right_punch',
      'left_punch',
      'right_elbow',
      'left_elbow',
      'right_punch',
    ]);

    // 2) Continuous kicks cycle: right_kick -> left_kick -> right_spin_kick -> left_spin_kick -> right_knee -> left_knee -> right_kick
    const kMatch = createMatchState(cid, 'adnan', 'dojo', 'training');
    kMatch.p1.x = -55;
    kMatch.p2.x = 55;
    const kickLabels: string[] = [];
    const kickSpinYs: number[] = [];
    const kInput = createEmptyInput();
    for (let tap = 0; tap < 7; tap++) {
      const expectedVariant = tap % 6;
      kInput.kickPressed = true;
      stepMatch(kMatch, kInput, createEmptyInput(), 0.016);
      kInput.kickPressed = false;
      for (
        let step = 0;
        step < 60 &&
        (kMatch.p1.state !== 'attack' ||
          kMatch.p1.activeStrikeVariant !== expectedVariant ||
          !kMatch.p1.currentMove ||
          kMatch.p1.moveTimer < kMatch.p1.currentMove.startup + kMatch.p1.currentMove.active * 0.4);
        step++
      ) {
        kMatch.hitstopTimer = 0;
        kMatch.timeScale = 1;
        stepMatch(kMatch, kInput, createEmptyInput(), 0.016);
      }
      const overlay = computeGlbUnarmedBoneOverlay(kMatch.p1);
      assert.ok(overlay, `Expected bone overlay during ${cid} kick tap ${tap}`);
      kickLabels.push(overlay.label);
      kickSpinYs.push(computeGlbProceduralTransform(kMatch.p1).spinY);
      if (tap === 3) {
        for (let i = 0; i < 40 && kMatch.p1.state === 'attack'; i++) {
          kMatch.hitstopTimer = 0;
          stepMatch(kMatch, kInput, createEmptyInput(), 0.02);
        }
      }
    }
    assert.deepEqual(kickLabels, [
      'right_kick',
      'left_kick',
      'right_spin_kick',
      'left_spin_kick',
      'right_knee',
      'left_knee',
      'right_kick',
    ]);
    assert.equal(kickSpinYs[0], 0);
    assert.equal(kickSpinYs[1], 0);
    assert.ok(kickSpinYs[2] < -0.5, `Expected right_spin_kick negative spinY, got ${kickSpinYs[2]}`);
    assert.ok(kickSpinYs[3] > 0.5, `Expected left_spin_kick opposite positive spinY, got ${kickSpinYs[3]}`);
    assert.equal(kickSpinYs[4], 0);
    assert.equal(kickSpinYs[5], 0);
  }

  // Armed characters stay on variant 0 (normal weapon behavior untouched)
  const armed = createMatchState('adnan', 'tika', 'dojo', 'training');
  const armIn = createEmptyInput();
  armIn.punchPressed = true;
  stepMatch(armed, armIn, createEmptyInput(), 0.016);
  assert.equal(armed.p1.activeStrikeVariant, 0);
  armIn.punchPressed = true;
  for (let i = 0; i < 6; i++) stepMatch(armed, createEmptyInput(), createEmptyInput(), 0.02);
  stepMatch(armed, armIn, createEmptyInput(), 0.016);
  assert.equal(armed.p1.activeStrikeVariant, 0);
});

test('Unarmed diagonal jumps (up-right / up-left) perform somersaults for Chibi & Wiras, straight up jumps normally, and crouch_k alternates spinning sweeps', () => {
  for (const cid of ['chibi', 'wiras'] as const) {
    // Straight Up Jump -> Normal Jump
    const straight = createMatchState(cid, 'adnan', 'dojo', 'training');
    const upIn = createEmptyInput();
    upIn.moveY = 1;
    stepMatch(straight, upIn, createEmptyInput(), 0.016);
    stepMatch(straight, upIn, createEmptyInput(), 0.05);
    assert.equal(straight.p1.state, 'jump');
    assert.equal(straight.p1.jumpDir, 0);
    assert.equal(resolveGlbAnimationDirective(straight.p1).clip, 'Jump');
    assert.equal(computeGlbProceduralTransform(straight.p1).spinZ, 0);

    // Up-Right Diagonal Jump -> Somersault flipping right
    const jumpRight = createMatchState(cid, 'adnan', 'dojo', 'training');
    const upRightIn = createEmptyInput();
    upRightIn.moveY = 1;
    upRightIn.moveX = 1;
    stepMatch(jumpRight, upRightIn, createEmptyInput(), 0.016);
    stepMatch(jumpRight, upRightIn, createEmptyInput(), 0.08);
    assert.equal(jumpRight.p1.state, 'jump');
    assert.equal(jumpRight.p1.jumpDir, 1);
    assert.equal(resolveGlbAnimationDirective(jumpRight.p1).clip, 'Somersault');
    const spinRight = computeGlbProceduralTransform(jumpRight.p1).spinZ;
    assert.ok(Math.abs(spinRight) > 0.5, `Expected somersault spinZ for ${cid} jump right, got ${spinRight}`);

    // Up-Left Diagonal Jump -> Somersault flipping opposite direction
    const jumpLeft = createMatchState(cid, 'adnan', 'dojo', 'training');
    const upLeftIn = createEmptyInput();
    upLeftIn.moveY = 1;
    upLeftIn.moveX = -1;
    stepMatch(jumpLeft, upLeftIn, createEmptyInput(), 0.016);
    stepMatch(jumpLeft, upLeftIn, createEmptyInput(), 0.08);
    assert.equal(jumpLeft.p1.state, 'jump');
    assert.equal(jumpLeft.p1.jumpDir, -1);
    assert.equal(resolveGlbAnimationDirective(jumpLeft.p1).clip, 'Somersault');
    const spinLeft = computeGlbProceduralTransform(jumpLeft.p1).spinZ;
    assert.ok(spinLeft * spinRight < 0, `Expected opposite spinZ for up-left (${spinLeft}) vs up-right (${spinRight})`);
  }

  for (const cid of ['chibi', 'wiras', 'dnan'] as const) {
    // Down + Kick -> Menjegal berputar alternating right and left legs
    const sweepSt = createMatchState(cid, 'adnan', 'dojo', 'training');
    const sweepLabels: string[] = [];
    const sweepSpinYs: number[] = [];
    const sweepTokens: string[] = [];
    const swIn = createEmptyInput();
    for (let s = 0; s < 3; s++) {
      swIn.moveY = -1;
      swIn.kickPressed = true;
      stepMatch(sweepSt, swIn, createEmptyInput(), 0.016);
      swIn.kickPressed = false;
      assert.equal(sweepSt.p1.currentMove?.id, 'crouch_k');
      while (
        sweepSt.p1.state === 'attack' &&
        sweepSt.p1.currentMove &&
        sweepSt.p1.moveTimer < sweepSt.p1.currentMove.startup + sweepSt.p1.currentMove.active * 0.5
      ) {
        sweepSt.hitstopTimer = 0;
        stepMatch(sweepSt, swIn, createEmptyInput(), 0.016);
      }
      const overlay = computeGlbUnarmedBoneOverlay(sweepSt.p1);
      const tx = computeGlbProceduralTransform(sweepSt.p1);
      const dir = resolveGlbAnimationDirective(sweepSt.p1);
      assert.ok(overlay);
      sweepLabels.push(overlay.label);
      sweepSpinYs.push(tx.spinY);
      sweepTokens.push(dir.attackToken);
      assert.ok(tx.holderY < 0, `Expected low sweep holderY < 0 for ${cid}`);
      for (let i = 0; i < 40 && sweepSt.p1.state === 'attack'; i++) {
        sweepSt.hitstopTimer = 0;
        stepMatch(sweepSt, swIn, createEmptyInput(), 0.02);
      }
    }
    assert.deepEqual(sweepLabels, ['right_sweep', 'left_sweep', 'right_sweep']);
    assert.deepEqual(sweepTokens, ['crouch_k_v0', 'crouch_k_v1', 'crouch_k_v0']);
    assert.ok(sweepSpinYs[0] < -0.5);
    assert.ok(sweepSpinYs[1] > 0.5);
    assert.ok(sweepSpinYs[2] < -0.5);
  }
});

test('Dnan jump weakness: no diagonal somersault (up / up-right / up-left) and noticeably shorter heavy hop', () => {
  for (const dirX of [0, 1, -1] as const) {
    const dnanSt = createMatchState('dnan', 'adnan', 'dojo', 'training');
    const inJump = createEmptyInput();
    inJump.moveY = 1;
    inJump.moveX = dirX;
    stepMatch(dnanSt, inJump, createEmptyInput(), 0.016);
    let maxY = dnanSt.p1.y;
    for (let i = 0; i < 40 && dnanSt.p1.state === 'jump'; i++) {
      stepMatch(dnanSt, createEmptyInput(), createEmptyInput(), 0.016);
      maxY = Math.max(maxY, dnanSt.p1.y);
      if (dnanSt.p1.state !== 'jump') break;
      const directive = resolveGlbAnimationDirective(dnanSt.p1);
      const tx = computeGlbProceduralTransform(dnanSt.p1);
      assert.equal(directive.clip, 'Jump', `Dnan must never somersault for moveX=${dirX}`);
      assert.ok(Math.abs(tx.spinZ) < 0.2, `Dnan diagonal jump must not spin-flip (spinZ=${tx.spinZ})`);
    }
    assert.ok(maxY > 40 && maxY < 70, `Expected short heavy Dnan jump peak (40-70), got ${maxY}`);
  }
});

test('Dnan moves slower, increments idleTime for Dangdut dances, leaps head-first dragging opponent on Sundulan Batu, and shields head strikes', () => {
  assert.ok(CHARACTERS.dnan.walkSpeed < CHARACTERS.wiras.walkSpeed);
  assert.ok(CHARACTERS.dnan.walkSpeed < CHARACTERS.chibi.walkSpeed);
  assert.equal(CHARACTERS.dnan.moves.super.name, 'SUNDULAN BATU');

  const st = createMatchState('dnan', 'adnan', 'living_room', 'training');
  for (let i = 0; i < 30; i++) {
    stepMatch(st, createEmptyInput(), createEmptyInput(), 0.05);
  }
  assert.ok(st.p1.idleTime >= 1.4, `Expected Dnan idleTime to accumulate for Dangdut idle, got ${st.p1.idleTime}`);

  // Execute SUNDULAN BATU from mid-range: Dnan leaps forward airborne, drags opponent, then blasts into slow-mo knockdown
  st.p1.x = -140;
  st.p2.x = -15;
  st.p1.superMeter = 100;
  const sIn = createEmptyInput();
  sIn.superPressed = true;
  stepMatch(st, sIn, createEmptyInput(), 0.016);
  sIn.superPressed = false;
  assert.equal(st.p1.currentMove?.id, 'super');
  assert.equal(st.pendingSuperName, 'SUNDULAN BATU');

  let sawAirborneDive = false;
  let sawDraggedHitstun = false;
  let sawSlowMoLaunch = false;
  let sawFarKnockback = false;
  for (let i = 0; i < 180; i++) {
    st.hitstopTimer = 0;
    stepMatch(st, createEmptyInput(), createEmptyInput(), 0.016);
    if (st.p1.state === 'attack' && st.p1.y > 4 && st.p1.vx > 450) {
      sawAirborneDive = true;
    }
    if (st.p2.state === 'hitstun' && st.p2.x > 10) {
      sawDraggedHitstun = true;
    }
    if (st.p2.state === 'knockdown' && st.speedRamp.phase === 'slowmo' && st.timeScale < 0.3) {
      sawSlowMoLaunch = true;
    }
    if (st.p2.state === 'knockdown' && st.p2.x > 165) {
      sawFarKnockback = true;
    }
  }
  assert.equal(sawAirborneDive, true, 'Sundulan Batu must leap Dnan forward into the air');
  assert.equal(sawDraggedHitstun, true, 'Sundulan Batu must drag opponent along before releasing');
  assert.equal(sawSlowMoLaunch, true, 'Sundulan Batu must trigger dramatic slow-motion launch');
  assert.equal(sawFarKnockback, true, 'Sundulan Batu must launch opponent far across the arena');

  // Test Hard Shield Head immunity ("Tameng Kepala Batu"):
  // Standing high punch/kick hitting Dnan's giant head barely scratches HP and does NOT stun Dnan
  const sh = createMatchState('adnan', 'dnan', 'dojo', 'training');
  sh.p1.x = -45;
  sh.p2.x = 20;
  const hpBeforeHeadHit = sh.p2.hp;
  const p1Punch = createEmptyInput();
  p1Punch.punchPressed = true;
  stepMatch(sh, p1Punch, createEmptyInput(), 0.016);
  p1Punch.punchPressed = false;

  let sawTamengCallout = false;
  let headHitStaggered = false;
  for (let i = 0; i < 30; i++) {
    stepMatch(sh, createEmptyInput(), createEmptyInput(), 0.016);
    if (sh.impactEvents.some((ev) => ev.text === 'TAMENG!')) {
      sawTamengCallout = true;
    }
    if (sh.p2.state === 'hitstun' || sh.p2.state === 'knockdown') {
      headHitStaggered = true;
    }
  }
  assert.equal(sawTamengCallout, true, 'High strike to Dnan head should trigger TAMENG! shield callout');
  assert.equal(headHitStaggered, false, 'Dnan head shield should prevent hitstun on head strikes');
  assert.ok(hpBeforeHeadHit - sh.p2.hp <= 2, 'Head shield strike should only deal negligible scratch damage');

  // Low sweep below Dnan's giant head bypasses the head shield and knocks Dnan down normally
  const lowSweep = createEmptyInput();
  lowSweep.moveY = -1;
  lowSweep.kickPressed = true;
  sh.p1.x = -25;
  sh.p2.x = 20;
  stepMatch(sh, lowSweep, createEmptyInput(), 0.016);
  let sawLowKnockdown = false;
  for (let i = 0; i < 40; i++) {
    stepMatch(sh, createEmptyInput(), createEmptyInput(), 0.016);
    if (sh.p2.state === 'knockdown' || sh.p2.state === 'hitstun') {
      sawLowKnockdown = true;
    }
  }
  assert.equal(sawLowKnockdown, true, 'Low sweep hitting Dnan legs should bypass head shield and knock down');
});




