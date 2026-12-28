import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Award, Bell, Check, ClipboardList } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/lib/AuthContext";
import {
  ATTENDANCE_STATUS_LABELS,
  competitionsApi,
  formatArabicDate,
  MODE_LABELS,
  REGISTRATION_STATUS_LABELS,
} from "@/lib/competitionsApi";
import CertificateModal from "@/components/competitions/CertificateModal";
import QrTicketCard from "@/components/competitions/QrTicketCard";

export default function CompetitionHistory() {
  const { isAuthenticated } = useAuth();
  const [tab, setTab] = useState("registrations");
  const [registrations, setRegistrations] = useState([]);
  const [certificates, setCertificates] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [loading, setLoading] = useState(true);
  const [activeCert, setActiveCert] = useState(null);
  const [activeTicket, setActiveTicket] = useState(null);

  const loadAll = async () => {
    if (!isAuthenticated) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [h, n] = await Promise.all([
        competitionsApi.getMyHistory(),
        competitionsApi.getMyNotifications().catch(() => ({ items: [] })),
      ]);
      setRegistrations(h.registrations || []);
      setCertificates(h.certificates || []);
      setNotifications(n.items || []);
    } catch (err) {
      toast.error(err.message || "تعذر تحميل سجل مشاركاتك");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, [isAuthenticated]);

  const markRead = async (id) => {
    try {
      await competitionsApi.markNotificationRead(id);
      setNotifications((prev) => prev.map((x) => (x.id === id ? { ...x, read: true } : x)));
    } catch {
      // ignore
    }
  };

  if (!isAuthenticated) {
    return (
      <div dir="rtl" className="max-w-3xl mx-auto px-4 py-16 text-center space-y-4">
        <ClipboardList className="w-10 h-10 text-muted-foreground mx-auto" />
        <h1 className="text-xl font-extrabold text-foreground">تسجيلاتي وشهاداتي</h1>
        <p className="text-sm text-muted-foreground">
          سجّل الدخول لعرض تسجيلاتك وتذاكر الحضور والشهادات والإشعارات الخاصة بك.
        </p>
        <Link
          to="/login"
          className="inline-flex items-center px-5 py-2.5 rounded-xl bg-primary text-primary-foreground text-sm font-bold"
        >
          تسجيل الدخول
        </Link>
      </div>
    );
  }

  return (
    <div dir="rtl" className="max-w-4xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="space-y-1">
        <Link
          to="/competitions"
          className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-primary"
        >
          <ArrowRight className="w-3.5 h-3.5" />
          المسابقات
        </Link>
        <h1 className="text-2xl font-extrabold text-foreground">تسجيلاتي وشهاداتي</h1>
      </div>

      <div className="flex flex-wrap items-center gap-2 border-b border-border pb-3">
        {[
          { id: "registrations", label: `التسجيلات (${registrations.length})`, icon: ClipboardList },
          { id: "certificates", label: `الشهادات (${certificates.length})`, icon: Award },
          {
            id: "notifications",
            label: `الإشعارات (${notifications.filter((n) => !n.read).length})`,
            icon: Bell,
          },
        ].map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 transition-colors ${
                active
                  ? "bg-primary text-primary-foreground"
                  : "border border-border text-foreground hover:bg-muted"
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {loading ? (
        <div className="h-44 rounded-xl border border-border bg-muted/40 animate-pulse" />
      ) : tab === "registrations" ? (
        registrations.length === 0 ? (
          <div className="p-10 rounded-xl border border-border bg-card text-center text-sm text-muted-foreground">
            لم تقم بالتسجيل في أي مسابقة بعد.
          </div>
        ) : (
          <div className="space-y-3">
            {registrations.map((r) => (
              <div
                key={r.id}
                className="p-5 rounded-xl border border-border bg-card flex flex-wrap items-center justify-between gap-4"
              >
                <div className="space-y-1 min-w-0">
                  <Link
                    to={`/competitions/${r.competitionId}`}
                    className="text-base font-bold text-foreground hover:text-primary"
                  >
                    {r.competitionTitle}
                  </Link>
                  <p className="text-xs text-muted-foreground">
                    {MODE_LABELS[r.mode] || r.mode} ·{" "}
                    {REGISTRATION_STATUS_LABELS[r.status] || r.status}
                    {r.attendanceStatus
                      ? ` · الحضور: ${ATTENDANCE_STATUS_LABELS[r.attendanceStatus]}`
                      : ""}
                    {r.startAt ? ` · ${formatArabicDate(r.startAt)}` : ""}
                  </p>
                  {r.rejectionReason && (
                    <p className="text-xs text-rose-600 dark:text-rose-400">
                      {r.rejectionReason}
                    </p>
                  )}
                  {r.awards?.length > 0 && (
                    <p className="text-xs font-bold text-primary">
                      جوائز: {r.awards.map((a) => `${a.awardTitle} (${a.rankLabel})`).join("، ")}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  {r.mode === "in_person" && r.status === "approved" && r.checkInCode && (
                    <button
                      type="button"
                      onClick={() => setActiveTicket(r)}
                      className="px-3.5 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-bold hover:opacity-95 whitespace-nowrap"
                    >
                      تذكرة QR
                    </button>
                  )}
                  <Link
                    to={`/competitions/${r.competitionId}`}
                    className="px-3.5 py-2 rounded-lg border border-border text-xs font-bold hover:bg-muted whitespace-nowrap"
                  >
                    التفاصيل
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )
      ) : tab === "certificates" ? (
        certificates.length === 0 ? (
          <div className="p-10 rounded-xl border border-border bg-card text-center text-sm text-muted-foreground">
            لا توجد شهادات صادرة لحسابك حالياً.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {certificates.map((c) => (
              <div
                key={c.id}
                className="p-5 rounded-xl border border-border bg-card space-y-3"
              >
                <div className="space-y-1">
                  <p className="text-xs font-bold text-primary">
                    {c.kind === "winner" ? "شهادة فوز وتكريم" : "شهادة مشاركة"}
                  </p>
                  <h3 className="text-base font-bold text-foreground">{c.competitionTitle}</h3>
                  <p className="text-xs text-muted-foreground">
                    {formatArabicDate(c.issuedAt)} ·{" "}
                    <span dir="ltr" className="font-mono">
                      {c.code}
                    </span>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveCert(c)}
                  className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-bold hover:opacity-95"
                >
                  عرض الشهادة
                </button>
              </div>
            ))}
          </div>
        )
      ) : notifications.length === 0 ? (
        <div className="p-10 rounded-xl border border-border bg-card text-center text-sm text-muted-foreground">
          لا توجد إشعارات حالياً.
        </div>
      ) : (
        <div className="space-y-2.5">
          {notifications.map((n) => (
            <div
              key={n.id}
              className={`p-4 rounded-xl border flex items-start justify-between gap-3 ${
                n.read ? "border-border bg-card" : "border-primary/40 bg-primary/5"
              }`}
            >
              <div className="space-y-1">
                <p className="text-sm font-bold text-foreground">{n.title}</p>
                <p className="text-xs text-muted-foreground leading-relaxed">{n.body}</p>
                <p className="text-[11px] text-muted-foreground tabular-nums">
                  {formatArabicDate(n.createdAt, true)}
                </p>
              </div>
              {!n.read && (
                <button
                  type="button"
                  onClick={() => markRead(n.id)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-border text-xs font-semibold hover:bg-muted whitespace-nowrap shrink-0"
                >
                  <Check className="w-3.5 h-3.5" />
                  مقروء
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {activeCert && <CertificateModal certificate={activeCert} onClose={() => setActiveCert(null)} />}

      {activeTicket && (
        <div
          className="fixed inset-0 z-[90] bg-black/60 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setActiveTicket(null)}
        >
          <div className="w-full max-w-lg" onClick={(e) => e.stopPropagation()}>
            <QrTicketCard
              code={activeTicket.checkInCode}
              competitionTitle={activeTicket.competitionTitle}
              participantName={activeTicket.displayName}
              venueName={activeTicket.venueName}
            />
            <button
              type="button"
              onClick={() => setActiveTicket(null)}
              className="mt-3 w-full py-2.5 rounded-xl bg-card border border-border text-sm font-bold hover:bg-muted"
            >
              إغلاق
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
