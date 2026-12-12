import { CharacterId } from './types';

export const FACE_MASK_STORAGE_KEY = 'aff_face_mask';
export const DEFAULT_FACE_MASK_ENABLED = true;

const CHIBI_PORTRAIT_SVG = [
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 200">',
  '<rect width="160" height="200" fill="#FFFFFF"/>',
  '<circle cx="80" cy="112" r="56" fill="#FDE6D2" stroke="#111111" stroke-width="5"/>',
  '<path d="M22 104 Q32 34 82 32 Q132 34 138 104 Q124 72 104 82 Q82 58 58 82 Q36 72 22 104 Z" fill="#2A2438" stroke="#111111" stroke-width="5" stroke-linejoin="round"/>',
  '<circle cx="58" cy="112" r="10" fill="#111111"/><circle cx="102" cy="112" r="10" fill="#111111"/>',
  '<circle cx="55" cy="108" r="3.5" fill="#FFFFFF"/><circle cx="99" cy="108" r="3.5" fill="#FFFFFF"/>',
  '<ellipse cx="44" cy="128" rx="9" ry="5" fill="#F48FB1" opacity="0.65"/>',
  '<ellipse cx="116" cy="128" rx="9" ry="5" fill="#F48FB1" opacity="0.65"/>',
  '<path d="M68 136 Q80 146 92 136" fill="none" stroke="#111111" stroke-width="4.5" stroke-linecap="round"/>',
  '<path d="M36 168 Q80 150 124 168 L132 200 L28 200 Z" fill="#8B5CF6" stroke="#111111" stroke-width="5" stroke-linejoin="round"/>',
  '<rect x="64" y="176" width="32" height="12" rx="3" fill="#F59E0B" stroke="#111111" stroke-width="3.5"/>',
  '</svg>',
].join('');

const WIRAS_PORTRAIT_SVG = [
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 200">',
  '<rect width="160" height="200" fill="#FFFFFF"/>',
  '<circle cx="80" cy="108" r="54" fill="#F5D6BA" stroke="#111111" stroke-width="5"/>',
  '<path d="M24 92 Q32 28 80 26 Q128 28 136 92 Q114 58 80 62 Q46 58 24 92 Z" fill="#18181B" stroke="#111111" stroke-width="5" stroke-linejoin="round"/>',
  '<path d="M28 110 Q80 122 132 110 L126 158 Q80 174 34 158 Z" fill="#111111" stroke="#F59E0B" stroke-width="4" stroke-linejoin="round"/>',
  '<path d="M44 96 L70 102 L48 108 Z" fill="#FFFFFF" stroke="#111111" stroke-width="3"/>',
  '<path d="M116 96 L90 102 L112 108 Z" fill="#FFFFFF" stroke="#111111" stroke-width="3"/>',
  '<circle cx="58" cy="102" r="4" fill="#EF4444"/><circle cx="102" cy="102" r="4" fill="#EF4444"/>',
  '<path d="M30 168 L80 156 L130 168 L138 200 L22 200 Z" fill="#18181B" stroke="#111111" stroke-width="5"/>',
  '<path d="M56 164 L80 198 L104 164" fill="none" stroke="#F59E0B" stroke-width="5" stroke-linejoin="round"/>',
  '</svg>',
].join('');

const DNAN_PORTRAIT_SVG = [
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 200">',
  '<rect width="160" height="200" fill="#FFFFFF"/>',
  '<ellipse cx="22" cy="100" rx="14" ry="20" fill="#F4C7A1" stroke="#111111" stroke-width="4.5"/>',
  '<ellipse cx="138" cy="100" rx="14" ry="20" fill="#F4C7A1" stroke="#111111" stroke-width="4.5"/>',
  '<circle cx="80" cy="96" r="62" fill="#F7D2B3" stroke="#111111" stroke-width="5"/>',
  '<path d="M18 82 Q24 22 80 20 Q136 22 142 82 Q122 50 96 58 Q80 42 64 58 Q38 50 18 82 Z" fill="#18181B" stroke="#111111" stroke-width="5" stroke-linejoin="round"/>',
  '<path d="M40 72 Q56 60 70 70" fill="none" stroke="#111111" stroke-width="6" stroke-linecap="round"/>',
  '<path d="M90 70 Q104 60 120 72" fill="none" stroke="#111111" stroke-width="6" stroke-linecap="round"/>',
  '<ellipse cx="56" cy="92" rx="12" ry="13" fill="#FFFFFF" stroke="#111111" stroke-width="3.5"/>',
  '<ellipse cx="104" cy="92" rx="12" ry="13" fill="#FFFFFF" stroke="#111111" stroke-width="3.5"/>',
  '<circle cx="57" cy="93" r="6" fill="#111111"/><circle cx="103" cy="93" r="6" fill="#111111"/>',
  '<circle cx="54" cy="89" r="2.4" fill="#FFFFFF"/><circle cx="100" cy="89" r="2.4" fill="#FFFFFF"/>',
  '<ellipse cx="80" cy="108" rx="10" ry="7" fill="#E69A73" stroke="#111111" stroke-width="3"/>',
  '<path d="M50 124 Q80 152 110 124 Q80 132 50 124 Z" fill="#B91C1C" stroke="#111111" stroke-width="4" stroke-linejoin="round"/>',
  '<path d="M34 166 Q80 152 126 166 L134 200 L26 200 Z" fill="#F59E0B" stroke="#111111" stroke-width="5" stroke-linejoin="round"/>',
  '<path d="M56 162 Q80 178 104 162" fill="none" stroke="#1E3A8A" stroke-width="5" stroke-linecap="round"/>',
  '</svg>',
].join('');

export const FACE_MASK_PATHS: Record<CharacterId, string> = {
  adnan: '/assets/aistudio/Ayah_Adnan_fabd0a5b.png',
  tika: '/assets/aistudio/Ibu_TIka_4d5a6b7c.png',
  dhira: '/assets/aistudio/Kak_Dhira_4ca87974.png',
  iyen: '/assets/aistudio/Dik_Iyen_5d7e9c6f.png',
  chibi: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(CHIBI_PORTRAIT_SVG)}`,
  wiras: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(WIRAS_PORTRAIT_SVG)}`,
  dnan: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(DNAN_PORTRAIT_SVG)}`,
};

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function readFaceMaskSetting(storage?: StorageLike | null): boolean {
  if (!storage) return DEFAULT_FACE_MASK_ENABLED;
  try {
    const raw = storage.getItem(FACE_MASK_STORAGE_KEY);
    if (raw === '0' || raw === 'false') return false;
    if (raw === '1' || raw === 'true') return true;
    return DEFAULT_FACE_MASK_ENABLED;
  } catch {
    return DEFAULT_FACE_MASK_ENABLED;
  }
}

export function writeFaceMaskSetting(storage: StorageLike | null | undefined, enabled: boolean): void {
  if (!storage) return;
  try {
    storage.setItem(FACE_MASK_STORAGE_KEY, enabled ? '1' : '0');
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export interface HudFacePortraitSpec {
  charId: CharacterId;
  src: string;
}

export function getHudFacePortraitSpec(
  charId: CharacterId,
  faceMaskEnabled: boolean,
  overrideSrc?: string | null
): HudFacePortraitSpec | null {
  if (!faceMaskEnabled) return null;
  const src =
    typeof overrideSrc === 'string' && overrideSrc.startsWith('data:image/')
      ? overrideSrc
      : FACE_MASK_PATHS[charId];
  return {
    charId,
    src,
  };
}

export const AUDIO_SETTINGS_STORAGE_KEY = 'aff_audio_settings';

export interface AudioSettings {
  muted: boolean;
  bgmVolume: number;
  sfxVolume: number;
}

export const DEFAULT_AUDIO_SETTINGS: AudioSettings = {
  muted: false,
  bgmVolume: 0.82,
  sfxVolume: 1.0,
};

function clampUnitVolume(v: unknown, fallback: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  return Math.max(0, Math.min(1, Math.round(v * 100) / 100));
}

export function readAudioSettings(storage?: StorageLike | null): AudioSettings {
  if (!storage) return { ...DEFAULT_AUDIO_SETTINGS };
  try {
    const raw = storage.getItem(AUDIO_SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_AUDIO_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<AudioSettings> | null;
    if (!parsed || typeof parsed !== 'object') return { ...DEFAULT_AUDIO_SETTINGS };
    return {
      muted: parsed.muted === true,
      bgmVolume: clampUnitVolume(parsed.bgmVolume, DEFAULT_AUDIO_SETTINGS.bgmVolume),
      sfxVolume: clampUnitVolume(parsed.sfxVolume, DEFAULT_AUDIO_SETTINGS.sfxVolume),
    };
  } catch {
    return { ...DEFAULT_AUDIO_SETTINGS };
  }
}

export function writeAudioSettings(
  storage: StorageLike | null | undefined,
  settings: AudioSettings
): void {
  if (!storage) return;
  try {
    const safe: AudioSettings = {
      muted: Boolean(settings.muted),
      bgmVolume: clampUnitVolume(settings.bgmVolume, DEFAULT_AUDIO_SETTINGS.bgmVolume),
      sfxVolume: clampUnitVolume(settings.sfxVolume, DEFAULT_AUDIO_SETTINGS.sfxVolume),
    };
    storage.setItem(AUDIO_SETTINGS_STORAGE_KEY, JSON.stringify(safe));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function buildHudOvalFrameSvg(slot: 1 | 2): string {
  return `
    <svg class="sf-hud-portrait-ornament" data-slot="${slot}" viewBox="0 0 100 120" aria-hidden="true">
      <!-- Outer black ink contour & white base oval molding -->
      <ellipse cx="50" cy="62" rx="42.2" ry="49.7" fill="none" stroke="#111111" stroke-width="8.4" />
      <ellipse cx="50" cy="62" rx="41.6" ry="49.1" fill="none" stroke="#FFFFFF" stroke-width="5.6" />
      <ellipse cx="50" cy="62" rx="39.6" ry="47.2" fill="none" stroke="#111111" stroke-width="1.35" stroke-dasharray="0.2 3.7" stroke-linecap="round" />
      <ellipse cx="50" cy="62" rx="37.1" ry="45" fill="none" stroke="#FF0000" stroke-width="1.15" />
      <ellipse cx="50" cy="62" rx="35.8" ry="43.8" fill="none" stroke="#111111" stroke-width="1.6" />

      <!-- Diagonal baroque corner leaf flourishes (white base + black lines + red dot tips) -->
      <path d="M 18 27 C 13 22, 14 16, 20 17 C 23 17.5, 25 21, 22 24" fill="none" stroke="#111111" stroke-width="3.8" stroke-linecap="round" />
      <path d="M 18 27 C 13 22, 14 16, 20 17 C 23 17.5, 25 21, 22 24" fill="none" stroke="#FFFFFF" stroke-width="1.8" stroke-linecap="round" />
      <circle cx="15.5" cy="19.5" r="1.25" fill="#FF0000" stroke="#111111" stroke-width="0.6" />

      <path d="M 82 27 C 87 22, 86 16, 80 17 C 77 17.5, 75 21, 78 24" fill="none" stroke="#111111" stroke-width="3.8" stroke-linecap="round" />
      <path d="M 82 27 C 87 22, 86 16, 80 17 C 77 17.5, 75 21, 78 24" fill="none" stroke="#FFFFFF" stroke-width="1.8" stroke-linecap="round" />
      <circle cx="84.5" cy="19.5" r="1.25" fill="#FF0000" stroke="#111111" stroke-width="0.6" />

      <path d="M 18 97 C 13 102, 14 108, 20 107 C 23 106.5, 25 103, 22 100" fill="none" stroke="#111111" stroke-width="3.8" stroke-linecap="round" />
      <path d="M 18 97 C 13 102, 14 108, 20 107 C 23 106.5, 25 103, 22 100" fill="none" stroke="#FFFFFF" stroke-width="1.8" stroke-linecap="round" />
      <circle cx="15.5" cy="104.5" r="1.25" fill="#FF0000" stroke="#111111" stroke-width="0.6" />

      <path d="M 82 97 C 87 102, 86 108, 80 107 C 77 106.5, 75 103, 78 100" fill="none" stroke="#111111" stroke-width="3.8" stroke-linecap="round" />
      <path d="M 82 97 C 87 102, 86 108, 80 107 C 77 106.5, 75 103, 78 100" fill="none" stroke="#FFFFFF" stroke-width="1.8" stroke-linecap="round" />
      <circle cx="84.5" cy="104.5" r="1.25" fill="#FF0000" stroke="#111111" stroke-width="0.6" />

      <!-- Side filigree acanthus ears (3 & 9 o'clock) -->
      <path d="M 10 49 C 3.5 51, 3 57.5, 7.5 60 C 3.5 62, 3.5 65.5, 7.5 67.5 C 3 70, 3.5 76, 10 77.5" fill="none" stroke="#111111" stroke-width="4.4" stroke-linecap="round" stroke-linejoin="round" />
      <path d="M 10 49 C 3.5 51, 3 57.5, 7.5 60 C 3.5 62, 3.5 65.5, 7.5 67.5 C 3 70, 3.5 76, 10 77.5" fill="none" stroke="#FFFFFF" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" />
      <circle cx="5.6" cy="63.5" r="2.2" fill="#FF0000" stroke="#111111" stroke-width="1" />

      <path d="M 90 49 C 96.5 51, 97 57.5, 92.5 60 C 96.5 62, 96.5 65.5, 92.5 67.5 C 97 70, 96.5 76, 90 77.5" fill="none" stroke="#111111" stroke-width="4.4" stroke-linecap="round" stroke-linejoin="round" />
      <path d="M 90 49 C 96.5 51, 97 57.5, 92.5 60 C 96.5 62, 96.5 65.5, 92.5 67.5 C 97 70, 96.5 76, 90 77.5" fill="none" stroke="#FFFFFF" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" />
      <circle cx="94.4" cy="63.5" r="2.2" fill="#FF0000" stroke="#111111" stroke-width="1" />

      <!-- Top classical crown crest & scrollwork -->
      <path d="M 50 13.5 C 43 13.5, 38 7, 31.5 10 C 27 12.2, 29 17.5, 34 17 C 37 16.7, 37.5 13.8, 34.5 13.3" fill="none" stroke="#111111" stroke-width="4.4" stroke-linecap="round" />
      <path d="M 50 13.5 C 43 13.5, 38 7, 31.5 10 C 27 12.2, 29 17.5, 34 17 C 37 16.7, 37.5 13.8, 34.5 13.3" fill="none" stroke="#FFFFFF" stroke-width="2.1" stroke-linecap="round" />
      <path d="M 50 13.5 C 57 13.5, 62 7, 68.5 10 C 73 12.2, 71 17.5, 66 17 C 63 16.7, 62.5 13.8, 65.5 13.3" fill="none" stroke="#111111" stroke-width="4.4" stroke-linecap="round" />
      <path d="M 50 13.5 C 57 13.5, 62 7, 68.5 10 C 73 12.2, 71 17.5, 66 17 C 63 16.7, 62.5 13.8, 65.5 13.3" fill="none" stroke="#FFFFFF" stroke-width="2.1" stroke-linecap="round" />
      <path d="M 50 1.5 C 53.6 5.5, 57.5 8.5, 55.8 14.5 L 50 17.6 L 44.2 14.5 C 42.5 8.5, 46.4 5.5, 50 1.5 Z" fill="#FFFFFF" stroke="#111111" stroke-width="1.5" stroke-linejoin="round" />
      <circle cx="50" cy="10.4" r="2.7" fill="#FF0000" stroke="#111111" stroke-width="1" />

      <!-- Bottom finial clasp & pendant -->
      <path d="M 35 107.5 C 39.5 113, 45.5 112.5, 50 109.5 C 54.5 112.5, 60.5 113, 65 107.5" fill="none" stroke="#111111" stroke-width="4" stroke-linecap="round" />
      <path d="M 35 107.5 C 39.5 113, 45.5 112.5, 50 109.5 C 54.5 112.5, 60.5 113, 65 107.5" fill="none" stroke="#FFFFFF" stroke-width="1.9" stroke-linecap="round" />
      <path d="M 50 105.5 L 54.6 111.5 L 50 118.5 L 45.4 111.5 Z" fill="#FFFFFF" stroke="#111111" stroke-width="1.45" stroke-linejoin="round" />
      <circle cx="50" cy="111.5" r="1.85" fill="#FF0000" stroke="#111111" stroke-width="0.8" />
    </svg>
  `;
}
