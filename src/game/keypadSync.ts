export type KeypadButtonKey = 'punch' | 'kick' | 'sp' | 'block' | 'super';

export const KEYPAD_BUTTON_KEYS: readonly KeypadButtonKey[] = [
  'punch',
  'kick',
  'sp',
  'block',
  'super',
];

/**
 * Virtual joystick and combat keypad remain visible by default on both desktop
 * and touch/mobile viewports so keyboard/mouse and touch feedback stay visible.
 */
export function shouldShowVirtualPadByDefault(): boolean {
  return true;
}

export interface KeypadMirrorState {
  stickNormX: number;
  stickNormY: number;
  stickPressed: boolean;
  buttons: Record<KeypadButtonKey, boolean>;
}

/**
 * Computes the on-screen virtual keypad state by combining active pointer/touch input
 * with held keyboard movement and action keys so pressing keyboard controls visibly
 * actuates the on-screen joystick and action buttons in real time.
 */
export function computeKeypadMirrorState(
  keysHeld: ReadonlySet<string>,
  touchHeld: Record<KeypadButtonKey, boolean>,
  joyVec: { x: number; y: number },
  joyPointerActive: boolean
): KeypadMirrorState {
  let kbX = 0;
  let kbY = 0;
  if (keysHeld.has('KeyA') || keysHeld.has('ArrowLeft')) kbX -= 1;
  if (keysHeld.has('KeyD') || keysHeld.has('ArrowRight')) kbX += 1;
  if (keysHeld.has('KeyW') || keysHeld.has('ArrowUp')) kbY += 1;
  if (keysHeld.has('KeyS') || keysHeld.has('ArrowDown')) kbY -= 1;

  let stickNormX = 0;
  let stickNormY = 0;
  let stickPressed = false;

  if (joyPointerActive) {
    const mag = Math.hypot(joyVec.x, joyVec.y);
    if (mag > 1) {
      stickNormX = joyVec.x / mag;
      stickNormY = joyVec.y / mag;
    } else {
      stickNormX = joyVec.x;
      stickNormY = joyVec.y;
    }
    stickPressed = true;
  } else if (kbX !== 0 || kbY !== 0) {
    const mag = Math.hypot(kbX, kbY);
    stickNormX = mag > 1 ? kbX / mag : kbX;
    stickNormY = mag > 1 ? kbY / mag : kbY;
    stickPressed = true;
  }

  return {
    stickNormX,
    stickNormY,
    stickPressed,
    buttons: {
      punch: Boolean(touchHeld.punch || keysHeld.has('KeyJ')),
      kick: Boolean(touchHeld.kick || keysHeld.has('KeyK')),
      sp: Boolean(touchHeld.sp || keysHeld.has('KeyL')),
      block: Boolean(touchHeld.block || keysHeld.has('KeyU')),
      super: Boolean(touchHeld.super || keysHeld.has('KeyI')),
    },
  };
}
