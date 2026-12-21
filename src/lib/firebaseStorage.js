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

let storageInstance = null;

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
    httpStatus === 404 ||
    msg.includes("bucket-not-found") ||
    msg.includes("404") ||
    (code === "storage/unknown" && msg.includes("not found"))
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
  const payload = bytes instanceof Uint8Array ? bytes : new Uint8Array(await file.arrayBuffer());
  if (payload.byteLength < 64) {
    throw new Error("ملف PDF فارغ أو تالف");
  }
  if (payload.byteLength > MAX_STORAGE_PDF_BYTES) {
    throw new Error("حجم ملف PDF يتجاوز الحد المسموح في Firebase Storage (150 ميجابايت)");
  }
  const header = String.fromCharCode(payload[0], payload[1], payload[2], payload[3], payload[4]);
  if (header !== "%PDF-") {
    throw new Error("الملف المرفوع ليس ملف PDF صالحاً (%PDF-)");
  }

  const cleanId = String(fileId || `pdf_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`)
    .replace(/[^a-zA-Z0-9_-]/g, "_")
    .replace(/\.pdf$/i, "");
  const storagePath = `books/${cleanId}.pdf`;
  const storage = getFirebaseStorage();
  const fileRef = ref(storage, storagePath);

  const task = uploadBytesResumable(fileRef, payload, {
    contentType: "application/pdf",
    cacheControl: "public, max-age=31536000",
  });

  await new Promise((resolve, reject) => {
    task.on(
      "state_changed",
      (snapshot) => {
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
      (err) => reject(err),
      () => resolve()
    );
  });

  const downloadUrl = await getDownloadURL(task.snapshot.ref);
  return {
    downloadUrl,
    storagePath,
    fileId: cleanId,
    size: payload.byteLength,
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
