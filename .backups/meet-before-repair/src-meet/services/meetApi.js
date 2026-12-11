import { apiUrl, getAuthHeaders } from "@/lib/apiBase";

async function meetFetch(path, { method = "GET", body, meetToken } = {}) {
  const headers = getAuthHeaders({
    ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
    ...(meetToken ? { "X-Meet-Token": meetToken } : {}),
  });

  const res = await fetch(apiUrl(path), {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });

  const data = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));
  if (!res.ok) {
    const err = new Error(data?.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.code = data?.code || "MEET_API_ERROR";
    err.data = data;
    throw err;
  }
  return data;
}

export const meetApi = {
  getHealth() {
    return meetFetch("/api/meet/health");
  },

  createMeeting(payload) {
    return meetFetch("/api/meet/rooms", { method: "POST", body: payload });
  },

  listMyMeetings() {
    return meetFetch("/api/meet/rooms/mine");
  },

  getMeetingInfo(identifier) {
    return meetFetch(`/api/meet/rooms/${encodeURIComponent(identifier)}/info`);
  },

  joinMeeting(identifier, payload) {
    return meetFetch(`/api/meet/rooms/${encodeURIComponent(identifier)}/join`, {
      method: "POST",
      body: payload,
    });
  },

  checkWaitingStatus(identifier, requestId, waitToken) {
    return meetFetch(
      `/api/meet/rooms/${encodeURIComponent(identifier)}/waiting/${encodeURIComponent(
        requestId
      )}?waitToken=${encodeURIComponent(waitToken)}`
    );
  },

  updateSettings(identifier, payload, meetToken) {
    return meetFetch(`/api/meet/rooms/${encodeURIComponent(identifier)}/settings`, {
      method: "PATCH",
      body: payload,
      meetToken,
    });
  },

  regeneratePasscode(identifier, meetToken) {
    return meetFetch(`/api/meet/rooms/${encodeURIComponent(identifier)}/passcode/regenerate`, {
      method: "POST",
      meetToken,
    });
  },

  decideWaitingRequest(identifier, requestId, decision, meetToken) {
    return meetFetch(
      `/api/meet/rooms/${encodeURIComponent(identifier)}/waiting/${encodeURIComponent(
        requestId
      )}/decision`,
      {
        method: "POST",
        body: { decision },
        meetToken,
      }
    );
  },

  moderate(identifier, action, targetParticipantId, meetToken) {
    return meetFetch(`/api/meet/rooms/${encodeURIComponent(identifier)}/moderate`, {
      method: "POST",
      body: { action, targetParticipantId },
      meetToken,
    });
  },

  endMeeting(identifier, meetToken) {
    return meetFetch(`/api/meet/rooms/${encodeURIComponent(identifier)}/end`, {
      method: "POST",
      meetToken,
    });
  },

  deleteMeeting(identifier, meetToken) {
    return meetFetch(`/api/meet/rooms/${encodeURIComponent(identifier)}`, {
      method: "DELETE",
      meetToken,
    });
  },

  uploadFile(identifier, { fileName, mimeType, dataBase64 }, meetToken) {
    return meetFetch(`/api/meet/rooms/${encodeURIComponent(identifier)}/files`, {
      method: "POST",
      body: { fileName, mimeType, dataBase64 },
      meetToken,
    });
  },

  getFileDownloadUrl(fileUrl, meetToken) {
    const sep = fileUrl.includes("?") ? "&" : "?";
    return apiUrl(`${fileUrl}${sep}meetToken=${encodeURIComponent(meetToken)}`);
  },

  translateText({ text, targetLang }, meetToken) {
    return meetFetch("/api/meet/translate", {
      method: "POST",
      body: { text, targetLang },
      meetToken,
    });
  },

  summarizeMeeting({ entries, targetLang }, meetToken) {
    return meetFetch("/api/meet/summarize", {
      method: "POST",
      body: { entries, targetLang },
      meetToken,
    });
  },
};

// Session credential handoff in sessionStorage (tab-scoped, short-lived)
export function saveMeetRoomSession(meetingCode, sessionData) {
  try {
    sessionStorage.setItem(`dau_meet_session_${meetingCode}`, JSON.stringify(sessionData));
  } catch {}
}

export function loadMeetRoomSession(meetingCode) {
  try {
    const raw = sessionStorage.getItem(`dau_meet_session_${meetingCode}`);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function clearMeetRoomSession(meetingCode) {
  try {
    sessionStorage.removeItem(`dau_meet_session_${meetingCode}`);
  } catch {}
}
