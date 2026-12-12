import assert from 'node:assert/strict';
import test from 'node:test';
import { RetroAudioEngine } from './audio';
import {
  clampAudioFrequency,
  clampAudioVolume,
  clampStereoPan,
  computeSlowMoFilterTargets,
  computeStereoPanFromWorldX,
  createSoftLimiterCurve,
  MAX_STEREO_PAN,
  resolveCuePanFromMatch,
  sanitizeAudioDuration,
  sanitizeAudioGain,
  shouldEnableIntenseBgm,
} from './audioMath';
import { createMatchState, SoundCue } from './combat';
import {
  AUDIO_SETTINGS_STORAGE_KEY,
  DEFAULT_AUDIO_SETTINGS,
  readAudioSettings,
  writeAudioSettings,
} from './settings';

function createMockAudioContext(
  options: { includeStereoPanner?: boolean; sampleRate?: number; startSuspended?: boolean } = {}
) {
  const { includeStereoPanner = true, sampleRate = 44100, startSuspended = false } = options;
  const createdNodes: Array<{ kind: string; panValues: number[]; gain: { value: number }; oversample: string }> = [];
  const ctorOptions: Array<AudioContextOptions | undefined> = [];
  let closed = false;
  let state: AudioContextState = startSuspended ? 'suspended' : 'running';
  let now = 1.0;

  const makeParam = (initial = 0, panValues?: number[]) => ({
    value: initial,
    setValueAtTime: (v: number) => {
      if (!Number.isFinite(v)) throw new RangeError('Non-finite AudioParam');
      if (panValues) panValues.push(v);
    },
    setTargetAtTime: (v: number) => {
      if (!Number.isFinite(v)) throw new RangeError('Non-finite AudioParam');
    },
    linearRampToValueAtTime: (v: number) => {
      if (!Number.isFinite(v)) throw new RangeError('Non-finite AudioParam');
    },
    exponentialRampToValueAtTime: (v: number, t: number) => {
      if (v <= 0 || !Number.isFinite(v) || !Number.isFinite(t)) {
        throw new RangeError('Invalid exponentialRampToValueAtTime');
      }
    },
  });

  const makeNode = (kind: string) => {
    const panValues: number[] = [];
    const node = {
      connect: () => {},
      disconnect: () => {},
      start: () => {},
      stop: () => {},
      onended: null as null | (() => void),
      gain: makeParam(1),
      frequency: makeParam(440),
      Q: makeParam(1),
      threshold: makeParam(-12),
      knee: makeParam(16),
      ratio: makeParam(4),
      attack: makeParam(0.003),
      release: makeParam(0.14),
      delayTime: makeParam(0.15),
      pan: makeParam(0, panValues),
      curve: null as Float32Array | null,
      oversample: 'none',
      type: 'lowpass',
      buffer: null,
    };
    createdNodes.push({ kind, panValues, gain: node.gain, oversample: node.oversample });
    // Keep reference synchronized for oversample checks
    const idx = createdNodes.length - 1;
    return new Proxy(node, {
      set(target, prop, value) {
        (target as Record<string | symbol, unknown>)[prop] = value;
        if (prop === 'oversample' && typeof value === 'string') {
          createdNodes[idx].oversample = value;
        }
        return true;
      },
    });
  };

  class MockAudioContext {
    constructor(opts?: AudioContextOptions) {
      ctorOptions.push(opts);
    }
    public sampleRate = sampleRate;
    public destination = makeNode('destination');
    public get currentTime() {
      now += 0.025;
      return now;
    }
    public get state(): AudioContextState {
      return closed ? 'closed' : state;
    }
    public createDynamicsCompressor() {
      return makeNode('compressor');
    }
    public createWaveShaper() {
      return makeNode('waveShaper');
    }
    public createBiquadFilter() {
      return makeNode('filter');
    }
    public createGain() {
      return makeNode('gain');
    }
    public createConvolver() {
      return makeNode('convolver');
    }
    public createDelay() {
      return makeNode('delay');
    }
    public createChannelMerger() {
      return makeNode('merger');
    }
    public createOscillator() {
      return makeNode('oscillator');
    }
    public createBufferSource() {
      return makeNode('bufferSource');
    }
    public createBuffer(channels: number, length: number) {
      const chData = Array.from({ length: channels }, () => new Float32Array(length));
      return {
        getChannelData: (c: number) => chData[c],
      };
    }
    public resume() {
      state = 'running';
      return Promise.resolve();
    }
    public close() {
      closed = true;
      return Promise.resolve();
    }
  }

  if (includeStereoPanner) {
    (MockAudioContext.prototype as unknown as Record<string, unknown>).createStereoPanner = function () {
      return makeNode('stereoPanner');
    };
  }

  return { MockAudioContext, createdNodes, ctorOptions, isClosed: () => closed };
}

test('clampAudioFrequency safely enforces Nyquist & lower floor across hardware sample rates', () => {
  assert.equal(clampAudioFrequency(20500, 44100), 44100 * 0.45);
  assert.equal(clampAudioFrequency(22000, 16000), 16000 * 0.45);
  assert.equal(clampAudioFrequency(5, 48000), 20);
  assert.equal(clampAudioFrequency(Number.NaN, 48000), 20);
  assert.equal(clampAudioFrequency(3200, 48000), 3200);
});

test('soft-limiter curve stays transparent at normal levels and caps peaks below 1.0', () => {
  const curve = createSoftLimiterCurve(1025);
  const midIdx = Math.floor(curve.length / 2);
  assert.ok(Math.abs(curve[midIdx]) < 1e-6);
  assert.ok(curve[0] > -1.0 && curve[0] < -0.9);
  assert.ok(curve[curve.length - 1] < 1.0 && curve[curve.length - 1] > 0.9);
  for (let i = 0; i < curve.length; i++) {
    assert.ok(Math.abs(curve[i]) < 1.0, 'Limiter sample must stay strictly under 1.0');
  }
});

test('dual-bus slow-mo filters keep impact SFX crisp during 70ms hitstop while warming BGM in slow-mo', () => {
  const hitstopTargets = computeSlowMoFilterTargets(0, false, 48000);
  assert.ok(hitstopTargets.sfxCutoffHz >= 18000, 'Hitstop must not choke impact SFX');
  assert.ok(hitstopTargets.bgmCutoffHz >= 3000);

  const slowMoTargets = computeSlowMoFilterTargets(0.15, true, 48000);
  assert.ok(slowMoTargets.bgmCutoffHz <= 1200, 'Slow-mo should warm BGM cleanly');
  assert.ok(slowMoTargets.sfxCutoffHz >= 4500, 'Slow-mo must keep impact SFX audible');
});

test('sanitizeAudioGain, sanitizeAudioDuration, clampAudioVolume, and stereo pan bounds prevent invalid params', () => {
  assert.equal(sanitizeAudioGain(-5), 0.0005);
  assert.equal(sanitizeAudioGain(Number.NaN), 0.001);
  assert.equal(sanitizeAudioGain(5, 1.2), 1.2);

  assert.equal(clampAudioVolume(-0.4), 0);
  assert.equal(clampAudioVolume(2.5), 1);
  assert.equal(clampAudioVolume(Number.NaN, 0.7), 0.7);

  assert.equal(sanitizeAudioDuration(0), 0.015);
  assert.equal(sanitizeAudioDuration(99), 8);

  assert.equal(clampStereoPan(5), MAX_STEREO_PAN);
  assert.equal(clampStereoPan(-5), -MAX_STEREO_PAN);
  assert.equal(computeStereoPanFromWorldX(-460), -MAX_STEREO_PAN);
  assert.equal(computeStereoPanFromWorldX(460), MAX_STEREO_PAN);
  assert.equal(computeStereoPanFromWorldX(0), 0);
});

test('resolveCuePanFromMatch & shouldEnableIntenseBgm derive spatial pan and adrenaline state accurately', () => {
  const m = createMatchState('chibi', 'wiras', 'living_room', 'cpu', 'normal');
  m.p1.x = -300;
  m.p2.x = 300;
  m.impactEvents.push({
    seq: 1,
    x: 280,
    y: 90,
    dirX: 1,
    heavy: true,
    strongest: false,
    text: 'SMASH!',
    ownerSlot: 1,
  });

  assert.ok(resolveCuePanFromMatch('hit_heavy', m) > 0.4);
  assert.equal(resolveCuePanFromMatch('ko_call', m), 0);
  assert.equal(resolveCuePanFromMatch('super_flash', m), 0);

  m.p1.state = 'attack';
  m.p2.state = 'idle';
  assert.ok(resolveCuePanFromMatch('sp_wheel_roll', m) < -0.4);

  assert.equal(shouldEnableIntenseBgm(m), false);
  m.p2.hp = m.p2.maxHp * 0.25;
  assert.equal(shouldEnableIntenseBgm(m), true);
});

test('readAudioSettings and writeAudioSettings persist and clamp mute/BGM/SFX volumes safely', () => {
  const store = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
  };

  assert.deepEqual(readAudioSettings(mockStorage), DEFAULT_AUDIO_SETTINGS);
  writeAudioSettings(mockStorage, { muted: true, bgmVolume: 1.5, sfxVolume: 0.4 });
  assert.deepEqual(readAudioSettings(mockStorage), {
    muted: true,
    bgmVolume: 1,
    sfxVolume: 0.4,
  });
  store.set(AUDIO_SETTINGS_STORAGE_KEY, '{broken-json');
  assert.deepEqual(readAudioSettings(mockStorage), DEFAULT_AUDIO_SETTINGS);
});

test('RetroAudioEngine recovers from broken AudioContext, flushes deferred gesture audio, and schedules BGM cleanly', async () => {
  const prevWindow = (globalThis as Record<string, unknown>).window;
  const prevDocument = (globalThis as Record<string, unknown>).document;

  const intervals = new Map<number, () => void>();
  let nextTimerId = 1;

  (globalThis as Record<string, unknown>).document = {
    hidden: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  };

  try {
    // 1. Failing AudioContext constructor must NEVER throw
    (globalThis as Record<string, unknown>).window = {
      AudioContext: class BrokenAudioContext {
        constructor() {
          throw new Error('Blocked');
        }
      },
      setInterval: (fn: () => void) => {
        const id = nextTimerId++;
        intervals.set(id, fn);
        return id;
      },
      clearInterval: (id: number) => intervals.delete(id),
      addEventListener: () => {},
      removeEventListener: () => {},
    };

    const brokenEngine = new RetroAudioEngine();
    assert.doesNotThrow(() => {
      brokenEngine.unlock(true);
      brokenEngine.startBgm();
      brokenEngine.playCue('hit_heavy', -0.5);
      brokenEngine.playUiClick(true);
      brokenEngine.destroy();
    });

    // 2. Suspended-on-first-gesture AudioContext flushes pending UI click once resume() resolves
    const suspendedMock = createMockAudioContext({
      includeStereoPanner: true,
      sampleRate: 48000,
      startSuspended: true,
    });
    (globalThis as Record<string, unknown>).window = {
      AudioContext: suspendedMock.MockAudioContext,
      setInterval: (fn: () => void) => {
        const id = nextTimerId++;
        intervals.set(id, fn);
        return id;
      },
      clearInterval: (id: number) => intervals.delete(id),
      addEventListener: () => {},
      removeEventListener: () => {},
    };
    const deferredEngine = new RetroAudioEngine();
    deferredEngine.playUiClick(true);
    await Promise.resolve();
    assert.ok(
      suspendedMock.createdNodes.some((n) => n.kind === 'oscillator'),
      'Expected first-gesture UI click to flush once AudioContext resumed'
    );
    deferredEngine.destroy();

    // 3. Working mock AudioContext + lookahead BGM + loudness makeup staging + mute/unmute + all SoundCues
    const { MockAudioContext, createdNodes, ctorOptions, isClosed } = createMockAudioContext({
      includeStereoPanner: true,
      sampleRate: 22050,
    });
    (globalThis as Record<string, unknown>).window = {
      AudioContext: MockAudioContext,
      setInterval: (fn: () => void) => {
        const id = nextTimerId++;
        intervals.set(id, fn);
        return id;
      },
      clearInterval: (id: number) => intervals.delete(id),
      addEventListener: () => {},
      removeEventListener: () => {},
    };

    const engine = new RetroAudioEngine();
    engine.setBgmVolume(0.6);
    engine.setSfxVolume(0.85);
    assert.equal(engine.getBgmVolume(), 0.6);
    assert.equal(engine.getSfxVolume(), 0.85);

    engine.unlock(true);
    engine.startBgm(true);
    assert.equal(engine.isBgmRequested(), true);
    assert.equal(engine.isBgmActive(), true);
    assert.equal(intervals.size, 1);

    // Trigger lookahead scheduler across 32 steps of BGM including adrenaline mode
    engine.setBgmIntensity(true);
    const bgmTick = Array.from(intervals.values())[0];
    for (let i = 0; i < 32; i++) {
      bgmTick();
    }

    // Muting pauses BGM timer while remembering request; unmuting resumes BGM cleanly
    engine.setMuted(true);
    assert.equal(engine.isBgmActive(), false);
    assert.equal(engine.isBgmRequested(), true);
    assert.equal(intervals.size, 0);

    engine.setMuted(false);
    assert.equal(engine.isBgmActive(), true);
    assert.equal(intervals.size, 1);

    // Explicit stopBgm disables resume on toggle
    engine.stopBgm();
    assert.equal(engine.isBgmRequested(), false);
    engine.setMuted(true);
    engine.setMuted(false);
    assert.equal(engine.isBgmActive(), false);

    // Trigger every SoundCue across left & right stereo positions on 22.05kHz Nyquist
    const allCues: SoundCue[] = [
      'punch_swing',
      'kick_swing',
      'heavy_swing',
      'hit_light',
      'hit_heavy',
      'block',
      'parry',
      'dash',
      'throw_grab',
      'tantrum_cry',
      'jump',
      'land',
      'body_slam',
      'bullet_time',
      'sp_sapu',
      'sp_serbet',
      'sp_buku',
      'sp_kelereng',
      'sp_wheel_roll',
      'sp_ballet_spin',
      'super_activate',
      'super_flash',
      'round_call',
      'countdown_tick',
      'fight_call',
      'ko_call',
      'victory_call',
    ];
    for (let i = 0; i < allCues.length; i++) {
      engine.playCue(allCues[i], i % 2 === 0 ? -0.75 : 0.75);
    }
    engine.playUiClick(true);
    engine.playUiClick(false);
    engine.setSlowMoFactor(0.15, true);

    const panners = createdNodes.filter((n) => n.kind === 'stereoPanner');
    const shapers = createdNodes.filter((n) => n.kind === 'waveShaper');
    const gainNodes = createdNodes.filter((n) => n.kind === 'gain');
    assert.equal(ctorOptions[0]?.latencyHint, 'interactive');
    assert.ok(panners.length > 0, 'Expected StereoPannerNodes to be created for stereo spatialization');
    assert.ok(shapers.length > 0, 'Expected WaveShaper limiter node to be created on master bus');
    assert.equal(shapers[0].oversample, '2x');
    assert.ok(
      gainNodes.some((g) => g.gain.value >= 1.5),
      'Expected boosted makeup / bus gain staging >= 1.5 for loud output'
    );

    engine.destroy();
    assert.equal(isClosed(), true);
  } finally {
    (globalThis as Record<string, unknown>).window = prevWindow;
    (globalThis as Record<string, unknown>).document = prevDocument;
  }
});
