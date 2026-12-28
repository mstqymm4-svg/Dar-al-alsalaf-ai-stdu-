import { useEffect, useState } from "react";
import { toast } from "sonner";
import { competitionsApi, MODE_LABELS, STATUS_LABELS } from "@/lib/competitionsApi";

export default function AdminReportsSection() {
  const [mode, setMode] = useState("");
  const [status, setStatus] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    competitionsApi.admin
      .getReports({ mode, status, from, to })
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err) => {
        if (active) toast.error(err.message || "تعذر تحميل التقارير");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [mode, status, from, to]);

  const t = data?.totals || {};
  const cmp = data?.comparison || { remote: {}, inPerson: {} };

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 p-4 rounded-xl border border-border bg-card text-xs">
        <select
          value={mode}
          onChange={(e) => setMode(e.target.value)}
          className="h-9 px-2.5 rounded-lg border border-border bg-background"
        >
          <option value="">كل الأنواع</option>
          <option value="in_person">حضوري</option>
          <option value="remote">عن بُعد</option>
        </select>
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          className="h-9 px-2.5 rounded-lg border border-border bg-background"
        >
          <option value="">كل الحالات</option>
          {Object.entries(STATUS_LABELS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <input
          type="date"
          value={from}
          onChange={(e) => setFrom(e.target.value)}
          className="h-9 px-2.5 rounded-lg border border-border bg-background"
          aria-label="من تاريخ"
        />
        <input
          type="date"
          value={to}
          onChange={(e) => setTo(e.target.value)}
          className="h-9 px-2.5 rounded-lg border border-border bg-background"
          aria-label="إلى تاريخ"
        />
      </div>

      {loading ? (
        <div className="h-44 rounded-xl border border-border bg-muted/40 animate-pulse" />
      ) : (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-4 rounded-xl border border-border bg-card">
              <div className="text-xs text-muted-foreground">المسابقات</div>
              <div className="text-2xl font-extrabold tabular-nums">{t.competitions ?? 0}</div>
            </div>
            <div className="p-4 rounded-xl border border-border bg-card">
              <div className="text-xs text-muted-foreground">التسجيلات</div>
              <div className="text-2xl font-extrabold tabular-nums">{t.registrations ?? 0}</div>
            </div>
            <div className="p-4 rounded-xl border border-border bg-card">
              <div className="text-xs text-muted-foreground">نسبة الحضور</div>
              <div className="text-2xl font-extrabold tabular-nums text-emerald-600">
                {t.attendancePercent ?? 0}%
              </div>
            </div>
            <div className="p-4 rounded-xl border border-border bg-card">
              <div className="text-xs text-muted-foreground">نسبة الغياب</div>
              <div className="text-2xl font-extrabold tabular-nums text-rose-600">
                {t.absencePercent ?? 0}%
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-5 rounded-xl border border-border bg-card space-y-3 text-xs">
              <h3 className="text-sm font-bold">مقارنة عن بُعد مقابل حضوري</h3>
              <div className="flex justify-between py-2 border-b border-border/70">
                <span>مسابقات عن بُعد</span>
                <span className="font-bold tabular-nums">
                  {cmp.remote?.competitions ?? 0} · {cmp.remote?.registrations ?? 0} تسجيل
                </span>
              </div>
              <div className="flex justify-between py-2">
                <span>مسابقات حضورية</span>
                <span className="font-bold tabular-nums">
                  {cmp.inPerson?.competitions ?? 0} · {cmp.inPerson?.registrations ?? 0} تسجيل
                </span>
              </div>
            </div>

            <div className="p-5 rounded-xl border border-border bg-card space-y-3 text-xs">
              <h3 className="text-sm font-bold">أكثر المواقع نشاطاً</h3>
              {!data?.topVenues?.length ? (
                <p className="text-muted-foreground">لا توجد بيانات مواقع حضورية بعد.</p>
              ) : (
                <div className="divide-y divide-border/70">
                  {data.topVenues.map((v, i) => (
                    <div key={`${v.name}-${i}`} className="py-2 flex justify-between gap-2">
                      <span className="truncate font-semibold">
                        {v.name} — {v.city}
                      </span>
                      <span className="tabular-nums text-muted-foreground whitespace-nowrap">
                        {v.competitions} مسابقة · {v.registrations} تسجيل
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {data?.competitionPerformance?.length > 0 && (
            <div className="rounded-xl border border-border bg-card overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead className="bg-muted/40 border-b border-border text-muted-foreground">
                  <tr>
                    <th className="py-3 px-3 font-bold">المسابقة</th>
                    <th className="py-3 px-3 font-bold">النوع</th>
                    <th className="py-3 px-3 font-bold">التسجيلات</th>
                    <th className="py-3 px-3 font-bold">المقبولون</th>
                    <th className="py-3 px-3 font-bold">الحضور</th>
                    <th className="py-3 px-3 font-bold">النسبة</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/70">
                  {data.competitionPerformance.map((p) => (
                    <tr key={p.id}>
                      <td className="py-2.5 px-3 font-bold">{p.title}</td>
                      <td className="py-2.5 px-3">{MODE_LABELS[p.mode]}</td>
                      <td className="py-2.5 px-3 tabular-nums">{p.registrations}</td>
                      <td className="py-2.5 px-3 tabular-nums">{p.approved}</td>
                      <td className="py-2.5 px-3 tabular-nums">
                        {p.present} / {p.present + p.absent}
                      </td>
                      <td className="py-2.5 px-3 tabular-nums font-bold">
                        {p.attendancePercent}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}
