/**
 * DAR AL TAWHID MEET — Unified Media Engine
 *
 * 1. LiveKit SFU Mode (Primary): Lazy-loads `livekit-client` ONLY when connecting to a LiveKit room.
 *    Supports simulcast, dynacast, active speaker detection, selective video subscription for
 *    300-participant scalability, adaptive quality, and automatic reconnection.
 * 2. Direct WebRTC P2P Mode (Fallback when LIVEKIT_URL/API_KEY/API_SECRET are not set yet):
 *    Real browser RTCPeerConnection + getUserMedia + getDisplayMedia relayed over /ws/meet
 *    for small meetings (up to 6 participants) with honest UI indication.
 *
 * Strictly releases ALL MediaStreamTracks, peer connections, and room listeners on leave/unmount.
 */

const ICE_SERVERS = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun1.l.google.com:19302" },
];

export function detectMediaCapabilities() {
  const hasMediaDevices = typeof navigator !== "undefined" && Boolean(navigator.mediaDevices);
  const hasGetUserMedia = hasMediaDevices && typeof navigator.mediaDevices.getUserMedia === "function";
  const hasDisplayMedia = hasMediaDevices && typeof navigator.mediaDevices.getDisplayMedia === "function";
  const isMobileUa =
    typeof navigator !== "undefined" && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || "");
  const hasAudioOutputSelect =
    typeof HTMLMediaElement !== "undefined" && "setSinkId" in HTMLMediaElement.prototype;
  const hasFullscreen =
    typeof document !== "undefined" &&
    Boolean(document.documentElement?.requestFullscreen || document.documentElement?.webkitRequestFullscreen);

  return {
    hasGetUserMedia,
    hasDisplayMedia: hasDisplayMedia && !isMobileUa,
    hasAudioOutputSelect,
    hasFullscreen,
    isMobileUa,
  };
}

export async function enumerateAvDevices() {
  if (!navigator?.mediaDevices?.enumerateDevices) {
    return { audioInputs: [], audioOutputs: [], videoInputs: [] };
  }
  try {
    const list = await navigator.mediaDevices.enumerateDevices();
    return {
      audioInputs: list.filter((d) => d.kind === "audioinput"),
      audioOutputs: list.filter((d) => d.kind === "audiooutput"),
      videoInputs: list.filter((d) => d.kind === "videoinput"),
    };
  } catch {
    return { audioInputs: [], audioOutputs: [], videoInputs: [] };
  }
}

export class MeetMediaController {
  constructor({
    mode,
    livekit,
    participantId,
    socket,
    onStreamsChange,
    onActiveSpeakerChange,
    onConnectionStateChange,
    onError,
  }) {
    this.mode = mode === "livekit-sfu" && livekit?.token && livekit?.wsUrl ? "livekit-sfu" : "webrtc-p2p-fallback";
    this.livekitConfig = livekit || null;
    this.participantId = participantId;
    this.socket = socket;
    this.onStreamsChange = onStreamsChange;
    this.onActiveSpeakerChange = onActiveSpeakerChange;
    this.onConnectionStateChange = onConnectionStateChange;
    this.onError = onError;

    this.room = null;
    this.localStream = null;
    this.screenStream = null;
    this.peers = new Map(); // participantId -> RTCPeerConnection
    this.remoteStreams = new Map(); // participantId -> { cameraStream, screenStream, audioStream }
    this.facingMode = "user";
    this.audioDeviceId = "";
    this.videoDeviceId = "";
    this.videoQuality = "auto";
    this.audioEnabled = false;
    this.videoEnabled = false;
    this.screenSharing = false;
    this.destroyed = false;
    this.subscribedVideoIds = new Set();
  }

  emitSnapshot() {
    if (this.destroyed) return;
    const remoteMap = {};
    for (const [pid, entry] of this.remoteStreams.entries()) {
      remoteMap[pid] = { ...entry };
    }
    this.onStreamsChange?.({
      localStream: this.localStream,
      screenStream: this.screenStream,
      remoteStreams: remoteMap,
      audioEnabled: this.audioEnabled,
      videoEnabled: this.videoEnabled,
      screenSharing: this.screenSharing,
    });
  }

  async connect({ initialAudio = false, initialVideo = false } = {}) {
    if (this.destroyed) return;
    if (this.mode === "livekit-sfu") {
      await this._connectLiveKit({ initialAudio, initialVideo });
    } else {
      await this._connectP2P({ initialAudio, initialVideo });
    }
  }

  // ─── LIVEKIT SFU IMPLEMENTATION (LAZY-LOADED) ───────────────────────────────
  async _connectLiveKit({ initialAudio, initialVideo }) {
    try {
      const lk = await import("livekit-client");
      const { Room, RoomEvent, Track, VideoPresets } = lk;
      const room = new Room({
        adaptiveStream: true,
        dynacast: true,
        publishDefaults: {
          simulcast: true,
          videoSimulcastLayers: [VideoPresets.h180, VideoPresets.h360, VideoPresets.h720],
        },
      });
      this.room = room;
      this._lkModule = lk;

      const rebuildLiveKitStreams = () => {
        if (this.destroyed) return;
        this.remoteStreams.clear();
        for (const remote of room.remoteParticipants.values()) {
          const camTracks = [];
          const scrTracks = [];
          for (const pub of remote.trackPublications.values()) {
            if (!pub.isSubscribed || !pub.track?.mediaStreamTrack) continue;
            if (pub.source === Track.Source.ScreenShare || pub.source === Track.Source.ScreenShareAudio) {
              scrTracks.push(pub.track.mediaStreamTrack);
            } else {
              camTracks.push(pub.track.mediaStreamTrack);
            }
          }
          this.remoteStreams.set(remote.identity, {
            cameraStream: camTracks.length > 0 ? new MediaStream(camTracks) : null,
            screenStream: scrTracks.length > 0 ? new MediaStream(scrTracks) : null,
          });
        }
        // Local preview stream
        const localTracks = [];
        const localScrTracks = [];
        for (const pub of room.localParticipant.trackPublications.values()) {
          if (!pub.track?.mediaStreamTrack) continue;
          if (pub.source === Track.Source.ScreenShare || pub.source === Track.Source.ScreenShareAudio) {
            localScrTracks.push(pub.track.mediaStreamTrack);
          } else if (pub.source === Track.Source.Camera || pub.source === Track.Source.Microphone) {
            localTracks.push(pub.track.mediaStreamTrack);
          }
        }
        this.localStream = localTracks.length > 0 ? new MediaStream(localTracks) : null;
        this.screenStream = localScrTracks.length > 0 ? new MediaStream(localScrTracks) : null;
        this.audioEnabled = room.localParticipant.isMicrophoneEnabled;
        this.videoEnabled = room.localParticipant.isCameraEnabled;
        this.screenSharing = room.localParticipant.isScreenShareEnabled;
        this.emitSnapshot();
      };

      room.on(RoomEvent.TrackSubscribed, rebuildLiveKitStreams);
      room.on(RoomEvent.TrackUnsubscribed, rebuildLiveKitStreams);
      room.on(RoomEvent.LocalTrackPublished, rebuildLiveKitStreams);
      room.on(RoomEvent.LocalTrackUnpublished, rebuildLiveKitStreams);
      room.on(RoomEvent.ParticipantDisconnected, rebuildLiveKitStreams);
      room.on(RoomEvent.ActiveSpeakersChanged, (speakers) => {
        const top = speakers?.[0]?.identity || null;
        this.onActiveSpeakerChange?.(top);
      });
      room.on(RoomEvent.Reconnecting, () => this.onConnectionStateChange?.("reconnecting"));
      room.on(RoomEvent.Reconnected, () => this.onConnectionStateChange?.("connected"));
      room.on(RoomEvent.Disconnected, () => this.onConnectionStateChange?.("disconnected"));

      await room.connect(this.livekitConfig.wsUrl, this.livekitConfig.token, {
        autoSubscribe: true,
      });
      this.onConnectionStateChange?.("connected");

      if (initialAudio) {
        await room.localParticipant.setMicrophoneEnabled(true).catch(() => {});
      }
      if (initialVideo) {
        await room.localParticipant.setCameraEnabled(true).catch(() => {});
      }
      rebuildLiveKitStreams();
    } catch (err) {
      this.onError?.(err?.message || "Failed to connect to LiveKit media server.");
      // Graceful fallback to local media state without crashing
      this.emitSnapshot();
    }
  }

  /**
   * Selective subscription optimization for 300-participant scalability:
   * Only subscribe to video tracks of currently visible gallery page + pinned/active speaker.
   */
  setVisibleVideoParticipants(visibleIds = []) {
    this.subscribedVideoIds = new Set(visibleIds);
    if (this.mode !== "livekit-sfu" || !this.room || !this._lkModule) return;
    const { Track } = this._lkModule;
    for (const remote of this.room.remoteParticipants.values()) {
      const shouldSubVideo = this.subscribedVideoIds.has(remote.identity);
      for (const pub of remote.trackPublications.values()) {
        if (pub.source === Track.Source.Camera && typeof pub.setSubscribed === "function") {
          try {
            pub.setSubscribed(shouldSubVideo);
          } catch {}
        }
      }
    }
  }

  // ─── DIRECT WEBRTC P2P FALLBACK (REAL AUDIO/VIDEO FOR SMALL MEETINGS) ───────
  async _connectP2P({ initialAudio, initialVideo }) {
    this.onConnectionStateChange?.("connected");
    if (initialAudio || initialVideo) {
      await this._ensureLocalMedia({ audio: initialAudio, video: initialVideo });
    }
    this.emitSnapshot();
  }

  async _ensureLocalMedia({ audio, video }) {
    if (!navigator?.mediaDevices?.getUserMedia) {
      throw new Error("Camera/microphone access is unavailable in this browser.");
    }
    const videoConstraints = video
      ? {
          ...(this.videoDeviceId ? { deviceId: { exact: this.videoDeviceId } } : { facingMode: this.facingMode }),
          ...this._getQualityConstraints(),
        }
      : false;
    const audioConstraints = audio
      ? {
          ...(this.audioDeviceId ? { deviceId: { exact: this.audioDeviceId } } : {}),
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        }
      : false;

    const stream = await navigator.mediaDevices.getUserMedia({
      audio: audioConstraints,
      video: videoConstraints,
    });
    if (this.destroyed) {
      stream.getTracks().forEach((t) => t.stop());
      return null;
    }
    if (!this.localStream) {
      this.localStream = new MediaStream();
    }
    for (const track of stream.getTracks()) {
      // Stop existing track of same kind before replacing
      for (const old of this.localStream.getTracks().filter((t) => t.kind === track.kind)) {
        this.localStream.removeTrack(old);
        old.stop();
      }
      this.localStream.addTrack(track);
    }
    this.audioEnabled = this.localStream.getAudioTracks().some((t) => t.enabled && t.readyState === "live");
    this.videoEnabled = this.localStream.getVideoTracks().some((t) => t.enabled && t.readyState === "live");
    this._syncLocalTracksToPeers();
    this.emitSnapshot();
    return this.localStream;
  }

  _getQualityConstraints() {
    if (this.videoQuality === "low") return { width: { ideal: 320 }, height: { ideal: 180 }, frameRate: { max: 15 } };
    if (this.videoQuality === "medium") return { width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { max: 24 } };
    return { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { max: 30 } };
  }

  _createPeerConnection(remoteId) {
    if (this.peers.has(remoteId)) return this.peers.get(remoteId);
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    this.peers.set(remoteId, pc);

    pc.onicecandidate = (e) => {
      if (e.candidate && this.socket) {
        this.socket.send({
          type: "rtc:signal",
          targetId: remoteId,
          signal: { candidate: e.candidate },
        });
      }
    };

    pc.ontrack = (e) => {
      const stream = e.streams?.[0] || new MediaStream([e.track]);
      const existing = this.remoteStreams.get(remoteId) || { cameraStream: null, screenStream: null };
      if (!existing.cameraStream) {
        existing.cameraStream = stream;
      } else if (existing.cameraStream.id !== stream.id) {
        existing.screenStream = stream;
      }
      this.remoteStreams.set(remoteId, existing);
      this.emitSnapshot();
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "failed" || pc.connectionState === "closed") {
        this.removePeer(remoteId);
      }
    };

    this._attachLocalTracksToPc(pc);
    return pc;
  }

  _attachLocalTracksToPc(pc) {
    const existingTracks = new Set(pc.getSenders().map((s) => s.track).filter(Boolean));
    if (this.localStream) {
      for (const track of this.localStream.getTracks()) {
        if (!existingTracks.has(track)) {
          try {
            pc.addTrack(track, this.localStream);
          } catch {}
        }
      }
    }
    if (this.screenStream) {
      for (const track of this.screenStream.getTracks()) {
        if (!existingTracks.has(track)) {
          try {
            pc.addTrack(track, this.screenStream);
          } catch {}
        }
      }
    }
  }

  async _syncLocalTracksToPeers() {
    if (this.mode !== "webrtc-p2p-fallback") return;
    for (const [remoteId, pc] of this.peers.entries()) {
      this._attachLocalTracksToPc(pc);
      try {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        this.socket?.send({
          type: "rtc:signal",
          targetId: remoteId,
          signal: { description: pc.localDescription },
        });
      } catch {}
    }
  }

  async syncPeersWithParticipants(participants = []) {
    if (this.mode !== "webrtc-p2p-fallback" || this.destroyed) return;
    // Cap direct P2P mesh at 6 peers to protect client CPU/bandwidth
    const remotePeers = participants
      .filter((p) => p.participantId !== this.participantId)
      .slice(0, 6);
    const activeIds = new Set(remotePeers.map((p) => p.participantId));

    for (const existingId of Array.from(this.peers.keys())) {
      if (!activeIds.has(existingId)) {
        this.removePeer(existingId);
      }
    }

    for (const peer of remotePeers) {
      const remoteId = peer.participantId;
      if (!this.peers.has(remoteId) && this.participantId < remoteId) {
        const pc = this._createPeerConnection(remoteId);
        try {
          const offer = await pc.createOffer({ offerToReceiveAudio: true, offerToReceiveVideo: true });
          await pc.setLocalDescription(offer);
          this.socket?.send({
            type: "rtc:signal",
            targetId: remoteId,
            signal: { description: pc.localDescription },
          });
        } catch {}
      }
    }
  }

  async handleRtcSignal(fromId, signal) {
    if (this.mode !== "webrtc-p2p-fallback" || this.destroyed || !signal) return;
    const pc = this._createPeerConnection(fromId);
    try {
      if (signal.description) {
        await pc.setRemoteDescription(new RTCSessionDescription(signal.description));
        if (signal.description.type === "offer") {
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          this.socket?.send({
            type: "rtc:signal",
            targetId: fromId,
            signal: { description: pc.localDescription },
          });
        }
      } else if (signal.candidate) {
        await pc.addIceCandidate(new RTCIceCandidate(signal.candidate));
      }
    } catch {}
  }

  removePeer(remoteId) {
    const pc = this.peers.get(remoteId);
    if (pc) {
      try {
        pc.close();
      } catch {}
      this.peers.delete(remoteId);
    }
    if (this.remoteStreams.has(remoteId)) {
      this.remoteStreams.delete(remoteId);
      this.emitSnapshot();
    }
  }

  // ─── PUBLIC USER CONTROLS ───────────────────────────────────────────────────
  async setMicrophoneEnabled(enabled) {
    if (this.mode === "livekit-sfu" && this.room) {
      await this.room.localParticipant.setMicrophoneEnabled(Boolean(enabled));
      this.audioEnabled = this.room.localParticipant.isMicrophoneEnabled;
      this.emitSnapshot();
      return this.audioEnabled;
    }

    if (enabled) {
      const existingAudio = this.localStream?.getAudioTracks?.() || [];
      if (existingAudio.length > 0 && existingAudio[0].readyState === "live") {
        existingAudio.forEach((t) => {
          t.enabled = true;
        });
        this.audioEnabled = true;
        this.emitSnapshot();
        return true;
      }
      await this._ensureLocalMedia({ audio: true, video: false });
      return this.audioEnabled;
    } else {
      if (this.localStream) {
        this.localStream.getAudioTracks().forEach((t) => {
          t.enabled = false;
        });
      }
      this.audioEnabled = false;
      this.emitSnapshot();
      return false;
    }
  }

  async setCameraEnabled(enabled) {
    if (this.mode === "livekit-sfu" && this.room) {
      await this.room.localParticipant.setCameraEnabled(Boolean(enabled));
      this.videoEnabled = this.room.localParticipant.isCameraEnabled;
      this.emitSnapshot();
      return this.videoEnabled;
    }

    if (enabled) {
      await this._ensureLocalMedia({ audio: false, video: true });
      return this.videoEnabled;
    } else {
      if (this.localStream) {
        for (const t of this.localStream.getVideoTracks()) {
          t.stop();
          this.localStream.removeTrack(t);
        }
      }
      this.videoEnabled = false;
      this.emitSnapshot();
      return false;
    }
  }

  async switchCameraFacing() {
    this.facingMode = this.facingMode === "user" ? "environment" : "user";
    this.videoDeviceId = "";
    if (!this.videoEnabled) return;
    if (this.mode === "livekit-sfu" && this.room) {
      await this.room.localParticipant.setCameraEnabled(false);
      await this.room.localParticipant.setCameraEnabled(true, { facingMode: this.facingMode });
      this.emitSnapshot();
      return;
    }
    await this._ensureLocalMedia({ audio: false, video: true });
  }

  async selectDevice(kind, deviceId) {
    if (kind === "audioinput") {
      this.audioDeviceId = deviceId;
      if (this.mode === "livekit-sfu" && this.room) {
        await this.room.switchActiveDevice("audioinput", deviceId).catch(() => {});
      } else if (this.audioEnabled) {
        await this._ensureLocalMedia({ audio: true, video: false });
      }
    } else if (kind === "videoinput") {
      this.videoDeviceId = deviceId;
      if (this.mode === "livekit-sfu" && this.room) {
        await this.room.switchActiveDevice("videoinput", deviceId).catch(() => {});
      } else if (this.videoEnabled) {
        await this._ensureLocalMedia({ audio: false, video: true });
      }
    }
  }

  async setVideoQuality(quality) {
    this.videoQuality = quality;
    if (this.mode === "webrtc-p2p-fallback" && this.videoEnabled) {
      await this._ensureLocalMedia({ audio: false, video: true }).catch(() => {});
    }
  }

  async setScreenShareEnabled(enabled) {
    if (enabled) {
      if (!navigator?.mediaDevices?.getDisplayMedia) {
        throw new Error("SCREEN_SHARE_UNSUPPORTED");
      }
      if (this.mode === "livekit-sfu" && this.room) {
        await this.room.localParticipant.setScreenShareEnabled(true, { audio: true });
        this.screenSharing = this.room.localParticipant.isScreenShareEnabled;
        this.emitSnapshot();
        return this.screenSharing;
      }
      const scr = await navigator.mediaDevices.getDisplayMedia({
        video: { cursor: "always" },
        audio: true,
      });
      this.screenStream = scr;
      this.screenSharing = true;
      const vidTrack = scr.getVideoTracks()[0];
      if (vidTrack) {
        vidTrack.onended = () => {
          this.setScreenShareEnabled(false).catch(() => {});
        };
      }
      this._syncLocalTracksToPeers();
      this.emitSnapshot();
      return true;
    } else {
      if (this.mode === "livekit-sfu" && this.room) {
        await this.room.localParticipant.setScreenShareEnabled(false).catch(() => {});
      }
      if (this.screenStream) {
        this.screenStream.getTracks().forEach((t) => t.stop());
        this.screenStream = null;
      }
      this.screenSharing = false;
      this.emitSnapshot();
      return false;
    }
  }

  destroy() {
    this.destroyed = true;
    if (this.room) {
      try {
        this.room.disconnect(true);
      } catch {}
      this.room = null;
    }
    if (this.localStream) {
      this.localStream.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {}
      });
      this.localStream = null;
    }
    if (this.screenStream) {
      this.screenStream.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {}
      });
      this.screenStream = null;
    }
    for (const pc of this.peers.values()) {
      try {
        pc.close();
      } catch {}
    }
    this.peers.clear();
    this.remoteStreams.clear();
  }
}
