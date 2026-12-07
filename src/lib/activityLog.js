/**
 * activityLog — Aggregates real user activity across DAR AL TAWHID:
 * - Books opened / read (from dat_reader_position::* and lastpage_* / lastts_*)
 * - Videos watched (from dau_watched_* and dau_watched_ts_*)
 * - Items added to favorites (from book favorites & video favorites)
 * - Files downloaded for offline reading (from dau_downloads_*)
 */
import { entities } from "@/lib/dataSource";
import { getFavoriteIds } from "@/lib/offlineSync";
import {
  getDownloadedBookIds,
  getVideoFavIds,
  getWatchedVideoIds,
} from "@/lib/activeUser";

/**
 * Get the list of unique book IDs that the user has opened or read.
 */
export function getReadBookIds() {
  const readMap = new Map(); // bookId -> { page, totalPages, timestamp }
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key) continue;

      if (key.startsWith("dat_reader_position::")) {
        const raw = localStorage.getItem(key);
        if (!raw) continue;
        const parsed = JSON.parse(raw);
        const bookId = parsed?.bookId || key.replace("dat_reader_position::", "");
        if (bookId && (parsed?.page > 0 || parsed?.progressPercent > 0)) {
          readMap.set(String(bookId), {
            bookId: String(bookId),
            page: Number(parsed.page || 1),
            totalPages: Number(parsed.totalPages || 0),
            timestamp: Number(parsed.updatedAt || Date.now()),
          });
        }
      } else if (key.startsWith("lastpage_")) {
        const bookId = key.replace("lastpage_", "");
        const page = parseInt(localStorage.getItem(key) || "0", 10);
        if (bookId && page > 0 && !readMap.has(String(bookId))) {
          const ts = parseInt(localStorage.getItem(`lastts_${bookId}`) || "0", 10) || Date.now() - 3600000;
          readMap.set(String(bookId), {
            bookId: String(bookId),
            page,
            totalPages: 0,
            timestamp: ts,
          });
        }
      }
    }
  } catch {}
  return Array.from(readMap.values()).sort((a, b) => b.timestamp - a.timestamp);
}

/**
 * Aggregate real user stats and recent activity items sorted by timestamp (newest first).
 */
export async function loadUserActivityReport(email) {
  const effectiveEmail = email || "guest@local";
  let allBooks = [];
  let allVideos = [];

  try {
    const [bList, vList] = await Promise.all([
      entities.Book.list().catch(() => []),
      entities.Video.list().catch(() => []),
    ]);
    allBooks = Array.isArray(bList) ? bList : [];
    allVideos = Array.isArray(vList) ? vList : [];
  } catch {}

  const booksById = new Map(allBooks.map((b) => [String(b.id), b]));
  const videosById = new Map(allVideos.map((v) => [String(v.id), v]));

  // 1. Books read
  const readEntries = getReadBookIds();
  const validReadEntries = readEntries.filter((entry) => booksById.has(String(entry.bookId)));

  // 2. Favorites (Books + Videos)
  let bookFavIds = [];
  try {
    bookFavIds = await getFavoriteIds(effectiveEmail);
  } catch {}
  const videoFavIds = getVideoFavIds(effectiveEmail);
  const validBookFavs = bookFavIds.filter((id) => booksById.has(String(id)));
  const validVideoFavs = videoFavIds.filter((id) => videosById.has(String(id)));
  const totalFavoritesCount = validBookFavs.length + validVideoFavs.length;

  // 3. Videos watched
  const watchedIds = getWatchedVideoIds(effectiveEmail);
  const validWatchedIds = watchedIds.filter((id) => videosById.has(String(id)));

  // 4. Downloads
  const downloadedIds = getDownloadedBookIds(effectiveEmail);
  const validDownloadedIds = downloadedIds.filter((id) => booksById.has(String(id)));

  // Build Recent Activity list from real user actions
  const activities = [];

  for (const entry of validReadEntries) {
    const book = booksById.get(String(entry.bookId));
    if (!book) continue;
    activities.push({
      id: `read_${entry.bookId}`,
      type: "book_read",
      title: book.title || "Book",
      subtitle: book.author || "",
      meta: entry.page ? `p. ${entry.page}` : "",
      timestamp: entry.timestamp || Date.now(),
      targetPath: `/read?id=${encodeURIComponent(book.id)}`,
    });
  }

  for (let idx = 0; idx < validWatchedIds.length; idx++) {
    const vidId = validWatchedIds[idx];
    const video = videosById.get(String(vidId));
    if (!video) continue;
    let ts = 0;
    try {
      ts = parseInt(localStorage.getItem(`dau_watched_ts_${vidId}`) || "0", 10);
    } catch {}
    if (!ts) ts = Date.now() - (validWatchedIds.length - idx) * 60000;
    activities.push({
      id: `watch_${vidId}`,
      type: "video_watched",
      title: video.title || "Video",
      subtitle: video.speaker || video.category || "",
      meta: "",
      timestamp: ts,
      targetPath: `/videos?id=${encodeURIComponent(video.id)}`,
    });
  }

  for (let idx = 0; idx < validBookFavs.length; idx++) {
    const bId = validBookFavs[idx];
    const book = booksById.get(String(bId));
    if (!book) continue;
    activities.push({
      id: `fav_book_${bId}`,
      type: "favorited",
      title: book.title || "Book",
      subtitle: book.author || "",
      meta: "Book",
      timestamp: Date.now() - (validBookFavs.length - idx) * 120000,
      targetPath: `/book/${encodeURIComponent(book.id)}`,
    });
  }

  for (let idx = 0; idx < validVideoFavs.length; idx++) {
    const vId = validVideoFavs[idx];
    const video = videosById.get(String(vId));
    if (!video) continue;
    activities.push({
      id: `fav_video_${vId}`,
      type: "favorited",
      title: video.title || "Video",
      subtitle: video.speaker || "",
      meta: "Video",
      timestamp: Date.now() - (validVideoFavs.length - idx) * 150000,
      targetPath: `/videos?id=${encodeURIComponent(video.id)}`,
    });
  }

  for (let idx = 0; idx < validDownloadedIds.length; idx++) {
    const bId = validDownloadedIds[idx];
    const book = booksById.get(String(bId));
    if (!book) continue;
    activities.push({
      id: `dl_book_${bId}`,
      type: "downloaded",
      title: book.title || "Book",
      subtitle: book.author || "",
      meta: "Offline PDF",
      timestamp: Date.now() - (validDownloadedIds.length - idx) * 180000,
      targetPath: `/read?id=${encodeURIComponent(book.id)}`,
    });
  }

  activities.sort((a, b) => b.timestamp - a.timestamp);

  return {
    stats: {
      booksRead: validReadEntries.length,
      favorites: totalFavoritesCount,
      videosWatched: validWatchedIds.length,
      downloads: validDownloadedIds.length,
    },
    activities,
  };
}
