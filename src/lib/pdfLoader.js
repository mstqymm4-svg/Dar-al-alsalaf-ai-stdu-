import * as pdfjsLib from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { apiUrl, getApiCandidateUrls, getAuthHeaders } from "@/lib/apiBase";
import { fetchFirestorePdfBuffer, repairTruncatedPdfBuffer } from "@/api/appClient";
import { findCachedPdfForBook, cachePdf, isLikelyPdfBuffer } from "./offlineDB";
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

const syncedServerFileIds = new Set();
const inFlightSyncFileIds = new Set();

function syncCachedPdfToServerIfMissing(url, buffer) {
  if (!url || !url.startsWith("firestore://book_files/") || !buffer || buffer.byteLength < 100) {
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
      if (!length || length > 35 * 1024 * 1024) return null;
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

  // Dedupe concurrent in-flight loads of the exact same URL
  if (url && inFlightDocumentLoads.has(url)) {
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
  const online = typeof navigator === "undefined" ? true : navigator.onLine;
  const fontOpts = online
    ? {
        cMapUrl: "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/cmaps/",
        cMapPacked: true,
        standardFontDataUrl:
          "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/standard_fonts/",
      }
    : {};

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
      const cloudBuffer = await fetchFirestorePdfBuffer(url, undefined, _metadata);
      loadedRawBuffer = cloudBuffer.slice(0);
      loadingTask = pdfjsLib.getDocument({
        data: cloudBuffer,
        ...fontOpts,
      });
      source = "cloud-firestore";
    }
  }

  // 4. Network Load with Progressive Streaming & Range Requests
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
  const chunkBytes = preferProxyFirst ? 1024 * 1024 : 65536 * 4;

  if (!loadingTask) {
    const streamTargetUrl = isMultipartManifestUrl(url)
      ? toAbsoluteUrl(apiUrl(`/api/multipart-media?m=${encodeURIComponent(url)}`))
      : preferProxyFirst && proxyCandidates.length > 0
      ? proxyCandidates[0]
      : url;
    if (preferProxyFirst) source = "remote-proxy";
    loadingTask = pdfjsLib.getDocument({
      url: streamTargetUrl,
      ...fontOpts,
      disableAutoFetch: false,
      disableStream: false,
      disableRange: false,
      rangeChunkSize: chunkBytes, // 1MB for Drive proxy (4x fewer round trips), 256KB for direct hosts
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
        // Proceed to next fallback
      }
    }

    // Progressive Range + Non-Range Fallbacks for any external URL & Android APK/AAB WebViews
    if ((source === "remote" || source === "remote-proxy") && /^https?:\/\//i.test(url) && !isMultipartManifestUrl(url)) {
      if (proxyCandidates.length > 0 && /drive\.google\.com|googleusercontent\.com/i.test(url)) {
        try {
          const diag = await fetch(proxyCandidates[0], { method: "HEAD" });
          if (diag.status === 403 && diag.headers.get("x-proxy-error-code") === "DRIVE_NOT_PUBLIC") {
            throw Object.assign(new Error("DRIVE_NOT_PUBLIC"), { code: "DRIVE_NOT_PUBLIC" });
          }
        } catch (diagErr) {
          if (diagErr?.code === "DRIVE_NOT_PUBLIC") {
            throw new Error(getArabicPdfErrorMessage(diagErr));
          }
        }
      }
      const attemptPlans = [];
      if (source === "remote") {
        // First try progressive Range streaming through each /api/proxy-pdf candidate (crucial for >50MB CORS-blocked PDFs)
        for (const candidateProxy of proxyCandidates) {
          attemptPlans.push({
            url: candidateProxy,
            disableAutoFetch: false,
            disableStream: false,
            disableRange: false,
            rangeChunkSize: 1024 * 1024,
            withFonts: true,
          });
        }
      } else if (proxyCandidates.length > 1) {
        for (let i = 1; i < proxyCandidates.length; i++) {
          attemptPlans.push({
            url: proxyCandidates[i],
            disableAutoFetch: false,
            disableStream: false,
            disableRange: false,
            rangeChunkSize: 1024 * 1024,
            withFonts: true,
          });
        }
      }

      // Direct non-Range fallback (works directly for drive.usercontent.google.com which sends Access-Control-Allow-Origin: *)
      attemptPlans.push({
        url,
        disableAutoFetch: true,
        disableStream: true,
        disableRange: true,
        withFonts: true,
      });

      // Finally try proxied URL with non-Range fallback and without external CDN fontOpts
      for (const candidateProxy of proxyCandidates) {
        attemptPlans.push({
          url: candidateProxy,
          disableAutoFetch: true,
          disableStream: true,
          disableRange: true,
          withFonts: true,
        });
        attemptPlans.push({
          url: candidateProxy,
          disableAutoFetch: true,
          disableStream: true,
          disableRange: true,
          withFonts: false,
        });
      }

      for (const plan of attemptPlans) {
        try {
          configurePdfWorker();
          const retryTask = pdfjsLib.getDocument({
            url: plan.url,
            ...(plan.withFonts ? fontOpts : {}),
            disableAutoFetch: plan.disableAutoFetch,
            disableStream: plan.disableStream,
            disableRange: plan.disableRange,
            ...(plan.rangeChunkSize ? { rangeChunkSize: plan.rangeChunkSize } : {}),
          });
          const pdfDocument = await retryTask.promise;
          persistDocumentOfflineInBackground(pdfDocument, url, _metadata);
          cacheActiveDocument(url, pdfDocument);
          return pdfDocument;
        } catch (retryErr) {
          console.warn("PDF fallback attempt failed:", plan.url.slice(0, 60), retryErr?.name, retryErr?.message);
        }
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

export function prefetchPdf(_url) {
  // Lightweight no-op to avoid background worker contention before reader opens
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

/**
 * Extracts ONLY the real, authentic embedded outline (Table of Contents) from a PDF.js document.
 * If the PDF does not contain an embedded outline, returns an empty array [] (never fabricates fake chapters).
 */
export async function extractRealPdfOutline(pdfDoc) {
  if (!pdfDoc || typeof pdfDoc.getOutline !== "function") return [];
  try {
    const rawOutline = await pdfDoc.getOutline();
    if (!Array.isArray(rawOutline) || rawOutline.length === 0) return [];

    const walk = async (items) => {
      const result = [];
      for (const it of items) {
        if (!it) continue;
        const cleanTitle = String(it.title || "")
          .replace(/\s+/g, " ")
          .trim();
        if (!cleanTitle) continue;

        let pageNumber = null;
        try {
          if (it.dest) {
            let dest = it.dest;
            if (typeof dest === "string") {
              dest = await pdfDoc.getDestination(dest);
            }
            if (Array.isArray(dest) && dest[0] != null) {
              if (typeof dest[0] === "number") {
                pageNumber = dest[0] + 1;
              } else {
                const idx = await pdfDoc.getPageIndex(dest[0]);
                if (typeof idx === "number" && idx >= 0) {
                  pageNumber = idx + 1;
                }
              }
            }
          }
        } catch {}

        const children =
          Array.isArray(it.items) && it.items.length > 0
            ? await walk(it.items)
            : [];

        if (!pageNumber && children.length > 0 && children[0]?.pageNumber) {
          pageNumber = children[0].pageNumber;
        }

        if (pageNumber || children.length > 0) {
          result.push({
            title: cleanTitle,
            pageNumber: pageNumber || null,
            items: children,
          });
        }
      }
      return result;
    };

    const normalized = await walk(rawOutline);
    return Array.isArray(normalized) ? normalized : [];
  } catch {
    return [];
  }
}

/**
 * Inspects a local PDF File or ArrayBuffer when adding/uploading a book
 * to extract its real page count (numPages) and authentic original outline (toc).
 * Returns { numPages: number, outline: Array } — outline is [] if no real TOC is embedded.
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
      }, 4500);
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

  return t.pdfErrOpenFailed;
}