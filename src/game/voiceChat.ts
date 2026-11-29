import {
  attachVoiceSignalingOnDisconnect,
  publishVoiceAnswer,
  publishVoiceOffer,
  pushVoiceIceCandidate,
  removeVoiceSignalingNode,
  subscribeVoiceSignaling,
} from './firebaseClient';
import { OnlineRole } from './types';
import {
  VOICE_MEDIA_CONSTRAINTS,
  VoiceUiState,
  WEBRTC_ICE_SERVERS,
  canAcceptRemoteAnswer,
  canAcceptRemoteOffer,
  createInitialVoiceUiState,
  mapGetUserMediaError,
} from './voiceSignaling';

export class VoiceChatManager {
  private audioEl: HTMLAudioElement;
  private onStateChange: (state: VoiceUiState) => void;
  private state: VoiceUiState = createInitialVoiceUiState();

  private pc: RTCPeerConnection | null = null;
  private audioSender: RTCRtpSender | null = null;
  private localStream: MediaStream | null = null;
  private remoteStream: MediaStream | null = null;

  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private speakPollTimer: number | null = null;

  private signalingUnsub: (() => void) | null = null;
  private roomCode = '';
  private role: OnlineRole = 'host';
  private sessionId = '';
  private sessionSeq = 0;

  private lastProcessedOfferId = '';
  private lastProcessedAnswerId = '';
  private seenCandidateKeys = new Set<string>();
  private pendingRemoteCandidates: RTCIceCandidateInit[] = [];
  private isMicRequesting = false;
  private destroyed = false;

  constructor(audioEl: HTMLAudioElement, onStateChange: (state: VoiceUiState) => void) {
    this.audioEl = audioEl;
    this.audioEl.autoplay = true;
    this.audioEl.setAttribute('playsinline', '');
    this.audioEl.muted = false;
    this.onStateChange = onStateChange;
  }

  public getState(): VoiceUiState {
    return { ...this.state };
  }

  private emit(): void {
    if (this.destroyed) return;
    this.onStateChange(this.getState());
  }

  public async startSession(roomCode: string, role: OnlineRole): Promise<void> {
    if (this.destroyed) return;
    const cleanRoom = roomCode.trim();
    if (!cleanRoom) return;

    if (
      this.roomCode === cleanRoom &&
      this.role === role &&
      this.pc &&
      this.pc.connectionState !== 'closed' &&
      this.pc.connectionState !== 'failed'
    ) {
      return;
    }

    this.stopSession(false);

    this.roomCode = cleanRoom;
    this.role = role;
    this.sessionSeq += 1;
    const mySeq = this.sessionSeq;
    this.sessionId = `v_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    this.lastProcessedOfferId = '';
    this.lastProcessedAnswerId = '';
    this.seenCandidateKeys.clear();
    this.pendingRemoteCandidates = [];

    if (typeof RTCPeerConnection === 'undefined') {
      this.state = {
        ...createInitialVoiceUiState(),
        phase: 'unsupported',
        warningMessage: 'Browser tidak mendukung WebRTC Voice Chat. Game tetap berjalan normal.',
      };
      this.emit();
      return;
    }

    // Privacy default: microphone always starts MUTED when entering a room
    this.state = {
      ...createInitialVoiceUiState(),
      phase: 'connecting',
      micMuted: true,
      speakerMuted: false,
    };
    this.audioEl.muted = false;
    this.emit();

    let pc: RTCPeerConnection;
    try {
      pc = new RTCPeerConnection({ iceServers: WEBRTC_ICE_SERVERS });
    } catch {
      this.state.phase = 'blocked';
      this.state.warningMessage =
        'Gagal memulai koneksi suara P2P. Pertarungan tetap berjalan normal.';
      this.emit();
      return;
    }
    this.pc = pc;

    try {
      const transceiver = pc.addTransceiver('audio', { direction: 'sendrecv' });
      this.audioSender = transceiver.sender;
    } catch {
      this.audioSender = null;
    }

    pc.ontrack = (event) => {
      if (this.destroyed || this.sessionSeq !== mySeq) return;
      const incomingStream =
        event.streams && event.streams[0] ? event.streams[0] : new MediaStream([event.track]);
      this.remoteStream = incomingStream;
      this.audioEl.srcObject = incomingStream;
      this.audioEl.muted = this.state.speakerMuted;
      this.audioEl.play().catch(() => {
        // Autoplay restriction fallback: audio will resume smoothly on next click/keydown
      });
      this.setupRemoteVoiceAnalyser(incomingStream, mySeq);
    };

    pc.onicecandidate = (event) => {
      if (this.destroyed || this.sessionSeq !== mySeq || !event.candidate) return;
      const cand: RTCIceCandidateInit =
        typeof event.candidate.toJSON === 'function'
          ? event.candidate.toJSON()
          : {
              candidate: event.candidate.candidate,
              sdpMid: event.candidate.sdpMid,
              sdpMLineIndex: event.candidate.sdpMLineIndex,
            };
      void pushVoiceIceCandidate(cleanRoom, role, cand).catch(() => {});
    };

    const syncIceState = () => {
      if (this.destroyed || this.sessionSeq !== mySeq) return;
      const ice = pc.iceConnectionState;
      const conn = pc.connectionState;
      if (conn === 'connected' || ice === 'connected' || ice === 'completed') {
        this.state.phase = 'connected';
        if (this.state.micAvailability === 'unknown' || this.state.micAvailability === 'ready') {
          this.state.warningMessage = null;
        }
        this.emit();
      } else if (conn === 'failed' || ice === 'failed') {
        this.state.phase = 'blocked';
        this.state.remoteSpeaking = false;
        this.state.warningMessage =
          'Koneksi suara P2P terblokir firewall/jaringan. Game tetap berjalan normal.';
        this.emit();
      } else if (conn === 'connecting' || ice === 'checking' || ice === 'new') {
        if (this.state.phase !== 'blocked') {
          this.state.phase = 'connecting';
          this.emit();
        }
      }
    };

    pc.oniceconnectionstatechange = syncIceState;
    pc.onconnectionstatechange = syncIceState;

    attachVoiceSignalingOnDisconnect(cleanRoom);

    if (role === 'host') {
      await removeVoiceSignalingNode(cleanRoom);
      if (this.destroyed || this.sessionSeq !== mySeq) return;
      attachVoiceSignalingOnDisconnect(cleanRoom);
    }

    const remoteRole: OnlineRole = role === 'host' ? 'guest' : 'host';
    this.signalingUnsub = subscribeVoiceSignaling(cleanRoom, remoteRole, {
      onOffer: async (offer) => {
        if (this.destroyed || this.sessionSeq !== mySeq || this.pc !== pc) return;
        if (
          !canAcceptRemoteOffer(
            role,
            pc.signalingState,
            offer.sessionId,
            this.lastProcessedOfferId
          )
        ) {
          return;
        }
        this.lastProcessedOfferId = offer.sessionId || offer.sdp.slice(0, 24);
        try {
          await pc.setRemoteDescription(new RTCSessionDescription({ type: 'offer', sdp: offer.sdp }));
          if (this.destroyed || this.sessionSeq !== mySeq || this.pc !== pc) return;
          await this.flushPendingRemoteCandidates(pc, mySeq);
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          if (this.destroyed || this.sessionSeq !== mySeq || this.pc !== pc) return;
          await publishVoiceAnswer(cleanRoom, {
            type: 'answer',
            sdp: answer.sdp || '',
            sessionId: offer.sessionId || this.sessionId,
            updatedAt: Date.now(),
          });
        } catch (err) {
          if (this.destroyed || this.sessionSeq !== mySeq) return;
          console.warn('Voice offer handling warning:', err);
          this.state.phase = 'blocked';
          this.state.warningMessage = 'Koneksi suara tidak aktif. Game tetap berjalan normal.';
          this.emit();
        }
      },
      onAnswer: async (answer) => {
        if (this.destroyed || this.sessionSeq !== mySeq || this.pc !== pc) return;
        if (
          !canAcceptRemoteAnswer(
            role,
            pc.signalingState,
            answer.sessionId,
            this.lastProcessedAnswerId
          )
        ) {
          return;
        }
        this.lastProcessedAnswerId = answer.sessionId || answer.sdp.slice(0, 24);
        try {
          await pc.setRemoteDescription(
            new RTCSessionDescription({ type: 'answer', sdp: answer.sdp })
          );
          if (this.destroyed || this.sessionSeq !== mySeq || this.pc !== pc) return;
          await this.flushPendingRemoteCandidates(pc, mySeq);
        } catch (err) {
          if (this.destroyed || this.sessionSeq !== mySeq) return;
          console.warn('Voice answer handling warning:', err);
        }
      },
      onRemoteCandidate: async (key, cand) => {
        if (this.destroyed || this.sessionSeq !== mySeq || this.pc !== pc) return;
        if (this.seenCandidateKeys.has(key)) return;
        this.seenCandidateKeys.add(key);
        if (pc.remoteDescription && pc.remoteDescription.type) {
          await pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
        } else {
          this.pendingRemoteCandidates.push(cand);
        }
      },
      onError: () => {
        if (this.destroyed || this.sessionSeq !== mySeq) return;
        this.state.phase = 'blocked';
        this.state.warningMessage =
          'Signaling suara tidak tersedia. Game tetap berjalan normal.';
        this.emit();
      },
    });

    if (role === 'host') {
      try {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        if (this.destroyed || this.sessionSeq !== mySeq || this.pc !== pc) return;
        await publishVoiceOffer(cleanRoom, {
          type: 'offer',
          sdp: offer.sdp || '',
          sessionId: this.sessionId,
          updatedAt: Date.now(),
        });
      } catch (err) {
        if (this.destroyed || this.sessionSeq !== mySeq) return;
        console.warn('Voice createOffer warning:', err);
        this.state.phase = 'blocked';
        this.state.warningMessage = 'Koneksi suara tidak aktif. Game tetap berjalan normal.';
        this.emit();
      }
    }
  }

  private async flushPendingRemoteCandidates(pc: RTCPeerConnection, seq: number): Promise<void> {
    if (this.pendingRemoteCandidates.length === 0) return;
    const queued = [...this.pendingRemoteCandidates];
    this.pendingRemoteCandidates = [];
    for (const cand of queued) {
      if (this.destroyed || this.sessionSeq !== seq || this.pc !== pc) return;
      await pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
    }
  }

  private setupRemoteVoiceAnalyser(stream: MediaStream, seq: number): void {
    this.stopRemoteVoiceAnalyser();
    if (typeof window === 'undefined') return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    try {
      const ctx = new AudioCtx();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      // Do NOT connect analyser to ctx.destination (<audio> handles playback natively without echo)
      this.audioCtx = ctx;
      this.analyser = analyser;

      const data = new Uint8Array(analyser.fftSize);
      this.speakPollTimer = window.setInterval(() => {
        if (this.destroyed || this.sessionSeq !== seq || !this.analyser) return;
        if (this.audioCtx?.state === 'suspended') {
          this.audioCtx.resume().catch(() => {});
        }
        this.analyser.getByteTimeDomainData(data);
        let sumSq = 0;
        for (let i = 0; i < data.length; i += 2) {
          const v = (data[i] - 128) / 128;
          sumSq += v * v;
        }
        const rms = Math.sqrt(sumSq / (data.length / 2));
        const active = !this.state.speakerMuted && rms > 0.022;
        if (active !== this.state.remoteSpeaking) {
          this.state.remoteSpeaking = active;
          this.emit();
        }
      }, 130);
    } catch {
      // Analyser unavailable; <audio> still plays remote voice normally
    }
  }

  private stopRemoteVoiceAnalyser(): void {
    if (this.speakPollTimer !== null) {
      clearInterval(this.speakPollTimer);
      this.speakPollTimer = null;
    }
    this.analyser = null;
    if (this.audioCtx) {
      this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
  }

  public async toggleMicMuted(): Promise<void> {
    if (this.destroyed || this.isMicRequesting) return;

    // Also try resuming remote audio playback on explicit user gesture
    if (this.audioEl.srcObject && this.audioEl.paused && !this.state.speakerMuted) {
      this.audioEl.play().catch(() => {});
    }

    if (!this.state.micMuted) {
      if (this.localStream) {
        for (const track of this.localStream.getAudioTracks()) {
          track.enabled = false;
        }
      }
      this.state.micMuted = true;
      this.emit();
      return;
    }

    if (this.localStream) {
      const tracks = this.localStream.getAudioTracks();
      if (tracks.length > 0 && tracks[0].readyState === 'live') {
        for (const t of tracks) t.enabled = true;
        if (this.audioSender && this.audioSender.track !== tracks[0]) {
          await this.audioSender.replaceTrack(tracks[0]).catch(() => {});
        }
        this.state.micMuted = false;
        this.state.micAvailability = 'ready';
        if (this.state.phase === 'connected') this.state.warningMessage = null;
        this.emit();
        return;
      }
    }

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      this.state.micAvailability = 'unavailable';
      this.state.micMuted = true;
      this.state.warningMessage =
        'Perangkat/browser tidak menyediakan akses mikrofon. Game tetap berjalan normal.';
      this.emit();
      return;
    }

    this.isMicRequesting = true;
    try {
      const stream = await navigator.mediaDevices.getUserMedia(VOICE_MEDIA_CONSTRAINTS);
      if (this.destroyed) {
        for (const t of stream.getTracks()) t.stop();
        return;
      }
      this.localStream = stream;
      const [audioTrack] = stream.getAudioTracks();
      if (!audioTrack) {
        this.state.micAvailability = 'unavailable';
        this.state.micMuted = true;
        this.state.warningMessage = 'Track audio mikrofon tidak ditemukan.';
        this.emit();
        return;
      }
      audioTrack.enabled = true;

      if (this.pc) {
        if (this.audioSender) {
          await this.audioSender.replaceTrack(audioTrack).catch(() => {});
        } else {
          this.audioSender = this.pc.addTrack(audioTrack, stream);
        }
      }

      this.state.micAvailability = 'ready';
      this.state.micMuted = false;
      if (this.state.phase === 'connected' || this.state.phase === 'connecting') {
        this.state.warningMessage = null;
      }
      this.emit();
    } catch (err) {
      const mapped = mapGetUserMediaError(err);
      this.state.micAvailability = mapped.availability;
      this.state.micMuted = true;
      this.state.warningMessage = mapped.warning;
      this.emit();
    } finally {
      this.isMicRequesting = false;
    }
  }

  public toggleSpeakerMuted(): void {
    if (this.destroyed) return;
    this.state.speakerMuted = !this.state.speakerMuted;
    this.audioEl.muted = this.state.speakerMuted;
    if (!this.state.speakerMuted && this.audioEl.srcObject && this.audioEl.paused) {
      this.audioEl.play().catch(() => {});
    }
    if (this.state.speakerMuted && this.state.remoteSpeaking) {
      this.state.remoteSpeaking = false;
    }
    this.emit();
  }

  public clearSignalingNode(): void {
    if (!this.roomCode) return;
    void removeVoiceSignalingNode(this.roomCode);
  }

  public stopSession(removeSignaling = true): void {
    this.sessionSeq += 1;
    const oldRoom = this.roomCode;
    this.roomCode = '';

    if (this.signalingUnsub) {
      try {
        this.signalingUnsub();
      } catch {
        // ignore
      }
      this.signalingUnsub = null;
    }

    this.stopRemoteVoiceAnalyser();

    if (this.localStream) {
      for (const track of this.localStream.getTracks()) {
        try {
          track.stop();
        } catch {
          // ignore
        }
      }
      this.localStream = null;
    }

    if (this.remoteStream) {
      for (const track of this.remoteStream.getTracks()) {
        try {
          track.stop();
        } catch {
          // ignore
        }
      }
      this.remoteStream = null;
    }

    if (this.pc) {
      try {
        this.pc.ontrack = null;
        this.pc.onicecandidate = null;
        this.pc.oniceconnectionstatechange = null;
        this.pc.onconnectionstatechange = null;
        this.pc.close();
      } catch {
        // ignore
      }
      this.pc = null;
    }
    this.audioSender = null;
    this.pendingRemoteCandidates = [];
    this.seenCandidateKeys.clear();
    this.lastProcessedOfferId = '';
    this.lastProcessedAnswerId = '';

    try {
      this.audioEl.pause();
      this.audioEl.srcObject = null;
    } catch {
      // ignore
    }

    if (removeSignaling && oldRoom) {
      void removeVoiceSignalingNode(oldRoom);
    }

    this.state = createInitialVoiceUiState();
    this.emit();
  }

  public destroy(): void {
    this.stopSession(true);
    this.destroyed = true;
  }
}
