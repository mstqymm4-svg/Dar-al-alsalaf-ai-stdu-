import { useState, useEffect } from "react";
import { appClient } from "@/api/appClient";
import { Activity, RefreshCw, Search, Clock, User, Tag, Download, ShieldAlert, CheckCircle2, XCircle } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { apiUrl, getAuthHeaders } from "@/lib/apiBase";

export default function DevLogs() {
  const [tab, setTab]         = useState("audit"); // 'audit' | 'settings'
  const [logs, setLogs]       = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [auditError, setAuditError] = useState("");
  const [search, setSearch]   = useState("");

  useEffect(() => {
    loadAll();
  }, []);

  const loadAll = async () => {
    setLoading(true);
    setAuditError("");
    try {
      const [settingsRows, auditRes] = await Promise.all([
        appClient.entities.AppSettings.list('-updated_date', 100).catch(() => []),
        fetch(apiUrl("/api/dev/audit-logs?limit=150"), {
          cache: "no-store",
          headers: getAuthHeaders(),
        }).catch(() => null),
      ]);
      setLogs((settingsRows || []).filter((r) => r.setting_key));
      if (auditRes && auditRes.ok) {
        const data = await auditRes.json().catch(() => ({}));
        setAuditLogs(Array.isArray(data?.logs) ? data.logs : []);
      } else {
        setAuditLogs([]);
        setAuditError("تعذر تحميل سجل التدقيق من الخادم (تحقق من صلاحية الجلسة الإدارية).");
      }
    } finally {
      setLoading(false);
    }
  };

  const filteredSettings = logs.filter((l) =>
    !search || l.setting_key?.includes(search) || l.setting_value?.includes(search) || l.changed_by?.includes(search)
  );

  const filteredAudit = auditLogs.filter((l) => {
    if (!search) return true;
    const q = search.toLowerCase();
    return (
      String(l.event || "").toLowerCase().includes(q) ||
      String(l.actor || "").toLowerCase().includes(q) ||
      String(l.resource || "").toLowerCase().includes(q) ||
      String(l.outcome || "").toLowerCase().includes(q)
    );
  });

  const keyLabel = (key) => {
    const map = {
      app_name: "اسم التطبيق", app_subtitle: "الوصف", logo_url: "الشعار",
      color_bg: "لون الخلفية", color_primary: "اللون الأساسي", color_accent: "لون التمييز",
      color_card: "لون البطاقات", color_fg: "لون النص", dark_mode: "الوضع الليلي",
      app_lang: "اللغة", font_body: "خط النص", font_heading: "خط العناوين",
      font_size: "حجم الخط", show_dev_nav: "زر المطور", categories: "التصنيفات",
      youtube_url: "رابط يوتيوب", card_style: "نمط البطاقات", card_radius: "زوايا البطاقات",
    };
    return map[key] || key;
  };

  const exportCsv = () => {
    const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    let csv;
    if (tab === "audit") {
      const header = ["الوقت", "الحدث", "النتيجة", "المنفذ", "المورد", "IP", "معرف الطلب"];
      const rows = filteredAudit.map((l) =>
        [
          l.timestamp ? new Date(l.timestamp).toLocaleString("ar") : "",
          l.event,
          l.outcome,
          l.actor,
          l.resource,
          l.ip,
          l.requestId,
        ].map(esc).join(",")
      );
      csv = "\uFEFF" + [header.map(esc).join(","), ...rows].join("\n");
    } else {
      const header = ["الإعداد", "المفتاح", "القيمة السابقة", "القيمة الجديدة", "بواسطة", "التاريخ"];
      const rows = filteredSettings.map((l) =>
        [
          keyLabel(l.setting_key), l.setting_key, l.previous_value, l.setting_value,
          l.changed_by, l.updated_date ? new Date(l.updated_date).toLocaleString("ar") : "",
        ].map(esc).join(",")
      );
      csv = "\uFEFF" + [header.map(esc).join(","), ...rows].join("\n");
    }
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${tab === "audit" ? "audit" : "settings"}-logs-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5" dir="rtl">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <h3 className="font-bold text-sm flex items-center gap-2">
          <Activity className="w-4 h-4 text-primary" /> سجلات النشاط والتدقيق الأمني
          <span className="text-xs text-muted-foreground font-normal">
            ({tab === "audit" ? filteredAudit.length : filteredSettings.length})
          </span>
        </h3>
        <div className="flex items-center gap-1.5 shrink-0">
          <Button variant={tab === "audit" ? "default" : "outline"} size="sm" onClick={() => setTab("audit")} className="rounded-xl h-8 text-xs">
            سجل التدقيق
          </Button>
          <Button variant={tab === "settings" ? "default" : "outline"} size="sm" onClick={() => setTab("settings")} className="rounded-xl h-8 text-xs">
            تغييرات الإعدادات
          </Button>
          <Button variant="outline" size="sm" onClick={exportCsv} className="rounded-xl gap-1.5 h-8">
            <Download className="w-3.5 h-3.5" /> تصدير
          </Button>
          <button onClick={loadAll} className="p-1.5 rounded-lg hover:bg-muted transition-colors">
            <RefreshCw className="w-4 h-4 text-muted-foreground" />
          </button>
        </div>
      </div>

      <div className="relative">
        <Search className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
        <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="بحث في السجلات..." className="pr-9 rounded-xl" />
      </div>

      <div className="bg-card border border-border rounded-2xl overflow-hidden">
        {loading ? (
          <div className="flex justify-center py-10">
            <div className="w-6 h-6 border-4 border-primary/20 border-t-primary rounded-full animate-spin" />
          </div>
        ) : tab === "audit" ? (
          auditError ? (
            <p className="text-center text-sm text-destructive py-10 px-4">{auditError}</p>
          ) : (
            <div className="divide-y divide-border max-h-[65vh] overflow-y-auto">
              {filteredAudit.map((log) => (
                <div key={log.id} className="p-4 hover:bg-muted/30 transition-colors">
                  <div className="flex items-start gap-3">
                    <div className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 mt-0.5 ${
                      log.outcome === "success"
                        ? "bg-emerald-500/10 text-emerald-600"
                        : log.outcome === "denied"
                        ? "bg-amber-500/10 text-amber-600"
                        : "bg-destructive/10 text-destructive"
                    }`}>
                      {log.outcome === "success" ? (
                        <CheckCircle2 className="w-4 h-4" />
                      ) : log.outcome === "denied" ? (
                        <ShieldAlert className="w-4 h-4" />
                      ) : (
                        <XCircle className="w-4 h-4" />
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-1 flex-wrap">
                        <span className="text-xs font-bold font-mono">{log.event}</span>
                        <span className="text-[10px] bg-muted px-1.5 py-0.5 rounded font-mono text-muted-foreground">{log.outcome}</span>
                        {log.resource && (
                          <span className="text-[10px] text-muted-foreground font-mono truncate max-w-[180px]">{log.resource}</span>
                        )}
                      </div>
                      <div className="flex items-center gap-3 mt-1 text-[10px] text-muted-foreground flex-wrap">
                        <span className="flex items-center gap-1"><User className="w-3 h-3" />{log.actor || "anonymous"}</span>
                        {log.timestamp && (
                          <span className="flex items-center gap-1"><Clock className="w-3 h-3" />{new Date(log.timestamp).toLocaleString("ar")}</span>
                        )}
                        {log.ip && <span className="font-mono" dir="ltr">{log.ip}</span>}
                        {log.requestId && <span className="font-mono opacity-70" dir="ltr">{log.requestId.slice(0, 8)}</span>}
                      </div>
                    </div>
                  </div>
                </div>
              ))}
              {filteredAudit.length === 0 && (
                <p className="text-center text-sm text-muted-foreground py-10">لا توجد أحداث مسجلة بعد</p>
              )}
            </div>
          )
        ) : (
          <div className="divide-y divide-border max-h-[65vh] overflow-y-auto">
            {filteredSettings.map((log) => (
              <div key={log.id} className="p-4 hover:bg-muted/30 transition-colors">
                <div className="flex items-start gap-3">
                  <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center shrink-0 mt-0.5">
                    <Tag className="w-3.5 h-3.5 text-primary" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="text-sm font-bold">{keyLabel(log.setting_key)}</span>
                      <span className="text-[10px] bg-muted px-1.5 py-0.5 rounded font-mono text-muted-foreground">{log.setting_key}</span>
                    </div>
                    <div className="flex gap-3 text-xs flex-wrap">
                      {log.previous_value && (
                        <span className="text-muted-foreground line-through truncate max-w-[150px]">{log.previous_value}</span>
                      )}
                      {log.previous_value && <span className="text-muted-foreground">→</span>}
                      <span className="text-foreground font-medium truncate max-w-[150px]">{log.setting_value || "—"}</span>
                    </div>
                    <div className="flex items-center gap-3 mt-1.5 text-[10px] text-muted-foreground">
                      {log.changed_by && <span className="flex items-center gap-1"><User className="w-3 h-3" />{log.changed_by}</span>}
                      {log.updated_date && <span className="flex items-center gap-1"><Clock className="w-3 h-3" />{new Date(log.updated_date).toLocaleString("ar")}</span>}
                    </div>
                  </div>
                </div>
              </div>
            ))}
            {filteredSettings.length === 0 && <p className="text-center text-sm text-muted-foreground py-10">لا توجد سجلات</p>}
          </div>
        )}
      </div>
    </div>
  );
}