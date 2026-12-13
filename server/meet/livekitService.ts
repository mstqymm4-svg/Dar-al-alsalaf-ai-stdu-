import { AccessToken, RoomServiceClient, TrackSource } from 'livekit-server-sdk';
import type { MeetRole } from './meetTypes.ts';

export type LiveKitHealthState =
  | 'ready'
  | 'unconfigured'
  | 'invalid_url'
  | 'invalid_key_format'
  | 'auth_failed'
  | 'unreachable';

export interface LiveKitConfigStatus {
  configured: boolean;
  ready: boolean;
  status: LiveKitHealthState;
  error: string | null;
  wsUrl: string;
  httpUrl: string;
  mode: 'livekit-sfu' | 'webrtc-p2p-fallback';
  maxRecommendedParticipants: number;
  maxPlannedCapacity: number;
  checkedAt: string | null;
}

interface LiveKitVerifyCache {
  fingerprint: string;
  status: LiveKitHealthState;
  error: string | null;
  checkedAt: number;
}

let verifyCache: LiveKitVerifyCache | null = null;
const VERIFY_TTL_OK_MS = 30_000;
const VERIFY_TTL_ERR_MS = 10_000;

function readEnv() {
  const wsUrl = String(process.env.MEET_LIVEKIT_URL || process.env.LIVEKIT_URL || '')
    .trim()
    .replace(/\/+$/, '');
  const apiKey = String(process.env.MEET_LIVEKIT_API_KEY || process.env.LIVEKIT_API_KEY || '').trim();
  const apiSecret = String(
    process.env.MEET_LIVEKIT_API_SECRET || process.env.LIVEKIT_API_SECRET || ''
  ).trim();
  return { wsUrl, apiKey, apiSecret };
}

function isLooksLikeJwt(val: string): boolean {
  const parts = val.split('.');
  return parts.length === 3 && val.startsWith('eyJ');
}

function validateStaticConfig(): {
  ok: boolean;
  status: LiveKitHealthState;
  error: string | null;
  wsUrl: string;
  httpUrl: string;
} {
  const { wsUrl, apiKey, apiSecret } = readEnv();
  if (!wsUrl || !apiKey || !apiSecret) {
    return {
      ok: false,
      status: 'unconfigured',
      error: 'LIVEKIT_URL, LIVEKIT_API_KEY, and LIVEKIT_API_SECRET are not all configured.',
      wsUrl,
      httpUrl: '',
    };
  }

  let parsedUrl: URL | null = null;
  try {
    parsedUrl = new URL(wsUrl);
  } catch {
    parsedUrl = null;
  }

  if (!parsedUrl || (parsedUrl.protocol !== 'wss:' && parsedUrl.protocol !== 'ws:')) {
    return {
      ok: false,
      status: 'invalid_url',
      error: 'LIVEKIT_URL must be a valid wss:// or ws:// URL.',
      wsUrl,
      httpUrl: '',
    };
  }

  const httpUrl = wsUrl
    .replace(/^wss:\/\//i, 'https://')
    .replace(/^ws:\/\//i, 'http://');

  if (isLooksLikeJwt(apiKey)) {
    return {
      ok: false,
      status: 'invalid_key_format',
      error: `LIVEKIT_API_KEY is still receiving a ${apiKey.length}-character JWT token (eyJ...) instead of the 15-character LiveKit Project API Key (API...). Check Secrets for duplicate LIVEKIT_API_KEY entries and click Apply changes.`,
      wsUrl,
      httpUrl,
    };
  }

  if (apiKey.length < 6 || apiSecret.length < 16) {
    return {
      ok: false,
      status: 'invalid_key_format',
      error: 'LIVEKIT_API_KEY or LIVEKIT_API_SECRET format is invalid.',
      wsUrl,
      httpUrl,
    };
  }

  return { ok: true, status: 'ready', error: null, wsUrl, httpUrl };
}

export function getLiveKitConfigStatus(): LiveKitConfigStatus {
  const staticCheck = validateStaticConfig();
  const { wsUrl, apiKey, apiSecret } = readEnv();
  const configured = Boolean(wsUrl && apiKey && apiSecret);

  if (!staticCheck.ok) {
    return {
      configured,
      ready: false,
      status: staticCheck.status,
      error: staticCheck.error,
      wsUrl: staticCheck.wsUrl,
      httpUrl: staticCheck.httpUrl,
      mode: 'webrtc-p2p-fallback',
      maxRecommendedParticipants: 6,
      maxPlannedCapacity: 300,
      checkedAt: null,
    };
  }

  const fp = `${wsUrl}|${apiKey.slice(0, 8)}|${apiKey.length}|${apiSecret.length}`;
  if (verifyCache && verifyCache.fingerprint === fp) {
    const isReady = verifyCache.status === 'ready';
    return {
      configured: true,
      ready: isReady,
      status: verifyCache.status,
      error: verifyCache.error,
      wsUrl: staticCheck.wsUrl,
      httpUrl: staticCheck.httpUrl,
      mode: isReady ? 'livekit-sfu' : 'webrtc-p2p-fallback',
      maxRecommendedParticipants: isReady ? 300 : 6,
      maxPlannedCapacity: 300,
      checkedAt: new Date(verifyCache.checkedAt).toISOString(),
    };
  }

  return {
    configured: true,
    ready: false,
    status: 'ready',
    error: null,
    wsUrl: staticCheck.wsUrl,
    httpUrl: staticCheck.httpUrl,
    mode: 'livekit-sfu',
    maxRecommendedParticipants: 300,
    maxPlannedCapacity: 300,
    checkedAt: null,
  };
}

/**
 * Verifies real LiveKit server reachability & credential signature via RoomServiceClient.listRooms().
 * Never exposes or logs LIVEKIT_API_SECRET.
 */
export async function verifyLiveKitConnection(forceRefresh = false): Promise<LiveKitConfigStatus> {
  const staticCheck = validateStaticConfig();
  const { wsUrl, apiKey, apiSecret } = readEnv();
  const configured = Boolean(wsUrl && apiKey && apiSecret);

  if (!staticCheck.ok) {
    return {
      configured,
      ready: false,
      status: staticCheck.status,
      error: staticCheck.error,
      wsUrl: staticCheck.wsUrl,
      httpUrl: staticCheck.httpUrl,
      mode: 'webrtc-p2p-fallback',
      maxRecommendedParticipants: 6,
      maxPlannedCapacity: 300,
      checkedAt: new Date().toISOString(),
    };
  }

  const fp = `${wsUrl}|${apiKey.slice(0, 8)}|${apiKey.length}|${apiSecret.length}`;
  const now = Date.now();
  if (!forceRefresh && verifyCache && verifyCache.fingerprint === fp) {
    const ttl = verifyCache.status === 'ready' ? VERIFY_TTL_OK_MS : VERIFY_TTL_ERR_MS;
    if (now - verifyCache.checkedAt < ttl) {
      const isReady = verifyCache.status === 'ready';
      return {
        configured: true,
        ready: isReady,
        status: verifyCache.status,
        error: verifyCache.error,
        wsUrl: staticCheck.wsUrl,
        httpUrl: staticCheck.httpUrl,
        mode: isReady ? 'livekit-sfu' : 'webrtc-p2p-fallback',
        maxRecommendedParticipants: isReady ? 300 : 6,
        maxPlannedCapacity: 300,
        checkedAt: new Date(verifyCache.checkedAt).toISOString(),
      };
    }
  }

  let status: LiveKitHealthState = 'ready';
  let error: string | null = null;

  try {
    const client = new RoomServiceClient(staticCheck.httpUrl, apiKey, apiSecret);
    await Promise.race([
      client.listRooms([]),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error('LiveKit health check timed out after 5s')), 5000)
      ),
    ]);
    status = 'ready';
    error = null;
  } catch (err: any) {
    const msg = String(err?.message || err || 'Unknown LiveKit error');
    const httpStatus = Number(err?.status || err?.response?.status || 0);
    if (
      httpStatus === 401 ||
      httpStatus === 403 ||
      /401|unauthor|invalid api key|signature|token/i.test(msg)
    ) {
      status = 'auth_failed';
      error = `LiveKit (${staticCheck.httpUrl.replace(/^https?:\/\//, '')}) rejected key ${apiKey.slice(0, 8)}... with 401 Unauthorized. Ensure MEET_LIVEKIT_API_KEY and MEET_LIVEKIT_API_SECRET are a newly generated matching pair from this same LiveKit Cloud project.`;
    } else {
      status = 'unreachable';
      error = `LiveKit server unreachable: ${msg.slice(0, 140)}`;
    }
  }

  verifyCache = { fingerprint: fp, status, error, checkedAt: Date.now() };
  const isReady = status === 'ready';

  return {
    configured: true,
    ready: isReady,
    status,
    error,
    wsUrl: staticCheck.wsUrl,
    httpUrl: staticCheck.httpUrl,
    mode: isReady ? 'livekit-sfu' : 'webrtc-p2p-fallback',
    maxRecommendedParticipants: isReady ? 300 : 6,
    maxPlannedCapacity: 300,
    checkedAt: new Date(verifyCache.checkedAt).toISOString(),
  };
}

function getRoomServiceClient(): RoomServiceClient | null {
  const staticCheck = validateStaticConfig();
  if (!staticCheck.ok) return null;
  const { apiKey, apiSecret } = readEnv();
  return new RoomServiceClient(staticCheck.httpUrl, apiKey, apiSecret);
}

/**
 * Generates a short-lived LiveKit JWT access token strictly scoped to
 * one of the two allowed meeting roles: 'host' or 'participant'.
 * Never embeds platform-admin or developer privileges.
 */
export async function mintLiveKitToken(params: {
  roomName: string;
  participantId: string;
  displayName: string;
  role: MeetRole;
  canPublishAudio: boolean;
  canPublishVideo: boolean;
  canPublishScreen: boolean;
}): Promise<{ token: string; wsUrl: string } | null> {
  const staticCheck = validateStaticConfig();
  if (!staticCheck.ok) return null;

  const { apiKey, apiSecret } = readEnv();

  const at = new AccessToken(apiKey, apiSecret, {
    identity: params.participantId,
    name: params.displayName,
    ttl: '2h',
    metadata: JSON.stringify({
      role: params.role === 'host' ? 'host' : 'participant',
    }),
  });

  const publishSources: TrackSource[] = [];
  if (params.role === 'host' || params.canPublishAudio) {
    publishSources.push(TrackSource.MICROPHONE);
  }
  if (params.role === 'host' || params.canPublishVideo) {
    publishSources.push(TrackSource.CAMERA);
  }
  if (params.role === 'host' || params.canPublishScreen) {
    publishSources.push(TrackSource.SCREEN_SHARE, TrackSource.SCREEN_SHARE_AUDIO);
  }

  at.addGrant({
    room: params.roomName,
    roomJoin: true,
    canSubscribe: true,
    canPublish: publishSources.length > 0,
    canPublishData: true,
    canPublishSources: publishSources,
    roomAdmin: params.role === 'host',
  });

  const token = await at.toJwt();
  return { token, wsUrl: staticCheck.wsUrl };
}

export async function liveKitEnsureRoom(
  roomName: string,
  maxParticipants = 300
): Promise<boolean> {
  const client = getRoomServiceClient();
  if (!client) return false;
  try {
    await client.createRoom({
      name: roomName,
      emptyTimeout: 30 * 60,
      maxParticipants: Math.min(300, Math.max(2, maxParticipants)),
    });
    return true;
  } catch (err: any) {
    console.warn('[MEET LiveKit] createRoom failed:', err?.message || 'unknown error');
    return false;
  }
}

export async function liveKitMuteParticipantTrack(
  roomName: string,
  participantId: string,
  trackSid: string,
  muted: boolean
): Promise<boolean> {
  const client = getRoomServiceClient();
  if (!client || !trackSid) return false;
  try {
    await client.mutePublishedTrack(roomName, participantId, trackSid, muted);
    return true;
  } catch (err: any) {
    console.warn('[MEET LiveKit] mutePublishedTrack failed:', err?.message || 'unknown error');
    return false;
  }
}

export async function liveKitMuteParticipantAudio(
  roomName: string,
  participantId: string
): Promise<boolean> {
  const client = getRoomServiceClient();
  if (!client) return false;
  try {
    const participant = await client.getParticipant(roomName, participantId);
    const tracks = Array.isArray(participant?.tracks) ? participant.tracks : [];
    let mutedAny = false;
    for (const track of tracks) {
      if (track?.source === TrackSource.MICROPHONE && track?.sid && !track.muted) {
        await client.mutePublishedTrack(roomName, participantId, track.sid, true).catch(() => {});
        mutedAny = true;
      }
    }
    return mutedAny;
  } catch (err: any) {
    console.warn('[MEET LiveKit] muteParticipantAudio failed:', err?.message || 'unknown error');
    return false;
  }
}

export async function liveKitRemoveParticipant(
  roomName: string,
  participantId: string
): Promise<boolean> {
  const client = getRoomServiceClient();
  if (!client) return false;
  try {
    await client.removeParticipant(roomName, participantId);
    return true;
  } catch (err: any) {
    console.warn('[MEET LiveKit] removeParticipant failed:', err?.message || 'unknown error');
    return false;
  }
}

export async function liveKitDeleteRoom(roomName: string): Promise<boolean> {
  const client = getRoomServiceClient();
  if (!client) return false;
  try {
    await client.deleteRoom(roomName);
    return true;
  } catch (err: any) {
    console.warn('[MEET LiveKit] deleteRoom failed:', err?.message || 'unknown error');
    return false;
  }
}

export async function liveKitUpdateParticipantPermissions(
  roomName: string,
  participantId: string,
  permissions: {
    canPublishAudio: boolean;
    canPublishVideo: boolean;
    canPublishScreen: boolean;
  }
): Promise<boolean> {
  const client = getRoomServiceClient();
  if (!client) return false;
  try {
    const canPublishSources: TrackSource[] = [];
    if (permissions.canPublishAudio) canPublishSources.push(TrackSource.MICROPHONE);
    if (permissions.canPublishVideo) canPublishSources.push(TrackSource.CAMERA);
    if (permissions.canPublishScreen) {
      canPublishSources.push(TrackSource.SCREEN_SHARE, TrackSource.SCREEN_SHARE_AUDIO);
    }
    await client.updateParticipant(roomName, participantId, {
      permission: {
        canSubscribe: true,
        canPublish: canPublishSources.length > 0,
        canPublishData: true,
        canPublishSources,
      },
    });
    return true;
  } catch (err: any) {
    console.warn('[MEET LiveKit] updateParticipant failed:', err?.message || 'unknown error');
    return false;
  }
}
