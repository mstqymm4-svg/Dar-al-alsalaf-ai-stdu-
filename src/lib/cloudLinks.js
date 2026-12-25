/**
 * Smart Cloud Link Normalizer (Google Drive, Dropbox, Archive.org, OneDrive, Direct CDN)
 * Converts share links pasted by admins into direct streamable/downloadable URLs
 * for PDF books, MP4/WebM videos, fonts, and images — 100% free with zero extra config.
 */

export function normalizeCloudAssetUrl(rawUrl, kind = "auto") {
  const input = String(rawUrl || "").trim();
  if (!input || !/^https?:\/\//i.test(input)) return input;

  try {
    const parsed = new URL(input);
    const host = parsed.hostname.toLowerCase();

    // 1. Google Drive share URLs:
    // - https://drive.google.com/file/d/<FILE_ID>/view?usp=sharing
    // - https://drive.google.com/open?id=<FILE_ID>
    // - https://drive.google.com/uc?id=<FILE_ID>&export=download
    if (host === "drive.google.com" || host === "docs.google.com") {
      const pathMatch = parsed.pathname.match(/\/file\/d\/([a-zA-Z0-9_-]{10,})/);
      const queryId = parsed.searchParams.get("id");
      const fileId = (pathMatch && pathMatch[1]) || (queryId && /^[a-zA-Z0-9_-]{10,}$/.test(queryId) ? queryId : "");
      if (fileId) {
        if (kind === "image") {
          return `https://drive.google.com/thumbnail?id=${encodeURIComponent(fileId)}&sz=w1600`;
        }
        return `https://drive.usercontent.google.com/download?id=${encodeURIComponent(fileId)}&export=download&confirm=t`;
      }
    }

    // 2. Dropbox share links: convert ?dl=0 or missing raw param to ?raw=1
    if (host === "www.dropbox.com" || host === "dropbox.com") {
      parsed.searchParams.delete("dl");
      parsed.searchParams.set("raw", "1");
      return parsed.toString();
    }

    // 3. Archive.org: if user pasted a /details/<identifier> page for a single file? Keep as-is unless /download/
    // (direct archive.org/download/... links already stream cleanly).
  } catch {
    return input;
  }

  return input;
}

export function isMultipartManifestUrl(rawUrl) {
  const s = String(rawUrl || "").trim().toLowerCase();
  if (!s) return false;
  return s.includes(".darmanifest.json");
}

export function isExternalCloudHost(rawUrl) {
  try {
    const host = new URL(String(rawUrl || "").trim()).hostname.toLowerCase();
    return (
      host === "drive.google.com" ||
      host.endsWith(".googleusercontent.com") ||
      host.endsWith(".dropboxusercontent.com") ||
      host === "www.dropbox.com" ||
      host === "dropbox.com" ||
      host === "archive.org" ||
      host.endsWith(".archive.org") ||
      host.endsWith(".supabase.co") ||
      host.endsWith(".supabase.in") ||
      host === "github.com" ||
      host.endsWith(".githubusercontent.com") ||
      host === "firebasestorage.googleapis.com" ||
      host === "storage.googleapis.com"
    );
  } catch {
    return false;
  }
}
