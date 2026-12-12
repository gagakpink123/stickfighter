import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeKeypadMirrorState,
  shouldShowVirtualPadByDefault,
  type KeypadButtonKey,
} from './keypadSync';

test('enables virtual joystick and keypad by default on desktop and mobile', () => {
  assert.equal(shouldShowVirtualPadByDefault(), true);
});

function emptyTouch(): Record<KeypadButtonKey, boolean> {
  return {
    punch: false,
    kick: false,
    sp: false,
    block: false,
    super: false,
  };
}

test('returns neutral idle state when no keyboard or touch input is active', () => {
  const res = computeKeypadMirrorState(new Set(), emptyTouch(), { x: 0, y: 0 }, false);
  assert.equal(res.stickNormX, 0);
  assert.equal(res.stickNormY, 0);
  assert.equal(res.stickPressed, false);
  assert.deepEqual(res.buttons, emptyTouch());
});

test('mirrors cardinal WASD and Arrow directional keys onto virtual stick', () => {
  const right = computeKeypadMirrorState(new Set(['KeyD']), emptyTouch(), { x: 0, y: 0 }, false);
  assert.equal(right.stickNormX, 1);
  assert.equal(right.stickNormY, 0);
  assert.equal(right.stickPressed, true);

  const downLeft = computeKeypadMirrorState(
    new Set(['ArrowLeft', 'ArrowDown']),
    emptyTouch(),
    { x: 0, y: 0 },
    false
  );
  assert.ok(Math.abs(downLeft.stickNormX + Math.SQRT1_2) < 1e-6);
  assert.ok(Math.abs(downLeft.stickNormY + Math.SQRT1_2) < 1e-6);
  assert.equal(downLeft.stickPressed, true);
});

test('normalizes diagonal keyboard stick deflection inside circular stick gate', () => {
  const diag = computeKeypadMirrorState(
    new Set(['KeyW', 'KeyD']),
    emptyTouch(),
    { x: 0, y: 0 },
    false
  );
  assert.ok(Math.abs(diag.stickNormX - Math.SQRT1_2) < 1e-6);
  assert.ok(Math.abs(diag.stickNormY - Math.SQRT1_2) < 1e-6);
  assert.ok(Math.hypot(diag.stickNormX, diag.stickNormY) <= 1 + 1e-6);
  assert.equal(diag.stickPressed, true);
});

test('cancels opposing directional keys to neutral stick', () => {
  const opposed = computeKeypadMirrorState(
    new Set(['KeyA', 'KeyD', 'KeyW', 'KeyS']),
    emptyTouch(),
    { x: 0, y: 0 },
    false
  );
  assert.equal(opposed.stickNormX, 0);
  assert.equal(opposed.stickNormY, 0);
  assert.equal(opposed.stickPressed, false);
});

test('mirrors all five combat action keys and simultaneous throw combinations', () => {
  const all = computeKeypadMirrorState(
    new Set(['KeyJ', 'KeyK', 'KeyL', 'KeyU', 'KeyI']),
    emptyTouch(),
    { x: 0, y: 0 },
    false
  );
  assert.deepEqual(all.buttons, {
    punch: true,
    kick: true,
    sp: true,
    block: true,
    super: true,
  });

  const throwHold = computeKeypadMirrorState(
    new Set(['KeyJ', 'KeyK']),
    emptyTouch(),
    { x: 0, y: 0 },
    false
  );
  assert.equal(throwHold.buttons.punch, true);
  assert.equal(throwHold.buttons.kick, true);
  assert.equal(throwHold.buttons.sp, false);
  assert.equal(throwHold.buttons.block, false);
  assert.equal(throwHold.buttons.super, false);
});

test('preserves active pointer stick drag over keyboard movement while merging buttons', () => {
  const touch = emptyTouch();
  touch.block = true;
  const res = computeKeypadMirrorState(
    new Set(['KeyA', 'KeyJ']),
    touch,
    { x: 0.4, y: -0.3 },
    true
  );
  assert.equal(res.stickNormX, 0.4);
  assert.equal(res.stickNormY, -0.3);
  assert.equal(res.stickPressed, true);
  assert.equal(res.buttons.punch, true);
  assert.equal(res.buttons.block, true);
});
