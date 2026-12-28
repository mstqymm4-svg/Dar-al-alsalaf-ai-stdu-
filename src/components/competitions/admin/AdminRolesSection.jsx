import { useEffect, useState } from "react";
import { ShieldCheck, Trash2, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { competitionsApi, ROLE_LABELS } from "@/lib/competitionsApi";

export default function AdminRolesSection({ canManage = false }) {
  const [items, setItems] = useState([]);
  const [catalog, setCatalog] = useState([]);
  const [form, setForm] = useState({ email: "", displayName: "", role: "organizer" });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const res = await competitionsApi.admin.listRoles();
      setItems(res.items || []);
      setCatalog(res.catalog || []);
    } catch (err) {
      toast.error(err.message || "تعذر تحميل قائمة المشرفين والأدوار");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const assign = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await competitionsApi.admin.assignRole(form);
      toast.success("تم حفظ صلاحية المشرف بنجاح");
      setForm({ email: "", displayName: "", role: "organizer" });
      load();
    } catch (err) {
      toast.error(err.message || "تعذر حفظ الدور الوظيفي");
    } finally {
      setSaving(false);
    }
  };

  const revoke = async (id) => {
    try {
      await competitionsApi.admin.revokeRole(id);
      toast.success("تم إلغاء الصلاحية");
      load();
    } catch (err) {
      toast.error(err.message || "تعذر إلغاء الصلاحية");
    }
  };

  return (
    <div className="space-y-6">
      {canManage && (
        <form onSubmit={assign} className="rounded-xl border border-border bg-card p-5 space-y-4">
          <h3 className="text-sm font-extrabold flex items-center gap-2">
            <UserPlus className="w-4 h-4 text-primary" />
            تعيين أو تحديث صلاحية مشرف
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <label className="space-y-1 text-xs font-semibold">
              البريد الإلكتروني *
              <input
                required
                type="email"
                dir="ltr"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className="w-full h-9 px-3 rounded-lg border border-border bg-background text-sm font-normal text-right"
              />
            </label>
            <label className="space-y-1 text-xs font-semibold">
              الاسم الظاهر
              <input
                type="text"
                value={form.displayName}
                onChange={(e) => setForm({ ...form, displayName: e.target.value })}
                className="w-full h-9 px-3 rounded-lg border border-border bg-background text-sm font-normal"
              />
            </label>
            <label className="space-y-1 text-xs font-semibold">
              الدور الوظيفي *
              <select
                value={form.role}
                onChange={(e) => setForm({ ...form, role: e.target.value })}
                className="w-full h-9 px-3 rounded-lg border border-border bg-background text-sm font-normal"
              >
                {Object.entries(ROLE_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-bold disabled:opacity-50"
            >
              {saving ? "جارٍ الحفظ..." : "حفظ الصلاحية"}
            </button>
          </div>
        </form>
      )}

      {/* Roles Reference */}
      {catalog.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 text-xs">
          {catalog.map((r) => (
            <div key={r.id} className="p-3 rounded-xl border border-border bg-card space-y-1">
              <div className="flex items-center gap-1.5 font-bold text-foreground">
                <ShieldCheck className="w-3.5 h-3.5 text-primary shrink-0" />
                {r.labelAr}
              </div>
              <p className="text-[11px] text-muted-foreground tabular-nums">
                {r.permissions?.length ?? 0} صلاحية مفعلة على الخادم
              </p>
            </div>
          ))}
        </div>
      )}

      {loading ? (
        <div className="h-36 rounded-xl border border-border bg-muted/40 animate-pulse" />
      ) : items.length === 0 ? (
        <div className="p-8 rounded-xl border border-border bg-card text-center text-xs text-muted-foreground">
          لا توجد تعيينات أدوار إضافية حالياً. يمتلك مدراء النظام الأساسيون صلاحية الإدارة الكاملة تلقائياً.
        </div>
      ) : (
        <div className="rounded-xl border border-border bg-card overflow-x-auto">
          <table className="w-full text-right text-xs">
            <thead className="bg-muted/40 border-b border-border text-muted-foreground">
              <tr>
                <th className="py-3 px-3 font-bold">الاسم</th>
                <th className="py-3 px-3 font-bold">البريد الإلكتروني</th>
                <th className="py-3 px-3 font-bold">الدور</th>
                {canManage && <th className="py-3 px-3 font-bold">إجراء</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {items.map((r) => (
                <tr key={r.id}>
                  <td className="py-3 px-3 font-bold">{r.displayName}</td>
                  <td className="py-3 px-3 font-mono text-[11px]" dir="ltr">
                    {r.email}
                  </td>
                  <td className="py-3 px-3 font-semibold text-primary">
                    {ROLE_LABELS[r.role] || r.role}
                  </td>
                  {canManage && (
                    <td className="py-3 px-3">
                      <button
                        type="button"
                        onClick={() => revoke(r.id)}
                        className="w-8 h-8 rounded-lg border border-rose-500/30 text-rose-600 flex items-center justify-center hover:bg-rose-500/10"
                        title="إلغاء الصلاحية"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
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
