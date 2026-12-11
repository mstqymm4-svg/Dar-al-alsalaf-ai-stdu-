export type MeetRole = 'host' | 'participant';

export type MeetingType = 'instant' | 'scheduled' | 'reusable';

export type MeetingStatus = 'scheduled' | 'live' | 'ended';

export interface MeetingSettings {
  waitingRoomEnabled: boolean;
  isLocked: boolean;
  allowParticipantUnmute: boolean;
  allowParticipantCamera: boolean;
  allowParticipantScreenShare: boolean;
  allowPublicChat: boolean;
  allowPrivateChat: boolean;
  allowFileShare: boolean;
  allowWhiteboardEdit: boolean;
}

export interface MeetingRecord {
  id: string;
  meetingCode: string; // 9 digits, stored normalized without spaces e.g. "847291635"
  title: string;
  description: string;
  hostUid: string;
  hostEmail: string; // Private server-side field; never returned to participants
  hostName: string;
  passcodeHash: string; // "scrypt:<saltHex>:<hashHex>"
  passcodeVersion: number;
  inviteSlug: string;
  type: MeetingType;
  status: MeetingStatus;
  scheduledStartAt: string | null;
  startedAt: string | null;
  endedAt: string | null;
  maxParticipants: number;
  peakParticipants: number;
  settings: MeetingSettings;
  createdAt: string;
  updatedAt: string;
}

export interface PublicMeetingInfo {
  id: string;
  meetingCode: string;
  formattedCode: string;
  title: string;
  description: string;
  hostName: string;
  type: MeetingType;
  status: MeetingStatus;
  scheduledStartAt: string | null;
  startedAt: string | null;
  endedAt: string | null;
  maxParticipants: number;
  activeParticipants: number;
  waitingRoomEnabled: boolean;
  isLocked: boolean;
  requiresPasscode: boolean;
}

export interface HostMeetingSummary extends PublicMeetingInfo {
  inviteSlug: string;
  settings: MeetingSettings;
  peakParticipants: number;
  createdAt: string;
  updatedAt: string;
}

export interface WaitingRequest {
  requestId: string;
  meetingId: string;
  meetingCode: string;
  displayName: string;
  userUid: string | null;
  isGuest: boolean;
  requestedAt: string;
  status: 'pending' | 'approved' | 'rejected';
  waitToken: string;
  participantId: string;
}

export interface RoomParticipantState {
  participantId: string;
  displayName: string;
  role: MeetRole;
  isGuest: boolean;
  joinedAt: string;
  audioEnabled: boolean;
  videoEnabled: boolean;
  screenSharing: boolean;
  handRaised: boolean;
  recordingActive: boolean;
  connectionQuality: 'excellent' | 'good' | 'poor';
  breakoutRoomId: string | null; // null = main room
}

export interface MeetChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  senderRole: MeetRole;
  scope: 'public' | 'private' | 'announcement';
  recipientId?: string;
  recipientName?: string;
  text: string;
  file?: {
    id: string;
    name: string;
    mimeType: string;
    sizeBytes: number;
    url: string;
  };
  deleted?: boolean;
  createdAt: string;
}

export interface MeetPoll {
  id: string;
  question: string;
  options: Array<{ id: string; text: string; votes: number }>;
  voterIds: Record<string, string>; // participantId -> optionId
  isClosed: boolean;
  createdBy: string;
  createdAt: string;
}

export interface MeetQaItem {
  id: string;
  authorId: string;
  authorName: string;
  question: string;
  answer?: string;
  answeredBy?: string;
  answeredAt?: string;
  upvoterIds: string[];
  createdAt: string;
}

export interface WhiteboardOp {
  id: string;
  authorId: string;
  tool: 'pen' | 'line' | 'rect' | 'circle' | 'arrow' | 'text' | 'eraser';
  color: string;
  size: number;
  points?: Array<{ x: number; y: number }>;
  x1?: number;
  y1?: number;
  x2?: number;
  y2?: number;
  text?: string;
  createdAt: string;
}

export interface BreakoutRoom {
  id: string;
  name: string;
  assignedParticipantIds: string[];
}

export interface MeetWsTokenPayload {
  meetingId: string;
  meetingCode: string;
  participantId: string;
  displayName: string;
  role: MeetRole;
  isGuest: boolean;
  passcodeVersion: number;
  exp: number;
}
