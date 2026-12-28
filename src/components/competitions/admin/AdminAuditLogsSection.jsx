import { useEffect, useState } from "react";
import { Search } from "lucide-react";
import { toast } from "sonner";
import { competitionsApi, formatArabicDate, ROLE_LABELS } from "@/lib/competitionsApi";

export default function AdminAuditLogsSection() {
  const [items, setItems] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, totalPages: 1, total: 0 });
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    const t = setTimeout(() => {
      setLoading(true);
      competitionsApi.admin
        .listAuditLogs({ search, page, limit: 25 })
        .then((res) => {
          if (!active) return;
          setItems(res.items || []);
          setPagination(res.pagination || { page: 1, totalPages: 1, total: 0 });
        })
        .catch((err) => {
          if (active) toast.error(err.message || "تعذر تحميل سجل العمليات");
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }, 150);
    return () => {
      active = false;
      clearTimeout(t);
    };
  }, [search, page]);

  return (
    <div className="space-y-4">
      <div className="relative max-w-md">
        <Search className="w-4 h-4 text-muted-foreground absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="search"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
          placeholder="بحث في السجل بالمنفذ أو التفاصيل..."
          className="w-full h-9 pr-9 pl-3 rounded-lg border border-border bg-background text-xs"
        />
      </div>

      {loading ? (
        <div className="h-44 rounded-xl border border-border bg-muted/40 animate-pulse" />
      ) : items.length === 0 ? (
        <div className="p-8 rounded-xl border border-border bg-card text-center text-xs text-muted-foreground">
          لا توجد عمليات مسجلة بعد.
        </div>
      ) : (
        <div className="rounded-xl border border-border bg-card overflow-x-auto">
          <table className="w-full text-right text-xs">
            <thead className="bg-muted/40 border-b border-border text-muted-foreground">
              <tr>
                <th className="py-3 px-3 font-bold">المنفّذ / الدور</th>
                <th className="py-3 px-3 font-bold">العملية</th>
                <th className="py-3 px-3 font-bold">التفاصيل</th>
                <th className="py-3 px-3 font-bold">الوقت</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {items.map((l) => (
                <tr key={l.id}>
                  <td className="py-2.5 px-3">
                    <p className="font-mono text-[11px]" dir="ltr">
                      {l.actorEmail}
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      {ROLE_LABELS[l.actorRole] || l.actorRole}
                    </p>
                  </td>
                  <td className="py-2.5 px-3 font-mono text-[11px] whitespace-nowrap" dir="ltr">
                    {l.action}
                  </td>
                  <td className="py-2.5 px-3">{l.details}</td>
                  <td className="py-2.5 px-3 whitespace-nowrap tabular-nums text-muted-foreground">
                    {formatArabicDate(l.createdAt, true)}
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
    </div>
  );
}
