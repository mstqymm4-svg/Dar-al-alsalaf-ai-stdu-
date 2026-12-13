import { apiUrl, getAuthHeaders, getSessionToken } from "@/lib/apiBase";
import { auth } from "@/api/base44Client";

let _inFlightExchange = null;

/**
 * Ensures an authenticated Firebase user has a valid backend X-Session-Token
 * without modifying any existing app auth files.
 */
export async function ensureMeetSessionToken(forceRefresh = false) {
  const existing = getSessionToken();
  if (!forceRefresh && existing) return existing;

  const fbUser = auth?.currentUser;
  if (!fbUser || typeof fbUser.getIdToken !== "function") {
    return existing || "";
  }

  if (_inFlightExchange) return _inFlightExchange;

  _inFlightExchange = (async () => {
    try {
      const idToken = await fbUser.getIdToken(forceRefresh);
      if (!idToken) return existing || "";
      const res = await fetch(apiUrl("/api/auth/exchange-firebase-token"), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ idToken }),
      });
      if (!res.ok) return existing || "";
      const data = await res.json().catch(() => null);
      if (data?.ok && data?.sessionToken) {
        try {
          localStorage.setItem("dau_session_token", data.sessionToken);
        } catch {}
        return data.sessionToken;
      }
      return existing || "";
    } catch {
      return existing || "";
    } finally {
      _inFlightExchange = null;
    }
  })();

  return _inFlightExchange;
}

async function meetFetch(path, { method = "GET", body, meetToken, requireAuth = false } = {}) {
  if (requireAuth && !meetToken && !getSessionToken()) {
    await ensureMeetSessionToken(false);
  }

  const doRequest = async () => {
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
    return { res, data };
  };

  let { res, data } = await doRequest();

  // If server returned 401 and a Firebase user is signed in, refresh session token once and retry
  if (res.status === 401 && !meetToken && auth?.currentUser) {
    const refreshed = await ensureMeetSessionToken(true);
    if (refreshed) {
      ({ res, data } = await doRequest());
    }
  }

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
  getHealth(refresh = false) {
    return meetFetch(refresh ? "/api/meet/health?refresh=1" : "/api/meet/health");
  },

  createMeeting(payload) {
    return meetFetch("/api/meet/rooms", { method: "POST", body: payload, requireAuth: true });
  },

  listMyMeetings() {
    return meetFetch("/api/meet/rooms/mine", { requireAuth: true });
  },

  getMeetingInfo(identifier) {
    return meetFetch(`/api/meet/rooms/${encodeURIComponent(identifier)}/info`);
  },

  joinMeeting(identifier, payload) {
    return meetFetch(`/api/meet/rooms/${encodeURIComponent(identifier)}/join`, {
      method: "POST",
      body: payload,
      requireAuth: Boolean(auth?.currentUser),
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
      requireAuth: !meetToken,
    });
  },

  regeneratePasscode(identifier, meetToken) {
    return meetFetch(`/api/meet/rooms/${encodeURIComponent(identifier)}/passcode/regenerate`, {
      method: "POST",
      meetToken,
      requireAuth: !meetToken,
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
        requireAuth: !meetToken,
      }
    );
  },

  moderate(identifier, action, targetParticipantId, meetToken) {
    return meetFetch(`/api/meet/rooms/${encodeURIComponent(identifier)}/moderate`, {
      method: "POST",
      body: { action, targetParticipantId },
      meetToken,
      requireAuth: !meetToken,
    });
  },

  endMeeting(identifier, meetToken) {
    return meetFetch(`/api/meet/rooms/${encodeURIComponent(identifier)}/end`, {
      method: "POST",
      meetToken,
      requireAuth: !meetToken,
    });
  },

  deleteMeeting(identifier, meetToken) {
    return meetFetch(`/api/meet/rooms/${encodeURIComponent(identifier)}`, {
      method: "DELETE",
      meetToken,
      requireAuth: !meetToken,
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
