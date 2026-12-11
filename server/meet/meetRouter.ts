import express from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { GoogleGenAI } from '@google/genai';
import {
  meetStore,
  deriveUserUidFromEmail,
  normalizeMeetingCode,
  formatMeetingCode,
  verifyPasscode,
  signMeetToken,
  verifyMeetToken,
  checkPasscodeRateLimit,
  recordFailedPasscodeAttempt,
  clearPasscodeFailures,
  ensureMeetUploadsDir,
} from './meetStore.ts';
import {
  getLiveKitConfigStatus,
  verifyLiveKitConnection,
  mintLiveKitToken,
  liveKitEnsureRoom,
  liveKitMuteParticipantAudio,
  liveKitDeleteRoom,
  liveKitRemoveParticipant,
  liveKitUpdateParticipantPermissions,
} from './livekitService.ts';
import { meetRoomHub } from './meetWsHub.ts';
import type { MeetRole, MeetingSettings, WaitingRequest } from './meetTypes.ts';

export interface MeetRouterDeps {
  extractVerifiedEmailFromRequest: (req: express.Request) => string | null;
  getClientIp: (req: express.Request) => string;
}

const ALLOWED_UPLOAD_MIME_TYPES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
  'text/plain',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
]);
const MAX_SHARED_FILE_BYTES = 10 * 1024 * 1024; // 10 MB

const LANG_NAMES: Record<string, string> = {
  ar: 'Arabic',
  en: 'English',
  ur: 'Urdu',
  hi: 'Hindi',
  tr: 'Turkish',
  fr: 'French',
};

function getMeetTokenFromReq(req: express.Request) {
  const headerToken = String(req.headers['x-meet-token'] || '').trim();
  const bodyToken = String((req.body && req.body.meetToken) || '').trim();
  const queryToken = String(req.query.meetToken || '').trim();
  const raw = headerToken || bodyToken || queryToken;
  return verifyMeetToken(raw);
}

export function createMeetRouter(deps: MeetRouterDeps): express.Router {
  const router = express.Router();

  // 1. Honest infrastructure readiness endpoint (verifies real LiveKit auth & reachability)
  router.get('/health', async (req, res) => {
    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const lk = await verifyLiveKitConnection(forceRefresh);
    return res.json({
      ok: true,
      livekitConfigured: lk.configured,
      livekitReady: lk.ready,
      livekitStatus: lk.status,
      livekitError: lk.error,
      livekitCheckedAt: lk.checkedAt,
      mediaMode: lk.mode,
      maxRecommendedParticipants: lk.maxRecommendedParticipants,
      maxPlannedCapacity: lk.maxPlannedCapacity,
      aiTranslationAvailable: Boolean(process.env.GEMINI_API_KEY || process.env.API_KEY),
    });
  });

  // 2. Create Meeting — ANY authenticated DAR AL TAWHID user (no admin approval required)
  // Creator automatically becomes MEETING HOST
  router.post('/rooms', (req, res) => {
    const verifiedEmail = deps.extractVerifiedEmailFromRequest(req);
    if (!verifiedEmail) {
      return res.status(401).json({
        ok: false,
        error: 'Authentication required to create a meeting.',
        code: 'AUTH_REQUIRED',
      });
    }

    const {
      title,
      description,
      hostName,
      type,
      scheduledStartAt,
      maxParticipants,
      settings,
      customPasscode,
    } = req.body || {};

    const safeSettings: Partial<MeetingSettings> = {};
    if (settings && typeof settings === 'object') {
      const boolKeys: Array<keyof MeetingSettings> = [
        'waitingRoomEnabled',
        'isLocked',
        'allowParticipantUnmute',
        'allowParticipantCamera',
        'allowParticipantScreenShare',
        'allowPublicChat',
        'allowPrivateChat',
        'allowFileShare',
        'allowWhiteboardEdit',
      ];
      for (const k of boolKeys) {
        if (typeof settings[k] === 'boolean') {
          safeSettings[k] = settings[k];
        }
      }
    }

    const { meeting, plainPasscode } = meetStore.createMeeting({
      title: String(title || '').trim() || 'DAR AL TAWHID Meeting',
      description: String(description || '').trim(),
      hostEmail: verifiedEmail,
      hostName: String(hostName || '').trim() || verifiedEmail.split('@')[0],
      type,
      scheduledStartAt,
      maxParticipants,
      settings: safeSettings,
      customPasscode,
    });

    const invitePath = `/meet/join?code=${encodeURIComponent(meeting.meetingCode)}`;
    return res.status(201).json({
      ok: true,
      meeting: meetStore.toHostSummary(meeting, 0),
      passcode: plainPasscode, // Shown to host on creation; stored only as scrypt hash
      invitePath,
    });
  });

  // 3. List authenticated user's own meetings (upcoming, live, past)
  router.get('/rooms/mine', (req, res) => {
    const verifiedEmail = deps.extractVerifiedEmailFromRequest(req);
    if (!verifiedEmail) {
      return res.status(401).json({ ok: false, error: 'Authentication required.', code: 'AUTH_REQUIRED' });
    }
    const list = meetStore
      .listByHostEmail(verifiedEmail)
      .map((m) => meetStore.toHostSummary(m, meetRoomHub.getActiveParticipantCount(m.id)));
    return res.json({ ok: true, meetings: list });
  });

  // 4. Safe public info for Join page (never leaks passcode or host email)
  router.get('/rooms/:identifier/info', (req, res) => {
    const meeting = meetStore.getByIdentifier(req.params.identifier);
    if (!meeting) {
      return res.status(404).json({ ok: false, error: 'Meeting not found.', code: 'MEETING_NOT_FOUND' });
    }
    const verifiedEmail = deps.extractVerifiedEmailFromRequest(req);
    const isHost = Boolean(verifiedEmail && deriveUserUidFromEmail(verifiedEmail) === meeting.hostUid);
    const activeCount = meetRoomHub.getActiveParticipantCount(meeting.id);
    return res.json({
      ok: true,
      isHost,
      meeting: isHost
        ? meetStore.toHostSummary(meeting, activeCount)
        : meetStore.toPublicInfo(meeting, activeCount),
    });
  });

  // 5. Join Meeting (Authenticated User OR Guest)
  router.post('/rooms/:identifier/join', async (req, res) => {
    const meeting = meetStore.getByIdentifier(req.params.identifier);
    if (!meeting) {
      return res.status(404).json({ ok: false, error: 'Meeting not found.', code: 'MEETING_NOT_FOUND' });
    }

    const clientIp = deps.getClientIp(req);
    const verifiedEmail = deps.extractVerifiedEmailFromRequest(req);
    const isCreatorHost = Boolean(
      verifiedEmail && deriveUserUidFromEmail(verifiedEmail) === meeting.hostUid
    );

    // Check if ended (host can restart reusable or scheduled meetings)
    if (meeting.status === 'ended') {
      if (isCreatorHost && meeting.type === 'reusable') {
        meetStore.updateMeeting(meeting.id, (m) => {
          m.status = 'live';
          m.startedAt = new Date().toISOString();
          m.endedAt = null;
        });
      } else {
        return res.status(410).json({ ok: false, error: 'This meeting has ended.', code: 'MEETING_ENDED' });
      }
    }

    if (meeting.status === 'scheduled') {
      if (isCreatorHost) {
        meetStore.updateMeeting(meeting.id, (m) => {
          m.status = 'live';
          m.startedAt = new Date().toISOString();
        });
      } else {
        return res.status(403).json({
          ok: false,
          error: 'Meeting has not been started by the host yet.',
          code: 'MEETING_NOT_STARTED',
        });
      }
    }

    const passcode = String(req.body?.passcode || '').trim();
    const rawDisplayName = String(req.body?.displayName || '').trim().slice(0, 80);

    // Non-hosts MUST pass rate-limited passcode verification & lock/capacity checks
    if (!isCreatorHost) {
      const callerUid = verifiedEmail ? deriveUserUidFromEmail(verifiedEmail) : null;
      if (callerUid && meetRoomHub.isUserKicked(meeting.id, callerUid)) {
        return res.status(403).json({
          ok: false,
          error: 'You were removed from this meeting by the host.',
          code: 'REMOVED_BY_HOST',
        });
      }

      if (meeting.settings.isLocked) {
        return res.status(403).json({
          ok: false,
          error: 'This meeting is locked by the host.',
          code: 'MEETING_LOCKED',
        });
      }

      const activeCount = meetRoomHub.getActiveParticipantCount(meeting.id);
      if (activeCount >= meeting.maxParticipants) {
        return res.status(429).json({
          ok: false,
          error: 'Meeting has reached its participant capacity.',
          code: 'CAPACITY_REACHED',
        });
      }

      const rl = checkPasscodeRateLimit(clientIp, meeting.meetingCode);
      if (!rl.allowed) {
        return res.status(429).json({
          ok: false,
          error: 'Too many incorrect passcode attempts. Please wait and try again.',
          code: 'RATE_LIMITED',
          retryAfterSeconds: rl.retryAfterSeconds,
        });
      }

      if (!verifyPasscode(passcode, meeting.passcodeHash)) {
        const failure = recordFailedPasscodeAttempt(clientIp, meeting.meetingCode);
        return res.status(403).json({
          ok: false,
          error: 'Invalid meeting passcode.',
          code: failure.locked ? 'RATE_LIMITED' : 'INVALID_PASSCODE',
          remainingAttempts: failure.remainingAttempts,
          retryAfterSeconds: failure.retryAfterSeconds,
        });
      }

      clearPasscodeFailures(clientIp, meeting.meetingCode);

      if (!verifiedEmail && rawDisplayName.length < 2) {
        return res.status(400).json({
          ok: false,
          error: 'Please enter your display name to join as a guest.',
          code: 'DISPLAY_NAME_REQUIRED',
        });
      }
    }

    const role: MeetRole = isCreatorHost ? 'host' : 'participant';
    const isGuest = !verifiedEmail;
    const displayName =
      rawDisplayName ||
      (isCreatorHost ? meeting.hostName : verifiedEmail ? verifiedEmail.split('@')[0] : 'Guest');

    const participantId = isCreatorHost
      ? `host_${meeting.hostUid}`
      : verifiedEmail
      ? `p_${deriveUserUidFromEmail(verifiedEmail)}_${crypto.randomBytes(2).toString('hex')}`
      : `g_${crypto.randomBytes(6).toString('hex')}`;

    // Waiting Room gate for non-hosts when enabled
    if (!isCreatorHost && meeting.settings.waitingRoomEnabled) {
      const requestId = `wr_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
      const waitToken = crypto.randomBytes(18).toString('base64url');
      const waitReq: WaitingRequest = {
        requestId,
        meetingId: meeting.id,
        meetingCode: meeting.meetingCode,
        displayName,
        userUid: verifiedEmail ? deriveUserUidFromEmail(verifiedEmail) : null,
        isGuest,
        requestedAt: new Date().toISOString(),
        status: 'pending',
        waitToken,
        participantId,
      };
      meetRoomHub.addWaitingRequest(waitReq);
      return res.status(202).json({
        ok: true,
        status: 'waiting',
        requestId,
        waitToken,
        meeting: meetStore.toPublicInfo(meeting, meetRoomHub.getActiveParticipantCount(meeting.id)),
      });
    }

    const callerUid = verifiedEmail ? deriveUserUidFromEmail(verifiedEmail) : null;
    if (callerUid) {
      meetRoomHub.registerParticipantUid(meeting.id, participantId, callerUid);
    }

    return issueJoinCredentials(res, meeting, participantId, displayName, role, isGuest);
  });

  // 6. Poll Waiting Room Approval Status
  router.get('/rooms/:identifier/waiting/:requestId', async (req, res) => {
    const meeting = meetStore.getByIdentifier(req.params.identifier);
    if (!meeting || meeting.status === 'ended') {
      return res.status(410).json({ ok: false, error: 'Meeting ended.', code: 'MEETING_ENDED' });
    }
    const waitToken = String(req.query.waitToken || req.headers['x-wait-token'] || '').trim();
    const waitReq = meetRoomHub.getWaitingRequest(meeting.id, req.params.requestId);
    if (!waitReq || !waitToken || waitReq.waitToken !== waitToken) {
      return res.status(404).json({ ok: false, error: 'Waiting request not found.' });
    }
    if (waitReq.status === 'pending') {
      return res.json({ ok: true, status: 'waiting' });
    }
    if (waitReq.status === 'rejected') {
      return res.status(403).json({
        ok: false,
        status: 'rejected',
        error: 'The host declined your request to join.',
        code: 'WAITING_REJECTED',
      });
    }
    if (waitReq.userUid) {
      meetRoomHub.registerParticipantUid(meeting.id, waitReq.participantId, waitReq.userUid);
    }
    return issueJoinCredentials(
      res,
      meeting,
      waitReq.participantId,
      waitReq.displayName,
      'participant',
      waitReq.isGuest
    );
  });

  // ─── Host-Only Middleware Helper ────────────────────────────────────────────
  function verifyHostCaller(req: express.Request, meetingId: string): boolean {
    const verifiedEmail = deps.extractVerifiedEmailFromRequest(req);
    const meeting = meetStore.getById(meetingId);
    if (!meeting) return false;
    if (verifiedEmail && deriveUserUidFromEmail(verifiedEmail) === meeting.hostUid) {
      return true;
    }
    const meetToken = getMeetTokenFromReq(req);
    if (meetToken && meetToken.meetingId === meeting.id && meetToken.role === 'host') {
      return true;
    }
    return false;
  }

  // 7. Update Meeting Settings / Rename / Lock (HOST ONLY)
  router.patch('/rooms/:identifier/settings', (req, res) => {
    const meeting = meetStore.getByIdentifier(req.params.identifier);
    if (!meeting) return res.status(404).json({ ok: false, error: 'Meeting not found.' });
    if (!verifyHostCaller(req, meeting.id)) {
      return res.status(403).json({ ok: false, error: 'Only the meeting host can change settings.' });
    }

    const { title, description, settings } = req.body || {};
    const updated = meetStore.updateMeeting(meeting.id, (m) => {
      if (typeof title === 'string' && title.trim()) {
        m.title = title.trim().slice(0, 200);
      }
      if (typeof description === 'string') {
        m.description = description.trim().slice(0, 2000);
      }
      if (settings && typeof settings === 'object') {
        const boolKeys: Array<keyof MeetingSettings> = [
          'waitingRoomEnabled',
          'isLocked',
          'allowParticipantUnmute',
          'allowParticipantCamera',
          'allowParticipantScreenShare',
          'allowPublicChat',
          'allowPrivateChat',
          'allowFileShare',
          'allowWhiteboardEdit',
        ];
        for (const k of boolKeys) {
          if (typeof settings[k] === 'boolean') {
            m.settings[k] = settings[k];
          }
        }
      }
    });

    if (!updated) return res.status(404).json({ ok: false, error: 'Meeting not found.' });
    meetRoomHub.broadcastSettingsUpdate(updated.id, updated.settings, updated.title);
    // Push updated publish permissions to active LiveKit participants when SFU is ready
    const activeNonHostIds = meetRoomHub.getActiveNonHostParticipantIds(updated.id);
    if (activeNonHostIds.length > 0 && getLiveKitConfigStatus().ready) {
      Promise.all(
        activeNonHostIds.map((pid) =>
          liveKitUpdateParticipantPermissions(updated.id, pid, {
            canPublishAudio: updated.settings.allowParticipantUnmute,
            canPublishVideo: updated.settings.allowParticipantCamera,
            canPublishScreen: updated.settings.allowParticipantScreenShare,
          })
        )
      ).catch(() => {});
    }
    return res.json({
      ok: true,
      meeting: meetStore.toHostSummary(updated, meetRoomHub.getActiveParticipantCount(updated.id)),
    });
  });

  // 8. Regenerate Passcode (HOST ONLY — invalidates old passcode immediately)
  router.post('/rooms/:identifier/passcode/regenerate', (req, res) => {
    const meeting = meetStore.getByIdentifier(req.params.identifier);
    if (!meeting) return res.status(404).json({ ok: false, error: 'Meeting not found.' });
    if (!verifyHostCaller(req, meeting.id)) {
      return res.status(403).json({ ok: false, error: 'Only the meeting host can regenerate the passcode.' });
    }
    const result = meetStore.regeneratePasscode(meeting.id);
    if (!result) return res.status(404).json({ ok: false, error: 'Meeting not found.' });
    return res.json({
      ok: true,
      passcode: result.plainPasscode,
      passcodeVersion: result.meeting.passcodeVersion,
      formattedCode: formatMeetingCode(result.meeting.meetingCode),
    });
  });

  // 9. Approve or Reject Waiting Room Request (HOST ONLY)
  router.post('/rooms/:identifier/waiting/:requestId/decision', (req, res) => {
    const meeting = meetStore.getByIdentifier(req.params.identifier);
    if (!meeting) return res.status(404).json({ ok: false, error: 'Meeting not found.' });
    if (!verifyHostCaller(req, meeting.id)) {
      return res.status(403).json({ ok: false, error: 'Only the meeting host can manage the waiting room.' });
    }
    const decision = req.body?.decision === 'approved' ? 'approved' : 'rejected';
    const resolved = meetRoomHub.resolveWaitingRequest(meeting.id, req.params.requestId, decision);
    if (!resolved) {
      return res.status(404).json({ ok: false, error: 'Waiting request not found.' });
    }
    return res.json({ ok: true, requestId: resolved.requestId, status: resolved.status });
  });

  // 10. Host Moderation Actions (Mute, Mute All, Remove, Stop Screen Share, Update Permissions)
  router.post('/rooms/:identifier/moderate', async (req, res) => {
    const meeting = meetStore.getByIdentifier(req.params.identifier);
    if (!meeting) return res.status(404).json({ ok: false, error: 'Meeting not found.' });
    if (!verifyHostCaller(req, meeting.id)) {
      return res.status(403).json({ ok: false, error: 'Only the meeting host can moderate participants.' });
    }
    const { action, targetParticipantId } = req.body || {};
    const targetId = String(targetParticipantId || '').trim();

    if (action === 'mute_all') {
      meetRoomHub.forceMuteParticipant(meeting.id, 'all');
      if (getLiveKitConfigStatus().ready) {
        const nonHosts = meetRoomHub.getActiveNonHostParticipantIds(meeting.id);
        await Promise.all(nonHosts.map((pid) => liveKitMuteParticipantAudio(meeting.id, pid)));
      }
      return res.json({ ok: true, action: 'mute_all' });
    }
    if (action === 'mute' && targetId) {
      meetRoomHub.forceMuteParticipant(meeting.id, targetId);
      await liveKitMuteParticipantAudio(meeting.id, targetId);
      await liveKitUpdateParticipantPermissions(meeting.id, targetId, {
        canPublishAudio: meeting.settings.allowParticipantUnmute,
        canPublishVideo: meeting.settings.allowParticipantCamera,
        canPublishScreen: meeting.settings.allowParticipantScreenShare,
      });
      return res.json({ ok: true, action: 'mute', targetParticipantId: targetId });
    }
    if (action === 'remove' && targetId) {
      meetRoomHub.removeParticipant(meeting.id, targetId);
      await liveKitRemoveParticipant(meeting.id, targetId);
      return res.json({ ok: true, action: 'remove', targetParticipantId: targetId });
    }
    if (action === 'stop_screenshare' && targetId) {
      meetRoomHub.forceStopScreenShare(meeting.id, targetId);
      return res.json({ ok: true, action: 'stop_screenshare', targetParticipantId: targetId });
    }
    return res.status(400).json({ ok: false, error: 'Invalid moderation action.' });
  });

  // 11. End Meeting For Everyone (HOST ONLY)
  router.post('/rooms/:identifier/end', async (req, res) => {
    const meeting = meetStore.getByIdentifier(req.params.identifier);
    if (!meeting) return res.status(404).json({ ok: false, error: 'Meeting not found.' });
    if (!verifyHostCaller(req, meeting.id)) {
      return res.status(403).json({ ok: false, error: 'Only the meeting host can end the meeting for everyone.' });
    }
    meetStore.updateMeeting(meeting.id, (m) => {
      m.status = 'ended';
      m.endedAt = new Date().toISOString();
    });
    meetRoomHub.endRoomForEveryone(meeting.id);
    await liveKitDeleteRoom(meeting.id);
    return res.json({ ok: true, status: 'ended' });
  });

  // 12. Delete Meeting from Host's History/Schedule (HOST ONLY)
  router.delete('/rooms/:identifier', (req, res) => {
    const meeting = meetStore.getByIdentifier(req.params.identifier);
    if (!meeting) return res.status(404).json({ ok: false, error: 'Meeting not found.' });
    if (!verifyHostCaller(req, meeting.id)) {
      return res.status(403).json({ ok: false, error: 'Only the meeting host can delete this meeting.' });
    }
    meetRoomHub.endRoomForEveryone(meeting.id);
    meetStore.deleteMeeting(meeting.id);
    return res.json({ ok: true });
  });

  // 13. Validated File Sharing inside Meeting (Host or Permitted Participant)
  router.post('/rooms/:identifier/files', (req, res) => {
    const meeting = meetStore.getByIdentifier(req.params.identifier);
    if (!meeting || meeting.status === 'ended') {
      return res.status(404).json({ ok: false, error: 'Meeting not active.' });
    }
    const tokenPayload = getMeetTokenFromReq(req);
    if (!tokenPayload || tokenPayload.meetingId !== meeting.id) {
      return res.status(401).json({ ok: false, error: 'Valid meeting session required.' });
    }
    if (tokenPayload.role !== 'host' && !meeting.settings.allowFileShare) {
      return res.status(403).json({ ok: false, error: 'File sharing is disabled by the host.' });
    }

    const { fileName, mimeType, dataBase64 } = req.body || {};
    const cleanMime = String(mimeType || '').trim().toLowerCase();
    if (!ALLOWED_UPLOAD_MIME_TYPES.has(cleanMime)) {
      return res.status(400).json({
        ok: false,
        error: 'Unsupported file type. Allowed: PDF, PNG, JPG, WEBP, TXT, DOCX.',
      });
    }
    const b64 = String(dataBase64 || '').replace(/^data:[^;]+;base64,/, '').trim();
    const buf = Buffer.from(b64, 'base64');
    if (buf.length === 0 || buf.length > MAX_SHARED_FILE_BYTES) {
      return res.status(400).json({ ok: false, error: 'File size must be between 1 byte and 10 MB.' });
    }

    const safeBaseName = String(fileName || 'file')
      .replace(/[^a-zA-Z0-9._\-\u0600-\u06FF ]/g, '_')
      .slice(0, 120);
    const fileId = `mf_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const uploadsDir = ensureMeetUploadsDir();
    const targetPath = path.resolve(uploadsDir, `${fileId}.bin`);
    if (!targetPath.startsWith(uploadsDir + path.sep)) {
      return res.status(400).json({ ok: false, error: 'Invalid file path.' });
    }
    fs.writeFileSync(targetPath, buf);
    fs.writeFileSync(
      path.resolve(uploadsDir, `${fileId}.json`),
      JSON.stringify({
        fileId,
        meetingId: meeting.id,
        name: safeBaseName,
        mimeType: cleanMime,
        sizeBytes: buf.length,
      }),
      'utf-8'
    );

    const fileInfo = {
      id: fileId,
      name: safeBaseName,
      mimeType: cleanMime,
      sizeBytes: buf.length,
      url: `/api/meet/rooms/${encodeURIComponent(meeting.meetingCode)}/files/${encodeURIComponent(fileId)}`,
    };

    meetRoomHub.addSharedFileMessage(meeting.id, {
      id: `msg_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      senderId: tokenPayload.participantId,
      senderName: tokenPayload.displayName,
      senderRole: tokenPayload.role,
      scope: 'public',
      text: safeBaseName,
      file: fileInfo,
      createdAt: new Date().toISOString(),
    });

    return res.status(201).json({ ok: true, file: fileInfo });
  });

  // Download shared meeting file (requires active meeting token)
  router.get('/rooms/:identifier/files/:fileId', (req, res) => {
    const meeting = meetStore.getByIdentifier(req.params.identifier);
    if (!meeting) return res.status(404).json({ ok: false, error: 'Meeting not found.' });
    const tokenPayload = getMeetTokenFromReq(req);
    if (!tokenPayload || tokenPayload.meetingId !== meeting.id) {
      return res.status(401).json({ ok: false, error: 'Meeting access token required.' });
    }
    const cleanFileId = String(req.params.fileId || '').replace(/[^a-zA-Z0-9_-]/g, '');
    if (!cleanFileId) return res.status(400).json({ ok: false, error: 'Invalid file ID.' });
    const uploadsDir = ensureMeetUploadsDir();
    const metaPath = path.resolve(uploadsDir, `${cleanFileId}.json`);
    const binPath = path.resolve(uploadsDir, `${cleanFileId}.bin`);
    if (
      !metaPath.startsWith(uploadsDir + path.sep) ||
      !binPath.startsWith(uploadsDir + path.sep) ||
      !fs.existsSync(metaPath) ||
      !fs.existsSync(binPath)
    ) {
      return res.status(404).json({ ok: false, error: 'File not found.' });
    }
    const meta = JSON.parse(fs.readFileSync(metaPath, 'utf-8'));
    if (meta.meetingId !== meeting.id) {
      return res.status(403).json({ ok: false, error: 'File does not belong to this meeting.' });
    }
    res.setHeader('Content-Type', meta.mimeType || 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(meta.name || 'file')}"`);
    return fs.createReadStream(binPath).pipe(res);
  });

  // 14. Real Live Translation Endpoint (Chat messages & Live Captions across 6 languages via Gemini)
  router.post('/translate', async (req, res) => {
    const tokenPayload = getMeetTokenFromReq(req);
    if (!tokenPayload) {
      return res.status(401).json({ ok: false, error: 'Meeting session required.' });
    }
    const text = String(req.body?.text || '').trim().slice(0, 2000);
    const targetLang = String(req.body?.targetLang || 'ar').trim().toLowerCase();
    const targetName = LANG_NAMES[targetLang] || 'Arabic';
    if (!text) return res.status(400).json({ ok: false, error: 'Text is required.' });

    const apiKey = process.env.GEMINI_API_KEY || process.env.API_KEY;
    if (!apiKey) {
      return res.status(503).json({
        ok: false,
        unavailable: true,
        error: 'Translation service is not configured on the server.',
      });
    }

    try {
      const ai = new GoogleGenAI({ apiKey });
      const response = await ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: `Translate the following live meeting message accurately into ${targetName}. Return ONLY the translated text with no extra commentary or quotes.\n\nText:\n${text}`,
      });
      const translatedText = String(response?.text || '').trim();
      if (!translatedText) {
        return res.status(502).json({ ok: false, error: 'Empty translation response.' });
      }
      return res.json({
        ok: true,
        originalText: text,
        translatedText,
        targetLang,
      });
    } catch (e: any) {
      return res.status(502).json({
        ok: false,
        error: e?.message || 'Translation temporarily unavailable.',
      });
    }
  });

  // 15. Optional Translated Meeting Summary Endpoint (Gemini)
  router.post('/summarize', async (req, res) => {
    const tokenPayload = getMeetTokenFromReq(req);
    if (!tokenPayload) {
      return res.status(401).json({ ok: false, error: 'Meeting session required.' });
    }
    const targetLang = String(req.body?.targetLang || 'ar').trim().toLowerCase();
    const targetName = LANG_NAMES[targetLang] || 'Arabic';
    const rawEntries = Array.isArray(req.body?.entries) ? req.body.entries.slice(-120) : [];
    const transcript = rawEntries
      .map((e: any) => `${String(e?.speaker || 'Participant').slice(0, 60)}: ${String(e?.text || '').slice(0, 400)}`)
      .filter((line: string) => line.length > 3)
      .join('\n');

    if (!transcript) {
      return res.status(400).json({ ok: false, error: 'No captions or chat messages available to summarize.' });
    }

    const apiKey = process.env.GEMINI_API_KEY || process.env.API_KEY;
    if (!apiKey) {
      return res.status(503).json({
        ok: false,
        unavailable: true,
        error: 'Summary service is not configured on the server.',
      });
    }

    try {
      const ai = new GoogleGenAI({ apiKey });
      const response = await ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: `Write a clear, concise, factual meeting summary in ${targetName} based ONLY on the provided meeting transcript/chat below. Include key points and action items if present. Do not invent facts.\n\n${transcript}`,
      });
      return res.json({
        ok: true,
        targetLang,
        summary: String(response?.text || '').trim(),
      });
    } catch (e: any) {
      return res.status(502).json({ ok: false, error: e?.message || 'Summary generation failed.' });
    }
  });

  return router;
}

async function issueJoinCredentials(
  res: express.Response,
  meeting: ReturnType<typeof meetStore.getById> & {},
  participantId: string,
  displayName: string,
  role: MeetRole,
  isGuest: boolean
) {
  const wsToken = signMeetToken({
    meetingId: meeting.id,
    meetingCode: meeting.meetingCode,
    participantId,
    displayName,
    role,
    isGuest,
    passcodeVersion: meeting.passcodeVersion,
    exp: Date.now() + 2 * 60 * 60 * 1000, // 2-hour short-lived token
  });

  const lkConfig = await verifyLiveKitConnection(false);
  let lkGrant: { token: string; wsUrl: string } | null = null;
  if (lkConfig.ready) {
    await liveKitEnsureRoom(meeting.id, meeting.maxParticipants);
    lkGrant = await mintLiveKitToken({
      roomName: meeting.id,
      participantId,
      displayName,
      role,
      canPublishAudio: role === 'host' || meeting.settings.allowParticipantUnmute,
      canPublishVideo: role === 'host' || meeting.settings.allowParticipantCamera,
      canPublishScreen: role === 'host' || meeting.settings.allowParticipantScreenShare,
    });
  }

  return res.json({
    ok: true,
    status: 'joined',
    role, // Strictly 'host' or 'participant'
    participantId,
    displayName,
    isGuest,
    wsToken,
    mediaMode: lkGrant ? 'livekit-sfu' : 'webrtc-p2p-fallback',
    livekitStatus: lkConfig.status,
    livekitError: lkConfig.error,
    livekit: lkGrant
      ? { token: lkGrant.token, wsUrl: lkGrant.wsUrl }
      : null,
    maxRecommendedParticipants: lkConfig.maxRecommendedParticipants,
    meeting:
      role === 'host'
        ? meetStore.toHostSummary(meeting, meetRoomHub.getActiveParticipantCount(meeting.id))
        : meetStore.toPublicInfo(meeting, meetRoomHub.getActiveParticipantCount(meeting.id)),
  });
}
