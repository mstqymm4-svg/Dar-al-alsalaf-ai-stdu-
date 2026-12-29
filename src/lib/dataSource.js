/**
 * dataSource — unified data-access facade.
 *
 * Exposes an `entities` object with a consistent interface
 * (list / filter / get / create / update / delete) returning records
 * in the snake_case shape the app expects, backed by `src/api/appClient.js`
 * (Firebase + Express) with IndexedDB offline fallback via `offlineDB`.
 */
import { appClient } from "@/api/appClient";
import * as db from "@/lib/offlineDB";

const INDEPENDENT_API_ENABLED = false;

const localFallback = {
  Book: {
    list: async () => db.getCachedBooks(),
    filter: async (q) => {
      const all = await db.getCachedBooks();
      if (!q) return all;
      return all.filter((b) => {
        if (q.id && b.id !== q.id) return false;
        if (q.is_featured && !b.is_featured) return false;
        if (q.status && b.status !== q.status) return false;
        if (q.language && b.language !== q.language) return false;
        if (q.category && b.category !== q.category) return false;
        return true;
      });
    },
    get: async (id) => db.getCachedBook(id),
    create: async (p) => {
      const b = { ...p, id: p.id || `book_${Date.now()}`, created_date: new Date().toISOString(), updated_date: new Date().toISOString() };
      await db.cacheBooks([b]);
      return b;
    },
    update: async (id, p) => {
      const existing = (await db.getCachedBook(id)) || {};
      const updated = { ...existing, ...p, id, updated_date: new Date().toISOString() };
      await db.cacheBooks([updated]);
      return updated;
    },
    delete: async (id) => db.deleteCachedBook(id),
  },
  Video: {
    list: async () => db.getCachedVideos(),
    filter: async (q) => {
      const all = await db.getCachedVideos();
      if (!q) return all;
      return all.filter((v) => {
        if (q.visible !== undefined && v.visible !== q.visible) return false;
        if (q.is_featured && !v.is_featured) return false;
        if (q.category && v.category !== q.category) return false;
        return true;
      });
    },
    get: async (id) => (await db.getCachedVideos()).find((v) => v.id === id) || null,
    create: async (p) => {
      const v = { ...p, id: p.id || `video_${Date.now()}`, created_date: new Date().toISOString(), updated_date: new Date().toISOString() };
      await db.cacheVideos([v]);
      return v;
    },
    update: async (id, p) => {
      const all = await db.getCachedVideos();
      const existing = all.find((v) => v.id === id) || {};
      const updated = { ...existing, ...p, id, updated_date: new Date().toISOString() };
      await db.cacheVideos([updated]);
      return updated;
    },
    delete: async (id) => db.deleteCachedVideo(id),
  },
  VideoChannel: {
    list: async () => db.getCachedVideoChannels(),
    filter: async (q) => {
      const all = await db.getCachedVideoChannels();
      if (!q) return all;
      return all.filter((c) => q.visible === undefined || c.visible === q.visible);
    },
    get: async (id) => (await db.getCachedVideoChannels()).find((c) => c.id === id) || null,
    create: async (p) => {
      const c = { ...p, id: p.id || `channel_${Date.now()}`, created_date: new Date().toISOString(), updated_date: new Date().toISOString() };
      await db.cacheVideoChannels([c]);
      return c;
    },
    update: async (id, p) => {
      const all = await db.getCachedVideoChannels();
      const existing = all.find((c) => c.id === id) || {};
      const updated = { ...existing, ...p, id, updated_date: new Date().toISOString() };
      await db.cacheVideoChannels([updated]);
      return updated;
    },
    delete: async (id) => db.deleteCachedVideoChannel(id),
  },
  SocialChannel: {
    list: async () => db.getCachedSocialChannels(),
    filter: async (q) => {
      const all = await db.getCachedSocialChannels();
      if (!q) return all;
      return all.filter((c) => q.visible === undefined || c.visible === q.visible);
    },
    get: async (id) => (await db.getCachedSocialChannels()).find((c) => c.id === id) || null,
    create: async (p) => {
      const c = { ...p, id: p.id || `sc_${Date.now()}`, created_date: new Date().toISOString(), updated_date: new Date().toISOString() };
      await db.cacheSocialChannels([c]);
      return c;
    },
    update: async (id, p) => {
      const all = await db.getCachedSocialChannels();
      const existing = all.find((c) => c.id === id) || {};
      const updated = { ...existing, ...p, id, updated_date: new Date().toISOString() };
      await db.cacheSocialChannels([updated]);
      return updated;
    },
    delete: async (id) => db.deleteCachedSocialChannel(id),
  },
  AppSettings: {
    list: async () => db.getCachedSettings(),
    filter: async (q) => {
      const all = await db.getCachedSettings();
      if (q && q.setting_key) return all.filter((s) => s.setting_key === q.setting_key);
      return all;
    },
    get: async (key) => {
      const val = await db.getCachedSetting(key);
      return { id: key, setting_key: key, setting_value: val };
    },
    create: async (p) => {
      const s = { ...p, id: p.id || p.setting_key || `set_${Date.now()}`, updated_date: new Date().toISOString() };
      await db.cacheSettings([s]);
      return s;
    },
    update: async (id, p) => {
      const s = { ...p, setting_key: id, updated_date: new Date().toISOString() };
      await db.cacheSettings([s]);
      return s;
    },
    delete: async () => {},
  },
  Favorite: {
    list: async () => {
      const favs = await db.getLocalFavorites();
      return favs.map((f) => ({ id: f.bookId, book_id: f.bookId, user_email: f.userEmail || "" }));
    },
    filter: async (q) => {
      const all = await db.getLocalFavorites();
      let res = all;
      if (q && q.book_id) res = res.filter((f) => f.bookId === q.book_id);
      return res.map((f) => ({ id: f.bookId, book_id: f.bookId, user_email: f.userEmail || "" }));
    },
    create: async (p) => {
      await db.saveLocalFavorite(p.book_id, p.user_email || "");
      return { id: p.book_id, book_id: p.book_id, user_email: p.user_email || "" };
    },
    delete: async (id) => {
      await db.removeLocalFavorite(id);
    },
  },
  Author: {
    list: async () => [],
    filter: async () => [],
    get: async () => null,
    create: async (p) => p,
    update: async (_id, p) => p,
    delete: async () => {},
  },
  Category: {
    list: async () => [],
    filter: async () => [],
    get: async () => null,
    create: async (p) => p,
    update: async (_id, p) => p,
    delete: async () => {},
  },
};

const WRITE_OPS = new Set(["create", "update", "batchUpdate", "delete"]);

function createResilientEntities(primary, fallback) {
  return new Proxy(primary || {}, {
    get(target, modelName) {
      const priModel = target[modelName];
      const fbModel = fallback[modelName];
      if (!priModel) return fbModel || {};
      if (!fbModel) return priModel;

      return new Proxy(priModel, {
        get(mTarget, fnName) {
          const priFn = mTarget[fnName];
          const fbFn = fbModel[fnName];
          if (typeof priFn !== "function") return fbFn;
          return async (...args) => {
            const opName = String(fnName);
            const isOnline = typeof navigator === "undefined" || navigator.onLine !== false;
            // Instant offline read path: serve IndexedDB immediately without waiting for network timeouts
            if (!isOnline && !WRITE_OPS.has(opName) && typeof fbFn === "function") {
              return await fbFn.apply(fbModel, args);
            }
            try {
              return await priFn.apply(mTarget, args);
            } catch (err) {
              if (WRITE_OPS.has(opName) && isOnline) {
                throw err;
              }
              if (typeof fbFn === "function") {
                return await fbFn.apply(fbModel, args);
              }
              throw err;
            }
          };
        },
      });
    },
  });
}

const baseEntities = appClient?.entities || {};
export const entities = createResilientEntities(baseEntities, localFallback);

export { INDEPENDENT_API_ENABLED };