import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  Archive,
  Edit,
  Eye,
  EyeOff,
  Laptop,
  MapPin,
  PauseCircle,
  PlayCircle,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import {
  competitionsApi,
  formatArabicDate,
  MODE_LABELS,
  STATUS_LABELS,
} from "@/lib/competitionsApi";

const STATUS_STYLE = {
  registration_open: "text-emerald-600 dark:text-emerald-400",
  ongoing: "text-sky-600 dark:text-sky-400",
  published: "text-primary",
  registration_closed: "text-amber-600 dark:text-amber-400",
  draft: "text-muted-foreground",
  completed: "text-muted-foreground",
  cancelled: "text-rose-600 dark:text-rose-400",
  archived: "text-muted-foreground",
};

export default function AdminCompetitionsListSection({
  categories = [],
  canCreate = false,
  canEdit = false,
  canStatus = false,
  canDelete = false,
  onCreate,
  onEdit,
  onOpenAttendance,
  onOpenRegistrations,
  onDataChanged,
}) {
  const [items, setItems] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, totalPages: 1, total: 0 });
  const [page, setPage] = useState(1);
  const [mode, setMode] = useState("");
  const [status, setStatus] = useState("");
  const [category, setCategory] = useState("");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const load = async () => {
    setLoading(true);
    setError("");
    try {
      const res = await competitionsApi.admin.listCompetitions({
        mode,
        status,
        category,
        search,
        page,
        limit: 15,
      });
      setItems(res.items || []);
      setPagination(res.pagination || { page: 1, totalPages: 1, total: 0 });
    } catch (err) {
      setError(err.message || "تعذر تحميل المسابقات");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const t = setTimeout(load, 140);
    return () => clearTimeout(t);
  }, [mode, status, category, search, page]);

  const applyStatus = async (comp, nextStatus, label) => {
    setBusyId(comp.id);
    try {
      await competitionsApi.admin.updateStatus(comp.id, nextStatus);
      toast.success(label || "تم تحديث الحالة");
      await load();
      onDataChanged?.();
    } catch (err) {
      toast.error(err.message || "تعذر تحديث الحالة");
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (comp, actionMode = "delete") => {
    setDeleteBusy(true);
    try {
      const res = await competitionsApi.admin.deleteCompetition(comp.id, actionMode);
      toast.success(actionMode === "archive" || res.archived ? "تمت الأرشفة" : "تم الحذف");
      setDeleteTarget(null);
      await load();
      onDataChanged?.();
    } catch (err) {
      toast.error(err.message || "تعذر تنفيذ العملية");
    } finally {
      setDeleteBusy(false);
    }
  };

  const targetRelations = deleteTarget?.relationCounts || {
    registrations: 0,
    attendance: 0,
    awards: 0,
    certificates: 0,
  };
  const hasLinkedData =
    targetRelations.registrations +
      targetRelations.attendance +
      targetRelations.awards +
      targetRelations.certificates >
    0;

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center rounded-lg border border-border bg-muted/40 p-1">
            {[
              { id: "", label: "الكل" },
              { id: "in_person", label: "حضوري", icon: MapPin },
              { id: "remote", label: "عن بُعد", icon: Laptop },
            ].map((m) => {
              const Icon = m.icon;
              const active = mode === m.id;
              return (
                <button
                  key={m.id || "all"}
                  type="button"
                  onClick={() => {
                    setMode(m.id);
                    setPage(1);
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-bold transition-colors whitespace-nowrap ${
                    active
                      ? "bg-background text-foreground shadow-sm border border-border/70"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {Icon && <Icon className="w-3.5 h-3.5" />}
                  {m.label}
                </button>
              );
            })}
          </div>

          {canCreate && (
            <button
              type="button"
              onClick={() => onCreate(mode || "in_person")}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-bold hover:opacity-95 whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              إضافة مسابقة
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-2">
          <div className="md:col-span-6 relative">
            <Search className="w-4 h-4 text-muted-foreground absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="بحث..."
              className="w-full h-9 pr-9 pl-3 rounded-lg border border-border bg-background text-xs"
            />
          </div>

          <div className="md:col-span-3">
            <select
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setPage(1);
              }}
              aria-label="الحالة"
              className="w-full h-9 px-2.5 rounded-lg border border-border bg-background text-xs"
            >
              <option value="">كل الحالات</option>
              {Object.entries(STATUS_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-3">
            <select
              value={category}
              onChange={(e) => {
                setCategory(e.target.value);
                setPage(1);
              }}
              aria-label="التصنيف"
              className="w-full h-9 px-2.5 rounded-lg border border-border bg-background text-xs"
            >
              <option value="">كل التصنيفات</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nameAr}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {error && (
        <div className="p-3.5 rounded-xl border border-rose-500/30 bg-rose-500/10 text-xs text-rose-700 dark:text-rose-300 flex items-center justify-between gap-2">
          <span>{error}</span>
          <button
            type="button"
            onClick={load}
            className="px-3 py-1 rounded-md border border-rose-500/40 font-bold"
          >
            إعادة
          </button>
        </div>
      )}

      {loading ? (
        <div className="h-48 rounded-xl border border-border bg-muted/40 animate-pulse" />
      ) : items.length === 0 ? (
        <div className="p-10 rounded-xl border border-border bg-card text-center space-y-3">
          <p className="text-sm font-bold text-foreground">لا توجد مسابقات</p>
          {canCreate && !search && !status && !category && (
            <button
              type="button"
              onClick={() => onCreate(mode || "in_person")}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-bold"
            >
              <Plus className="w-4 h-4" />
              إضافة مسابقة
            </button>
          )}
        </div>
      ) : (
        <div className="rounded-xl border border-border bg-card overflow-x-auto">
          <table className="w-full text-right text-xs">
            <thead className="bg-muted/40 border-b border-border text-muted-foreground">
              <tr>
                <th className="py-3 px-4 font-bold">المسابقة</th>
                <th className="py-3 px-3 font-bold">النوع</th>
                <th className="py-3 px-3 font-bold">المكان</th>
                <th className="py-3 px-3 font-bold">الموعد</th>
                <th className="py-3 px-3 font-bold">المسجلون</th>
                <th className="py-3 px-3 font-bold">الحالة</th>
                <th className="py-3 px-4 font-bold">إجراءات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {items.map((c) => {
                const isBusy = busyId === c.id;
                const isOpen = c.status === "registration_open";
                const isDraft = c.status === "draft";
                const isArchived = c.status === "archived";
                return (
                  <tr key={c.id} className="hover:bg-muted/20 transition-colors">
                    <td className="py-3 px-4 min-w-[190px]">
                      <p className="font-bold text-foreground">{c.title}</p>
                      <p className="text-[11px] text-muted-foreground">{c.categoryName}</p>
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap text-muted-foreground">
                      <span className="inline-flex items-center gap-1 font-semibold text-foreground">
                        {c.mode === "in_person" ? (
                          <MapPin className="w-3.5 h-3.5 text-primary" />
                        ) : (
                          <Laptop className="w-3.5 h-3.5 text-secondary" />
                        )}
                        {MODE_LABELS[c.mode]}
                      </span>
                    </td>
                    <td className="py-3 px-3 min-w-[140px] text-muted-foreground">
                      {c.mode === "in_person"
                        ? c.inPersonDetails
                          ? [c.inPersonDetails.venueName, c.inPersonDetails.city].filter(Boolean).join(" · ")
                          : "—"
                        : c.remoteDetails?.platform || "—"}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap tabular-nums text-muted-foreground">
                      {c.startAt ? formatArabicDate(c.startAt) : "—"}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap tabular-nums">
                      <div className="flex flex-col gap-0.5">
                        <button
                          type="button"
                          onClick={() => onOpenRegistrations?.(c.id)}
                          className="text-right text-primary font-bold hover:underline"
                        >
                          {c.registrationStats?.total ?? 0} تسجيل
                        </button>
                        {c.mode === "in_person" && (
                          <button
                            type="button"
                            onClick={() => onOpenAttendance?.(c.id)}
                            className="text-right text-[11px] text-emerald-600 dark:text-emerald-400 hover:underline"
                          >
                            {c.attendanceStats?.present ?? 0} حاضر
                          </button>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <span className={`font-bold ${STATUS_STYLE[c.status] || "text-foreground"}`}>
                        {STATUS_LABELS[c.status] || c.status}
                      </span>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <Link
                          to={`/competitions/${c.id}`}
                          title="معاينة"
                          className="w-8 h-8 rounded-lg border border-border flex items-center justify-center hover:bg-muted"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </Link>

                        {canEdit && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => onEdit(c)}
                            title="تعديل"
                            className="w-8 h-8 rounded-lg border border-border flex items-center justify-center hover:bg-muted disabled:opacity-40"
                          >
                            <Edit className="w-3.5 h-3.5" />
                          </button>
                        )}

                        {canStatus && !isArchived && (
                          <>
                            {isDraft ? (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => applyStatus(c, "published", "تم النشر")}
                                title="نشر"
                                className="w-8 h-8 rounded-lg border border-primary/40 text-primary flex items-center justify-center hover:bg-primary/10 disabled:opacity-40"
                              >
                                <PlayCircle className="w-3.5 h-3.5" />
                              </button>
                            ) : isOpen ? (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => applyStatus(c, "registration_closed", "تم إغلاق التسجيل")}
                                title="إغلاق التسجيل"
                                className="w-8 h-8 rounded-lg border border-amber-500/40 text-amber-600 flex items-center justify-center hover:bg-amber-500/10 disabled:opacity-40"
                              >
                                <PauseCircle className="w-3.5 h-3.5" />
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => applyStatus(c, "registration_open", "تم فتح التسجيل")}
                                title="فتح التسجيل"
                                className="w-8 h-8 rounded-lg border border-emerald-500/40 text-emerald-600 flex items-center justify-center hover:bg-emerald-500/10 disabled:opacity-40"
                              >
                                <PlayCircle className="w-3.5 h-3.5" />
                              </button>
                            )}

                            {!isDraft && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => applyStatus(c, "draft", "تم التحويل لمسودة")}
                                title="إلغاء النشر"
                                className="w-8 h-8 rounded-lg border border-border text-muted-foreground flex items-center justify-center hover:bg-muted disabled:opacity-40"
                              >
                                <EyeOff className="w-3.5 h-3.5" />
                              </button>
                            )}

                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => applyStatus(c, "archived", "تمت الأرشفة")}
                              title="أرشفة"
                              className="w-8 h-8 rounded-lg border border-border text-muted-foreground flex items-center justify-center hover:bg-muted disabled:opacity-40"
                            >
                              <Archive className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}

                        {canDelete && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => setDeleteTarget(c)}
                            title="حذف"
                            className="w-8 h-8 rounded-lg border border-rose-500/35 text-rose-600 flex items-center justify-center hover:bg-rose-500/10 disabled:opacity-40"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {pagination.totalPages > 1 && (
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span className="tabular-nums">
            {pagination.page} / {pagination.totalPages} ({pagination.total})
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="px-3 py-1.5 rounded-lg border border-border disabled:opacity-40"
            >
              السابق
            </button>
            <button
              type="button"
              disabled={page >= pagination.totalPages}
              onClick={() => setPage((p) => p + 1)}
              className="px-3 py-1.5 rounded-lg border border-border disabled:opacity-40"
            >
              التالي
            </button>
          </div>
        </div>
      )}

      {deleteTarget && (
        <div
          className="fixed inset-0 z-[95] bg-black/60 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => !deleteBusy && setDeleteTarget(null)}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-card border border-border p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-extrabold text-foreground">
              {hasLinkedData ? "أرشفة المسابقة" : "حذف المسابقة"}
            </h3>

            <p className="text-xs text-foreground font-semibold">{deleteTarget.title}</p>

            {hasLinkedData && (
              <p className="text-xs text-amber-700 dark:text-amber-300 tabular-nums">
                مرتبطة بسجلات ({targetRelations.registrations} تسجيل · {targetRelations.attendance} حضور ·{" "}
                {targetRelations.awards} جائزة · {targetRelations.certificates} شهادة)
              </p>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={deleteBusy}
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 rounded-lg border border-border text-xs font-bold hover:bg-muted disabled:opacity-50"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={deleteBusy}
                onClick={() => handleDelete(deleteTarget, "archive")}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-amber-600 text-white text-xs font-bold hover:opacity-95 disabled:opacity-50"
              >
                <Archive className="w-3.5 h-3.5" />
                أرشفة
              </button>
              {!hasLinkedData && (
                <button
                  type="button"
                  disabled={deleteBusy}
                  onClick={() => handleDelete(deleteTarget, "delete")}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-rose-600 text-white text-xs font-bold hover:opacity-95 disabled:opacity-50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  حذف
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
