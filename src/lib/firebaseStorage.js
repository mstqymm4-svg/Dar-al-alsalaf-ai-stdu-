import {
  getStorage,
  ref,
  uploadBytesResumable,
  getDownloadURL,
  deleteObject,
} from "firebase/storage";
import { firebaseApp } from "@/lib/firebaseApp";
import firebaseConfig from "../../firebase-applet-config.json";

const MAX_STORAGE_PDF_BYTES = 150 * 1024 * 1024; // Matches storage.rules (150 MB)
const BUCKET_MISSING_CACHE_MS = 10 * 60 * 1000;

let storageInstance = null;
let _bucketMissingUntil = 0;

function getFirebaseStorage() {
  if (storageInstance) return storageInstance;
  const bucket = String(firebaseConfig?.storageBucket || "").trim();
  storageInstance = bucket
    ? getStorage(firebaseApp, bucket.startsWith("gs://") ? bucket : `gs://${bucket}`)
    : getStorage(firebaseApp);
  return storageInstance;
}

export function isFirebaseStorageUrl(url) {
  const s = String(url || "").trim();
  if (!s) return false;
  return (
    s.startsWith("https://firebasestorage.googleapis.com/") ||
    s.startsWith("gs://")
  );
}

export function extractStoragePathFromUrl(url) {
  const s = String(url || "").trim();
  if (!s) return "";
  if (s.startsWith("gs://")) {
    const withoutScheme = s.slice("gs://".length);
    const slashIdx = withoutScheme.indexOf("/");
    return slashIdx >= 0 ? withoutScheme.slice(slashIdx + 1) : "";
  }
  try {
    const parsed = new URL(s);
    if (parsed.hostname !== "firebasestorage.googleapis.com") return "";
    const match = parsed.pathname.match(/\/v0\/b\/[^/]+\/o\/(.+)/);
    return match ? decodeURIComponent(match[1]) : "";
  } catch {
    return "";
  }
}

export function isStorageBucketMissingError(err) {
  const code = String(err?.code || "").toLowerCase();
  const msg = String(err?.message || err || "").toLowerCase();
  const httpStatus = Number(err?.serverResponse?.status || err?.customData?.serverStatus || 0);
  return (
    code === "storage/bucket-not-found" ||
    code === "storage/project-not-found" ||
    code === "storage/bucket-unavailable" ||
    code === "storage/retry-limit-exceeded" ||
    httpStatus === 404 ||
    msg.includes("bucket-not-found") ||
    msg.includes("not found") ||
    msg.includes("404") ||
    (code === "storage/unknown" && !isStorageAuthError(err))
  );
}

export function isStorageAuthError(err) {
  const code = String(err?.code || "").toLowerCase();
  return (
    code === "storage/unauthorized" ||
    code === "storage/unauthenticated"
  );
}

/**
 * Upload a validated PDF file to Firebase Storage under `books/<fileId>.pdf`
 * and return its public HTTPS download URL so Firestore only stores book metadata + URL.
 */
export async function uploadPdfToFirebaseStorage(file, { fileId, bytes, onProgress } = {}) {
  const totalSize = bytes instanceof Uint8Array ? bytes.byteLength : Number(file?.size || 0);
  if (totalSize < 64) {
    throw new Error("ملف PDF فارغ أو تالف");
  }
  if (totalSize > MAX_STORAGE_PDF_BYTES) {
    throw new Error("حجم ملف PDF يتجاوز الحد المسموح في Firebase Storage (150 ميجابايت)");
  }
  const headBytes =
    bytes instanceof Uint8Array
      ? bytes.subarray(0, 5)
      : new Uint8Array(await file.slice(0, 64).arrayBuffer());
  const header = String.fromCharCode(headBytes[0], headBytes[1], headBytes[2], headBytes[3], headBytes[4]);
  if (header !== "%PDF-") {
    throw new Error("الملف المرفوع ليس ملف PDF صالحاً (%PDF-)");
  }

  if (_bucketMissingUntil > Date.now()) {
    const cachedErr = new Error("Firebase Storage bucket is not enabled (cached).");
    cachedErr.code = "storage/bucket-unavailable";
    throw cachedErr;
  }

  const cleanId = String(fileId || `pdf_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`)
    .replace(/[^a-zA-Z0-9_-]/g, "_")
    .replace(/\.pdf$/i, "");
  const storagePath = `books/${cleanId}.pdf`;
  const storage = getFirebaseStorage();
  const fileRef = ref(storage, storagePath);

  const uploadSource = bytes instanceof Uint8Array ? bytes : file;
  const task = uploadBytesResumable(fileRef, uploadSource, {
    contentType: "application/pdf",
    cacheControl: "public, max-age=31536000",
  });

  await new Promise((resolve, reject) => {
    let settled = false;
    const finishErr = (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutId);
      if (isStorageBucketMissingError(err)) {
        _bucketMissingUntil = Date.now() + BUCKET_MISSING_CACHE_MS;
      }
      reject(err);
    };
    const timeoutId = setTimeout(() => {
      try { task.cancel(); } catch {}
      const timeoutErr = new Error("Firebase Storage upload timed out or bucket unavailable.");
      timeoutErr.code = "storage/bucket-unavailable";
      finishErr(timeoutErr);
    }, 10000);

    task.on(
      "state_changed",
      (snapshot) => {
        if (snapshot.bytesTransferred > 0) {
          clearTimeout(timeoutId);
        }
        if (onProgress && snapshot.totalBytes > 0) {
          const percent = Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100);
          onProgress({
            percent: Math.min(99, Math.max(1, percent)),
            loaded: snapshot.bytesTransferred,
            total: snapshot.totalBytes,
            speedText: "جاري الرفع إلى Firebase Storage...",
          });
        }
      },
      (err) => finishErr(err),
      () => {
        if (settled) return;
        settled = true;
        clearTimeout(timeoutId);
        resolve();
      }
    );
  });

  const downloadUrl = await getDownloadURL(task.snapshot.ref);
  return {
    downloadUrl,
    storagePath,
    fileId: cleanId,
    size: totalSize,
  };
}

/**
 * Delete a PDF stored in Firebase Storage by its download URL or `gs://` URL.
 */
export async function deletePdfFromFirebaseStorage(pdfUrl) {
  const storagePath = extractStoragePathFromUrl(pdfUrl);
  if (!storagePath) return false;
  try {
    const storage = getFirebaseStorage();
    await deleteObject(ref(storage, storagePath));
    return true;
  } catch (err) {
    const code = String(err?.code || "").toLowerCase();
    if (code === "storage/object-not-found") return true;
    return false;
  }
}
