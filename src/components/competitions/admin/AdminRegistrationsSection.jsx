import { useEffect, useState } from "react";
import { Check, History, Search, X } from "lucide-react";
import { toast } from "sonner";
import {
  competitionsApi,
  formatArabicDate,
  MODE_LABELS,
  REGISTRATION_STATUS_LABELS,
} from "@/lib/competitionsApi";

export default function AdminRegistrationsSection({
  initialCompetitionId = "",
  competitions = [],
  canReview = false,
}) {
  const [items, setItems] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, totalPages: 1, total: 0 });
  const [page, setPage] = useState(1);
  const [competitionId, setCompetitionId] = useState(initialCompetitionId);
  const [status, setStatus] = useState("");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [rejectModal, setRejectModal] = useState(null);
  const [rejectReason, setRejectReason] = useState("");
  const [historyModal, setHistoryModal] = useState(null);

  useEffect(() => {
    setCompetitionId(initialCompetitionId || "");
    setPage(1);
  }, [initialCompetitionId]);

  const load = async () => {
    setLoading(true);
    try {
      const res = await competitionsApi.admin.listRegistrations({
        competitionId,
        status,
        search,
        page,
        limit: 20,
      });
      setItems(res.items || []);
      setPagination(res.pagination || { page: 1, totalPages: 1, total: 0 });
    } catch (err) {
      toast.error(err.message || "تعذر تحميل قائمة التسجيلات");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const t = setTimeout(load, 160);
    return () => clearTimeout(t);
  }, [competitionId, status, search, page]);

  const review = async (id, nextStatus, reason = "") => {
    try {
      await competitionsApi.admin.reviewRegistration(id, nextStatus, reason);
      toast.success("تم تحديث حالة التسجيل");
      setRejectModal(null);
      setRejectReason("");
      load();
    } catch (err) {
      toast.error(err.message || "تعذر تحديث حالة التسجيل");
    }
  };

  const openHistory = async (userKey) => {
    try {
      const res = await competitionsApi.admin.getParticipantHistory(userKey);
      setHistoryModal(res);
    } catch (err) {
      toast.error(err.message || "تعذر تحميل سجل المشارك");
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-muted-foreground absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="بحث بالاسم، البريد، المدينة، أو الجوال..."
            className="w-full h-9 pr-9 pl-3 rounded-lg border border-border bg-background text-xs"
          />
        </div>
        <select
          value={competitionId}
          onChange={(e) => {
            setCompetitionId(e.target.value);
            setPage(1);
          }}
          className="h-9 px-2.5 rounded-lg border border-border bg-background text-xs max-w-[240px]"
        >
          <option value="">كل المسابقات</option>
          {competitions.map((c) => (
            <option key={c.id} value={c.id}>
              {c.title}
            </option>
          ))}
        </select>
        <select
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
          className="h-9 px-2.5 rounded-lg border border-border bg-background text-xs"
        >
          <option value="">كل الحالات</option>
          {Object.entries(REGISTRATION_STATUS_LABELS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </div>

      {loading ? (
        <div className="h-44 rounded-xl border border-border bg-muted/40 animate-pulse" />
      ) : items.length === 0 ? (
        <div className="p-10 rounded-xl border border-border bg-card text-center text-sm text-muted-foreground">
          لا توجد تسجيلات مطابقة.
        </div>
      ) : (
        <div className="rounded-xl border border-border bg-card overflow-x-auto">
          <table className="w-full text-right text-xs">
            <thead className="bg-muted/40 border-b border-border text-muted-foreground">
              <tr>
                <th className="py-3 px-3 font-bold">المشارك</th>
                <th className="py-3 px-3 font-bold">المسابقة</th>
                <th className="py-3 px-3 font-bold">الحالة</th>
                <th className="py-3 px-3 font-bold">تاريخ التسجيل</th>
                <th className="py-3 px-3 font-bold">إجراءات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {items.map((r) => (
                <tr key={r.id} className="hover:bg-muted/20">
                  <td className="py-3 px-3">
                    <p className="font-bold text-foreground">{r.displayName}</p>
                    <p className="text-[11px] text-muted-foreground" dir="ltr">
                      {r.userEmail}
                    </p>
                  </td>
                  <td className="py-3 px-3">
                    <p className="font-semibold text-foreground">{r.competitionTitle}</p>
                    <p className="text-[11px] text-muted-foreground">{MODE_LABELS[r.mode]}</p>
                  </td>
                  <td className="py-3 px-3 whitespace-nowrap">
                    <span className="font-bold">
                      {REGISTRATION_STATUS_LABELS[r.status] || r.status}
                    </span>
                    {r.rejectionReason && (
                      <p className="text-[10px] text-rose-600 max-w-[180px] truncate">
                        {r.rejectionReason}
                      </p>
                    )}
                  </td>
                  <td className="py-3 px-3 whitespace-nowrap tabular-nums text-muted-foreground">
                    {formatArabicDate(r.createdAt, true)}
                  </td>
                  <td className="py-3 px-3 whitespace-nowrap">
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openHistory(r.userKey)}
                        title="سجل المشارك"
                        className="w-8 h-8 rounded-lg border border-border flex items-center justify-center hover:bg-muted"
                      >
                        <History className="w-3.5 h-3.5" />
                      </button>
                      {canReview && r.status !== "approved" && (
                        <button
                          type="button"
                          onClick={() => review(r.id, "approved")}
                          title="قبول"
                          className="w-8 h-8 rounded-lg border border-emerald-500/40 text-emerald-600 flex items-center justify-center hover:bg-emerald-500/10"
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {canReview && r.status !== "rejected" && r.status !== "cancelled" && (
                        <button
                          type="button"
                          onClick={() => setRejectModal(r)}
                          title="رفض مع سبب"
                          className="w-8 h-8 rounded-lg border border-rose-500/40 text-rose-600 flex items-center justify-center hover:bg-rose-500/10"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {pagination.totalPages > 1 && (
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span className="tabular-nums">
            صفحة {pagination.page} من {pagination.totalPages} ({pagination.total})
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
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

      {rejectModal && (
        <div className="fixed inset-0 z-[95] bg-black/60 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-card border border-border p-5 space-y-3">
            <h3 className="text-sm font-extrabold">رفض طلب تسجيل {rejectModal.displayName}</h3>
            <textarea
              rows={3}
              required
              placeholder="اكتب سبب الرفض (مطلوب)..."
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              className="w-full p-3 rounded-lg border border-border bg-background text-xs"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setRejectModal(null);
                  setRejectReason("");
                }}
                className="px-3.5 py-2 rounded-lg border border-border text-xs font-bold"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={() => review(rejectModal.id, "rejected", rejectReason)}
                className="px-3.5 py-2 rounded-lg bg-rose-600 text-white text-xs font-bold"
              >
                تأكيد الرفض
              </button>
            </div>
          </div>
        </div>
      )}

      {historyModal && (
        <div
          className="fixed inset-0 z-[95] bg-black/60 flex items-center justify-center p-4"
          onClick={() => setHistoryModal(null)}
        >
          <div
            className="w-full max-w-lg rounded-2xl bg-card border border-border p-5 space-y-4 max-h-[80vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-extrabold">{historyModal.participant?.displayName}</h3>
                <p className="text-xs text-muted-foreground" dir="ltr">
                  {historyModal.participant?.email}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHistoryModal(null)}
                className="w-8 h-8 rounded-lg hover:bg-muted flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="divide-y divide-border/70 text-xs">
              {(historyModal.items || []).map((x) => (
                <div key={x.id} className="py-2.5 space-y-0.5">
                  <p className="font-bold">{x.competitionTitle}</p>
                  <p className="text-muted-foreground">
                    {REGISTRATION_STATUS_LABELS[x.status]} · {formatArabicDate(x.createdAt)}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
