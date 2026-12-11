/**
 * DAR AL TAWHID MEET — Local Client-Side Recording Service
 *
 * - Records strictly on the participant's or host's local device via MediaRecorder.
 * - Saves directly to the user's device (File System Access picker when supported, or download).
 * - NEVER uploads recordings to DAR AL TAWHID servers.
 * - Transparently notifies the meeting room when recording starts/stops.
 * - ZERO screenshot blocking or screen-recording prevention.
 */

export function isLocalRecordingSupported() {
  return (
    typeof window !== "undefined" &&
    typeof MediaRecorder !== "undefined" &&
    (Boolean(navigator?.mediaDevices?.getDisplayMedia) || Boolean(navigator?.mediaDevices?.getUserMedia))
  );
}

function pickBestMimeType() {
  const candidates = [
    "video/webm;codecs=vp9,opus",
    "video/webm;codecs=vp8,opus",
    "video/webm",
    "video/mp4",
  ];
  for (const mime of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(mime)) return mime;
    } catch {}
  }
  return "";
}

export class LocalMeetingRecorder {
  constructor({ onStatusChange, onError } = {}) {
    this.onStatusChange = onStatusChange;
    this.onError = onError;
    this.recorder = null;
    this.captureStream = null;
    this.chunks = [];
    this.isRecording = false;
    this.startedAt = 0;
  }

  async start({ fallbackStream = null, title = "DAR-AL-TAWHID-MEET" } = {}) {
    if (!isLocalRecordingSupported()) {
      throw new Error("LOCAL_RECORDING_UNSUPPORTED");
    }
    this.meetingTitle = String(title || "DAR-AL-TAWHID-MEET")
      .replace(/[^a-zA-Z0-9_\-\u0600-\u06FF ]/g, "_")
      .slice(0, 60);

    let stream = null;
    // Prefer capturing current tab/screen with system audio where desktop browser supports it
    if (navigator?.mediaDevices?.getDisplayMedia) {
      try {
        stream = await navigator.mediaDevices.getDisplayMedia({
          video: { frameRate: 24 },
          audio: true,
        });
      } catch (err) {
        if (err?.name === "NotAllowedError") {
          throw err;
        }
      }
    }

    // Fallback to recording the active local audio/video stream on mobile browsers
    if (!stream && fallbackStream && fallbackStream.getTracks().length > 0) {
      stream = new MediaStream(fallbackStream.getTracks());
    }

    if (!stream) {
      throw new Error("LOCAL_RECORDING_UNSUPPORTED");
    }

    this.captureStream = stream;
    this.chunks = [];
    const mimeType = pickBestMimeType();
    const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
    this.recorder = recorder;

    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) {
        this.chunks.push(e.data);
      }
    };

    recorder.onstop = async () => {
      const blobType = mimeType || "video/webm";
      const blob = new Blob(this.chunks, { type: blobType });
      this.chunks = [];
      this.isRecording = false;
      this.onStatusChange?.(false);
      this._releaseStream();
      if (blob.size > 0) {
        await this._saveBlobLocally(blob, blobType);
      }
    };

    recorder.onerror = () => {
      this.isRecording = false;
      this.onStatusChange?.(false);
      this._releaseStream();
      this.onError?.("Recording encountered an error.");
    };

    const videoTrack = stream.getVideoTracks()[0];
    if (videoTrack) {
      videoTrack.onended = () => {
        if (this.isRecording) this.stop();
      };
    }

    recorder.start(1000);
    this.isRecording = true;
    this.startedAt = Date.now();
    this.onStatusChange?.(true);
  }

  stop() {
    if (this.recorder && this.recorder.state !== "inactive") {
      try {
        this.recorder.stop();
      } catch {}
    } else {
      this.isRecording = false;
      this.onStatusChange?.(false);
      this._releaseStream();
    }
  }

  _releaseStream() {
    if (this.captureStream) {
      this.captureStream.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {}
      });
      this.captureStream = null;
    }
  }

  async _saveBlobLocally(blob, mimeType) {
    const ext = mimeType.includes("mp4") ? "mp4" : "webm";
    const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    const filename = `${this.meetingTitle}_${stamp}.${ext}`;

    // Use native Save File Picker when supported so user chooses save location
    if (typeof window !== "undefined" && typeof window.showSaveFilePicker === "function") {
      try {
        const handle = await window.showSaveFilePicker({
          suggestedName: filename,
          types: [
            {
              description: "Meeting Recording",
              accept: { [mimeType.split(";")[0]]: [`.${ext}`] },
            },
          ],
        });
        const writable = await handle.createWritable();
        await writable.write(blob);
        await writable.close();
        return;
      } catch (err) {
        if (err?.name === "AbortError") return;
      }
    }

    // Standard browser local download fallback
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 1000);
  }

  destroy() {
    this.stop();
  }
}
