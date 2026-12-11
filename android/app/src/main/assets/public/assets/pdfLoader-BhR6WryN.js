import { _ as __webpack_exports__getDocument, a as __webpack_exports__GlobalWorkerOptions, p as pdfWorkerUrl } from "./vendor-pdf-O0qT2I8z.js";
import { bk as generateWaswasaPdfArrayBuffer, bl as repairTruncatedPdfBuffer, bm as findCachedPdfForBook, bn as isLikelyPdfBuffer, bo as cachePdf, bp as getCurrentT, bq as getApiCandidateUrls, br as fetchFirestorePdfBuffer, $ as apiUrl, aW as getAuthHeaders, l as addDownloadedBookId, e as getAccountEmail } from "./index-CeqlJ7fh.js";
import "./vendor-motion-Twd3POF1.js";
import "./vendor-icons-DzZG1Lhe.js";
import "./vendor-firebase-eDa9uAq2.js";
function configurePdfWorker() {
  try {
    __webpack_exports__GlobalWorkerOptions.workerPort = null;
  } catch {
  }
  try {
    __webpack_exports__GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
  } catch {
    try {
      __webpack_exports__GlobalWorkerOptions.workerSrc = new URL("/assets/pdf.worker.min-yatZIOMy.mjs", import.meta.url).toString();
    } catch {
    }
  }
}
configurePdfWorker();
const syncedServerFileIds = /* @__PURE__ */ new Set();
function syncCachedPdfToServerIfMissing(url, buffer) {
  if (!url || !url.startsWith("firestore://book_files/") || !buffer || buffer.byteLength < 100) {
    return;
  }
  const authHeaders = getAuthHeaders();
  if (!authHeaders["X-Session-Token"]) return;
  const fileId = url.replace("firestore://book_files/", "").split("/")[0].trim();
  if (!fileId || syncedServerFileIds.has(fileId)) return;
  syncedServerFileIds.add(fileId);
  const bytesCopy = buffer.slice(0);
  (async () => {
    const checkUrls = getApiCandidateUrls(`/api/book-pdf/${encodeURIComponent(fileId)}`);
    let existsOnServer = false;
    for (const checkUrl of checkUrls) {
      try {
        const headResp = await fetch(checkUrl, { method: "HEAD" });
        if (headResp.ok) {
          existsOnServer = true;
          break;
        }
      } catch {
      }
    }
    if (existsOnServer) return;
    for (const uploadUrl of getApiCandidateUrls(`/api/upload-pdf?fileId=${encodeURIComponent(fileId)}`)) {
      try {
        const res = await fetch(uploadUrl, {
          method: "POST",
          headers: getAuthHeaders({ "Content-Type": "application/pdf" }),
          body: bytesCopy
        });
        if (res.ok) break;
      } catch {
      }
    }
  })().catch(() => {
  });
}
const activeDocuments = /* @__PURE__ */ new Map();
const pageTextCache = /* @__PURE__ */ new Map();
const MAX_ACTIVE_DOCS = 3;
function persistDocumentOfflineInBackground(pdfDocument, url, metadata = {}) {
  if (!pdfDocument || !url) return;
  pdfDocument.getData().then((uint8) => {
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
  }).catch(() => {
  });
}
async function loadPdfDocument(rawUrl, _metadata = {}) {
  const url = String(rawUrl || "").trim();
  if (url && activeDocuments.has(url)) {
    const cachedDoc = activeDocuments.get(url);
    if (cachedDoc && typeof cachedDoc.numPages === "number") {
      activeDocuments.delete(url);
      activeDocuments.set(url, cachedDoc);
      return cachedDoc;
    }
    activeDocuments.delete(url);
  }
  let loadingTask;
  let source = "remote";
  let loadedRawBuffer = null;
  const online = typeof navigator === "undefined" ? true : navigator.onLine;
  const fontOpts = online ? {
    cMapUrl: "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/cmaps/",
    cMapPacked: true,
    standardFontDataUrl: "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/standard_fonts/"
  } : {};
  if (url.startsWith("daraltawhid://")) {
    const genBuf = await generateWaswasaPdfArrayBuffer();
    loadedRawBuffer = genBuf.slice(0);
    loadingTask = __webpack_exports__getDocument({
      data: genBuf,
      ...fontOpts
    });
    source = "cache";
  }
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
    loadingTask = __webpack_exports__getDocument({
      data: repaired,
      ...fontOpts
    });
    source = "cache";
  }
  try {
    if (!loadingTask) {
      const cachedRecord = await findCachedPdfForBook({
        url,
        bookId: _metadata?.bookId,
        title: _metadata?.title
      });
      if (cachedRecord && cachedRecord.buffer) {
        let dataBuffer = cachedRecord.buffer instanceof ArrayBuffer ? cachedRecord.buffer.slice(0) : await cachedRecord.buffer.arrayBuffer?.();
        if (dataBuffer && dataBuffer.byteLength > 0 && isLikelyPdfBuffer(dataBuffer)) {
          const u8 = new Uint8Array(dataBuffer);
          const tail = new TextDecoder("latin1").decode(u8.subarray(Math.max(0, u8.length - 4096)));
          const isBlankSinglePageStub = tail.includes("%DAR_REPAIR_START%") && tail.includes("/MediaBox [0 0 595 842] /Resources << >> >>") && /\/Count\s+1\s*>>/.test(tail);
          if (!isBlankSinglePageStub) {
            const repaired = await repairTruncatedPdfBuffer(dataBuffer);
            if (repaired.byteLength !== dataBuffer.byteLength) {
              cachePdf(url, repaired, _metadata?.bookId || url, cachedRecord.title || _metadata?.title || "book.pdf").catch(() => {
              });
            }
            dataBuffer = repaired;
            loadedRawBuffer = dataBuffer.slice(0);
            syncCachedPdfToServerIfMissing(url, loadedRawBuffer);
            loadingTask = __webpack_exports__getDocument({
              data: dataBuffer,
              ...fontOpts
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
  if (!loadingTask && url.startsWith("firestore://book_files/")) {
    const fileId = url.replace("firestore://book_files/", "").split("/")[0].trim();
    if (!loadingTask && fileId) {
      const cleanTitle = String(_metadata?.title || "").replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, "").replace(/\.pdf$/i, "").trim();
      const querySuffix = cleanTitle ? `?title=${encodeURIComponent(cleanTitle)}` : "";
      const candidateUrls = getApiCandidateUrls(`/api/book-pdf/${encodeURIComponent(fileId)}${querySuffix}`);
      for (const diskUrl of candidateUrls) {
        const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
        const timer = controller ? setTimeout(() => controller.abort(), 8e3) : null;
        try {
          const localResp = await fetch(diskUrl, {
            signal: controller ? controller.signal : void 0
          });
          if (timer) clearTimeout(timer);
          if (localResp.ok) {
            const ct = (localResp.headers.get("content-type") || "").toLowerCase();
            if (ct.includes("text/html")) continue;
            const localBuf = await localResp.arrayBuffer();
            if (localBuf && localBuf.byteLength > 100 && isLikelyPdfBuffer(localBuf)) {
              const repaired = await repairTruncatedPdfBuffer(localBuf);
              loadedRawBuffer = repaired.slice(0);
              loadingTask = __webpack_exports__getDocument({
                data: repaired,
                ...fontOpts
              });
              source = "local-server";
              break;
            }
          }
        } catch {
          if (timer) clearTimeout(timer);
        }
      }
    }
    if (!loadingTask) {
      const cloudBuffer = await fetchFirestorePdfBuffer(url, void 0, _metadata);
      loadedRawBuffer = cloudBuffer.slice(0);
      loadingTask = __webpack_exports__getDocument({
        data: cloudBuffer,
        ...fontOpts
      });
      source = "cloud-firestore";
    }
  }
  if (!loadingTask) {
    loadingTask = __webpack_exports__getDocument({
      url,
      ...fontOpts,
      disableAutoFetch: false,
      disableStream: false,
      disableRange: false,
      rangeChunkSize: 65536 * 4
      // 256KB chunks for fast initial page render
    });
  }
  try {
    const pdfDocument = await loadingTask.promise;
    if (source !== "cache") {
      persistDocumentOfflineInBackground(pdfDocument, url, _metadata);
    }
    if (activeDocuments.size >= MAX_ACTIVE_DOCS) {
      const oldestKey = activeDocuments.keys().next().value;
      const oldestDoc = activeDocuments.get(oldestKey);
      activeDocuments.delete(oldestKey);
      evictPageTextForDoc(oldestDoc);
      try {
        oldestDoc.destroy();
      } catch {
      }
    }
    activeDocuments.set(url, pdfDocument);
    return pdfDocument;
  } catch (error) {
    if (loadedRawBuffer && loadedRawBuffer.byteLength > 0) {
      try {
        configurePdfWorker();
        const plainRetryTask = __webpack_exports__getDocument({
          data: loadedRawBuffer.slice(0),
          disableFontFace: false
        });
        const pdfDocument = await plainRetryTask.promise;
        if (source !== "cache") {
          persistDocumentOfflineInBackground(pdfDocument, url, _metadata);
        }
        if (url) {
          activeDocuments.set(url, pdfDocument);
        }
        return pdfDocument;
      } catch {
      }
      try {
        const forceRepaired = await repairTruncatedPdfBuffer(loadedRawBuffer, { force: true });
        const retryTask = __webpack_exports__getDocument({
          data: forceRepaired.slice(0)
        });
        const pdfDocument = await retryTask.promise;
        if (url) {
          cachePdf(url, forceRepaired, _metadata?.bookId || url, _metadata?.title || "book.pdf").catch(() => {
          });
          activeDocuments.set(url, pdfDocument);
        }
        return pdfDocument;
      } catch {
      }
    }
    if (source === "remote" && /^https?:\/\//i.test(url)) {
      try {
        const fallbackTask = __webpack_exports__getDocument({
          url,
          ...fontOpts,
          disableAutoFetch: true,
          disableStream: true,
          disableRange: true
        });
        const pdfDocument = await fallbackTask.promise;
        persistDocumentOfflineInBackground(pdfDocument, url, _metadata);
        activeDocuments.set(url, pdfDocument);
        return pdfDocument;
      } catch {
        try {
          const proxiedUrl = apiUrl(`/api/proxy-image?url=${encodeURIComponent(url)}`);
          const proxyTask = __webpack_exports__getDocument({
            url: proxiedUrl,
            ...fontOpts,
            disableAutoFetch: true,
            disableStream: true,
            disableRange: true
          });
          const pdfDocument = await proxyTask.promise;
          persistDocumentOfflineInBackground(pdfDocument, url, _metadata);
          activeDocuments.set(url, pdfDocument);
          return pdfDocument;
        } catch {
        }
      }
    }
    console.warn("PDF Load Warning:", error?.message || error);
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
async function extractPageText(pdf, pageNum) {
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
    const text = (content?.items || []).map((item) => item?.str || "").join(" ").replace(/\s+/g, " ").trim();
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
function prefetchPdf(_url) {
}
async function extractRealPdfOutline(pdfDoc) {
  if (!pdfDoc || typeof pdfDoc.getOutline !== "function") return [];
  try {
    const rawOutline = await pdfDoc.getOutline();
    if (!Array.isArray(rawOutline) || rawOutline.length === 0) return [];
    const walk = async (items) => {
      const result = [];
      for (const it of items) {
        if (!it) continue;
        const cleanTitle = String(it.title || "").replace(/\s+/g, " ").trim();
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
        } catch {
        }
        const children = Array.isArray(it.items) && it.items.length > 0 ? await walk(it.items) : [];
        if (!pageNumber && children.length > 0 && children[0]?.pageNumber) {
          pageNumber = children[0].pageNumber;
        }
        if (pageNumber || children.length > 0) {
          result.push({
            title: cleanTitle,
            pageNumber: pageNumber || null,
            items: children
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
async function inspectPdfFileForBook(fileOrBuffer) {
  if (!fileOrBuffer) return { numPages: 0, outline: [] };
  let tempDoc = null;
  let timer = null;
  try {
    const inspectPromise = (async () => {
      const arrayBuffer = fileOrBuffer instanceof ArrayBuffer ? fileOrBuffer.slice(0) : typeof fileOrBuffer.arrayBuffer === "function" ? await fileOrBuffer.arrayBuffer() : null;
      if (!arrayBuffer) return { numPages: 0, outline: [] };
      const task = __webpack_exports__getDocument({
        data: arrayBuffer,
        disableAutoFetch: true,
        disableStream: true
      });
      tempDoc = await task.promise;
      const numPages = Number(tempDoc?.numPages || 0);
      const outline = await extractRealPdfOutline(tempDoc);
      return {
        numPages,
        outline: Array.isArray(outline) ? outline : []
      };
    })();
    const timeoutPromise = new Promise((resolve) => {
      timer = setTimeout(() => resolve({ numPages: 0, outline: [] }), 4e3);
    });
    return await Promise.race([inspectPromise, timeoutPromise]);
  } catch {
    return { numPages: 0, outline: [] };
  } finally {
    if (timer) clearTimeout(timer);
    if (tempDoc) {
      try {
        tempDoc.destroy();
      } catch {
      }
    }
  }
}
function getArabicPdfErrorMessage(error) {
  const t = getCurrentT();
  if (!error) return t.pdfErrUnknown;
  const msg = (error.message || "").toLowerCase();
  const name = (error.name || "").toLowerCase();
  if (name === "invalidpdferror" || msg.includes("invalid pdf")) {
    return t.pdfErrInvalid;
  }
  if (name === "missingpdferror" || msg.includes("missing pdf") || msg.includes("404")) {
    return t.pdfErrMissing;
  }
  if (name === "unexpectedresponseexception" || msg.includes("network") || msg.includes("failed to fetch") || msg.includes("cors")) {
    return t.pdfErrNetwork;
  }
  if (name === "passwordexception" || msg.includes("password")) {
    return t.pdfErrPassword;
  }
  return t.pdfErrOpenFailed;
}
export {
  extractPageText,
  extractRealPdfOutline,
  inspectPdfFileForBook,
  loadPdfDocument,
  prefetchPdf
};
