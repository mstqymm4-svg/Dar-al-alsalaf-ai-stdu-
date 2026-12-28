import { useEffect, useState } from "react";
import { Check, QrCode, Search, UserX } from "lucide-react";
import { toast } from "sonner";
import {
  ATTENDANCE_STATUS_LABELS,
  competitionsApi,
  formatArabicDate,
} from "@/lib/competitionsApi";

export default function AdminAttendanceSection({
  initialCompetitionId = "",
  competitions = [],
  canMark = false,
  canQr = false,
}) {
  const inPersonComps = competitions.filter((c) => c.mode === "in_person");
  const [competitionId, setCompetitionId] = useState(
    initialCompetitionId || inPersonComps[0]?.id || ""
  );
  const [rows, setRows] = useState([]);
  const [summary, setSummary] = useState({ approved: 0, present: 0, absent: 0, pending: 0 });
  const [search, setSearch] = useState("");
  const [qrInput, setQrInput] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (initialCompetitionId) setCompetitionId(initialCompetitionId);
    else if (!competitionId && inPersonComps[0]?.id) setCompetitionId(inPersonComps[0].id);
  }, [initialCompetitionId, inPersonComps.length]);

  const load = async () => {
    if (!competitionId) {
      setRows([]);
      return;
    }
    setLoading(true);
    try {
      const res = await competitionsApi.admin.getAttendance({ competitionId, search });
      setRows(res.items || []);
      setSummary(res.summary || { approved: 0, present: 0, absent: 0, pending: 0 });
    } catch (err) {
      toast.error(err.message || "تعذر تحميل كشف الحضور");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const t = setTimeout(load, 160);
    return () => clearTimeout(t);
  }, [competitionId, search]);

  const mark = async (registrationId, status) => {
    try {
      await competitionsApi.admin.markAttendance({ registrationId, status });
      toast.success(status === "present" ? "تم تأكيد الحضور" : "تم تسجيل الغياب");
      load();
    } catch (err) {
      toast.error(err.message || "تعذر تسجيل الحالة");
    }
  };

  const verifyQr = async (e) => {
    e.preventDefault();
    if (!competitionId || !qrInput.trim()) return;
    try {
      const res = await competitionsApi.admin.checkInQr(competitionId, qrInput.trim());
      toast.success(
        res.alreadyPresent
          ? `تم تأكيد حضور ${res.participantName} مسبقاً`
          : `تم تأكيد حضور ${res.participantName} عبر QR بنجاح`
      );
      setQrInput("");
      load();
    } catch (err) {
      toast.error(err.message || "تعذر التحقق من رمز QR");
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <select
          value={competitionId}
          onChange={(e) => setCompetitionId(e.target.value)}
          className="h-9 px-3 rounded-lg border border-border bg-background text-xs min-w-[220px]"
        >
          <option value="">اختر مسابقة حضورية...</option>
          {inPersonComps.map((c) => (
            <option key={c.id} value={c.id}>
              {c.title}
            </option>
          ))}
        </select>

        <div className="relative flex-1 min-w-[180px]">
          <Search className="w-4 h-4 text-muted-foreground absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="بحث بالاسم أو رمز التذكرة..."
            className="w-full h-9 pr-9 pl-3 rounded-lg border border-border bg-background text-xs"
          />
        </div>
      </div>

      {canQr && competitionId && (
        <form
          onSubmit={verifyQr}
          className="p-4 rounded-xl border border-border bg-card flex flex-wrap items-center gap-3"
        >
          <QrCode className="w-5 h-5 text-primary shrink-0" />
          <input
            type="text"
            dir="ltr"
            value={qrInput}
            onChange={(e) => setQrInput(e.target.value)}
            placeholder="CHK-XXXXXX-XXXXXX-XXXXXX"
            className="flex-1 min-w-[200px] h-9 px-3 rounded-lg border border-border bg-background text-xs font-mono"
          />
          <button
            type="submit"
            className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-bold whitespace-nowrap"
          >
            التحقق وتأكيد الحضور (QR)
          </button>
        </form>
      )}

      {competitionId && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div className="p-3 rounded-xl border border-border bg-card">
            <span className="text-muted-foreground">المعتمدون</span>
            <p className="text-lg font-extrabold tabular-nums">{summary.approved}</p>
          </div>
          <div className="p-3 rounded-xl border border-border bg-card">
            <span className="text-muted-foreground">الحاضرون</span>
            <p className="text-lg font-extrabold tabular-nums text-emerald-600">{summary.present}</p>
          </div>
          <div className="p-3 rounded-xl border border-border bg-card">
            <span className="text-muted-foreground">الغائبون</span>
            <p className="text-lg font-extrabold tabular-nums text-rose-600">{summary.absent}</p>
          </div>
          <div className="p-3 rounded-xl border border-border bg-card">
            <span className="text-muted-foreground">بانتظار التسجيل</span>
            <p className="text-lg font-extrabold tabular-nums">{summary.pending}</p>
          </div>
        </div>
      )}

      {!competitionId ? (
        <div className="p-10 rounded-xl border border-border bg-card text-center text-sm text-muted-foreground">
          اختر مسابقة حضورية لإدارة كشف الحضور والتحقق من التذاكر.
        </div>
      ) : loading ? (
        <div className="h-40 rounded-xl border border-border bg-muted/40 animate-pulse" />
      ) : rows.length === 0 ? (
        <div className="p-10 rounded-xl border border-border bg-card text-center text-sm text-muted-foreground">
          لا يوجد مشاركون معتمدون في هذه المسابقة حتى الآن.
        </div>
      ) : (
        <div className="rounded-xl border border-border bg-card overflow-x-auto">
          <table className="w-full text-right text-xs">
            <thead className="bg-muted/40 border-b border-border text-muted-foreground">
              <tr>
                <th className="py-3 px-3 font-bold">المشارك</th>
                <th className="py-3 px-3 font-bold">رمز التذكرة</th>
                <th className="py-3 px-3 font-bold">الحالة</th>
                <th className="py-3 px-3 font-bold">وقت التسجيل / المشرف</th>
                {canMark && <th className="py-3 px-3 font-bold">إجراء</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {rows.map((r) => (
                <tr key={r.registrationId}>
                  <td className="py-3 px-3">
                    <p className="font-bold text-foreground">{r.displayName}</p>
                    <p className="text-[11px] text-muted-foreground">{r.city || "—"}</p>
                  </td>
                  <td className="py-3 px-3 font-mono text-[11px]" dir="ltr">
                    {r.checkInCode}
                  </td>
                  <td className="py-3 px-3 whitespace-nowrap font-bold">
                    {r.attendanceStatus
                      ? `${ATTENDANCE_STATUS_LABELS[r.attendanceStatus]}${
                          r.method === "qr" ? " (QR)" : ""
                        }`
                      : "لم يُسجّل"}
                  </td>
                  <td className="py-3 px-3 text-[11px] text-muted-foreground">
                    {r.checkedInAt
                      ? `${formatArabicDate(r.checkedInAt, true)} · ${r.supervisorName || ""}`
                      : "—"}
                  </td>
                  {canMark && (
                    <td className="py-3 px-3 whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => mark(r.registrationId, "present")}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-emerald-500/40 text-emerald-600 font-bold hover:bg-emerald-500/10"
                        >
                          <Check className="w-3.5 h-3.5" />
                          حاضر
                        </button>
                        <button
                          type="button"
                          onClick={() => mark(r.registrationId, "absent")}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-500/40 text-rose-600 font-bold hover:bg-rose-500/10"
                        >
                          <UserX className="w-3.5 h-3.5" />
                          غائب
                        </button>
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
