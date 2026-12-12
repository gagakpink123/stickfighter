import test from 'node:test';
import assert from 'node:assert/strict';
import {
  VOICE_MEDIA_CONSTRAINTS,
  WEBRTC_ICE_SERVERS,
  canAcceptRemoteAnswer,
  canAcceptRemoteOffer,
  createInitialVoiceUiState,
  deriveVoiceStatusDisplay,
  mapGetUserMediaError,
  sanitizeIceCandidatePayload,
  sanitizeSdpPayload,
} from './voiceSignaling';

test('WebRTC voice config enforces Google STUN servers and echo/noise/AGC audio constraints', () => {
  assert.ok(WEBRTC_ICE_SERVERS.length >= 2);
  const urls = WEBRTC_ICE_SERVERS.flatMap((s) => (Array.isArray(s.urls) ? s.urls : [s.urls]));
  assert.ok(urls.some((u) => u.includes('stun.l.google.com')));
  assert.ok(urls.some((u) => u.includes('stun1.l.google.com')));

  const audio = VOICE_MEDIA_CONSTRAINTS.audio as MediaTrackConstraints;
  assert.equal(VOICE_MEDIA_CONSTRAINTS.video, false);
  assert.equal(audio.echoCancellation, true);
  assert.equal(audio.noiseSuppression, true);
  assert.equal(audio.autoGainControl, true);
});

test('Initial voice state defaults to micMuted=true for privacy and speakerMuted=false', () => {
  const initial = createInitialVoiceUiState();
  assert.equal(initial.micMuted, true);
  assert.equal(initial.speakerMuted, false);
  assert.equal(initial.phase, 'idle');
  assert.equal(initial.remoteSpeaking, false);
});

test('getUserMedia error mapper cleanly classifies permission denial and missing hardware', () => {
  const denied = mapGetUserMediaError(Object.assign(new Error('Permission denied'), { name: 'NotAllowedError' }));
  assert.equal(denied.availability, 'denied');
  assert.ok(denied.warning.toLowerCase().includes('ditolak'));

  const notFound = mapGetUserMediaError(Object.assign(new Error('No mic'), { name: 'NotFoundError' }));
  assert.equal(notFound.availability, 'unavailable');
  assert.ok(notFound.warning.toLowerCase().includes('tidak'));
});

test('deriveVoiceStatusDisplay reflects connecting, connected, speaking wave, muted speaker, and fallback errors', () => {
  const base = createInitialVoiceUiState();
  assert.equal(deriveVoiceStatusDisplay({ ...base, phase: 'connecting' }).label, 'Menghubungkan suara...');
  assert.equal(deriveVoiceStatusDisplay({ ...base, phase: 'connecting' }).tone, 'connecting');

  const connectedSpeaking = deriveVoiceStatusDisplay({
    ...base,
    phase: 'connected',
    remoteSpeaking: true,
    speakerMuted: false,
  });
  assert.equal(connectedSpeaking.label, 'Suara Terhubung');
  assert.equal(connectedSpeaking.tone, 'connected');
  assert.equal(connectedSpeaking.speakingActive, true);

  // When speaker is muted, speaking animation suppresses green active wave
  const mutedSpeaker = deriveVoiceStatusDisplay({
    ...base,
    phase: 'connected',
    remoteSpeaking: true,
    speakerMuted: true,
  });
  assert.equal(mutedSpeaker.speakingActive, false);

  const micDeniedWhileConnected = deriveVoiceStatusDisplay({
    ...base,
    phase: 'connected',
    micAvailability: 'denied',
  });
  assert.equal(micDeniedWhileConnected.tone, 'warning');
  assert.ok(micDeniedWhileConnected.label.includes('Mic Ditolak'));

  const blocked = deriveVoiceStatusDisplay({ ...base, phase: 'blocked' });
  assert.equal(blocked.tone, 'warning');
  assert.ok(blocked.label.includes('Terblokir'));
});

test('SDP & ICE signaling sanitizers and offer/answer state guards prevent duplicate or invalid packets', () => {
  assert.equal(sanitizeSdpPayload(null, 'offer'), null);
  assert.equal(sanitizeSdpPayload({ type: 'answer', sdp: 'v=0\r\no=- 123 2 IN IP4 127.0.0.1' }, 'offer'), null);

  const validOffer = sanitizeSdpPayload(
    { type: 'offer', sdp: 'v=0\r\no=- 123 2 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0', sessionId: 's1' },
    'offer'
  );
  assert.ok(validOffer);
  assert.equal(validOffer!.sessionId, 's1');

  assert.equal(sanitizeIceCandidatePayload({ candidate: '' }), null);
  assert.deepEqual(
    sanitizeIceCandidatePayload({ candidate: 'candidate:1 1 udp 2122260223 10.0.0.1 5555 typ host', sdpMid: '0', sdpMLineIndex: 0 }),
    { candidate: 'candidate:1 1 udp 2122260223 10.0.0.1 5555 typ host', sdpMid: '0', sdpMLineIndex: 0 }
  );

  assert.equal(canAcceptRemoteOffer('guest', 'stable', 's1', ''), true);
  assert.equal(canAcceptRemoteOffer('guest', 'stable', 's1', 's1'), false);
  assert.equal(canAcceptRemoteOffer('host', 'stable', 's1', ''), false);

  assert.equal(canAcceptRemoteAnswer('host', 'have-local-offer', 's1', ''), true);
  assert.equal(canAcceptRemoteAnswer('host', 'stable', 's1', ''), false);
  assert.equal(canAcceptRemoteAnswer('host', 'have-local-offer', 's1', 's1'), false);
  assert.equal(canAcceptRemoteAnswer('guest', 'have-local-offer', 's1', ''), false);
});
