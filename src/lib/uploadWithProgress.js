import { apiUrl, getAuthHeaders } from "@/lib/apiBase";
import { appClient } from "@/api/appClient";

/**
 * Uploads a file with real-time progress tracking using the independent server/Firebase pipeline.
 * Replaces the legacy Base44 Core.UploadFile XHR endpoint.
 *
 * @param {File} file - The file to upload
 * @param {(percent: number, loadedMB: number, totalMB: number, speedMBs: number, etaSec: number) => void} onProgress - progress callback
 * @returns {Promise<string>} file_url
 */
export function uploadFileWithProgress(file, onProgress) {
  if (!file) {
    return Promise.reject(new Error("No file provided"));
  }

  const isPdf = file.type === "application/pdf" || file.name?.toLowerCase().endsWith(".pdf");
  if (!isPdf) {
    return appClient.integrations.Core.UploadFile({
      file,
      onProgress: ({ percent, loaded, total }) => {
        if (onProgress && total) {
          onProgress(
            percent || 0,
            ((loaded || 0) / (1024 * 1024)).toFixed(1),
            (total / (1024 * 1024)).toFixed(1),
            0,
            0
          );
        }
      },
    }).then((res) => {
      const url = res?.file_url || res?.url || "";
      if (!url) throw new Error("Upload failed: missing file URL");
      return url;
    });
  }

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const fileId = `pdf_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const endpoint = apiUrl(`/api/upload-pdf?fileId=${encodeURIComponent(fileId)}`);
    const startTime = Date.now();

    xhr.upload.addEventListener("progress", (e) => {
      if (e.lengthComputable && onProgress) {
        const percent = Math.round((e.loaded / e.total) * 100);
        const loadedMB = (e.loaded / (1024 * 1024)).toFixed(1);
        const totalMB = (e.total / (1024 * 1024)).toFixed(1);
        const elapsedSec = (Date.now() - startTime) / 1000;
        const speedMBs = elapsedSec > 0 ? e.loaded / (1024 * 1024) / elapsedSec : 0;
        const remainingBytes = e.total - e.loaded;
        const etaSec = speedMBs > 0 ? remainingBytes / (1024 * 1024) / speedMBs : 0;
        onProgress(percent, loadedMB, totalMB, speedMBs, etaSec);
      }
    });

    xhr.addEventListener("load", () => {
      try {
        const res = JSON.parse(xhr.responseText);
        if (xhr.status >= 200 && xhr.status < 300 && res?.ok && res?.fileId) {
          resolve(`firestore://book_files/${res.fileId}`);
        } else {
          reject(new Error(res?.error || `Upload failed (${xhr.status})`));
        }
      } catch {
        reject(new Error(`Upload failed (${xhr.status})`));
      }
    });

    xhr.addEventListener("error", () => reject(new Error("Network error during upload")));
    xhr.addEventListener("abort", () => reject(new Error("Upload cancelled")));

    xhr.open("POST", endpoint);
    const headers = getAuthHeaders({ "Content-Type": "application/pdf" });
    Object.entries(headers).forEach(([key, val]) => {
      if (val) xhr.setRequestHeader(key, val);
    });
    xhr.send(file);
  });
}