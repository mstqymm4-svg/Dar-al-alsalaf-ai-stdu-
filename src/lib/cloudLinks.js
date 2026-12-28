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

    // 1. Google Drive / Docs / UserContent URLs:
    // - https://drive.google.com/file/d/<FILE_ID>/view?usp=sharing
    // - https://drive.google.com/file/u/0/d/<FILE_ID>/view
    // - https://drive.google.com/open?id=<FILE_ID>
    // - https://drive.google.com/uc?id=<FILE_ID>&export=download
    // - https://drive.usercontent.google.com/download?id=<FILE_ID>
    if (
      host === "drive.google.com" ||
      host === "docs.google.com" ||
      host === "drive.usercontent.google.com"
    ) {
      if (host === "docs.google.com" && /\/(document|presentation|spreadsheets)\/d\/([a-zA-Z0-9_-]{10,})/.test(parsed.pathname)) {
        const docMatch = parsed.pathname.match(/\/(document|presentation|spreadsheets)\/d\/([a-zA-Z0-9_-]{10,})/);
        if (docMatch && kind === "pdf") {
          return `https://docs.google.com/${docMatch[1]}/d/${encodeURIComponent(docMatch[2])}/export?format=pdf`;
        }
      }
      const pathMatch = parsed.pathname.match(/\/file\/(?:u\/\d+\/)?d\/([a-zA-Z0-9_-]{10,})|\/d\/([a-zA-Z0-9_-]{10,})/);
      const queryId = parsed.searchParams.get("id");
      const fileId = (pathMatch && (pathMatch[1] || pathMatch[2])) || (queryId && /^[a-zA-Z0-9_-]{10,}$/.test(queryId) ? queryId : "");
      if (fileId) {
        if (kind === "image") {
          return `https://drive.google.com/thumbnail?id=${encodeURIComponent(fileId)}&sz=w1600`;
        }
        const resourceKey = parsed.searchParams.get("resourcekey") || "";
        return `https://drive.usercontent.google.com/download?id=${encodeURIComponent(fileId)}&export=download&confirm=t${resourceKey ? `&resourcekey=${encodeURIComponent(resourceKey)}` : ""}`;
      }
    }

    // 2. Dropbox share links: convert ?dl=0 or missing raw param to ?raw=1
    if (host === "www.dropbox.com" || host === "dropbox.com") {
      parsed.searchParams.delete("dl");
      parsed.searchParams.set("raw", "1");
      return parsed.toString();
    }

    // 3. OneDrive / SharePoint links: append download=1 when viewing share pages
    if (host === "onedrive.live.com" || host.endsWith(".sharepoint.com")) {
      if (!parsed.searchParams.has("download")) {
        parsed.searchParams.set("download", "1");
      }
      return parsed.toString();
    }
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

export function shouldPreferPdfProxy(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl || "").trim());
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    // Already proxied or our own Render/Supabase/Firebase CORS-enabled hosts
    if (
      parsed.pathname.startsWith("/api/proxy-pdf") ||
      parsed.pathname.startsWith("/api/multipart-media") ||
      parsed.pathname.startsWith("/api/book-pdf") ||
      host.endsWith(".supabase.co") ||
      host.endsWith(".supabase.in") ||
      host === "firebasestorage.googleapis.com" ||
      host === "storage.googleapis.com"
    ) {
      return false;
    }
    return (
      host === "drive.google.com" ||
      host === "docs.google.com" ||
      host.endsWith(".googleusercontent.com") ||
      host === "www.dropbox.com" ||
      host === "dropbox.com" ||
      host.endsWith(".dropboxusercontent.com") ||
      host === "1drv.ms" ||
      host === "onedrive.live.com" ||
      host.endsWith(".sharepoint.com") ||
      host === "mediafire.com" ||
      host.endsWith(".mediafire.com") ||
      host === "mega.nz" ||
      host.endsWith(".mega.nz") ||
      host === "mega.io" ||
      host.endsWith(".mega.io") ||
      host === "mega.co.nz" ||
      host.endsWith(".mega.co.nz") ||
      host === "github.com" ||
      host.endsWith(".githubusercontent.com") ||
      host === "cloud.appwrite.io" ||
      host.endsWith(".appwrite.io")
    );
  } catch {
    return false;
  }
}

export function isExternalCloudHost(rawUrl) {
  try {
    const host = new URL(String(rawUrl || "").trim()).hostname.toLowerCase();
    return (
      host === "drive.google.com" ||
      host === "docs.google.com" ||
      host.endsWith(".googleusercontent.com") ||
      host.endsWith(".dropboxusercontent.com") ||
      host === "www.dropbox.com" ||
      host === "dropbox.com" ||
      host === "archive.org" ||
      host.endsWith(".archive.org") ||
      host === "1drv.ms" ||
      host === "onedrive.live.com" ||
      host.endsWith(".sharepoint.com") ||
      host.endsWith(".supabase.co") ||
      host.endsWith(".supabase.in") ||
      host === "github.com" ||
      host.endsWith(".githubusercontent.com") ||
      host === "cloud.appwrite.io" ||
      host.endsWith(".appwrite.io") ||
      host === "mega.nz" ||
      host.endsWith(".mega.nz") ||
      host === "mega.io" ||
      host.endsWith(".mega.io") ||
      host === "mega.co.nz" ||
      host.endsWith(".mega.co.nz") ||
      host === "firebasestorage.googleapis.com" ||
      host === "storage.googleapis.com"
    );
  } catch {
    return false;
  }
}
