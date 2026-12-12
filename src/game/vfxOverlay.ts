import { CombatImpactFxEvent, ImpactCalloutText } from './types';

export interface VfxLineShard {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  length: number;
  thickness: number;
  angle: number;
  color: string;
  life: number;
  maxLife: number;
}

export interface VfxImpactText {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  text: ImpactCalloutText;
  color: string;
  tiltRad: number;
  startScale: number;
  endScale: number;
  currentScale: number;
  life: number;
  maxLife: number;
}

export interface VfxOverlayPool {
  shards: VfxLineShard[];
  shardCursor: number;
  texts: VfxImpactText[];
  textCursor: number;
}

const MAX_SHARDS = 48;
const MAX_TEXTS = 10;

export function computeSpeedLineIntensity(
  timeScale: number,
  orbitIntensity: number,
  isDashing: boolean
): number {
  const fastMoFactor = timeScale > 1.12 ? Math.min(1, (timeScale - 1.0) / 0.6) : 0;
  const orbitFactor = orbitIntensity > 0.14 ? Math.min(1, orbitIntensity * 0.92) : 0;
  const dashFactor = isDashing ? 0.44 : 0;
  return Math.max(0, Math.min(1, Math.max(fastMoFactor, orbitFactor, dashFactor)));
}

export function createVfxPool(): VfxOverlayPool {
  const shards: VfxLineShard[] = [];
  for (let i = 0; i < MAX_SHARDS; i++) {
    shards.push({
      active: false,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      length: 30,
      thickness: 3,
      angle: 0,
      color: '#111111',
      life: 0,
      maxLife: 0.25,
    });
  }
  const texts: VfxImpactText[] = [];
  for (let i = 0; i < MAX_TEXTS; i++) {
    texts.push({
      active: false,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      text: 'SLASH!',
      color: '#FFFFFF',
      tiltRad: -0.1,
      startScale: 1.7,
      endScale: 0.36,
      currentScale: 1.7,
      life: 0,
      maxLife: 0.34,
    });
  }
  return {
    shards,
    shardCursor: 0,
    texts,
    textCursor: 0,
  };
}

export function resetVfxPool(pool: VfxOverlayPool): void {
  for (let i = 0; i < pool.shards.length; i++) {
    pool.shards[i].active = false;
  }
  for (let i = 0; i < pool.texts.length; i++) {
    pool.texts[i].active = false;
  }
}

export function spawnVfxBurst(
  pool: VfxOverlayPool,
  screenX: number,
  screenY: number,
  event: CombatImpactFxEvent,
  accentCssHex: string,
  darkMode = false
): void {
  const count = event.strongest ? 12 : event.heavy ? 8 : 5;
  const baseSeed = event.seq * 37.13;
  const inkContrastHex = darkMode ? '#F8FAFC' : '#111111';

  for (let i = 0; i < count; i++) {
    const shard = pool.shards[pool.shardCursor];
    pool.shardCursor = (pool.shardCursor + 1) % pool.shards.length;

    const h1 = Math.abs(Math.sin((i + 1 + baseSeed) * 12.9898) * 43758.5453) % 1;
    const h2 = Math.abs(Math.sin((i + 1 + baseSeed) * 78.233) * 19341.123) % 1;
    // Bias half the shards along push direction, rest radially around the hit
    const radialAngle = (i / count) * Math.PI * 2 + (h1 - 0.5) * 0.42;
    const biasDir = event.dirX >= 0 ? 0 : Math.PI;
    const angle = i % 3 === 0 ? biasDir + (h1 - 0.5) * 0.95 : radialAngle;
    const speed = (event.strongest ? 980 : event.heavy ? 760 : 540) * (0.55 + h2 * 0.85);

    shard.active = true;
    shard.x = screenX + Math.cos(angle) * (8 + h1 * 12);
    shard.y = screenY + Math.sin(angle) * (8 + h1 * 12);
    shard.vx = Math.cos(angle) * speed;
    shard.vy = Math.sin(angle) * speed;
    shard.angle = angle;
    shard.length = (event.strongest ? 54 : event.heavy ? 40 : 28) * (0.65 + h2 * 0.75);
    shard.thickness = event.strongest ? 4.2 : event.heavy ? 3.4 : 2.4;
    // Alternate stark comic ink black (or crisp chalk white in Dark Mode) and the fighter's vivid accent color
    shard.color = i % 2 === 0 ? inkContrastHex : accentCssHex;
    shard.life = 0;
    shard.maxLife = (event.strongest ? 0.32 : 0.24) + h1 * 0.09;
  }

  const txt = pool.texts[pool.textCursor];
  pool.textCursor = (pool.textCursor + 1) % pool.texts.length;
  const tiltSeed = Math.sin(event.seq * 9.7);

  txt.active = true;
  txt.x = screenX + event.dirX * 105;
  txt.y = Math.max(112, screenY - 110);
  txt.vx = event.dirX * (event.strongest ? 72 : 48);
  txt.vy = -48;
  txt.text = event.text;
  txt.color = event.strongest ? accentCssHex : '#FFFFFF';
  txt.tiltRad = -0.15 * event.dirX + tiltSeed * 0.08;
  txt.startScale = event.strongest ? 2.05 : event.heavy ? 1.72 : 1.42;
  txt.endScale = 0.38;
  txt.currentScale = txt.startScale;
  txt.life = 0;
  txt.maxLife = event.strongest ? 0.56 : 0.44;
}

export function stepVfxPool(pool: VfxOverlayPool, rawDt: number): boolean {
  const dt = Math.max(0, Math.min(0.05, rawDt));
  let hasActive = false;

  for (let i = 0; i < pool.shards.length; i++) {
    const s = pool.shards[i];
    if (!s.active) continue;
    s.life += dt;
    if (s.life >= s.maxLife) {
      s.active = false;
      continue;
    }
    hasActive = true;
    const damp = Math.exp(-5.4 * dt);
    s.x += s.vx * dt;
    s.y += s.vy * dt;
    s.vx *= damp;
    s.vy *= damp;
  }

  for (let i = 0; i < pool.texts.length; i++) {
    const t = pool.texts[i];
    if (!t.active) continue;
    t.life += dt;
    if (t.life >= t.maxLife) {
      t.active = false;
      continue;
    }
    hasActive = true;
    t.x += t.vx * dt;
    t.y += t.vy * dt;
    const p = Math.max(0, Math.min(1, t.life / t.maxLife));
    // Rapid shrink curve: snaps down immediately and compresses cleanly toward endScale
    const shrinkEase = 1 - Math.pow(1 - p, 2.2);
    t.currentScale = t.startScale + (t.endScale - t.startScale) * shrinkEase;
  }

  return hasActive;
}

export class DramaticVfxOverlay {
  public readonly canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D | null;
  private pool: VfxOverlayPool;
  private width = 0;
  private height = 0;
  private dpr = 0;
  private isCanvasDirty = false;
  private darkMode = false;

  constructor(container: HTMLElement) {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'sf-vfx-canvas';
    this.canvas.dataset.testid = 'vfx-canvas';
    container.appendChild(this.canvas);
    this.ctx = this.canvas.getContext('2d');
    this.pool = createVfxPool();
  }

  public setDarkMode(enabled: boolean): void {
    this.darkMode = enabled;
  }

  public resize(width: number, height: number, _isSoftwareGl = false): void {
    const safeW = Math.max(1, Math.round(width));
    const safeH = Math.max(1, Math.round(height));
    const targetDpr = 1;
    if (this.width === safeW && this.height === safeH && this.dpr === targetDpr) return;
    this.width = safeW;
    this.height = safeH;
    this.dpr = targetDpr;
    this.canvas.width = safeW;
    this.canvas.height = safeH;
    if (this.ctx) {
      this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    }
    this.isCanvasDirty = false;
  }

  public clear(): void {
    resetVfxPool(this.pool);
    if (this.ctx && this.isCanvasDirty) {
      this.ctx.clearRect(0, 0, this.width, this.height);
    }
    this.isCanvasDirty = false;
  }

  public emitImpact(
    screenX: number,
    screenY: number,
    event: CombatImpactFxEvent,
    accentCssHex: string
  ): void {
    const margin = 48;
    const clampedX = Math.max(margin, Math.min(this.width - margin, screenX));
    const clampedY = Math.max(margin, Math.min(this.height - margin, screenY));
    spawnVfxBurst(this.pool, clampedX, clampedY, event, accentCssHex, this.darkMode);
  }

  public updateAndDraw(dt: number, speedLineIntensity: number, timeNow: number): void {
    const hasActiveParticles = stepVfxPool(this.pool, dt);
    const hasSpeedLines = speedLineIntensity > 0.06;
    const ctx = this.ctx;
    if (!ctx) return;

    if (!hasActiveParticles && !hasSpeedLines) {
      if (this.isCanvasDirty) {
        ctx.clearRect(0, 0, this.width, this.height);
        this.isCanvasDirty = false;
      }
      return;
    }

    ctx.clearRect(0, 0, this.width, this.height);
    this.isCanvasDirty = true;

    if (hasSpeedLines) {
      this.drawComicSpeedLines(ctx, speedLineIntensity, timeNow);
    }

    if (!hasActiveParticles) return;

    // 1. Minimalist black + accent line shards
    for (let i = 0; i < this.pool.shards.length; i++) {
      const s = this.pool.shards[i];
      if (!s.active) continue;
      const p = s.life / s.maxLife;
      const alpha = Math.max(0, 1 - p * p);
      const len = s.length * (1 - p * 0.45);
      const thick = s.thickness * (1 - p * 0.65);

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(s.x, s.y);
      ctx.rotate(s.angle);
      ctx.fillStyle = s.color;
      ctx.beginPath();
      ctx.moveTo(-len * 0.55, 0);
      ctx.lineTo(0, -thick);
      ctx.lineTo(len * 0.45, 0);
      ctx.lineTo(0, thick);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // 2. Rapidly shrinking comic impact text ("SLASH!" / "CRITICAL!" / etc.)
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < this.pool.texts.length; i++) {
      const t = this.pool.texts[i];
      if (!t.active) continue;
      const p = t.life / t.maxLife;
      const alpha = p < 0.7 ? 1 : Math.max(0, 1 - (p - 0.7) / 0.3);
      const fontSize = Math.round(38 * t.currentScale);
      if (fontSize < 8) continue;

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(t.x, t.y);
      ctx.rotate(t.tiltRad);
      ctx.font = `italic 900 ${fontSize}px "Space Mono", "Arial Black", sans-serif`;
      ctx.lineJoin = 'round';
      ctx.lineWidth = Math.max(4, fontSize * 0.22);
      ctx.strokeStyle = '#111111';
      ctx.strokeText(t.text, 0, 0);
      ctx.fillStyle = t.color;
      ctx.fillText(t.text, 0, 0);
      ctx.restore();
    }
  }

  private drawComicSpeedLines(
    ctx: CanvasRenderingContext2D,
    intensity: number,
    timeNow: number
  ): void {
    const cx = this.width * 0.5;
    const cy = this.height * 0.5;
    const outerRadius = Math.hypot(cx, cy) * 1.14;
    const rx = this.width * (0.48 - intensity * 0.05);
    const ry = this.height * (0.47 - intensity * 0.05);
    const lineCount = Math.round(20 + intensity * 18);
    const frameBucket = Math.floor(timeNow * 24);

    ctx.save();
    ctx.fillStyle = this.darkMode ? '#E2E8F0' : '#111111';
    ctx.globalAlpha = this.darkMode
      ? Math.min(0.84, 0.3 + intensity * 0.52)
      : Math.min(0.92, 0.38 + intensity * 0.54);

    for (let i = 0; i < lineCount; i++) {
      const hash1 = Math.abs(Math.sin((i + 1 + frameBucket * 1.37) * 12.9898) * 43758.5453) % 1;
      const hash2 = Math.abs(Math.sin((i + 1 + frameBucket * 2.13) * 78.233) * 19341.123) % 1;
      const baseAngle = (i / lineCount) * Math.PI * 2 + (hash1 - 0.5) * 0.1;
      const cos = Math.cos(baseAngle);
      const sin = Math.sin(baseAngle);
      const perpX = -sin;
      const perpY = cos;

      const ellipseR =
        (rx * ry) / Math.max(1, Math.hypot(ry * cos, rx * sin));
      const innerR = ellipseR * (0.92 + hash2 * 0.14);
      const halfBaseWidth = 1.9 + hash1 * (4.0 * intensity);

      const tipX = cx + cos * innerR;
      const tipY = cy + sin * innerR;
      const outerX = cx + cos * outerRadius;
      const outerY = cy + sin * outerRadius;

      ctx.beginPath();
      ctx.moveTo(tipX, tipY);
      ctx.lineTo(outerX + perpX * halfBaseWidth, outerY + perpY * halfBaseWidth);
      ctx.lineTo(outerX - perpX * halfBaseWidth, outerY - perpY * halfBaseWidth);
      ctx.closePath();
      ctx.fill();
    }

    ctx.restore();
  }
}
