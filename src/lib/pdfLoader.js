import * as pdfjsLib from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { apiUrl, getApiCandidateUrls, getAuthHeaders } from "@/lib/apiBase";
import { fetchFirestorePdfBuffer, repairTruncatedPdfBuffer } from "@/api/appClient";
import { findCachedPdfForBook, findCachedPdfMeta, cachePdf, isLikelyPdfBuffer } from "./offlineDB";
import { getAccountEmail, addDownloadedBookId } from "./activeUser";
import { getCurrentT } from "./i18n";
import { normalizeCloudAssetUrl, isMultipartManifestUrl, shouldPreferPdfProxy } from "./cloudLinks";

// Use Vite-bundled workerSrc (never lock a single GlobalWorkerOptions.workerPort,
// which fails asynchronously in Android WebViews / Capacitor and breaks all subsequent opens)
function configurePdfWorker() {
  try {
    pdfjsLib.GlobalWorkerOptions.workerPort = null;
  } catch {}
  try {
    pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
  } catch {
    try {
      pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
        "pdfjs-dist/build/pdf.worker.min.mjs",
        import.meta.url
      ).toString();
    } catch {
      // pdfjs will fall back to main-thread fake worker automatically
    }
  }
}
configurePdfWorker();

export { pdfjsLib };

class FetchRangeTransport extends pdfjsLib.PDFDataRangeTransport {
  constructor(fetchUrl, totalLength, initialData = null) {
    super(totalLength, initialData);
    this._fetchUrl = fetchUrl;
    this._totalLength = totalLength;
    this._aborted = false;
    this._controllers = new Set();
    this._cachedSlices = [];
    this._inFlight = new Map();
    if (initialData && initialData.byteLength > 0) {
      this._storeSlice(0, initialData);
    }
    // Immediately warm the tail 1MB (xref/trailer/catalog) in parallel with PDF.js startup
    const TAIL_SIZE = 1024 * 1024;
    if (totalLength > TAIL_SIZE) {
      const tailStart = Math.max(0, totalLength - TAIL_SIZE);
      this._fetchAndCacheRange(tailStart, totalLength).catch(() => {});
    }
  }

  _isSameOrigin() {
    try {
      return (
        typeof window !== "undefined" &&
        new URL(this._fetchUrl, window.location.href).origin === window.location.origin
      );
    } catch {
      return false;
    }
  }

  _storeSlice(begin, bytes) {
    if (!bytes || bytes.byteLength === 0) return;
    const end = begin + bytes.byteLength;
    // Keep at most 12 recent slices (~12MB max) to protect mobile RAM
    this._cachedSlices.push({ begin, end, bytes });
    if (this._cachedSlices.length > 12) {
      this._cachedSlices.shift();
    }
  }

  _findCoveringSlice(begin, clampedEnd) {
    for (let i = this._cachedSlices.length - 1; i >= 0; i--) {
      const s = this._cachedSlices[i];
      if (s.begin <= begin && s.end >= clampedEnd) {
        if (s.begin === begin && s.end === clampedEnd) return s.bytes;
        return s.bytes.subarray(begin - s.begin, clampedEnd - s.begin);
      }
    }
    return null;
  }

  async _fetchAndCacheRange(begin, clampedEnd) {
    const existing = this._findCoveringSlice(begin, clampedEnd);
    if (existing) return existing;

    // Deduplicate against any in-flight range that fully covers [begin, clampedEnd)
    for (const entry of this._inFlight.values()) {
      if (entry.begin <= begin && entry.end >= clampedEnd) {
        try {
          const full = await entry.promise;
          if (full && full.byteLength >= clampedEnd - entry.begin) {
            return full.subarray(begin - entry.begin, clampedEnd - entry.begin);
          }
        } catch {}
      }
    }

    const key = `${begin}-${clampedEnd}`;
    const rangeHeader = `bytes=${begin}-${clampedEnd - 1}`;
    const isSameOrigin = this._isSameOrigin();

    const promise = (async () => {
      for (let attempt = 0; attempt < 3 && !this._aborted; attempt++) {
        const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
        const timer = controller ? setTimeout(() => controller.abort(), 30000) : null;
        if (controller) this._controllers.add(controller);
        try {
          const res = await fetch(this._fetchUrl, {
            method: "GET",
            headers: { Range: rangeHeader },
            credentials: isSameOrigin ? "same-origin" : "omit",
            signal: controller ? controller.signal : undefined,
          });
          if (timer) clearTimeout(timer);
          if (controller) this._controllers.delete(controller);
          if (res.status === 206 || res.ok) {
            const buf = await res.arrayBuffer();
            if (this._aborted) return null;
            let bytes = new Uint8Array(buf);
            if (res.status === 200 && begin > 0 && bytes.byteLength >= clampedEnd) {
              bytes = bytes.subarray(begin, clampedEnd);
            } else if (res.status === 200 && begin === 0 && bytes.byteLength > clampedEnd) {
              bytes = bytes.subarray(0, clampedEnd);
            }
            if (bytes.byteLength > 0) {
              this._storeSlice(begin, bytes);
              return bytes;
            }
          }
          if (res.status === 403 || res.status === 404 || res.status === 422) {
            break;
          }
        } catch {
          if (timer) clearTimeout(timer);
          if (controller) this._controllers.delete(controller);
        }
        if (attempt < 2 && !this._aborted) {
          await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
        }
      }
      return null;
    })();

    this._inFlight.set(key, { begin, end: clampedEnd, promise });
    try {
      return await promise;
    } finally {
      this._inFlight.delete(key);
    }
  }

  async requestDataRange(begin, end) {
    if (this._aborted) return;
    const clampedEnd = Math.min(this._totalLength, end);
    if (begin >= clampedEnd) return;

    const cached = this._findCoveringSlice(begin, clampedEnd);
    if (cached && cached.byteLength > 0) {
      try {
        this.onDataRange(begin, cached.slice());
        return;
      } catch {}
    }

    try {
      const bytes = await this._fetchAndCacheRange(begin, clampedEnd);
      if (this._aborted) return;
      if (bytes && bytes.byteLength > 0) {
        this.onDataRange(begin, bytes.slice());
        return;
      }
    } catch {}

    if (!this._aborted) {
      try {
        this.onDataRange(begin, new Uint8Array(clampedEnd - begin));
      } catch {
        try {
          this.onDataRange(begin, new Uint8Array(0));
        } catch {}
      }
    }
  }

  abort() {
    this._aborted = true;
    for (const c of this._controllers) {
      try {
        c.abort();
      } catch {}
    }
    this._controllers.clear();
    this._inFlight.clear();
    this._cachedSlices.length = 0;
  }
}

const inFlightProbeMap = new Map();

async function probeRemotePdf(targetUrl, timeoutMs = 25000) {
  const existingProbe = inFlightProbeMap.get(targetUrl);
  if (existingProbe) return existingProbe;

  const isSameOrigin = (() => {
    try {
      return typeof window !== "undefined" && new URL(targetUrl, window.location.href).origin === window.location.origin;
    } catch {
      return false;
    }
  })();

  const probePromise = (async () => {
    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
    try {
      const res = await fetch(targetUrl, {
        method: "GET",
        headers: { Range: "bytes=0-524287" },
        credentials: isSameOrigin ? "same-origin" : "omit",
        signal: controller ? controller.signal : undefined,
      });
      if (timer) clearTimeout(timer);
      if (res.status === 403 && res.headers.get("x-proxy-error-code") === "DRIVE_NOT_PUBLIC") {
        return { errorCode: "DRIVE_NOT_PUBLIC", status: 403 };
      }
      if (!res.ok && res.status !== 206) {
        return { errorCode: `HTTP_${res.status}`, status: res.status };
      }
      const contentRange = res.headers.get("content-range") || "";
      const totalMatch = contentRange.match(/\/(\d+)$/);
      if (res.status === 206) {
        if (totalMatch) {
          const totalLength = Number(totalMatch[1]);
          const initialBuf = await res.arrayBuffer();
          const initialData = new Uint8Array(initialBuf);
          if (totalLength > 0 && initialData.byteLength > 0) {
            return { mode: "range", totalLength, initialData, status: 206 };
          }
        }
        // CORS hid Content-Range on a 206 partial slice — never pass a partial slice as a full PDF!
        try {
          await res.body?.cancel();
        } catch {}
        return { errorCode: "RANGE_HEADER_HIDDEN", status: 206 };
      }
      const fullBuf = await res.arrayBuffer();
      if (fullBuf && fullBuf.byteLength > 0 && isLikelyPdfBuffer(fullBuf)) {
        return { mode: "full", buffer: fullBuf, status: res.status };
      }
      return { errorCode: "NOT_PDF", status: res.status };
    } catch (err) {
      if (timer) clearTimeout(timer);
      return { errorCode: "FETCH_ERROR", error: err };
    }
  })();

  inFlightProbeMap.set(targetUrl, probePromise);
  probePromise.finally(() => {
    if (inFlightProbeMap.get(targetUrl) === probePromise) {
      inFlightProbeMap.delete(targetUrl);
    }
  });
  return probePromise;
}

async function fetchFullPdfBuffer(targetUrl, timeoutMs = 60000) {
  const isSameOrigin = (() => {
    try {
      return typeof window !== "undefined" && new URL(targetUrl, window.location.href).origin === window.location.origin;
    } catch {
      return false;
    }
  })();
  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const res = await fetch(targetUrl, {
      method: "GET",
      credentials: isSameOrigin ? "same-origin" : "omit",
      signal: controller ? controller.signal : undefined,
    });
    if (timer) clearTimeout(timer);
    if (!res.ok) {
      throw Object.assign(new Error(`HTTP ${res.status}`), {
        status: res.status,
        code: res.headers.get("x-proxy-error-code") || undefined,
      });
    }
    const buf = await res.arrayBuffer();
    if (!buf || buf.byteLength === 0 || !isLikelyPdfBuffer(buf)) {
      throw new Error("Response is not a valid PDF");
    }
    return buf;
  } catch (err) {
    if (timer) clearTimeout(timer);
    throw err;
  }
}

const syncedServerFileIds = new Set();
const inFlightSyncFileIds = new Set();

function syncCachedPdfToServerIfMissing(url, buffer) {
  if (!url || !url.startsWith("firestore://book_files/") || !buffer || buffer.byteLength < 100) {
    return;
  }
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return;
  }
  const authHeaders = getAuthHeaders();
  if (!authHeaders["X-Session-Token"]) return;
  const fileId = url.replace("firestore://book_files/", "").split("/")[0].trim();
  if (!fileId || syncedServerFileIds.has(fileId) || inFlightSyncFileIds.has(fileId)) return;
  inFlightSyncFileIds.add(fileId);

  const bytesCopy = buffer.slice(0);
  (async () => {
    try {
      const checkUrls = getApiCandidateUrls(`/api/book-pdf/${encodeURIComponent(fileId)}`);
      let existsOnServer = false;
      for (const checkUrl of checkUrls) {
        try {
          const headResp = await fetch(checkUrl, { method: "HEAD" });
          if (headResp.ok) {
            existsOnServer = true;
            break;
          }
        } catch {}
      }
      if (existsOnServer) {
        syncedServerFileIds.add(fileId);
        return;
      }
      for (const uploadUrl of getApiCandidateUrls(`/api/upload-pdf?fileId=${encodeURIComponent(fileId)}`)) {
        try {
          const res = await fetch(uploadUrl, {
            method: "POST",
            headers: getAuthHeaders({ "Content-Type": "application/pdf" }),
            body: bytesCopy,
          });
          if (res.ok) {
            syncedServerFileIds.add(fileId);
            break;
          }
        } catch {}
      }
    } finally {
      inFlightSyncFileIds.delete(fileId);
    }
  })().catch(() => {});
}

// Memory Cache for Instant Resume during the same session (strictly bounded for mobile RAM safety)
const activeDocuments = new Map();
const inFlightDocumentLoads = new Map();
const pageTextCache = new Map();
const IS_COMPACT_DEVICE =
  typeof window !== "undefined" &&
  (window.innerWidth < 768 || Boolean(window.Capacitor?.isNativePlatform?.()));
const MAX_ACTIVE_DOCS = IS_COMPACT_DEVICE ? 1 : 2;

function cacheActiveDocument(url, pdfDocument) {
  if (!url || !pdfDocument) return;
  if (activeDocuments.has(url)) {
    const prev = activeDocuments.get(url);
    activeDocuments.delete(url);
    if (prev && prev !== pdfDocument) {
      evictPageTextForDoc(prev);
      try {
        prev.destroy();
      } catch {}
    }
  } else {
    while (activeDocuments.size >= MAX_ACTIVE_DOCS) {
      const oldestKey = activeDocuments.keys().next().value;
      const oldestDoc = activeDocuments.get(oldestKey);
      activeDocuments.delete(oldestKey);
      evictPageTextForDoc(oldestDoc);
      try {
        oldestDoc.destroy();
      } catch {}
    }
  }
  activeDocuments.set(url, pdfDocument);
}

function persistDocumentOfflineInBackground(pdfDocument, url, metadata = {}) {
  if (!pdfDocument || !url) return;
  const checkSize = typeof pdfDocument.getDownloadInfo === "function"
    ? pdfDocument.getDownloadInfo().catch(() => ({ length: 0 }))
    : Promise.resolve({ length: 0 });
  checkSize
    .then(({ length }) => {
      // Avoid forcing full-book download or OOM spikes on huge/unknown-size streamed PDFs
      if (!length || length > 45 * 1024 * 1024) return null;
      return pdfDocument.getData();
    })
    .then((uint8) => {
      if (uint8 && uint8.buffer) {
        const buf = uint8.buffer.slice(
          uint8.byteOffset,
          uint8.byteOffset + uint8.byteLength
        );
        return cachePdf(url, buf, metadata.bookId, metadata.title).then(() => {
          if (metadata.bookId) {
            addDownloadedBookId(getAccountEmail(), metadata.bookId);
          }
        });
      }
    })
    .catch(() => {});
}

const inFlightWarmCaches = new Set();
function scheduleIdleFullBookCache(fetchUrl, cacheUrl, totalLength, metadata = {}) {
  if (!fetchUrl || !cacheUrl || !totalLength || totalLength > 45 * 1024 * 1024) return;
  if (inFlightWarmCaches.has(cacheUrl)) return;
  try {
    const conn = typeof navigator !== "undefined" ? navigator.connection : null;
    if (conn?.saveData) return;
  } catch {}
  inFlightWarmCaches.add(cacheUrl);
  const run = () => {
    fetchFullPdfBuffer(fetchUrl, 90000)
      .then((buf) => {
        if (buf && buf.byteLength > 0 && isLikelyPdfBuffer(buf)) {
          return cachePdf(cacheUrl, buf, metadata.bookId, metadata.title).then(() => {
            if (metadata.bookId) {
              addDownloadedBookId(getAccountEmail(), metadata.bookId);
            }
          });
        }
      })
      .catch(() => {})
      .finally(() => {
        inFlightWarmCaches.delete(cacheUrl);
      });
  };
  if (typeof window !== "undefined") {
    setTimeout(() => {
      if (typeof window.requestIdleCallback === "function") {
        window.requestIdleCallback(run, { timeout: 6000 });
      } else {
        run();
      }
    }, 12000);
  }
}

export async function loadPdfDocument(rawUrl, _metadata = {}) {
  const trimmedUrl = String(rawUrl || "").trim();
  const url = /^https?:\/\//i.test(trimmedUrl)
    ? normalizeCloudAssetUrl(trimmedUrl, "pdf")
    : trimmedUrl;

  // 1. Check Memory Cache first (Instant 0ms load if recently opened)
  if (url && activeDocuments.has(url)) {
    const cachedDoc = activeDocuments.get(url);
    if (cachedDoc && typeof cachedDoc.numPages === "number") {
      activeDocuments.delete(url);
      activeDocuments.set(url, cachedDoc);
      return cachedDoc;
    }
    activeDocuments.delete(url);
  }

  // Dedupe concurrent in-flight loads of the exact same URL (bypass on explicit user retry)
  if (url && !_metadata?.forceRetry && inFlightDocumentLoads.has(url)) {
    return inFlightDocumentLoads.get(url);
  }

  const loadPromise = _loadPdfDocumentInternal(url, _metadata);
  if (url) {
    inFlightDocumentLoads.set(url, loadPromise);
    const cleanup = () => {
      if (inFlightDocumentLoads.get(url) === loadPromise) {
        inFlightDocumentLoads.delete(url);
      }
    };
    loadPromise.then(cleanup, cleanup);
  }
  return loadPromise;
}

async function _loadPdfDocumentInternal(url, _metadata = {}) {
  let loadingTask;
  let source = "remote";
  let loadedRawBuffer = null;
  const fontOpts = {
    cMapUrl: apiUrl("/pdfjs/cmaps/"),
    cMapPacked: true,
    standardFontDataUrl: apiUrl("/pdfjs/standard_fonts/"),
  };

  // 1.5 Support base64 data:application/pdf URLs directly
  if (!loadingTask && url.startsWith("data:application/pdf")) {
    const commaIdx = url.indexOf(",");
    const b64 = commaIdx >= 0 ? url.slice(commaIdx + 1) : "";
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    const repaired = await repairTruncatedPdfBuffer(bytes.buffer);
    loadedRawBuffer = repaired.slice(0);
    loadingTask = pdfjsLib.getDocument({
      data: repaired,
      ...fontOpts,
    });
    source = "cache";
  }

  try {
    // 2. Check IndexedDB Cache (by exact URL, bookId, or normalized title)
    if (!loadingTask) {
      const cachedRecord = await findCachedPdfForBook({
        url,
        bookId: _metadata?.bookId,
        title: _metadata?.title,
      });
      if (cachedRecord && cachedRecord.buffer) {
        let dataBuffer =
          cachedRecord.buffer instanceof ArrayBuffer
            ? cachedRecord.buffer.slice(0)
            : await cachedRecord.buffer.arrayBuffer?.();
        if (dataBuffer && dataBuffer.byteLength > 0 && isLikelyPdfBuffer(dataBuffer)) {
          const u8 = new Uint8Array(dataBuffer);
          const tail = new TextDecoder("latin1").decode(u8.subarray(Math.max(0, u8.length - 4096)));
          const isBlankSinglePageStub =
            tail.includes("%DAR_REPAIR_START%") &&
            tail.includes("/MediaBox [0 0 595 842] /Resources << >> >>") &&
            /\/Count\s+1\s*>>/.test(tail);

          if (!isBlankSinglePageStub) {
            const repaired = await repairTruncatedPdfBuffer(dataBuffer);
            if (repaired.byteLength !== dataBuffer.byteLength) {
              cachePdf(url, repaired, _metadata?.bookId || url, cachedRecord.title || _metadata?.title || "book.pdf").catch(() => {});
            }
            dataBuffer = repaired;
            loadedRawBuffer = dataBuffer.slice(0);
            syncCachedPdfToServerIfMissing(url, loadedRawBuffer);
            loadingTask = pdfjsLib.getDocument({
              data: dataBuffer,
              ...fontOpts,
            });
            source = "cache";
          }
        }
      }
    }
  } catch (err) {
    console.warn("Failed to load from IndexedDB cache, falling back to network:", err);
  }

  if (!loadingTask && !url) {
    throw new Error(getCurrentT().pdfErrNoUrl);
  }

  if (!loadingTask && typeof navigator !== "undefined" && navigator.onLine === false) {
    throw new Error(
      "أنت غير متصل بالإنترنت، ولم يتم تنزيل هذا الكتاب مسبقاً للقراءة دون اتصال."
    );
  }

  // 3.Uploaded PDF (firestore://book_files/<fileId>)
  if (!loadingTask && url.startsWith("firestore://book_files/")) {
    const fileId = url.replace("firestore://book_files/", "").split("/")[0].trim();

    // 3A. Check Express server disk storage (/api/book-pdf/:fileId) across all candidate backend URLs
    // Use HTTP 206 Range streaming when supported so page 1 renders immediately without 4x RAM spikes!
    if (!loadingTask && fileId) {
      const cleanTitle = String(_metadata?.title || "")
        .replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, "")
        .replace(/\.pdf$/i, "")
        .trim();
      const querySuffix = cleanTitle ? `?title=${encodeURIComponent(cleanTitle)}` : "";
      const candidateUrls = getApiCandidateUrls(`/api/book-pdf/${encodeURIComponent(fileId)}${querySuffix}`);
      for (const diskUrl of candidateUrls) {
        const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
        const timer = controller ? setTimeout(() => controller.abort(), 25000) : null;
        try {
          const headResp = await fetch(diskUrl, {
            method: "HEAD",
            signal: controller ? controller.signal : undefined,
          });
          if (timer) clearTimeout(timer);
          if (headResp.ok) {
            const ct = (headResp.headers.get("content-type") || "").toLowerCase();
            if (ct.includes("text/html")) continue;
            const acceptsRanges = (headResp.headers.get("accept-ranges") || "").toLowerCase() === "bytes";
            const contentLen = Number(headResp.headers.get("content-length") || 0);
            if (acceptsRanges && contentLen > 512 * 1024) {
              // Stream large PDFs incrementally via 256KB HTTP Range chunks
              loadingTask = pdfjsLib.getDocument({
                url: diskUrl,
                ...fontOpts,
                disableAutoFetch: false,
                disableStream: false,
                disableRange: false,
                rangeChunkSize: 65536 * 4,
              });
              source = "local-server-stream";
              break;
            }
            const localResp = await fetch(diskUrl);
            if (localResp.ok) {
              const localBuf = await localResp.arrayBuffer();
              if (localBuf && localBuf.byteLength > 100 && isLikelyPdfBuffer(localBuf)) {
                const repaired = await repairTruncatedPdfBuffer(localBuf);
                loadedRawBuffer = repaired;
                loadingTask = pdfjsLib.getDocument({
                  data: repaired.slice(0),
                  ...fontOpts,
                });
                source = "local-server";
                break;
              }
            }
          }
        } catch {
          if (timer) clearTimeout(timer);
        }
      }
    }

    if (!loadingTask) {
      const cloudBuffer = await fetchFirestorePdfBuffer(url, undefined, _metadata, {
        skipIdbCheck: true,
        skipDiskCheck: Boolean(fileId) && !_metadata?.forceRetry,
        forceRetry: Boolean(_metadata?.forceRetry),
      });
      loadedRawBuffer = cloudBuffer.slice(0);
      loadingTask = pdfjsLib.getDocument({
        data: cloudBuffer,
        ...fontOpts,
      });
      source = "cloud-firestore";
    }
  }

  // 4. Network Load — Unified Range Transport + Direct/Proxy ArrayBuffer Engine (identical to small books)
  const toAbsoluteUrl = (candidate) => {
    const s = String(candidate || "").trim();
    if (!s) return s;
    if (/^https?:\/\//i.test(s)) return s;
    try {
      if (typeof window !== "undefined" && window.location?.origin) {
        return new URL(s, window.location.origin).href;
      }
    } catch {}
    return s;
  };
  const preferProxyFirst = Boolean(url && !isMultipartManifestUrl(url) && shouldPreferPdfProxy(url));
  const proxyCandidates =
    url && /^https?:\/\//i.test(url) && !isMultipartManifestUrl(url)
      ? getApiCandidateUrls(`/api/proxy-pdf?url=${encodeURIComponent(url)}`).map(toAbsoluteUrl)
      : [];
  const multipartProxyUrl = isMultipartManifestUrl(url)
    ? toAbsoluteUrl(apiUrl(`/api/multipart-media?m=${encodeURIComponent(url)}`))
    : "";

  const tryOpenWithFetchRangeTransport = async (targetUrl, useFonts = true) => {
    const probe = await probeRemotePdf(targetUrl, 28000);
    if (probe.errorCode === "DRIVE_NOT_PUBLIC") {
      throw Object.assign(new Error("DRIVE_NOT_PUBLIC"), { code: "DRIVE_NOT_PUBLIC", status: 403 });
    }
    if (probe.mode === "range") {
      configurePdfWorker();
      const transport = new FetchRangeTransport(targetUrl, probe.totalLength, probe.initialData);
      const task = pdfjsLib.getDocument({
        range: transport,
        length: probe.totalLength,
        rangeChunkSize: 512 * 1024,
        ...(useFonts ? fontOpts : {}),
      });
      return { doc: await task.promise, mode: "range", targetUrl, totalLength: probe.totalLength };
    }
    if (probe.mode === "full" && probe.buffer) {
      configurePdfWorker();
      const repaired = await repairTruncatedPdfBuffer(probe.buffer);
      loadedRawBuffer = repaired.slice(0);
      const task = pdfjsLib.getDocument({
        data: repaired,
        ...(useFonts ? fontOpts : {}),
      });
      return { doc: await task.promise, mode: "full" };
    }
    throw Object.assign(new Error(probe.errorCode || "PROBE_FAILED"), {
      status: probe.status,
      cause: probe.error,
    });
  };

  if (!loadingTask && /^https?:\/\//i.test(url)) {
    const rangeTargets = isMultipartManifestUrl(url)
      ? [multipartProxyUrl]
      : preferProxyFirst
      ? [...proxyCandidates, url]
      : [url, ...proxyCandidates];

    let lastNetErr = null;

    // 4A. Primary path: Main-thread fetch() PDFDataRangeTransport (1MB chunks + parallel tail prefetch)
    for (const target of rangeTargets) {
      if (!target) continue;
      try {
        const opened = await tryOpenWithFetchRangeTransport(target, true);
        if (opened?.doc) {
          if (opened.mode === "full") {
            persistDocumentOfflineInBackground(opened.doc, url, _metadata);
          } else if (opened.mode === "range" && opened.totalLength) {
            scheduleIdleFullBookCache(opened.targetUrl, url, opened.totalLength, _metadata);
          }
          cacheActiveDocument(url, opened.doc);
          return opened.doc;
        }
      } catch (err) {
        if (err?.code === "DRIVE_NOT_PUBLIC") {
          throw new Error(getArabicPdfErrorMessage(err));
        }
        lastNetErr = err;
        console.warn("Range transport failed for", target.slice(0, 80), err?.name, err?.message);
      }
    }

    // 4B. Secondary path (EXACT same engine as small books): full fetch() -> ArrayBuffer -> repair -> getDocument({ data })
    if (!isMultipartManifestUrl(url)) {
      const fullTargets = Array.from(new Set([url, ...proxyCandidates].filter(Boolean)));
      for (const target of fullTargets) {
        try {
          const rawBuf = await fetchFullPdfBuffer(target, 60000);
          const repaired = await repairTruncatedPdfBuffer(rawBuf);
          loadedRawBuffer = repaired.slice(0);
          configurePdfWorker();
          try {
            const task = pdfjsLib.getDocument({ data: repaired.slice(0), ...fontOpts });
            const doc = await task.promise;
            persistDocumentOfflineInBackground(doc, url, _metadata);
            cacheActiveDocument(url, doc);
            return doc;
          } catch {
            const plainTask = pdfjsLib.getDocument({ data: repaired.slice(0) });
            const doc = await plainTask.promise;
            persistDocumentOfflineInBackground(doc, url, _metadata);
            cacheActiveDocument(url, doc);
            return doc;
          }
        } catch (err) {
          if (err?.code === "DRIVE_NOT_PUBLIC") {
            throw new Error(getArabicPdfErrorMessage(err));
          }
          lastNetErr = err;
          console.warn("Full fetch fallback failed for", target.slice(0, 80), err?.name, err?.message);
        }
      }
    }

    // 4C. Final fallback: standard PDF.js URL loader without external fonts
    for (const target of rangeTargets) {
      if (!target) continue;
      try {
        configurePdfWorker();
        const task = pdfjsLib.getDocument({
          url: target,
          disableAutoFetch: true,
          disableStream: true,
          disableRange: true,
        });
        const doc = await task.promise;
        cacheActiveDocument(url, doc);
        return doc;
      } catch (err) {
        lastNetErr = err;
      }
    }

    throw new Error(getArabicPdfErrorMessage(lastNetErr));
  }

  if (!loadingTask) {
    loadingTask = pdfjsLib.getDocument({
      url,
      ...fontOpts,
      disableAutoFetch: false,
      disableStream: false,
      disableRange: false,
      rangeChunkSize: 65536 * 4,
    });
  }

  try {
    const pdfDocument = await loadingTask.promise;

    // Auto-save to IndexedDB in background if loaded from network/Firestore so it works offline automatically
    if (source !== "cache") {
      persistDocumentOfflineInBackground(pdfDocument, url, _metadata);
    }

    // Store in Memory Cache (bounded LRU eviction)
    cacheActiveDocument(url, pdfDocument);

    return pdfDocument;
  } catch (error) {
    // First retry without external CDN cMap/standardFont URLs and with a clean worker config
    // (critical on Android WebViews / Capacitor / restricted mobile networks)
    if (loadedRawBuffer && loadedRawBuffer.byteLength > 0) {
      try {
        configurePdfWorker();
        const plainRetryTask = pdfjsLib.getDocument({
          data: loadedRawBuffer.slice(0),
          disableFontFace: false,
        });
        const pdfDocument = await plainRetryTask.promise;
        if (source !== "cache") {
          persistDocumentOfflineInBackground(pdfDocument, url, _metadata);
        }
        cacheActiveDocument(url, pdfDocument);
        return pdfDocument;
      } catch {
        // Proceed to force-repair retry below
      }

      // If a cached or Firestore PDF buffer had a corrupted trailer or linearized header, force-repair it and retry!
      try {
        const forceRepaired = await repairTruncatedPdfBuffer(loadedRawBuffer, { force: true });
        const retryTask = pdfjsLib.getDocument({
          data: forceRepaired.slice(0),
        });
        const pdfDocument = await retryTask.promise;
        if (url) {
          cachePdf(url, forceRepaired, _metadata?.bookId || url, _metadata?.title || "book.pdf").catch(() => {});
          cacheActiveDocument(url, pdfDocument);
        }
        return pdfDocument;
      } catch {
        // Proceed to error handler below
      }
    }

    console.warn("PDF Load Warning:", error?.name, error?.message || error);
    throw new Error(getArabicPdfErrorMessage(error));
  }
}

function evictPageTextForDoc(doc) {
  const docId = doc?.fingerprints?.[0];
  if (!docId) return;
  const prefix = `${docId}_p`;
  for (const key of Array.from(pageTextCache.keys())) {
    if (key.startsWith(prefix)) {
      pageTextCache.delete(key);
    }
  }
}

export async function extractPageText(pdf, pageNum) {
  if (!pdf || !pageNum) return "";
  const docId = pdf?.fingerprints?.[0] || "doc";
  const cacheKey = `${docId}_p${pageNum}`;
  if (pageTextCache.has(cacheKey)) {
    const val = pageTextCache.get(cacheKey);
    pageTextCache.delete(cacheKey);
    pageTextCache.set(cacheKey, val);
    return val;
  }
  try {
    const page = await pdf.getPage(pageNum);
    const content = await page.getTextContent();
    const text = (content?.items || [])
      .map((item) => item?.str || "")
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();
    if (pageTextCache.size > 300) {
      const firstKey = pageTextCache.keys().next().value;
      pageTextCache.delete(firstKey);
    }
    pageTextCache.set(cacheKey, text);
    return text;
  } catch {
    return "";
  }
}

export function clearPageCache() {
  pageTextCache.clear();
}

export function prefetchPdf(rawUrl, metadata = {}) {
  if (!rawUrl || typeof window === "undefined") return;
  try {
    const conn = navigator.connection;
    if (conn?.saveData || (navigator.onLine === false)) return;
  } catch {}
  const trimmed = String(rawUrl || "").trim();
  const url = /^https?:\/\//i.test(trimmed) ? normalizeCloudAssetUrl(trimmed, "pdf") : trimmed;
  if (!url || activeDocuments.has(url) || inFlightDocumentLoads.has(url)) return;

  // Coalesced lightweight 512KB head warm-up: warms client probe promise + server tail prefetch + server SSD disk cache
  (async () => {
    const cachedMeta = await findCachedPdfMeta({
      url,
      bookId: metadata?.bookId,
      title: metadata?.title,
    }).catch(() => null);
    if (cachedMeta) return;

    if (url.startsWith("firestore://book_files/")) {
      const fileId = url.replace("firestore://book_files/", "").split("/")[0].trim();
      if (fileId) {
        const cleanTitle = String(metadata?.title || "")
          .replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, "")
          .replace(/\.pdf$/i, "")
          .trim();
        const querySuffix = cleanTitle ? `?title=${encodeURIComponent(cleanTitle)}` : "";
        const diskUrl = getApiCandidateUrls(`/api/book-pdf/${encodeURIComponent(fileId)}${querySuffix}`)[0];
        if (diskUrl) {
          await fetch(diskUrl, { method: "HEAD" }).catch(() => {});
        }
      }
      return;
    }

    if (/^https?:\/\//i.test(url) && !isMultipartManifestUrl(url)) {
      const proxyUrl = apiUrl(`/api/proxy-pdf?url=${encodeURIComponent(url)}`);
      const target = shouldPreferPdfProxy(url) ? proxyUrl : url;
      await probeRemotePdf(target, 25000).catch(() => {});
    }
  })().catch(() => {});
}

export function releasePdfDocument(url) {
  if (!url) return;
  const doc = activeDocuments.get(url);
  if (doc) {
    activeDocuments.delete(url);
    evictPageTextForDoc(doc);
    try {
      doc.destroy();
    } catch {}
  }
}

function parseAnyDigits(str) {
  const mapped = String(str || "")
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06F0))
    .trim();
  const n = parseInt(mapped, 10);
  return Number.isFinite(n) && n >= 1 ? n : null;
}

const ARABIC_CHAR_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;
const BIDI_CTRL_RE = /[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g;
const DIGIT_OR_LATIN_ONLY_RE = /^[0-9\u0660-\u0669\u06F0-\u06F9A-Za-z.\-–/:()]+$/;

/**
 * Normalizes extracted PDF titles so Arabic Presentation Forms reconnect smoothly,
 * invisible bidi controls disappear, and stray dot leaders/tatweels are cleaned.
 */
function cleanTocTitle(raw) {
  let s = String(raw || "");
  try {
    s = s.normalize("NFKC");
  } catch {}
  s = s
    .replace(BIDI_CTRL_RE, "")
    .replace(/\u0640+/g, "") // tatweel
    .replace(/[\s.·…•ـ_]{3,}/g, " ")
    .replace(/\s*\.\s*\.\s*/g, " ")
    .replace(/^[\-–•·*:،.,]+\s*/, "")
    .replace(/\s*[\-–•·*:.,]+$/, "")
    .replace(/\s+/g, " ")
    .trim();
  return s;
}

const TOC_HEADER_RE =
  /(?:^|\s)(?:فهرس(?:\s+المحتويات|\s+الموضوعات|\s+الكتاب|\s+الأبواب|\s+الفصول)?|الفهرس|فهرست|المحتويات|قائمة\s+المحتويات|جدول\s+المحتويات|مضامین|table\s+of\s+contents|contents|index)(?:\s|$|:|：)/i;

function getCandidateTocPageNumbers(numPages) {
  const maxP = Number(numPages) || 0;
  if (maxP <= 0) return [];
  const set = new Set();
  if (maxP <= 70) {
    for (let p = 1; p <= maxP; p++) set.add(p);
    return Array.from(set);
  }
  const headCount = Math.min(maxP, 25);
  for (let p = 1; p <= headCount; p++) set.add(p);
  const tailStart = Math.max(1, maxP - 44);
  for (let p = tailStart; p <= maxP; p++) set.add(p);
  return Array.from(set).sort((a, b) => a - b);
}

async function resolvePdfDestPage(pdfDoc, destInput) {
  try {
    let dest = destInput;
    if (typeof dest === "string") {
      dest = await pdfDoc.getDestination(dest);
    }
    if (Array.isArray(dest) && dest[0] != null) {
      if (typeof dest[0] === "number") return dest[0] + 1;
      const idx = await pdfDoc.getPageIndex(dest[0]);
      if (typeof idx === "number" && idx >= 0) return idx + 1;
    }
  } catch {}
  return null;
}

/**
 * Joins PDF.js positioned text chunks into a coherent line WITHOUT tearing Arabic words apart.
 * - Uses physical horizontal gap dx to decide when to insert a space between chunks.
 * - Keeps contiguous digit/Latin runs in ascending x order inside RTL lines so "12" never becomes "21".
 * - Normalizes Arabic Presentation Forms via NFKC so letters connect cleanly in every font.
 */
function joinPositionedItems(items, isRtlLine) {
  if (!Array.isArray(items) || items.length === 0) return "";
  const nonEmpty = items.filter((it) => it && typeof it.str === "string" && it.str.length > 0);
  if (nonEmpty.length === 0) return "";

  const nonSpace = nonEmpty.filter((it) => it.str.trim().length > 0);
  if (nonSpace.length === 0) return "";

  // Sort by reading direction
  const sorted = [...nonSpace].sort((a, b) => {
    if (isRtlLine) {
      const aRight = a.x + a.w;
      const bRight = b.x + b.w;
      return bRight - aRight;
    }
    return a.x - b.x;
  });

  // Inside RTL lines, reverse contiguous pure-digit/Latin chunks back to LTR order ("12" not "21")
  const ordered = [];
  if (isRtlLine) {
    let i = 0;
    while (i < sorted.length) {
      if (DIGIT_OR_LATIN_ONLY_RE.test(sorted[i].str.trim())) {
        const runStart = i;
        while (i < sorted.length && DIGIT_OR_LATIN_ONLY_RE.test(sorted[i].str.trim())) {
          i++;
        }
        const run = sorted.slice(runStart, i).sort((a, b) => a.x - b.x);
        // Only treat adjacent LTR pieces as one LTR word if they're reasonably close
        const gapAvg = Math.max(8, run[0]?.h || 11);
        const groups = [[run[0]]];
        for (let r = 1; r < run.length; r++) {
          const prev = run[r - 1];
          const cur = run[r];
          const g = cur.x - (prev.x + prev.w);
          if (g <= gapAvg * 1.1) groups[groups.length - 1].push(cur);
          else groups.push([cur]);
        }
        // Keep groups in descending X (RTL order), items inside each group in ascending X (LTR order)
        for (let gIdx = groups.length - 1; gIdx >= 0; gIdx--) {
          for (const item of groups[gIdx]) ordered.push(item);
        }
      } else {
        ordered.push(sorted[i]);
        i++;
      }
    }
  } else {
    ordered.push(...sorted);
  }

  let out = "";
  let prev = null;
  for (const cur of ordered) {
    let chunk = cur.str;
    try {
      chunk = chunk.normalize("NFKC");
    } catch {}
    chunk = chunk.replace(BIDI_CTRL_RE, "").replace(/\u0640+/g, "");
    const hadLeadingSpace = /^\s/.test(chunk);
    const trimmedChunk = chunk.trim();
    if (!trimmedChunk) continue;

    if (!prev) {
      out = trimmedChunk;
      prev = { ...cur, hadTrailingSpace: /\s$/.test(chunk) };
      continue;
    }

    const refHeight = Math.max(6, Math.min(prev.h || 11, cur.h || 11));
    // Calculate physical horizontal gap between prev and cur
    const gap = isRtlLine
      ? prev.x - (cur.x + cur.w)
      : cur.x - (prev.x + prev.w);

    const isDotLeader = /^[.·…•ـ_]+$/.test(trimmedChunk);
    const prevWasDotLeader = /^[.·…•ـ_]+$/.test(out.slice(-2));
    const hasWidthInfo = (isRtlLine ? cur.w : prev.w) > 0.5;
    const gapThreshold = hasWidthInfo ? refHeight * 0.24 : refHeight * 0.85;
    const needSpace =
      prev.hadTrailingSpace ||
      hadLeadingSpace ||
      isDotLeader ||
      prevWasDotLeader ||
      gap > gapThreshold ||
      gap < -refHeight * 2.5; // separate column / jumped far

    // Never add space inside a pure Arabic multi-letter word if PDF.js put tiny kerning gap
    const prevChar = out[out.length - 1] || "";
    const curChar = trimmedChunk[0] || "";
    const bothDigits =
      /[0-9\u0660-\u0669\u06F0-\u06F9]/.test(prevChar) &&
      /[0-9\u0660-\u0669\u06F0-\u06F9]/.test(curChar) &&
      Math.abs(gap) <= refHeight * 0.4;

    if (bothDigits) {
      out += trimmedChunk;
    } else if (needSpace && prevChar !== " ") {
      out += " " + trimmedChunk;
    } else {
      out += trimmedChunk;
    }

    prev = { ...cur, hadTrailingSpace: /\s$/.test(chunk) };
  }

  return out;
}

async function extractTextLinesFromPage(page) {
  const content = await page.getTextContent({ includeMarkedContent: false });
  const rawItems = Array.isArray(content?.items) ? content.items : [];
  const rows = [];
  for (const it of rawItems) {
    const str = String(it?.str || "");
    if (!str.length) continue;
    const tx = Array.isArray(it.transform) ? it.transform : [1, 0, 0, 1, 0, 0];
    const x = Number(tx[4]) || 0;
    const y = Number(tx[5]) || 0;
    const w = Math.max(0, Number(it.width) || 0);
    const h = Math.max(5, Math.abs(Number(it.height) || Number(tx[3]) || 10));
    rows.push({ str, x, y, w, h });
  }

  // Group items that share roughly the same vertical baseline into lines
  const lines = [];
  for (const item of rows) {
    if (!item.str.trim()) continue;
    let line = lines.find(
      (l) => Math.abs(l.y - item.y) <= Math.max(5, Math.min(l.h, item.h) * 0.58)
    );
    if (!line) {
      line = { y: item.y, h: item.h, items: [] };
      lines.push(line);
    }
    line.items.push(item);
  }
  lines.sort((a, b) => b.y - a.y);

  return {
    rawItems: rows,
    lines: lines.map((line) => {
      const combined = line.items.map((i) => i.str).join("");
      const isRtlLine = ARABIC_CHAR_RE.test(combined);
      const text = joinPositionedItems(line.items, isRtlLine)
        .replace(/\s+/g, " ")
        .trim();
      return { y: line.y, h: line.h, text, isRtlLine };
    }),
  };
}

async function extractOutlineFromLinkAnnotations(pdfDoc, candidatePages) {
  const entries = [];
  const seen = new Set();
  const maxPages = Number(pdfDoc?.numPages || 0);
  const MAX_ENTRIES = 1200;

  for (const p of candidatePages) {
    try {
      const page = await pdfDoc.getPage(p);
      if (!page || typeof page.getAnnotations !== "function") continue;
      const anns = await page.getAnnotations({ intent: "display" });
      if (!Array.isArray(anns) || anns.length === 0) continue;
      const internalLinks = anns.filter(
        (a) => a && a.subtype === "Link" && a.dest && Array.isArray(a.rect)
      );
      if (internalLinks.length < 2) continue;

      const { rawItems } = await extractTextLinesFromPage(page);
      const sortedLinks = [...internalLinks].sort((a, b) => {
        const ay = Math.max(a.rect[1], a.rect[3]);
        const by = Math.max(b.rect[1], b.rect[3]);
        return by - ay;
      });

      for (const ann of sortedLinks) {
        const targetPage = await resolvePdfDestPage(pdfDoc, ann.dest);
        if (!targetPage || targetPage < 1 || (maxPages > 0 && targetPage > maxPages)) continue;
        if (targetPage === p) continue;

        const rx1 = Math.min(ann.rect[0], ann.rect[2]) - 8;
        const rx2 = Math.max(ann.rect[0], ann.rect[2]) + 8;
        const ry1 = Math.min(ann.rect[1], ann.rect[3]) - 3;
        const ry2 = Math.max(ann.rect[1], ann.rect[3]) + 3;
        const linkYCenter = (ry1 + ry2) / 2;
        const linkH = Math.max(8, ry2 - ry1);

        let overlapping = rawItems.filter((it) => {
          if (!it.str.trim()) return false;
          const ix1 = it.x;
          const ix2 = it.x + it.w;
          const iyCenter = it.y + it.h * 0.35;
          return ix2 >= rx1 && ix1 <= rx2 && iyCenter >= ry1 && iyCenter <= ry2;
        });

        // If the PDF link rect only covers a narrow page-number badge, grab the full baseline line
        const sampleText = overlapping.map((i) => i.str).join("").trim();
        if (overlapping.length === 0 || /^[0-9\u0660-\u0669\u06F0-\u06F9.\s]+$/.test(sampleText)) {
          overlapping = rawItems.filter((it) => {
            if (!it.str.trim()) return false;
            const iyCenter = it.y + it.h * 0.35;
            return Math.abs(iyCenter - linkYCenter) <= linkH * 0.58;
          });
        }
        if (overlapping.length === 0) continue;

        const isRtl = ARABIC_CHAR_RE.test(overlapping.map((i) => i.str).join(""));
        const rawTitle = joinPositionedItems(overlapping, isRtl)
          .replace(/\s+[0-9\u0660-\u0669\u06F0-\u06F9]{1,4}\s*$/, "")
          .replace(/^[0-9\u0660-\u0669\u06F0-\u06F9]{1,4}\s+/, "");
        const title = cleanTocTitle(rawTitle);

        if (!title || title.length < 2 || /^[0-9\u0660-\u0669\u06F0-\u06F9\s.\-–/]+$/.test(title)) {
          continue;
        }
        const dedupKey = `${targetPage}::${title}`;
        if (seen.has(dedupKey)) continue;
        seen.add(dedupKey);
        entries.push({ title: title.slice(0, 160), pageNumber: targetPage, items: [] });
        if (entries.length >= MAX_ENTRIES) return entries;
      }
    } catch {}
  }
  return entries.length >= 2 ? entries : [];
}

async function extractOutlineFromPrintedTocPages(pdfDoc, candidatePages) {
  const maxPages = Number(pdfDoc?.numPages || 0);
  if (maxPages <= 1) return [];
  const entries = [];
  const seen = new Set();
  const MAX_ENTRIES = 1200;

  // Matches: "Title .... 12", "Title   12", or reversed RTL "12   Title"
  const trailingNumRe = /^(.+?)\s*(?:[.·…•ـ\-–_]{2,}|\s{1,})([0-9\u0660-\u0669\u06F0-\u06F9]{1,4})\s*$/;
  const leadingNumRe = /^([0-9\u0660-\u0669\u06F0-\u06F9]{1,4})\s*(?:[.·…•ـ\-–_]{2,}|\s{1,})(.+?)\s*$/;

  let inTocBlock = false;
  let emptyPagesSinceToc = 0;

  for (const p of candidatePages) {
    try {
      const page = await pdfDoc.getPage(p);
      const { lines } = await extractTextLinesFromPage(page);
      if (!lines || lines.length === 0) continue;

      const joinedTop = lines.slice(0, 6).map((l) => l.text).join(" ");
      const hasTocHeading = TOC_HEADER_RE.test(joinedTop);

      const pageCandidates = [];
      for (const line of lines) {
        const raw = line.text.trim();
        if (!raw || raw.length < 4 || raw.length > 180) continue;
        if (TOC_HEADER_RE.test(raw) && raw.length < 40) continue;

        let title = "";
        let pageNum = null;

        const mTrail = raw.match(trailingNumRe);
        if (mTrail) {
          title = mTrail[1];
          pageNum = parseAnyDigits(mTrail[2]);
        } else {
          const mLead = raw.match(leadingNumRe);
          if (mLead) {
            pageNum = parseAnyDigits(mLead[1]);
            title = mLead[2];
          }
        }

        if (!pageNum || pageNum < 1 || pageNum > maxPages) continue;
        title = cleanTocTitle(title);

        if (title.length < 2 || /^[0-9\u0660-\u0669\u06F0-\u06F9\s.\-–/]+$/.test(title)) {
          continue;
        }
        pageCandidates.push({ title: title.slice(0, 160), pageNumber: pageNum, items: [] });
      }

      const looksLikeTocPage =
        (hasTocHeading && pageCandidates.length >= 2) ||
        (inTocBlock && pageCandidates.length >= 2) ||
        pageCandidates.length >= 3;

      if (looksLikeTocPage) {
        inTocBlock = true;
        emptyPagesSinceToc = 0;
        for (const entry of pageCandidates) {
          const key = `${entry.pageNumber}::${entry.title}`;
          if (seen.has(key)) continue;
          seen.add(key);
          entries.push(entry);
          if (entries.length >= MAX_ENTRIES) return entries;
        }
      } else if (inTocBlock) {
        emptyPagesSinceToc++;
        if (emptyPagesSinceToc >= 2) {
          // Reset block so we can still detect an end-of-book TOC later
          inTocBlock = false;
          emptyPagesSinceToc = 0;
        }
      }
    } catch {}
  }

  return entries.length >= 2 ? entries : [];
}

/**
 * Extracts ONLY the real, authentic Table of Contents from a PDF.js document:
 *  1. Embedded PDF bookmark outline (getOutline)
 *  2. Internal clickable Link annotations on Table of Contents pages
 *  3. Printed Table of Contents pages (full start & end ranges) with real headings + page numbers
 * Never fabricates fake chapter labels.
 */
export async function extractRealPdfOutline(pdfDoc) {
  if (!pdfDoc) return [];
  // 1. Embedded PDF bookmark outline
  if (typeof pdfDoc.getOutline === "function") {
    try {
      const rawOutline = await pdfDoc.getOutline();
      if (Array.isArray(rawOutline) && rawOutline.length > 0) {
        const walk = async (items) => {
          const result = [];
          for (const it of items) {
            if (!it) continue;
            const title = cleanTocTitle(it.title);
            if (!title) continue;

            let pageNumber = it.dest ? await resolvePdfDestPage(pdfDoc, it.dest) : null;
            const children =
              Array.isArray(it.items) && it.items.length > 0
                ? await walk(it.items)
                : [];

            if (!pageNumber && children.length > 0 && children[0]?.pageNumber) {
              pageNumber = children[0].pageNumber;
            }

            if (pageNumber || children.length > 0) {
              result.push({
                title,
                pageNumber: pageNumber || null,
                items: children,
              });
            }
          }
          return result;
        };

        const normalized = await walk(rawOutline);
        if (Array.isArray(normalized) && normalized.length > 0) {
          return normalized;
        }
      }
    } catch {}
  }

  // 2 & 3. Fallback: scan start & end pages for clickable TOC links and printed TOC lines, keeping the fuller complete list
  try {
    const candidatePages = getCandidateTocPageNumbers(pdfDoc.numPages);
    if (candidatePages.length > 0) {
      const [linkedEntries, printedEntries] = await Promise.all([
        extractOutlineFromLinkAnnotations(pdfDoc, candidatePages),
        extractOutlineFromPrintedTocPages(pdfDoc, candidatePages),
      ]);
      if (linkedEntries.length > 0 && printedEntries.length > linkedEntries.length * 1.6) {
        return printedEntries;
      }
      if (linkedEntries.length > 0) return linkedEntries;
      if (printedEntries.length > 0) return printedEntries;
    }
  } catch {}

  return [];
}

/**
 * Inspects a local PDF File or ArrayBuffer when adding/uploading a book
 * to extract its real page count (numPages) and authentic original outline (toc).
 * Returns { numPages: number, outline: Array } — outline is [] if no real TOC is found.
 */
export async function inspectPdfFileForBook(fileOrBuffer) {
  if (!fileOrBuffer) return { numPages: 0, outline: [] };
  let tempDoc = null;
  let tempTask = null;
  let timer = null;
  let timedOut = false;
  let objectUrl = "";
  try {
    const inspectPromise = (async () => {
      const isLargeBlob =
        typeof File !== "undefined" &&
        fileOrBuffer instanceof File &&
        fileOrBuffer.size > 45 * 1024 * 1024 &&
        typeof URL?.createObjectURL === "function";
      let task;
      if (isLargeBlob) {
        objectUrl = URL.createObjectURL(fileOrBuffer);
        task = pdfjsLib.getDocument({
          url: objectUrl,
          disableAutoFetch: true,
          disableStream: true,
        });
      } else {
        const arrayBuffer =
          fileOrBuffer instanceof ArrayBuffer
            ? fileOrBuffer.slice(0)
            : typeof fileOrBuffer.arrayBuffer === "function"
            ? await fileOrBuffer.arrayBuffer()
            : null;
        if (!arrayBuffer || timedOut) return { numPages: 0, outline: [] };
        task = pdfjsLib.getDocument({
          data: arrayBuffer,
          disableAutoFetch: true,
          disableStream: true,
        });
      }
      tempTask = task;
      const doc = await task.promise;
      if (timedOut) {
        try {
          doc.destroy();
        } catch {}
        return { numPages: 0, outline: [] };
      }
      tempDoc = doc;
      const numPages = Number(tempDoc?.numPages || 0);
      const outline = await extractRealPdfOutline(tempDoc);
      return {
        numPages,
        outline: Array.isArray(outline) ? outline : [],
      };
    })();

    const timeoutPromise = new Promise((resolve) => {
      timer = setTimeout(() => {
        timedOut = true;
        if (tempTask && typeof tempTask.destroy === "function") {
          try {
            tempTask.destroy();
          } catch {}
        }
        resolve({ numPages: 0, outline: [] });
      }, 20000);
    });

    return await Promise.race([inspectPromise, timeoutPromise]);
  } catch {
    return { numPages: 0, outline: [] };
  } finally {
    if (timer) clearTimeout(timer);
    if (tempDoc) {
      try {
        tempDoc.destroy();
      } catch {}
    }
    if (tempTask && typeof tempTask.destroy === "function") {
      try {
        tempTask.destroy();
      } catch {}
    }
    if (objectUrl) {
      try {
        URL.revokeObjectURL(objectUrl);
      } catch {}
    }
  }
}

function getArabicPdfErrorMessage(error) {
  const t = getCurrentT();
  if (!error) return t.pdfErrUnknown;

  if (error.code === "DRIVE_NOT_PUBLIC" || String(error.message || "").includes("DRIVE_NOT_PUBLIC")) {
    return "هذا الكتاب على Google Drive خاص (مقيّد). يرجى فتح إعدادات المشاركة للملف في Google Drive وتغييرها إلى «أي شخص لديه الرابط» ثم إعادة المحاولة.";
  }

  const msg = (error.message || "").toLowerCase();
  const name = (error.name || "").toLowerCase();

  if (name === "invalidpdferror" || name === "invalidpdfexception" || msg.includes("invalid pdf")) {
    return t.pdfErrInvalid;
  }
  if (name === "missingpdferror" || name === "missingpdfexception" || msg.includes("missing pdf") || msg.includes("404") || error.status === 404) {
    return t.pdfErrMissing;
  }
  if (error.status === 403 || msg.includes("403")) {
    return "لا يمكن الوصول إلى ملف الكتاب (403). تأكد من أن رابط Google Drive مشارك بصلاحية «أي شخص لديه الرابط».";
  }
  if (
    name === "unexpectedresponseexception" ||
    name === "responseexception" ||
    msg.includes("network") ||
    msg.includes("failed to fetch") ||
    msg.includes("load failed") ||
    msg.includes("cors") ||
    msg.includes("timeout")
  ) {
    return t.pdfErrNetwork;
  }
  if (name === "passwordexception" || msg.includes("password")) {
    return t.pdfErrPassword;
  }

  const shortDetail = String(error.code || error.status || error.name || error.message || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);
  return shortDetail ? `${t.pdfErrOpenFailed} (${shortDetail})` : t.pdfErrOpenFailed;
}