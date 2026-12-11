import { AccessToken, RoomServiceClient, TrackSource } from 'livekit-server-sdk';
import type { MeetRole } from './meetTypes.ts';

export interface LiveKitConfigStatus {
  configured: boolean;
  wsUrl: string;
  httpUrl: string;
  mode: 'livekit-sfu' | 'webrtc-p2p-fallback';
  maxRecommendedParticipants: number;
  maxPlannedCapacity: number;
}

export function getLiveKitConfigStatus(): LiveKitConfigStatus {
  const wsUrl = String(process.env.LIVEKIT_URL || '').trim().replace(/\/+$/, '');
  const apiKey = String(process.env.LIVEKIT_API_KEY || '').trim();
  const apiSecret = String(process.env.LIVEKIT_API_SECRET || '').trim();
  const configured = Boolean(wsUrl && apiKey && apiSecret);
  const httpUrl = wsUrl
    ? wsUrl.replace(/^wss:\/\//i, 'https://').replace(/^ws:\/\//i, 'http://')
    : '';
  return {
    configured,
    wsUrl,
    httpUrl,
    mode: configured ? 'livekit-sfu' : 'webrtc-p2p-fallback',
    maxRecommendedParticipants: configured ? 300 : 6,
    maxPlannedCapacity: 300,
  };
}

function getRoomServiceClient(): RoomServiceClient | null {
  const status = getLiveKitConfigStatus();
  if (!status.configured) return null;
  const apiKey = String(process.env.LIVEKIT_API_KEY || '').trim();
  const apiSecret = String(process.env.LIVEKIT_API_SECRET || '').trim();
  return new RoomServiceClient(status.httpUrl, apiKey, apiSecret);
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
  const status = getLiveKitConfigStatus();
  if (!status.configured) return null;

  const apiKey = String(process.env.LIVEKIT_API_KEY || '').trim();
  const apiSecret = String(process.env.LIVEKIT_API_SECRET || '').trim();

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
  return { token, wsUrl: status.wsUrl };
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
  } catch {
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
  } catch {
    return false;
  }
}

export async function liveKitDeleteRoom(roomName: string): Promise<boolean> {
  const client = getRoomServiceClient();
  if (!client) return false;
  try {
    await client.deleteRoom(roomName);
    return true;
  } catch {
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
  } catch {
    return false;
  }
}
