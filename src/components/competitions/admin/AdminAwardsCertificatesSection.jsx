import { useEffect, useState } from "react";
import { Award, FileCheck2, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { competitionsApi, formatArabicDate } from "@/lib/competitionsApi";

export default function AdminAwardsCertificatesSection({
  competitions = [],
  canManageAwards = false,
  canIssueCert = false,
  canRevokeCert = false,
}) {
  const [awards, setAwards] = useState([]);
  const [certs, setCerts] = useState([]);
  const [regs, setRegs] = useState([]);
  const [awardForm, setAwardForm] = useState({
    competitionId: competitions[0]?.id || "",
    title: "",
    rankLabel: "المركز الأول",
    rankOrder: 1,
    maxWinners: 1,
    description: "",
  });
  const [certForm, setCertForm] = useState({
    registrationId: "",
    kind: "participation",
    awardTitle: "",
    rank: "",
  });

  const load = async () => {
    try {
      const [a, c, r] = await Promise.all([
        competitionsApi.admin.listAwards(),
        competitionsApi.admin.listCertificates({ limit: 50 }),
        competitionsApi.admin.listRegistrations({ limit: 100 }),
      ]);
      setAwards(a.items || []);
      setCerts(c.items || []);
      setRegs(r.items || []);
    } catch (err) {
      toast.error(err.message || "تعذر تحميل الجوائز والشهادات");
    }
  };

  useEffect(() => {
    load();
  }, []);

  const createAward = async (e) => {
    e.preventDefault();
    try {
      await competitionsApi.admin.createAward(awardForm);
      toast.success("تمت إضافة الجائزة");
      setAwardForm((p) => ({ ...p, title: "", description: "" }));
      load();
    } catch (err) {
      toast.error(err.message || "تعذر إضافة الجائزة");
    }
  };

  const assignWinner = async (awardId, registrationId) => {
    if (!registrationId) return;
    try {
      await competitionsApi.admin.assignWinner(awardId, { registrationId });
      toast.success("تم تعيين الفائز وإشعاره");
      load();
    } catch (err) {
      toast.error(err.message || "تعذر تعيين الفائز");
    }
  };

  const deleteAward = async (id) => {
    try {
      await competitionsApi.admin.deleteAward(id);
      toast.success("تم حذف الجائزة");
      load();
    } catch (err) {
      toast.error(err.message || "تعذر حذف الجائزة");
    }
  };

  const issueCert = async (e) => {
    e.preventDefault();
    try {
      const res = await competitionsApi.admin.issueCertificate({
        ...certForm,
        rank: certForm.rank ? Number(certForm.rank) : null,
      });
      toast.success(`تم إصدار الشهادة برمز: ${res.certificate?.code}`);
      setCertForm({ registrationId: "", kind: "participation", awardTitle: "", rank: "" });
      load();
    } catch (err) {
      toast.error(err.message || "تعذر إصدار الشهادة");
    }
  };

  const revokeCert = async (id) => {
    try {
      await competitionsApi.admin.revokeCertificate(id, "إلغاء إداري");
      toast.success("تم إلغاء الشهادة");
      load();
    } catch (err) {
      toast.error(err.message || "تعذر إلغاء الشهادة");
    }
  };

  return (
    <div className="space-y-6">
      {canManageAwards && (
        <form onSubmit={createAward} className="rounded-xl border border-border bg-card p-5 space-y-4">
          <h3 className="text-sm font-extrabold flex items-center gap-2">
            <Award className="w-4 h-4 text-primary" />
            إضافة جائزة جديدة
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <select
              required
              value={awardForm.competitionId}
              onChange={(e) => setAwardForm({ ...awardForm, competitionId: e.target.value })}
              className="h-9 px-2.5 rounded-lg border border-border bg-background text-xs"
            >
              <option value="">اختر المسابقة...</option>
              {competitions.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
            <input
              required
              placeholder="عنوان الجائزة"
              value={awardForm.title}
              onChange={(e) => setAwardForm({ ...awardForm, title: e.target.value })}
              className="h-9 px-3 rounded-lg border border-border bg-background text-xs"
            />
            <input
              placeholder="المركز (مثال: المركز الأول)"
              value={awardForm.rankLabel}
              onChange={(e) => setAwardForm({ ...awardForm, rankLabel: e.target.value })}
              className="h-9 px-3 rounded-lg border border-border bg-background text-xs"
            />
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-bold"
            >
              <Plus className="w-3.5 h-3.5" />
              إضافة الجائزة
            </button>
          </div>
        </form>
      )}

      {/* Awards List */}
      <div className="space-y-3">
        <h3 className="text-sm font-bold">الجوائز المسجلة ({awards.length})</h3>
        {awards.length === 0 ? (
          <p className="text-xs text-muted-foreground p-6 rounded-xl border border-border bg-card text-center">
            لا توجد جوائز مسجلة حالياً.
          </p>
        ) : (
          awards.map((a) => {
            const compRegs = regs.filter(
              (r) => r.competitionId === a.competitionId && r.status !== "cancelled"
            );
            return (
              <div key={a.id} className="p-4 rounded-xl border border-border bg-card space-y-2 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-bold text-foreground">
                      {a.title} · <span className="text-primary">{a.rankLabel}</span>
                    </p>
                    <p className="text-muted-foreground">{a.competitionTitle}</p>
                  </div>
                  {canManageAwards && (
                    <button
                      type="button"
                      onClick={() => deleteAward(a.id)}
                      className="w-8 h-8 rounded-lg border border-rose-500/30 text-rose-600 flex items-center justify-center"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                {a.winners?.length > 0 && (
                  <p className="text-foreground">
                    الفائزون: {a.winners.map((w) => w.displayName).join("، ")}
                  </p>
                )}
                {canManageAwards && compRegs.length > 0 && (
                  <select
                    defaultValue=""
                    onChange={(e) => {
                      assignWinner(a.id, e.target.value);
                      e.target.value = "";
                    }}
                    className="h-8 px-2 rounded-lg border border-border bg-background text-[11px]"
                  >
                    <option value="">تعيين فائز من المسجلين...</option>
                    {compRegs.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.displayName} ({r.userEmail})
                      </option>
                    ))}
                  </select>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Certificates */}
      {canIssueCert && (
        <form onSubmit={issueCert} className="rounded-xl border border-border bg-card p-5 space-y-4">
          <h3 className="text-sm font-extrabold flex items-center gap-2">
            <FileCheck2 className="w-4 h-4 text-primary" />
            إصدار شهادة مشاركة أو فوز
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <select
              required
              value={certForm.registrationId}
              onChange={(e) => setCertForm({ ...certForm, registrationId: e.target.value })}
              className="h-9 px-2.5 rounded-lg border border-border bg-background text-xs md:col-span-2"
            >
              <option value="">اختر المشارك...</option>
              {regs
                .filter((r) => r.status !== "cancelled")
                .map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.displayName} — {r.competitionTitle}
                  </option>
                ))}
            </select>
            <select
              value={certForm.kind}
              onChange={(e) => setCertForm({ ...certForm, kind: e.target.value })}
              className="h-9 px-2.5 rounded-lg border border-border bg-background text-xs"
            >
              <option value="participation">شهادة مشاركة</option>
              <option value="winner">شهادة فوز وتكريم</option>
            </select>
            <input
              placeholder="عنوان الجائزة (اختياري)"
              value={certForm.awardTitle}
              onChange={(e) => setCertForm({ ...certForm, awardTitle: e.target.value })}
              className="h-9 px-3 rounded-lg border border-border bg-background text-xs"
            />
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              className="px-5 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-bold"
            >
              إصدار الشهادة
            </button>
          </div>
        </form>
      )}

      <div className="rounded-xl border border-border bg-card overflow-x-auto">
        <table className="w-full text-right text-xs">
          <thead className="bg-muted/40 border-b border-border text-muted-foreground">
            <tr>
              <th className="py-3 px-3 font-bold">الرمز</th>
              <th className="py-3 px-3 font-bold">المستفيد</th>
              <th className="py-3 px-3 font-bold">المسابقة</th>
              <th className="py-3 px-3 font-bold">التاريخ</th>
              <th className="py-3 px-3 font-bold">الحالة</th>
              {canRevokeCert && <th className="py-3 px-3 font-bold">إجراء</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-border/70">
            {certs.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-6 text-center text-muted-foreground">
                  لا توجد شهادات صادرة بعد.
                </td>
              </tr>
            ) : (
              certs.map((c) => (
                <tr key={c.id}>
                  <td className="py-2.5 px-3 font-mono text-[11px]" dir="ltr">
                    {c.code}
                  </td>
                  <td className="py-2.5 px-3 font-bold">{c.recipientName}</td>
                  <td className="py-2.5 px-3">{c.competitionTitle}</td>
                  <td className="py-2.5 px-3 tabular-nums text-muted-foreground">
                    {formatArabicDate(c.issuedAt)}
                  </td>
                  <td className="py-2.5 px-3 font-bold">
                    {c.revoked ? (
                      <span className="text-rose-600">ملغاة</span>
                    ) : (
                      <span className="text-emerald-600">صالحة</span>
                    )}
                  </td>
                  {canRevokeCert && (
                    <td className="py-2.5 px-3">
                      {!c.revoked && (
                        <button
                          type="button"
                          onClick={() => revokeCert(c.id)}
                          className="text-xs font-bold text-rose-600 hover:underline"
                        >
                          إلغاء
                        </button>
                      )}
                    </td>
                  )}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
