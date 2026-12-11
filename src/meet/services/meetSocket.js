import { API_BASE } from "@/lib/apiBase";

function buildMeetWsUrl(wsToken) {
  let baseHttp = API_BASE;
  if (!baseHttp && typeof window !== "undefined") {
    baseHttp = window.location.origin;
  }
  const wsBase = String(baseHttp || "http://localhost:3000")
    .replace(/^https:\/\//i, "wss://")
    .replace(/^http:\/\//i, "ws://")
    .replace(/\/+$/, "");
  return `${wsBase}/ws/meet?token=${encodeURIComponent(wsToken)}`;
}

export class MeetSocketClient {
  constructor(wsToken, { onEvent, onStatusChange } = {}) {
    this.wsToken = wsToken;
    this.onEvent = onEvent;
    this.onStatusChange = onStatusChange;
    this.ws = null;
    this.closedIntentionally = false;
    this.reconnectTimer = null;
    this.reconnectAttempts = 0;
    this.pendingQueue = [];
  }

  connect() {
    if (this.closedIntentionally) return;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    const url = buildMeetWsUrl(this.wsToken);
    this.onStatusChange?.(this.reconnectAttempts > 0 ? "reconnecting" : "connecting");

    const ws = new WebSocket(url);
    this.ws = ws;

    ws.onopen = () => {
      this.reconnectAttempts = 0;
      this.onStatusChange?.("connected");
      while (this.pendingQueue.length > 0 && ws.readyState === WebSocket.OPEN) {
        const msg = this.pendingQueue.shift();
        try {
          ws.send(msg);
        } catch {}
      }
    };

    ws.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        this.onEvent?.(data);
      } catch {}
    };

    ws.onclose = (event) => {
      if (this.ws === ws) this.ws = null;
      if (this.closedIntentionally) {
        this.onStatusChange?.("disconnected");
        return;
      }
      // Permanent terminal close codes from server (ended / kicked / auth failed)
      if (event.code === 4000 || event.code === 4003 || event.code === 1008) {
        this.closedIntentionally = true;
        this.onStatusChange?.("disconnected");
        return;
      }
      this.onStatusChange?.("reconnecting");
      const delay = Math.min(8000, 800 * Math.pow(1.6, this.reconnectAttempts));
      this.reconnectAttempts += 1;
      this.reconnectTimer = setTimeout(() => this.connect(), delay);
    };

    ws.onerror = () => {
      // Handled gracefully by onclose reconnect flow
    };
  }

  send(payload) {
    const serialized = JSON.stringify(payload);
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(serialized);
        return true;
      } catch {
        return false;
      }
    }
    if (!this.closedIntentionally && this.pendingQueue.length < 40) {
      this.pendingQueue.push(serialized);
    }
    return false;
  }

  disconnect() {
    this.closedIntentionally = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.pendingQueue = [];
    if (this.ws) {
      try {
        this.ws.onopen = null;
        this.ws.onmessage = null;
        this.ws.onclose = null;
        this.ws.onerror = null;
        this.ws.close(1000, "Client left meeting");
      } catch {}
      this.ws = null;
    }
    this.onStatusChange?.("disconnected");
  }
}
