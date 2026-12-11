import crypto from 'crypto';
import type http from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import { meetStore, verifyMeetToken } from './meetStore.ts';
import type {
  BreakoutRoom,
  MeetChatMessage,
  MeetPoll,
  MeetQaItem,
  MeetRole,
  MeetingSettings,
  RoomParticipantState,
  WaitingRequest,
  WhiteboardOp,
} from './meetTypes.ts';

interface LiveSocket extends WebSocket {
  meetingId?: string;
  participantId?: string;
  role?: MeetRole;
  displayName?: string;
  isAlive?: boolean;
}

interface ActiveRoomState {
  meetingId: string;
  participants: Map<string, RoomParticipantState>;
  sockets: Map<string, LiveSocket>;
  waitingQueue: Map<string, WaitingRequest>;
  chat: MeetChatMessage[];
  polls: MeetPoll[];
  qa: MeetQaItem[];
  whiteboardOps: WhiteboardOp[];
  whiteboardRedoStack: WhiteboardOp[];
  breakoutRooms: BreakoutRoom[];
  kickedParticipantIds: Set<string>;
  kickedUserUids: Set<string>;
  participantUids: Map<string, string>;
}

const MAX_CHAT_HISTORY = 400;
const MAX_WHITEBOARD_OPS = 2500;

class MeetRoomHub {
  private rooms = new Map<string, ActiveRoomState>();
  private wss: WebSocketServer | null = null;

  getOrCreateRoom(meetingId: string): ActiveRoomState {
    let room = this.rooms.get(meetingId);
    if (!room) {
      room = {
        meetingId,
        participants: new Map(),
        sockets: new Map(),
        waitingQueue: new Map(),
        chat: [],
        polls: [],
        qa: [],
        whiteboardOps: [],
        whiteboardRedoStack: [],
        breakoutRooms: [],
        kickedParticipantIds: new Set(),
        kickedUserUids: new Set(),
        participantUids: new Map(),
      };
      this.rooms.set(meetingId, room);
    }
    return room;
  }

  getActiveParticipantCount(meetingId: string): number {
    return this.rooms.get(meetingId)?.participants.size || 0;
  }

  isParticipantKicked(meetingId: string, participantId: string): boolean {
    return this.rooms.get(meetingId)?.kickedParticipantIds.has(participantId) || false;
  }

  isUserKicked(meetingId: string, userUid: string | null | undefined): boolean {
    if (!userUid) return false;
    return this.rooms.get(meetingId)?.kickedUserUids.has(userUid) || false;
  }

  registerParticipantUid(meetingId: string, participantId: string, userUid: string | null): void {
    if (!userUid) return;
    const room = this.getOrCreateRoom(meetingId);
    room.participantUids.set(participantId, userUid);
  }

  getActiveNonHostParticipantIds(meetingId: string): string[] {
    const room = this.rooms.get(meetingId);
    if (!room) return [];
    return Array.from(room.participants.values())
      .filter((p) => p.role !== 'host')
      .map((p) => p.participantId);
  }

  // ─── Waiting Room Management ────────────────────────────────────────────────
  addWaitingRequest(req: WaitingRequest): void {
    const room = this.getOrCreateRoom(req.meetingId);
    room.waitingQueue.set(req.requestId, req);
    this.sendToHosts(req.meetingId, {
      type: 'waiting:updated',
      waitingQueue: this.getPendingWaitingList(req.meetingId),
    });
  }

  getWaitingRequest(meetingId: string, requestId: string): WaitingRequest | null {
    return this.rooms.get(meetingId)?.waitingQueue.get(requestId) || null;
  }

  resolveWaitingRequest(
    meetingId: string,
    requestId: string,
    decision: 'approved' | 'rejected'
  ): WaitingRequest | null {
    const room = this.rooms.get(meetingId);
    if (!room) return null;
    const req = room.waitingQueue.get(requestId);
    if (!req) return null;
    req.status = decision;
    room.waitingQueue.set(requestId, req);
    this.sendToHosts(meetingId, {
      type: 'waiting:updated',
      waitingQueue: this.getPendingWaitingList(meetingId),
    });
    return req;
  }

  getPendingWaitingList(meetingId: string): Array<{
    requestId: string;
    displayName: string;
    isGuest: boolean;
    requestedAt: string;
  }> {
    const room = this.rooms.get(meetingId);
    if (!room) return [];
    return Array.from(room.waitingQueue.values())
      .filter((r) => r.status === 'pending')
      .map((r) => ({
        requestId: r.requestId,
        displayName: r.displayName,
        isGuest: r.isGuest,
        requestedAt: r.requestedAt,
      }));
  }

  // ─── Host Moderation Broadcasts (Triggered from REST or WS) ────────────────
  broadcastSettingsUpdate(meetingId: string, settings: MeetingSettings, title?: string): void {
    this.broadcastToRoom(meetingId, {
      type: 'settings:updated',
      settings,
      ...(title ? { title } : {}),
    });
    const room = this.rooms.get(meetingId);
    if (!room) return;
    let changed = false;
    for (const p of room.participants.values()) {
      if (p.role === 'host') continue;
      if (!settings.allowParticipantUnmute && p.audioEnabled) {
        p.audioEnabled = false;
        this.sendToParticipant(meetingId, p.participantId, {
          type: 'moderation:force-mute',
          targetParticipantId: p.participantId,
        });
        changed = true;
      }
      if (!settings.allowParticipantScreenShare && p.screenSharing) {
        p.screenSharing = false;
        this.sendToParticipant(meetingId, p.participantId, {
          type: 'moderation:stop-screenshare',
          targetParticipantId: p.participantId,
        });
        changed = true;
      }
    }
    if (changed) {
      this.broadcastParticipants(meetingId);
    }
  }

  forceMuteParticipant(meetingId: string, targetParticipantId: string | 'all'): void {
    const room = this.rooms.get(meetingId);
    if (!room) return;
    if (targetParticipantId === 'all') {
      for (const p of room.participants.values()) {
        if (p.role !== 'host') {
          p.audioEnabled = false;
        }
      }
      this.broadcastToRoom(meetingId, {
        type: 'moderation:force-mute',
        targetParticipantId: 'all',
        participants: Array.from(room.participants.values()),
      });
    } else {
      const p = room.participants.get(targetParticipantId);
      if (p && p.role !== 'host') {
        p.audioEnabled = false;
      }
      this.sendToParticipant(meetingId, targetParticipantId, {
        type: 'moderation:force-mute',
        targetParticipantId,
      });
      this.broadcastParticipants(meetingId);
    }
  }

  forceStopScreenShare(meetingId: string, targetParticipantId: string): void {
    const room = this.rooms.get(meetingId);
    if (!room) return;
    const p = room.participants.get(targetParticipantId);
    if (p) p.screenSharing = false;
    this.sendToParticipant(meetingId, targetParticipantId, {
      type: 'moderation:stop-screenshare',
      targetParticipantId,
    });
    this.broadcastParticipants(meetingId);
  }

  removeParticipant(meetingId: string, targetParticipantId: string): void {
    const room = this.rooms.get(meetingId);
    if (!room) return;
    room.kickedParticipantIds.add(targetParticipantId);
    const uid = room.participantUids.get(targetParticipantId);
    if (uid) {
      room.kickedUserUids.add(uid);
    }
    const sock = room.sockets.get(targetParticipantId);
    if (sock) {
      this.safeSend(sock, { type: 'moderation:removed', reason: 'Removed by host' });
      try {
        sock.close(4003, 'Removed by host');
      } catch {}
    }
    room.sockets.delete(targetParticipantId);
    room.participants.delete(targetParticipantId);
    this.broadcastParticipants(meetingId);
  }

  endRoomForEveryone(meetingId: string): void {
    const room = this.rooms.get(meetingId);
    if (!room) return;
    this.broadcastToRoom(meetingId, {
      type: 'room:ended',
      endedAt: new Date().toISOString(),
    });
    for (const sock of room.sockets.values()) {
      try {
        sock.close(4000, 'Meeting ended by host');
      } catch {}
    }
    this.rooms.delete(meetingId);
  }

  addSharedFileMessage(meetingId: string, msg: MeetChatMessage): void {
    const room = this.getOrCreateRoom(meetingId);
    room.chat.push(msg);
    if (room.chat.length > MAX_CHAT_HISTORY) {
      room.chat.splice(0, room.chat.length - MAX_CHAT_HISTORY);
    }
    this.broadcastToRoom(meetingId, { type: 'chat:message', message: msg });
  }

  // ─── Attach WebSocket Server to Express HTTP Server ─────────────────────────
  attach(server: http.Server): void {
    if (this.wss) return;
    const wss = new WebSocketServer({ noServer: true });
    this.wss = wss;

    server.on('upgrade', (request, socket, head) => {
      try {
        const reqUrl = new URL(request.url || '/', 'http://localhost');
        if (reqUrl.pathname !== '/ws/meet') {
          return;
        }
        const token = reqUrl.searchParams.get('token') || '';
        const payload = verifyMeetToken(token);
        if (!payload) {
          socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
          socket.destroy();
          return;
        }
        const meeting = meetStore.getById(payload.meetingId);
        if (!meeting || meeting.status === 'ended') {
          socket.write('HTTP/1.1 410 Gone\r\n\r\n');
          socket.destroy();
          return;
        }
        if (this.isParticipantKicked(meeting.id, payload.participantId)) {
          socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
          socket.destroy();
          return;
        }
        wss.handleUpgrade(request, socket, head, (ws) => {
          this.handleConnection(ws as LiveSocket, payload);
        });
      } catch {
        socket.destroy();
      }
    });

    // Heartbeat to cleanly drop stale connections
    const interval = setInterval(() => {
      wss.clients.forEach((client) => {
        const ls = client as LiveSocket;
        if (ls.isAlive === false) {
          try {
            ls.terminate();
          } catch {}
          return;
        }
        ls.isAlive = false;
        try {
          ls.ping();
        } catch {}
      });
    }, 30000);
    interval.unref?.();
  }

  private handleConnection(
    ws: LiveSocket,
    payload: {
      meetingId: string;
      participantId: string;
      displayName: string;
      role: MeetRole;
      isGuest: boolean;
    }
  ): void {
    const meeting = meetStore.getById(payload.meetingId);
    if (!meeting || meeting.status === 'ended') {
      ws.close(4000, 'Meeting not available');
      return;
    }

    const room = this.getOrCreateRoom(meeting.id);

    // Replace any duplicate socket for the same participantId cleanly (prevent duplicate sessions)
    const prevSocket = room.sockets.get(payload.participantId);
    if (prevSocket && prevSocket !== ws) {
      try {
        prevSocket.close(4001, 'Replaced by newer session');
      } catch {}
    }

    ws.meetingId = meeting.id;
    ws.participantId = payload.participantId;
    ws.role = payload.role;
    ws.displayName = payload.displayName;
    ws.isAlive = true;

    ws.on('pong', () => {
      ws.isAlive = true;
    });

    const existingState = room.participants.get(payload.participantId);
    const participantState: RoomParticipantState = existingState || {
      participantId: payload.participantId,
      displayName: payload.displayName,
      role: payload.role,
      isGuest: payload.isGuest,
      joinedAt: new Date().toISOString(),
      audioEnabled: false,
      videoEnabled: false,
      screenSharing: false,
      handRaised: false,
      recordingActive: false,
      connectionQuality: 'excellent',
      breakoutRoomId: null,
    };

    room.participants.set(payload.participantId, participantState);
    room.sockets.set(payload.participantId, ws);

    // Track peak participants
    if (room.participants.size > meeting.peakParticipants) {
      meetStore.updateMeeting(meeting.id, (m) => {
        if (room.participants.size > m.peakParticipants) {
          m.peakParticipants = room.participants.size;
        }
        if (m.status === 'scheduled' && payload.role === 'host') {
          m.status = 'live';
          m.startedAt = m.startedAt || new Date().toISOString();
        }
      });
    }

    // Send initial authoritative room snapshot (filtering private chat messages!)
    const visibleChat = room.chat.filter(
      (msg) =>
        msg.scope !== 'private' ||
        msg.senderId === payload.participantId ||
        msg.recipientId === payload.participantId
    );
    this.safeSend(ws, {
      type: 'room:sync',
      meeting: {
        id: meeting.id,
        meetingCode: meeting.meetingCode,
        title: meeting.title,
        status: meeting.status,
        settings: meeting.settings,
      },
      self: participantState,
      participants: Array.from(room.participants.values()),
      chat: visibleChat,
      polls: room.polls,
      qa: room.qa,
      whiteboardOps: room.whiteboardOps,
      breakoutRooms: room.breakoutRooms,
      waitingQueue: payload.role === 'host' ? this.getPendingWaitingList(meeting.id) : [],
    });

    this.broadcastParticipants(meeting.id);

    ws.on('message', (rawData) => {
      try {
        const text = typeof rawData === 'string' ? rawData : rawData.toString('utf-8');
        if (text.length > 65536) return;
        const evt = JSON.parse(text);
        if (!evt || typeof evt.type !== 'string') return;
        this.handleClientEvent(ws, room, evt);
      } catch {
        // Ignore malformed JSON frames
      }
    });

    ws.on('close', () => {
      if (room.sockets.get(payload.participantId) === ws) {
        room.sockets.delete(payload.participantId);
        room.participants.delete(payload.participantId);
        this.broadcastToRoom(meeting.id, {
          type: 'rtc:peer-left',
          participantId: payload.participantId,
        });
        this.broadcastParticipants(meeting.id);
      }
    });
  }

  private handleClientEvent(ws: LiveSocket, room: ActiveRoomState, evt: any): void {
    const meeting = meetStore.getById(room.meetingId);
    if (!meeting || meeting.status === 'ended') return;
    const senderId = ws.participantId || '';
    const sender = room.participants.get(senderId);
    if (!sender) return;
    const isHost = sender.role === 'host';

    switch (evt.type) {
      case 'media:state': {
        // Participant reports their own hardware state; enforce host permissions
        const wantAudio = Boolean(evt.audioEnabled);
        const wantVideo = Boolean(evt.videoEnabled);
        const wantScreen = Boolean(evt.screenSharing);
        sender.audioEnabled = isHost || meeting.settings.allowParticipantUnmute ? wantAudio : false;
        sender.videoEnabled = isHost || meeting.settings.allowParticipantCamera ? wantVideo : false;
        sender.screenSharing =
          isHost || meeting.settings.allowParticipantScreenShare ? wantScreen : false;
        if (
          evt.connectionQuality === 'excellent' ||
          evt.connectionQuality === 'good' ||
          evt.connectionQuality === 'poor'
        ) {
          sender.connectionQuality = evt.connectionQuality;
        }
        this.broadcastParticipants(room.meetingId);
        break;
      }

      case 'hand:toggle': {
        sender.handRaised = typeof evt.raised === 'boolean' ? evt.raised : !sender.handRaised;
        this.broadcastParticipants(room.meetingId);
        this.broadcastToRoom(room.meetingId, {
          type: 'hand:updated',
          participantId: senderId,
          displayName: sender.displayName,
          raised: sender.handRaised,
        });
        break;
      }

      case 'reaction:send': {
        const allowed = new Set(['👍', '👏', '❤️', '😂', '🤲', '🎉', '✋']);
        const emoji = String(evt.emoji || '').trim();
        if (!allowed.has(emoji)) return;
        this.broadcastToRoom(room.meetingId, {
          type: 'reaction:event',
          id: `rx_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
          participantId: senderId,
          displayName: sender.displayName,
          emoji,
          createdAt: new Date().toISOString(),
        });
        break;
      }

      case 'recording:status': {
        sender.recordingActive = Boolean(evt.active);
        this.broadcastParticipants(room.meetingId);
        this.broadcastToRoom(room.meetingId, {
          type: 'recording:notice',
          participantId: senderId,
          displayName: sender.displayName,
          active: sender.recordingActive,
        });
        break;
      }

      case 'chat:send': {
        const text = String(evt.text || '').trim().slice(0, 2000);
        if (!text) return;
        const scope =
          evt.scope === 'announcement'
            ? 'announcement'
            : evt.scope === 'private'
            ? 'private'
            : 'public';

        if (scope === 'announcement' && !isHost) return;
        if (scope === 'public' && !isHost && !meeting.settings.allowPublicChat) return;
        if (scope === 'private' && !isHost && !meeting.settings.allowPrivateChat) return;

        const msg: MeetChatMessage = {
          id: `msg_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
          senderId,
          senderName: sender.displayName,
          senderRole: sender.role,
          scope,
          text,
          createdAt: new Date().toISOString(),
        };

        if (scope === 'private') {
          const recipientId = String(evt.recipientId || '').trim();
          const recipient = room.participants.get(recipientId);
          if (!recipient || recipientId === senderId) return;
          msg.recipientId = recipientId;
          msg.recipientName = recipient.displayName;
          room.chat.push(msg);
          if (room.chat.length > MAX_CHAT_HISTORY) {
            room.chat.splice(0, room.chat.length - MAX_CHAT_HISTORY);
          }
          // Deliver ONLY to sender and intended recipient
          this.sendToParticipant(room.meetingId, senderId, { type: 'chat:message', message: msg });
          this.sendToParticipant(room.meetingId, recipientId, { type: 'chat:message', message: msg });
          return;
        }

        room.chat.push(msg);
        if (room.chat.length > MAX_CHAT_HISTORY) {
          room.chat.splice(0, room.chat.length - MAX_CHAT_HISTORY);
        }
        this.broadcastToRoom(room.meetingId, { type: 'chat:message', message: msg });
        break;
      }

      case 'chat:delete': {
        if (!isHost) return;
        const msgId = String(evt.messageId || '').trim();
        const target = room.chat.find((m) => m.id === msgId);
        if (!target) return;
        target.deleted = true;
        target.text = '';
        delete target.file;
        this.broadcastToRoom(room.meetingId, { type: 'chat:deleted', messageId: msgId });
        break;
      }

      case 'poll:create': {
        if (!isHost) return;
        const question = String(evt.question || '').trim().slice(0, 300);
        const rawOpts = Array.isArray(evt.options) ? evt.options : [];
        const options = rawOpts
          .map((o: any, idx: number) => ({
            id: `opt_${idx}_${crypto.randomBytes(2).toString('hex')}`,
            text: String(o || '').trim().slice(0, 140),
            votes: 0,
          }))
          .filter((o: any) => o.text.length > 0)
          .slice(0, 8);
        if (!question || options.length < 2) return;
        const poll: MeetPoll = {
          id: `poll_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
          question,
          options,
          voterIds: {},
          isClosed: false,
          createdBy: sender.displayName,
          createdAt: new Date().toISOString(),
        };
        room.polls.unshift(poll);
        this.broadcastToRoom(room.meetingId, { type: 'polls:updated', polls: room.polls });
        break;
      }

      case 'poll:vote': {
        const pollId = String(evt.pollId || '').trim();
        const optionId = String(evt.optionId || '').trim();
        const poll = room.polls.find((p) => p.id === pollId);
        if (!poll || poll.isClosed) return;
        const nextOpt = poll.options.find((o) => o.id === optionId);
        if (!nextOpt) return;
        const prevOptId = poll.voterIds[senderId];
        if (prevOptId === optionId) return;
        if (prevOptId) {
          const prevOpt = poll.options.find((o) => o.id === prevOptId);
          if (prevOpt && prevOpt.votes > 0) prevOpt.votes -= 1;
        }
        poll.voterIds[senderId] = optionId;
        nextOpt.votes += 1;
        this.broadcastToRoom(room.meetingId, { type: 'polls:updated', polls: room.polls });
        break;
      }

      case 'poll:close': {
        if (!isHost) return;
        const poll = room.polls.find((p) => p.id === String(evt.pollId || ''));
        if (!poll) return;
        poll.isClosed = true;
        this.broadcastToRoom(room.meetingId, { type: 'polls:updated', polls: room.polls });
        break;
      }

      case 'qa:ask': {
        const question = String(evt.question || '').trim().slice(0, 600);
        if (!question) return;
        const item: MeetQaItem = {
          id: `qa_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
          authorId: senderId,
          authorName: sender.displayName,
          question,
          upvoterIds: [],
          createdAt: new Date().toISOString(),
        };
        room.qa.unshift(item);
        this.broadcastToRoom(room.meetingId, { type: 'qa:updated', qa: room.qa });
        break;
      }

      case 'qa:answer': {
        if (!isHost) return;
        const item = room.qa.find((q) => q.id === String(evt.qaId || ''));
        const answer = String(evt.answer || '').trim().slice(0, 1500);
        if (!item || !answer) return;
        item.answer = answer;
        item.answeredBy = sender.displayName;
        item.answeredAt = new Date().toISOString();
        this.broadcastToRoom(room.meetingId, { type: 'qa:updated', qa: room.qa });
        break;
      }

      case 'qa:upvote': {
        const item = room.qa.find((q) => q.id === String(evt.qaId || ''));
        if (!item) return;
        const idx = item.upvoterIds.indexOf(senderId);
        if (idx >= 0) item.upvoterIds.splice(idx, 1);
        else item.upvoterIds.push(senderId);
        this.broadcastToRoom(room.meetingId, { type: 'qa:updated', qa: room.qa });
        break;
      }

      case 'wb:op': {
        if (!isHost && !meeting.settings.allowWhiteboardEdit) return;
        const op = evt.op;
        if (!op || typeof op !== 'object' || typeof op.id !== 'string') return;
        if (room.whiteboardOps.some((existing) => existing.id === op.id)) return; // Idempotent
        const safeOp: WhiteboardOp = {
          id: String(op.id).slice(0, 64),
          authorId: senderId,
          tool: ['pen', 'line', 'rect', 'circle', 'arrow', 'text', 'eraser'].includes(op.tool)
            ? op.tool
            : 'pen',
          color: String(op.color || '#155E75').slice(0, 24),
          size: Math.min(40, Math.max(1, Number(op.size || 3))),
          points: Array.isArray(op.points)
            ? op.points.slice(0, 1500).map((pt: any) => ({
                x: Number(pt?.x || 0),
                y: Number(pt?.y || 0),
              }))
            : undefined,
          x1: typeof op.x1 === 'number' ? op.x1 : undefined,
          y1: typeof op.y1 === 'number' ? op.y1 : undefined,
          x2: typeof op.x2 === 'number' ? op.x2 : undefined,
          y2: typeof op.y2 === 'number' ? op.y2 : undefined,
          text: typeof op.text === 'string' ? op.text.slice(0, 400) : undefined,
          createdAt: new Date().toISOString(),
        };
        room.whiteboardOps.push(safeOp);
        room.whiteboardRedoStack = [];
        if (room.whiteboardOps.length > MAX_WHITEBOARD_OPS) {
          room.whiteboardOps.splice(0, room.whiteboardOps.length - MAX_WHITEBOARD_OPS);
        }
        this.broadcastToRoom(room.meetingId, { type: 'wb:op', op: safeOp });
        break;
      }

      case 'wb:undo': {
        if (!isHost && !meeting.settings.allowWhiteboardEdit) return;
        const targetIdx = isHost
          ? room.whiteboardOps.length - 1
          : (() => {
              for (let i = room.whiteboardOps.length - 1; i >= 0; i--) {
                if (room.whiteboardOps[i].authorId === senderId) return i;
              }
              return -1;
            })();
        if (targetIdx < 0) return;
        const [removed] = room.whiteboardOps.splice(targetIdx, 1);
        if (removed) room.whiteboardRedoStack.push(removed);
        this.broadcastToRoom(room.meetingId, {
          type: 'wb:sync',
          whiteboardOps: room.whiteboardOps,
        });
        break;
      }

      case 'wb:redo': {
        if (!isHost && !meeting.settings.allowWhiteboardEdit) return;
        const next = room.whiteboardRedoStack.pop();
        if (!next) return;
        room.whiteboardOps.push(next);
        this.broadcastToRoom(room.meetingId, {
          type: 'wb:sync',
          whiteboardOps: room.whiteboardOps,
        });
        break;
      }

      case 'wb:clear': {
        if (!isHost) return;
        room.whiteboardOps = [];
        room.whiteboardRedoStack = [];
        this.broadcastToRoom(room.meetingId, { type: 'wb:sync', whiteboardOps: [] });
        break;
      }

      case 'breakout:configure': {
        if (!isHost) return;
        const rawRooms = Array.isArray(evt.rooms) ? evt.rooms.slice(0, 20) : [];
        room.breakoutRooms = rawRooms.map((r: any, idx: number) => ({
          id: String(r?.id || `br_${idx + 1}_${crypto.randomBytes(2).toString('hex')}`).slice(0, 64),
          name: String(r?.name || `Room ${idx + 1}`).trim().slice(0, 80),
          assignedParticipantIds: Array.isArray(r?.assignedParticipantIds)
            ? r.assignedParticipantIds.map((pid: any) => String(pid)).filter((pid: string) => room.participants.has(pid))
            : [],
        }));
        // Update participant room assignments when autoMove is requested
        if (evt.openNow) {
          for (const p of room.participants.values()) {
            if (p.role === 'host') continue;
            const assigned = room.breakoutRooms.find((b) =>
              b.assignedParticipantIds.includes(p.participantId)
            );
            p.breakoutRoomId = assigned ? assigned.id : null;
          }
        }
        this.broadcastToRoom(room.meetingId, {
          type: 'breakout:updated',
          breakoutRooms: room.breakoutRooms,
          participants: Array.from(room.participants.values()),
        });
        break;
      }

      case 'breakout:join': {
        const targetRoomId = evt.breakoutRoomId ? String(evt.breakoutRoomId) : null;
        if (targetRoomId === null) {
          // Host can always return to main room; participant can return if allowed
          sender.breakoutRoomId = null;
        } else {
          const target = room.breakoutRooms.find((b) => b.id === targetRoomId);
          if (!target) return;
          if (!isHost && !target.assignedParticipantIds.includes(senderId)) return;
          sender.breakoutRoomId = target.id;
        }
        this.broadcastParticipants(room.meetingId);
        break;
      }

      case 'breakout:close': {
        if (!isHost) return;
        room.breakoutRooms = [];
        for (const p of room.participants.values()) {
          p.breakoutRoomId = null;
        }
        this.broadcastToRoom(room.meetingId, {
          type: 'breakout:updated',
          breakoutRooms: [],
          participants: Array.from(room.participants.values()),
          closedNotice: true,
        });
        break;
      }

      case 'caption:broadcast': {
        const text = String(evt.text || '').trim().slice(0, 600);
        const sourceLang = String(evt.sourceLang || 'ar').slice(0, 12);
        if (!text) return;
        this.broadcastToRoom(room.meetingId, {
          type: 'caption:event',
          id: `cap_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
          speakerId: senderId,
          speakerName: sender.displayName,
          sourceLang,
          text,
          createdAt: new Date().toISOString(),
        });
        break;
      }

      // Direct WebRTC P2P signaling relay (used ONLY when LiveKit SFU env vars are not yet configured)
      case 'rtc:signal': {
        const targetId = String(evt.targetId || '').trim();
        if (!targetId || targetId === senderId) return;
        if (!room.participants.has(targetId)) return;
        this.sendToParticipant(room.meetingId, targetId, {
          type: 'rtc:signal',
          fromId: senderId,
          fromName: sender.displayName,
          signal: evt.signal,
        });
        break;
      }

      default:
        break;
    }
  }

  private safeSend(ws: LiveSocket, data: unknown): void {
    if (ws.readyState === WebSocket.OPEN) {
      try {
        ws.send(JSON.stringify(data));
      } catch {}
    }
  }

  private sendToParticipant(meetingId: string, participantId: string, data: unknown): void {
    const sock = this.rooms.get(meetingId)?.sockets.get(participantId);
    if (sock) this.safeSend(sock, data);
  }

  private sendToHosts(meetingId: string, data: unknown): void {
    const room = this.rooms.get(meetingId);
    if (!room) return;
    for (const sock of room.sockets.values()) {
      if (sock.role === 'host') this.safeSend(sock, data);
    }
  }

  private broadcastToRoom(meetingId: string, data: unknown): void {
    const room = this.rooms.get(meetingId);
    if (!room) return;
    for (const sock of room.sockets.values()) {
      this.safeSend(sock, data);
    }
  }

  private broadcastParticipants(meetingId: string): void {
    const room = this.rooms.get(meetingId);
    if (!room) return;
    this.broadcastToRoom(meetingId, {
      type: 'participants:updated',
      participants: Array.from(room.participants.values()),
    });
  }
}

export const meetRoomHub = new MeetRoomHub();
