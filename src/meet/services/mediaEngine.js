/**
 * DAR AL TAWHID MEET — Unified Media Engine (Production Recovery)
 *
 * 1. LiveKit SFU Mode (Primary when server verifies LiveKit credentials & reachability):
 *    - Lazy-loads `livekit-client` only when connecting to a verified LiveKit room.
 *    - Never fakes active mic/camera state if the room is disconnected or track publication fails.
 *    - Handles TrackSubscribed/Unsubscribed/Muted/Unmuted, AudioPlaybackStatusChanged,
 *      active speakers, selective video subscription, device switching, and clean teardown.
 * 2. Direct WebRTC P2P Fallback Mode (Small rooms up to 6 when LiveKit SFU is unavailable):
 *    - Perfect Negotiation (polite/impolite offer glare resolution).
 *    - Automatic OverconstrainedError fallback to default device constraints.
 *    - Strictly releases ALL MediaStreamTracks and RTCPeerConnections on leave/unmount.
 */

const ICE_SERVERS = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun1.l.google.com:19302" },
  { urls: "stun:stun2.l.google.com:19302" },
];

export function detectMediaCapabilities() {
  const isSecureContext =
    typeof window !== "undefined" ? Boolean(window.isSecureContext) : true;
  const hasMediaDevices =
    typeof navigator !== "undefined" && Boolean(navigator.mediaDevices);
  const hasGetUserMedia =
    hasMediaDevices && typeof navigator.mediaDevices.getUserMedia === "function";
  const hasDisplayMedia =
    hasMediaDevices && typeof navigator.mediaDevices.getDisplayMedia === "function";
  const isMobileUa =
    typeof navigator !== "undefined" &&
    /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || "");
  const hasAudioOutputSelect =
    typeof HTMLMediaElement !== "undefined" &&
    "setSinkId" in HTMLMediaElement.prototype;
  const hasFullscreen =
    typeof document !== "undefined" &&
    Boolean(
      document.documentElement?.requestFullscreen ||
        document.documentElement?.webkitRequestFullscreen
    );

  return {
    isSecureContext,
    hasGetUserMedia,
    hasDisplayMedia: hasDisplayMedia && !isMobileUa,
    hasAudioOutputSelect,
    hasFullscreen,
    isMobileUa,
  };
}

export function classifyMediaError(err, kind = "media") {
  const name = String(err?.name || "");
  const raw = String(err?.message || err || "");

  if (typeof window !== "undefined" && !window.isSecureContext) {
    return {
      code: "INSECURE_CONTEXT",
      kind,
      raw,
    };
  }
  if (raw === "MEDIA_NOT_CONNECTED") {
    return { code: "MEDIA_NOT_CONNECTED", kind, raw };
  }
  if (raw === "SCREEN_SHARE_UNSUPPORTED") {
    return { code: "SCREEN_SHARE_UNSUPPORTED", kind: "screen", raw };
  }
  if (
    name === "NotAllowedError" ||
    name === "PermissionDeniedError" ||
    /permission|denied|not allowed/i.test(raw)
  ) {
    return { code: "PERMISSION_DENIED", kind, raw };
  }
  if (
    name === "NotFoundError" ||
    name === "DevicesNotFoundError" ||
    /requested device not found|no.*device/i.test(raw)
  ) {
    return { code: "DEVICE_NOT_FOUND", kind, raw };
  }
  if (
    name === "NotReadableError" ||
    name === "TrackStartError" ||
    /in use|could not start|hardware error/i.test(raw)
  ) {
    return { code: "DEVICE_IN_USE", kind, raw };
  }
  if (name === "OverconstrainedError") {
    return { code: "OVERCONSTRAINED", kind, raw };
  }
  if (/401|unauthor|invalid api key|token/i.test(raw)) {
    return { code: "LIVEKIT_AUTH_FAILED", kind: "server", raw };
  }
  return { code: "MEDIA_ERROR", kind, raw };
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

export function subscribeDeviceChanges(callback) {
  if (!navigator?.mediaDevices?.addEventListener) return () => {};
  const handler = () => {
    enumerateAvDevices().then(callback).catch(() => {});
  };
  navigator.mediaDevices.addEventListener("devicechange", handler);
  return () => {
    try {
      navigator.mediaDevices.removeEventListener("devicechange", handler);
    } catch {}
  };
}

/**
 * Real-time microphone level monitor (0..100) using Web Audio API.
 * Strictly cleans up AudioContext & RAF on stop.
 */
export function createAudioLevelMonitor(stream, onLevel) {
  if (!stream || stream.getAudioTracks().length === 0) {
    onLevel?.(0);
    return () => {};
  }
  const AudioCtx =
    typeof window !== "undefined" &&
    (window.AudioContext || window.webkitAudioContext);
  if (!AudioCtx) {
    return () => {};
  }

  let stopped = false;
  let rafId = null;
  let ctx = null;
  let source = null;

  try {
    ctx = new AudioCtx();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.7;
    source = ctx.createMediaStreamSource(stream);
    source.connect(analyser);
    const data = new Uint8Array(analyser.frequencyBinCount);

    const tick = () => {
      if (stopped) return;
      analyser.getByteFrequencyData(data);
      let sum = 0;
      for (let i = 0; i < data.length; i++) sum += data[i];
      const avg = sum / data.length;
      const pct = Math.min(100, Math.round((avg / 128) * 100));
      onLevel?.(pct);
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
  } catch {
    onLevel?.(0);
  }

  return () => {
    stopped = true;
    if (rafId) cancelAnimationFrame(rafId);
    try {
      source?.disconnect();
    } catch {}
    try {
      ctx?.close();
    } catch {}
    onLevel?.(0);
  };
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
    onAudioPlaybackBlocked,
    onError,
  }) {
    this.mode =
      mode === "livekit-sfu" && livekit?.token && livekit?.wsUrl
        ? "livekit-sfu"
        : "webrtc-p2p-fallback";
    this.livekitConfig = livekit || null;
    this.participantId = participantId;
    this.socket = socket;
    this.onStreamsChange = onStreamsChange;
    this.onActiveSpeakerChange = onActiveSpeakerChange;
    this.onConnectionStateChange = onConnectionStateChange;
    this.onAudioPlaybackBlocked = onAudioPlaybackBlocked;
    this.onError = onError;

    this.room = null;
    this._lkModule = null;
    this._connecting = false;
    this._connected = false;
    this.connectionState = "idle"; // 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'failed' | 'disconnected'

    this.localStream = null;
    this.screenStream = null;

    this.peers = new Map();
    this.remoteStreams = new Map();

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

  _setConnectionState(nextState, detail = null) {
    this.connectionState = nextState;
    this.onConnectionStateChange?.(nextState, detail);
  }

  emitSnapshot() {
    if (this.destroyed) return;
    const remoteMap = {};
    for (const [pid, entry] of this.remoteStreams.entries()) {
      remoteMap[pid] = {
        cameraStream: entry.cameraStream,
        screenStream: entry.screenStream,
      };
    }
    this.onStreamsChange?.({
      localStream: this.localStream ? new MediaStream(this.localStream.getTracks()) : null,
      screenStream: this.screenStream ? new MediaStream(this.screenStream.getTracks()) : null,
      remoteStreams: remoteMap,
      audioEnabled: this.audioEnabled,
      videoEnabled: this.videoEnabled,
      screenSharing: this.screenSharing,
      mode: this.mode,
      connectionState: this.connectionState,
    });
  }

  async connect({ initialAudio = false, initialVideo = false } = {}) {
    if (this.destroyed || this._connecting || this._connected) return;
    this._connecting = true;
    this._setConnectionState("connecting");
    try {
      if (this.mode === "livekit-sfu") {
        const ok = await this._connectLiveKit({ initialAudio, initialVideo });
        this._connected = ok;
      } else {
        await this._connectP2P({ initialAudio, initialVideo });
        this._connected = true;
      }
    } finally {
      this._connecting = false;
    }
  }

  async retryConnect() {
    if (this.destroyed || this._connecting) return false;
    if (this.room) {
      try {
        this.room.disconnect(true);
      } catch {}
      this.room = null;
    }
    this._connected = false;
    await this.connect({
      initialAudio: this.audioEnabled,
      initialVideo: this.videoEnabled,
    });
    return this._connected;
  }

  async unlockAudio() {
    if (this.mode === "livekit-sfu" && this.room && typeof this.room.startAudio === "function") {
      try {
        await this.room.startAudio();
        this.onAudioPlaybackBlocked?.(false);
        return true;
      } catch {
        return false;
      }
    }
    this.onAudioPlaybackBlocked?.(false);
    return true;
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
        if (this.destroyed || !this.room) return;
        this.remoteStreams.clear();
        for (const remote of room.remoteParticipants.values()) {
          const camTracks = [];
          const scrTracks = [];
          for (const pub of remote.trackPublications.values()) {
            if (!pub.isSubscribed || !pub.track?.mediaStreamTrack) continue;
            if (pub.isMuted && pub.track.kind === "video") continue;
            if (
              pub.source === Track.Source.ScreenShare ||
              pub.source === Track.Source.ScreenShareAudio
            ) {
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

        const localTracks = [];
        const localScrTracks = [];
        for (const pub of room.localParticipant.trackPublications.values()) {
          if (!pub.track?.mediaStreamTrack || pub.isMuted) continue;
          if (
            pub.source === Track.Source.ScreenShare ||
            pub.source === Track.Source.ScreenShareAudio
          ) {
            localScrTracks.push(pub.track.mediaStreamTrack);
          } else if (
            pub.source === Track.Source.Camera ||
            pub.source === Track.Source.Microphone
          ) {
            localTracks.push(pub.track.mediaStreamTrack);
          }
        }
        this.localStream = localTracks.length > 0 ? new MediaStream(localTracks) : null;
        this.screenStream = localScrTracks.length > 0 ? new MediaStream(localScrTracks) : null;
        this.audioEnabled = Boolean(
          room.localParticipant.isMicrophoneEnabled &&
            localTracks.some((t) => t.kind === "audio" && t.readyState === "live")
        );
        this.videoEnabled = Boolean(
          room.localParticipant.isCameraEnabled &&
            localTracks.some((t) => t.kind === "video" && t.readyState === "live")
        );
        this.screenSharing = Boolean(room.localParticipant.isScreenShareEnabled);
        this.emitSnapshot();
      };

      room.on(RoomEvent.TrackSubscribed, rebuildLiveKitStreams);
      room.on(RoomEvent.TrackUnsubscribed, rebuildLiveKitStreams);
      room.on(RoomEvent.TrackMuted, rebuildLiveKitStreams);
      room.on(RoomEvent.TrackUnmuted, rebuildLiveKitStreams);
      room.on(RoomEvent.LocalTrackPublished, rebuildLiveKitStreams);
      room.on(RoomEvent.LocalTrackUnpublished, rebuildLiveKitStreams);
      room.on(RoomEvent.ParticipantConnected, rebuildLiveKitStreams);
      room.on(RoomEvent.ParticipantDisconnected, rebuildLiveKitStreams);
      room.on(RoomEvent.AudioPlaybackStatusChanged, () => {
        if (!room.canPlaybackAudio) {
          this.onAudioPlaybackBlocked?.(true);
        } else {
          this.onAudioPlaybackBlocked?.(false);
        }
      });
      room.on(RoomEvent.ActiveSpeakersChanged, (speakers) => {
        const top = speakers?.[0]?.identity || null;
        this.onActiveSpeakerChange?.(top);
      });
      room.on(RoomEvent.Reconnecting, () => this._setConnectionState("reconnecting"));
      room.on(RoomEvent.Reconnected, () => {
        this._setConnectionState("connected");
        rebuildLiveKitStreams();
      });
      room.on(RoomEvent.Disconnected, () => {
        this._connected = false;
        this.audioEnabled = false;
        this.videoEnabled = false;
        this.screenSharing = false;
        this._setConnectionState("disconnected");
        this.emitSnapshot();
      });

      await room.connect(this.livekitConfig.wsUrl, this.livekitConfig.token, {
        autoSubscribe: true,
      });

      if (this.destroyed) {
        room.disconnect(true);
        return false;
      }

      this._setConnectionState("connected");
      if (room.canPlaybackAudio === false) {
        this.onAudioPlaybackBlocked?.(true);
      }

      if (initialAudio) {
        try {
          await this.setMicrophoneEnabled(true);
        } catch (err) {
          this.onError?.(classifyMediaError(err, "microphone"));
        }
      }
      if (initialVideo) {
        try {
          await this.setCameraEnabled(true);
        } catch (err) {
          this.onError?.(classifyMediaError(err, "camera"));
        }
      }

      rebuildLiveKitStreams();
      return true;
    } catch (err) {
      if (this.room) {
        try {
          this.room.disconnect(true);
        } catch {}
        this.room = null;
      }
      this.audioEnabled = false;
      this.videoEnabled = false;
      this.screenSharing = false;
      this.localStream = null;
      this.screenStream = null;
      const classified = classifyMediaError(err, "server");
      this._setConnectionState("failed", classified);
      this.onError?.(classified);
      this.emitSnapshot();
      return false;
    }
  }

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

  // ─── DIRECT WEBRTC P2P FALLBACK (PERFECT NEGOTIATION) ───────────────────────
  async _connectP2P({ initialAudio, initialVideo }) {
    this._setConnectionState("connected");
    if (initialAudio) {
      try {
        await this._ensureLocalMedia({ audio: true, video: false });
      } catch (err) {
        this.onError?.(classifyMediaError(err, "microphone"));
      }
    }
    if (initialVideo) {
      try {
        await this._ensureLocalMedia({ audio: false, video: true });
      } catch (err) {
        this.onError?.(classifyMediaError(err, "camera"));
      }
    }
    this.emitSnapshot();
  }

  async _getUserMediaSafe({ audio, video }) {
    if (!navigator?.mediaDevices?.getUserMedia) {
      throw new Error("Camera/microphone access is unavailable in this browser.");
    }
    const videoConstraints = video
      ? {
          ...(this.videoDeviceId
            ? { deviceId: { exact: this.videoDeviceId } }
            : { facingMode: this.facingMode }),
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

    try {
      return await navigator.mediaDevices.getUserMedia({
        audio: audioConstraints,
        video: videoConstraints,
      });
    } catch (err) {
      // Automatic graceful fallback if a specific deviceId or facingMode is overconstrained
      if (err?.name === "OverconstrainedError" || err?.name === "NotFoundError") {
        if (audio && this.audioDeviceId) this.audioDeviceId = "";
        if (video && this.videoDeviceId) this.videoDeviceId = "";
        return await navigator.mediaDevices.getUserMedia({
          audio: audio ? { echoCancellation: true, noiseSuppression: true } : false,
          video: video ? true : false,
        });
      }
      throw err;
    }
  }

  async _ensureLocalMedia({ audio, video }) {
    const stream = await this._getUserMediaSafe({ audio, video });
    if (this.destroyed) {
      stream.getTracks().forEach((t) => t.stop());
      return null;
    }
    if (!this.localStream) {
      this.localStream = new MediaStream();
    }

    for (const newTrack of stream.getTracks()) {
      const oldTracks = this.localStream.getTracks().filter((t) => t.kind === newTrack.kind);
      for (const old of oldTracks) {
        this.localStream.removeTrack(old);
        old.stop();
      }
      newTrack.onended = () => {
        if (this.destroyed) return;
        this.audioEnabled = Boolean(
          this.localStream?.getAudioTracks().some((t) => t.enabled && t.readyState === "live")
        );
        this.videoEnabled = Boolean(
          this.localStream?.getVideoTracks().some((t) => t.enabled && t.readyState === "live")
        );
        this.emitSnapshot();
      };
      this.localStream.addTrack(newTrack);
    }

    this.audioEnabled = this.localStream
      .getAudioTracks()
      .some((t) => t.enabled && t.readyState === "live");
    this.videoEnabled = this.localStream
      .getVideoTracks()
      .some((t) => t.enabled && t.readyState === "live");

    await this._syncLocalTracksToAllPeers();
    this.emitSnapshot();
    return this.localStream;
  }

  _getQualityConstraints() {
    if (this.videoQuality === "low") {
      return { width: { ideal: 320 }, height: { ideal: 180 }, frameRate: { max: 15 } };
    }
    if (this.videoQuality === "medium") {
      return { width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { max: 24 } };
    }
    return { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { max: 30 } };
  }

  _createPeerEntry(remoteId) {
    if (this.peers.has(remoteId)) return this.peers.get(remoteId);

    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    const entry = {
      pc,
      polite: this.participantId < remoteId,
      makingOffer: false,
      ignoreOffer: false,
      cameraSenders: { audio: null, video: null },
      screenSenders: [],
      remoteScreenStreamId: null,
      remoteCameraTracks: new Map(),
      remoteScreenTracks: new Map(),
    };
    this.peers.set(remoteId, entry);

    const rebuildRemote = () => {
      const camTracks = Array.from(entry.remoteCameraTracks.values()).filter(
        (t) => t.readyState === "live"
      );
      const scrTracks = Array.from(entry.remoteScreenTracks.values()).filter(
        (t) => t.readyState === "live"
      );
      this.remoteStreams.set(remoteId, {
        cameraStream: camTracks.length > 0 ? new MediaStream(camTracks) : null,
        screenStream: scrTracks.length > 0 ? new MediaStream(scrTracks) : null,
      });
      this.emitSnapshot();
    };

    pc.onicecandidate = (e) => {
      if (e.candidate && this.socket && !this.destroyed) {
        this.socket.send({
          type: "rtc:signal",
          targetId: remoteId,
          signal: { candidate: e.candidate },
        });
      }
    };

    pc.onnegotiationneeded = async () => {
      if (this.destroyed || entry.makingOffer || pc.signalingState !== "stable") return;
      try {
        entry.makingOffer = true;
        await pc.setLocalDescription();
        this.socket?.send({
          type: "rtc:signal",
          targetId: remoteId,
          signal: {
            description: pc.localDescription,
            screenStreamId: this.screenStream?.id || null,
          },
        });
      } catch {
      } finally {
        entry.makingOffer = false;
      }
    };

    pc.ontrack = (e) => {
      const track = e.track;
      const incomingStream = e.streams?.[0] || null;
      const isScreen =
        Boolean(entry.remoteScreenStreamId && incomingStream?.id === entry.remoteScreenStreamId) ||
        (track.kind === "video" &&
          incomingStream &&
          Array.from(entry.remoteCameraTracks.values()).some(
            (t) => t.kind === "video" && t.id !== track.id && t.readyState === "live"
          ));

      const bucket = isScreen ? entry.remoteScreenTracks : entry.remoteCameraTracks;
      bucket.set(track.id, track);

      track.onended = () => {
        entry.remoteCameraTracks.delete(track.id);
        entry.remoteScreenTracks.delete(track.id);
        rebuildRemote();
      };
      track.onmute = () => rebuildRemote();
      track.onunmute = () => rebuildRemote();

      if (incomingStream) {
        incomingStream.onremovetrack = (ev) => {
          if (ev.track) {
            entry.remoteCameraTracks.delete(ev.track.id);
            entry.remoteScreenTracks.delete(ev.track.id);
            rebuildRemote();
          }
        };
      }
      rebuildRemote();
    };

    pc.oniceconnectionstatechange = () => {
      if (pc.iceConnectionState === "failed" && typeof pc.restartIce === "function") {
        try {
          pc.restartIce();
        } catch {}
      }
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "closed") {
        this.removePeer(remoteId);
      }
    };

    this._syncLocalTracksToPeer(entry);
    return entry;
  }

  async _syncLocalTracksToPeer(entry) {
    const { pc, cameraSenders } = entry;
    if (pc.signalingState === "closed") return;

    const localAudio = this.localStream?.getAudioTracks?.()[0] || null;
    if (localAudio && localAudio.readyState === "live") {
      if (cameraSenders.audio) {
        await cameraSenders.audio.replaceTrack(localAudio).catch(() => {});
      } else {
        try {
          cameraSenders.audio = pc.addTrack(localAudio, this.localStream);
        } catch {}
      }
    } else if (cameraSenders.audio) {
      try {
        pc.removeTrack(cameraSenders.audio);
      } catch {}
      cameraSenders.audio = null;
    }

    const localVideo = this.localStream?.getVideoTracks?.()[0] || null;
    if (localVideo && localVideo.readyState === "live") {
      if (cameraSenders.video) {
        await cameraSenders.video.replaceTrack(localVideo).catch(() => {});
      } else {
        try {
          cameraSenders.video = pc.addTrack(localVideo, this.localStream);
        } catch {}
      }
    } else if (cameraSenders.video) {
      try {
        pc.removeTrack(cameraSenders.video);
      } catch {}
      cameraSenders.video = null;
    }

    for (const s of entry.screenSenders) {
      try {
        pc.removeTrack(s);
      } catch {}
    }
    entry.screenSenders = [];
    if (this.screenStream) {
      for (const track of this.screenStream.getTracks()) {
        if (track.readyState === "live") {
          try {
            entry.screenSenders.push(pc.addTrack(track, this.screenStream));
          } catch {}
        }
      }
    }
  }

  async _syncLocalTracksToAllPeers() {
    if (this.mode !== "webrtc-p2p-fallback" || this.destroyed) return;
    for (const entry of this.peers.values()) {
      await this._syncLocalTracksToPeer(entry);
    }
  }

  async syncPeersWithParticipants(participants = []) {
    if (this.mode !== "webrtc-p2p-fallback" || this.destroyed) return;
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
      if (!this.peers.has(remoteId)) {
        const entry = this._createPeerEntry(remoteId);
        // Only send a manual receive-only offer when no local senders triggered onnegotiationneeded
        const hasSenders = entry.pc.getSenders().some((s) => Boolean(s.track));
        if (!entry.polite && !hasSenders && !entry.makingOffer && entry.pc.signalingState === "stable") {
          try {
            entry.makingOffer = true;
            const offer = await entry.pc.createOffer({
              offerToReceiveAudio: true,
              offerToReceiveVideo: true,
            });
            await entry.pc.setLocalDescription(offer);
            this.socket?.send({
              type: "rtc:signal",
              targetId: remoteId,
              signal: {
                description: entry.pc.localDescription,
                screenStreamId: this.screenStream?.id || null,
              },
            });
          } catch {
          } finally {
            entry.makingOffer = false;
          }
        }
      }
    }
  }

  async handleRtcSignal(fromId, signal) {
    if (this.mode !== "webrtc-p2p-fallback" || this.destroyed || !signal) return;
    const entry = this._createPeerEntry(fromId);
    const { pc } = entry;
    if (signal.screenStreamId !== undefined) {
      entry.remoteScreenStreamId = signal.screenStreamId;
    }

    try {
      if (signal.description) {
        const desc = new RTCSessionDescription(signal.description);
        const offerCollision =
          desc.type === "offer" && (entry.makingOffer || pc.signalingState !== "stable");

        entry.ignoreOffer = !entry.polite && offerCollision;
        if (entry.ignoreOffer) return;

        if (offerCollision) {
          await Promise.all([
            pc.setLocalDescription({ type: "rollback" }),
            pc.setRemoteDescription(desc),
          ]);
        } else {
          await pc.setRemoteDescription(desc);
        }

        if (desc.type === "offer") {
          await pc.setLocalDescription();
          this.socket?.send({
            type: "rtc:signal",
            targetId: fromId,
            signal: {
              description: pc.localDescription,
              screenStreamId: this.screenStream?.id || null,
            },
          });
        }
      } else if (signal.candidate) {
        try {
          await pc.addIceCandidate(new RTCIceCandidate(signal.candidate));
        } catch {}
      }
    } catch {}
  }

  removePeer(remoteId) {
    const entry = this.peers.get(remoteId);
    if (entry) {
      try {
        entry.pc.onicecandidate = null;
        entry.pc.onnegotiationneeded = null;
        entry.pc.ontrack = null;
        entry.pc.onconnectionstatechange = null;
        entry.pc.close();
      } catch {}
      this.peers.delete(remoteId);
    }
    if (this.remoteStreams.has(remoteId)) {
      this.remoteStreams.delete(remoteId);
      this.emitSnapshot();
    }
  }

  // ─── PUBLIC USER CONTROLS (ZERO FAKE ACTIVE STATES) ─────────────────────────
  async setMicrophoneEnabled(enabled) {
    if (this.mode === "livekit-sfu") {
      if (!this.room || this.connectionState !== "connected") {
        this.audioEnabled = false;
        this.emitSnapshot();
        if (enabled) throw new Error("MEDIA_NOT_CONNECTED");
        return false;
      }
      const captureOpts =
        enabled && this.audioDeviceId
          ? { deviceId: this.audioDeviceId, echoCancellation: true, noiseSuppression: true }
          : { echoCancellation: true, noiseSuppression: true };
      try {
        await this.room.localParticipant.setMicrophoneEnabled(Boolean(enabled), captureOpts);
      } catch (err) {
        if (enabled && this.audioDeviceId && err?.name === "OverconstrainedError") {
          this.audioDeviceId = "";
          await this.room.localParticipant.setMicrophoneEnabled(true);
        } else {
          throw err;
        }
      }
      this.audioEnabled = Boolean(this.room.localParticipant.isMicrophoneEnabled);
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
        await this._syncLocalTracksToAllPeers();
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
    if (this.mode === "livekit-sfu") {
      if (!this.room || this.connectionState !== "connected") {
        this.videoEnabled = false;
        this.emitSnapshot();
        if (enabled) throw new Error("MEDIA_NOT_CONNECTED");
        return false;
      }
      const captureOpts = enabled
        ? this.videoDeviceId
          ? { deviceId: this.videoDeviceId }
          : { facingMode: this.facingMode }
        : undefined;
      try {
        await this.room.localParticipant.setCameraEnabled(Boolean(enabled), captureOpts);
      } catch (err) {
        if (enabled && (err?.name === "OverconstrainedError" || this.videoDeviceId)) {
          this.videoDeviceId = "";
          await this.room.localParticipant.setCameraEnabled(true);
        } else {
          throw err;
        }
      }
      this.videoEnabled = Boolean(this.room.localParticipant.isCameraEnabled);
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
      await this._syncLocalTracksToAllPeers();
      this.emitSnapshot();
      return false;
    }
  }

  async switchCameraFacing() {
    this.facingMode = this.facingMode === "user" ? "environment" : "user";
    this.videoDeviceId = "";
    if (!this.videoEnabled) return;
    if (this.mode === "livekit-sfu") {
      if (!this.room) throw new Error("MEDIA_NOT_CONNECTED");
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
    } else if (kind === "audiooutput") {
      if (this.mode === "livekit-sfu" && this.room) {
        await this.room.switchActiveDevice("audiooutput", deviceId).catch(() => {});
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
    if (this.mode === "livekit-sfu" && this.room && this._lkModule) {
      const { VideoQuality } = this._lkModule;
      if (VideoQuality) {
        const lkQuality =
          quality === "low"
            ? VideoQuality.LOW
            : quality === "medium"
            ? VideoQuality.MEDIUM
            : VideoQuality.HIGH;
        for (const remote of this.room.remoteParticipants.values()) {
          for (const pub of remote.trackPublications.values()) {
            if (typeof pub.setVideoQuality === "function") {
              try {
                pub.setVideoQuality(lkQuality);
              } catch {}
            }
          }
        }
      }
      return;
    }
    if (this.mode === "webrtc-p2p-fallback" && this.videoEnabled) {
      await this._ensureLocalMedia({ audio: false, video: true }).catch(() => {});
    }
  }

  async setScreenShareEnabled(enabled) {
    if (enabled) {
      if (!navigator?.mediaDevices?.getDisplayMedia) {
        throw new Error("SCREEN_SHARE_UNSUPPORTED");
      }
      if (this.mode === "livekit-sfu") {
        if (!this.room || this.connectionState !== "connected") {
          throw new Error("MEDIA_NOT_CONNECTED");
        }
        await this.room.localParticipant.setScreenShareEnabled(true, { audio: true });
        this.screenSharing = Boolean(this.room.localParticipant.isScreenShareEnabled);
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
      await this._syncLocalTracksToAllPeers();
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
      await this._syncLocalTracksToAllPeers();
      this.emitSnapshot();
      return false;
    }
  }

  destroy() {
    this.destroyed = true;
    this._connected = false;
    this._connecting = false;
    this.connectionState = "disconnected";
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
    for (const remoteId of Array.from(this.peers.keys())) {
      this.removePeer(remoteId);
    }
    this.peers.clear();
    this.remoteStreams.clear();
  }
}
