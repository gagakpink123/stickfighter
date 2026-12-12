import { OnlineRole } from './types';

export const WEBRTC_ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

export const VOICE_MEDIA_CONSTRAINTS: MediaStreamConstraints = {
  audio: {
    echoCancellation: true,
    noiseSuppression: true,
    autoGainControl: true,
  },
  video: false,
};

export type VoiceConnectionPhase = 'idle' | 'connecting' | 'connected' | 'blocked' | 'unsupported';
export type VoiceMicAvailability = 'unknown' | 'ready' | 'denied' | 'unavailable';

export interface VoiceUiState {
  phase: VoiceConnectionPhase;
  micMuted: boolean;
  speakerMuted: boolean;
  micAvailability: VoiceMicAvailability;
  remoteSpeaking: boolean;
  warningMessage: string | null;
}

export interface VoiceSdpSignal {
  type: 'offer' | 'answer';
  sdp: string;
  sessionId: string;
  updatedAt: number;
}

export function createInitialVoiceUiState(): VoiceUiState {
  return {
    phase: 'idle',
    micMuted: true,
    speakerMuted: false,
    micAvailability: 'unknown',
    remoteSpeaking: false,
    warningMessage: null,
  };
}

export function mapGetUserMediaError(err: unknown): {
  availability: 'denied' | 'unavailable';
  warning: string;
} {
  const name =
    typeof err === 'object' && err !== null && 'name' in err
      ? String((err as { name?: unknown }).name || '')
      : '';
  const msg = (err instanceof Error ? err.message : String(err || '')).toLowerCase();

  if (
    name === 'NotAllowedError' ||
    name === 'PermissionDeniedError' ||
    msg.includes('permission') ||
    msg.includes('not allowed')
  ) {
    return {
      availability: 'denied',
      warning: 'Izin mikrofon ditolak. Game tetap berjalan normal tanpa kirim suara.',
    };
  }

  if (
    name === 'NotFoundError' ||
    name === 'DevicesNotFoundError' ||
    name === 'NotReadableError' ||
    name === 'OverconstrainedError' ||
    msg.includes('not found') ||
    msg.includes('no audio')
  ) {
    return {
      availability: 'unavailable',
      warning: 'Mikrofon tidak terdeteksi/tersedia. Fitur bicara dinonaktifkan.',
    };
  }

  return {
    availability: 'unavailable',
    warning: 'Mikrofon tidak dapat diakses. Pertarungan tetap berjalan normal.',
  };
}

export function deriveVoiceStatusDisplay(state: VoiceUiState): {
  label: string;
  tone: 'connecting' | 'connected' | 'warning' | 'idle';
  speakingActive: boolean;
} {
  if (state.phase === 'unsupported') {
    return {
      label: 'Voice Tidak Didukung',
      tone: 'warning',
      speakingActive: false,
    };
  }
  if (state.phase === 'blocked') {
    return {
      label: 'Suara Terblokir (P2P)',
      tone: 'warning',
      speakingActive: false,
    };
  }
  if (state.micAvailability === 'denied') {
    return {
      label: state.phase === 'connected' ? 'Suara Aktif · Mic Ditolak' : 'Mic Ditolak',
      tone: 'warning',
      speakingActive: state.phase === 'connected' && !state.speakerMuted && state.remoteSpeaking,
    };
  }
  if (state.micAvailability === 'unavailable') {
    return {
      label: state.phase === 'connected' ? 'Suara Aktif · Tanpa Mic' : 'Mic Tidak Tersedia',
      tone: 'warning',
      speakingActive: state.phase === 'connected' && !state.speakerMuted && state.remoteSpeaking,
    };
  }
  if (state.phase === 'connecting') {
    return {
      label: 'Menghubungkan suara...',
      tone: 'connecting',
      speakingActive: false,
    };
  }
  if (state.phase === 'connected') {
    return {
      label: 'Suara Terhubung',
      tone: 'connected',
      speakingActive: !state.speakerMuted && state.remoteSpeaking,
    };
  }
  return {
    label: 'Suara Siap',
    tone: 'idle',
    speakingActive: false,
  };
}

export function sanitizeSdpPayload(
  raw: unknown,
  expectedType: 'offer' | 'answer'
): { type: 'offer' | 'answer'; sdp: string; sessionId: string } | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const type = obj.type === 'offer' || obj.type === 'answer' ? obj.type : null;
  const sdp = typeof obj.sdp === 'string' ? obj.sdp : '';
  const sessionId = typeof obj.sessionId === 'string' ? obj.sessionId.trim() : '';
  if (type !== expectedType || sdp.trim().length < 20) return null;
  return { type, sdp, sessionId };
}

export function sanitizeIceCandidatePayload(raw: unknown): RTCIceCandidateInit | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const candidate = typeof obj.candidate === 'string' ? obj.candidate : '';
  if (!candidate.trim()) return null;
  const sdpMid = typeof obj.sdpMid === 'string' ? obj.sdpMid : null;
  const sdpMLineIndex =
    typeof obj.sdpMLineIndex === 'number' && Number.isFinite(obj.sdpMLineIndex)
      ? obj.sdpMLineIndex
      : null;
  const out: RTCIceCandidateInit = { candidate };
  if (sdpMid !== null) out.sdpMid = sdpMid;
  if (sdpMLineIndex !== null) out.sdpMLineIndex = sdpMLineIndex;
  return out;
}

export function canAcceptRemoteOffer(
  role: OnlineRole,
  signalingState: string,
  incomingSessionId: string,
  lastProcessedSessionId: string
): boolean {
  if (role !== 'guest') return false;
  if (incomingSessionId && incomingSessionId === lastProcessedSessionId) return false;
  return signalingState === 'stable' || signalingState === 'have-remote-offer';
}

export function canAcceptRemoteAnswer(
  role: OnlineRole,
  signalingState: string,
  incomingSessionId: string,
  lastProcessedAnswerId: string
): boolean {
  if (role !== 'host') return false;
  if (incomingSessionId && incomingSessionId === lastProcessedAnswerId) return false;
  return signalingState === 'have-local-offer';
}
