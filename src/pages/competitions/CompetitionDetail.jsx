import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  ArrowRight,
  Award,
  Calendar,
  CheckCircle2,
  ExternalLink,
  Laptop,
  Lock,
  MapPin,
  Phone,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/lib/AuthContext";
import {
  competitionsApi,
  formatArabicDate,
  getGoogleMapsDirectionsUrl,
  MODE_LABELS,
  REGISTRATION_STATUS_LABELS,
  STATUS_LABELS,
} from "@/lib/competitionsApi";
import QrTicketCard from "@/components/competitions/QrTicketCard";

export default function CompetitionDetail() {
  const { id } = useParams();
  const { user, isAuthenticated } = useAuth();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [form, setForm] = useState({
    displayName: "",
    phone: "",
    city: "",
    notes: "",
  });

  useEffect(() => {
    if (user?.full_name || user?.displayName) {
      setForm((prev) => ({
        ...prev,
        displayName: prev.displayName || user.full_name || user.displayName || "",
      }));
    }
  }, [user]);

  const load = async () => {
    setLoading(true);
    setError("");
    try {
      const res = await competitionsApi.getById(id);
      setData(res);
    } catch (err) {
      setError(err.message || "تعذر تحميل بيانات المسابقة");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [id, isAuthenticated]);

  const handleRegister = async (e) => {
    e.preventDefault();
    if (!form.displayName.trim() || form.displayName.trim().length < 2) {
      toast.error("يرجى إدخال الاسم الكامل");
      return;
    }
    setSubmitting(true);
    try {
      await competitionsApi.register(id, form);
      toast.success("تم تسجيل طلبك بنجاح");
      await load();
    } catch (err) {
      toast.error(err.message || "تعذر إتمام التسجيل");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancel = async () => {
    setCancelling(true);
    try {
      await competitionsApi.cancelRegistration(id);
      toast.success("تم إلغاء تسجيلك في المسابقة");
      await load();
    } catch (err) {
      toast.error(err.message || "تعذر إلغاء التسجيل");
    } finally {
      setCancelling(false);
    }
  };

  if (loading) {
    return (
      <div dir="rtl" className="max-w-4xl mx-auto px-4 py-10 space-y-5">
        <div className="h-64 rounded-2xl bg-muted/40 animate-pulse border border-border" />
        <div className="h-40 rounded-xl bg-muted/40 animate-pulse border border-border" />
      </div>
    );
  }

  if (error || !data?.competition) {
    return (
      <div dir="rtl" className="max-w-3xl mx-auto px-4 py-16 text-center space-y-4">
        <p className="text-base font-bold text-foreground">{error || "المسابقة غير موجودة"}</p>
        <Link
          to="/competitions"
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary text-primary-foreground text-sm font-bold"
        >
          <ArrowRight className="w-4 h-4" />
          العودة إلى المسابقات
        </Link>
      </div>
    );
  }

  const { competition: comp, myRegistration, myAttendance, awards = [] } = data;
  const isInPerson = comp.mode === "in_person";

  return (
    <div dir="rtl" className="max-w-4xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      {/* Breadcrumb */}
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <Link to="/competitions" className="hover:text-primary inline-flex items-center gap-1">
          <ArrowRight className="w-3.5 h-3.5" />
          المسابقات
        </Link>
        <span>/</span>
        <Link
          to={isInPerson ? "/competitions/in-person" : "/competitions/remote"}
          className="hover:text-primary"
        >
          {MODE_LABELS[comp.mode]}
        </Link>
        <span>/</span>
        <span className="text-foreground font-semibold truncate">{comp.title}</span>
      </div>

      {/* Hero / Cover */}
      <div className="rounded-2xl border border-border bg-card overflow-hidden">
        {comp.coverImageUrl && (
          <div className="h-56 sm:h-72 w-full bg-muted overflow-hidden">
            <img
              src={comp.coverImageUrl}
              alt={comp.title}
              className="w-full h-full object-cover"
            />
          </div>
        )}
        <div className="p-6 sm:p-8 space-y-4">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            <span className="font-bold text-primary inline-flex items-center gap-1">
              {isInPerson ? <MapPin className="w-3.5 h-3.5" /> : <Laptop className="w-3.5 h-3.5" />}
              {MODE_LABELS[comp.mode]}
            </span>
            <span>·</span>
            <span>{comp.categoryName}</span>
            <span>·</span>
            <span>{comp.organizer}</span>
            <span>·</span>
            <span className="font-bold text-foreground">{STATUS_LABELS[comp.status] || comp.status}</span>
          </div>

          <h1 className="text-2xl sm:text-3xl font-extrabold text-foreground leading-snug">
            {comp.title}
          </h1>

          {comp.shortDescription && (
            <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
              {comp.shortDescription}
            </p>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-border/70 text-xs">
            <div className="flex items-center gap-2 text-muted-foreground">
              <Calendar className="w-4 h-4 text-primary shrink-0" />
              <div className="min-w-0">
                <div className="font-bold text-foreground">موعد المسابقة</div>
                <div className="tabular-nums truncate">
                  {comp.startAt ? formatArabicDate(comp.startAt, true) : "يُحدد قريباً"}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 text-muted-foreground">
              <Calendar className="w-4 h-4 text-primary shrink-0" />
              <div className="min-w-0">
                <div className="font-bold text-foreground">آخر موعد للتسجيل</div>
                <div className="tabular-nums truncate">
                  {comp.registrationDeadline
                    ? formatArabicDate(comp.registrationDeadline, true)
                    : "مفتوح"}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 text-muted-foreground">
              <Users className="w-4 h-4 text-primary shrink-0" />
              <div className="min-w-0">
                <div className="font-bold text-foreground">المقاعد المتاحة</div>
                <div className="tabular-nums">
                  {comp.remainingSeats !== null && comp.remainingSeats !== undefined
                    ? `${comp.remainingSeats}${comp.maxSeats ? ` من ${comp.maxSeats}` : ""}`
                    : "غير محدد"}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Mode-specific details */}
      {isInPerson && comp.inPersonDetails ? (
        <div className="rounded-xl border border-border bg-card p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-extrabold text-foreground flex items-center gap-2">
              <MapPin className="w-5 h-5 text-primary" />
              بيانات الموقع الجغرافي والحضور
            </h2>
            <a
              href={getGoogleMapsDirectionsUrl(
                comp.inPersonDetails.lat,
                comp.inPersonDetails.lng,
                comp.inPersonDetails.venueName
              )}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-border text-xs font-bold text-foreground hover:bg-muted"
            >
              فتح الاتجاهات على الخريطة
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
            <div>
              <p className="text-xs text-muted-foreground">المكان / القاعة</p>
              <p className="font-bold text-foreground">{comp.inPersonDetails.venueName}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">المدينة والدولة</p>
              <p className="font-bold text-foreground">
                {comp.inPersonDetails.city}، {comp.inPersonDetails.country}
              </p>
            </div>
            {comp.inPersonDetails.address && (
              <div className="sm:col-span-2">
                <p className="text-xs text-muted-foreground">العنوان التفصيلي</p>
                <p className="text-foreground">{comp.inPersonDetails.address}</p>
              </div>
            )}
            <div className="sm:col-span-2">
              <p className="text-xs text-muted-foreground">الإحداثيات الجغرافية</p>
              <p className="font-mono text-xs text-muted-foreground tabular-nums" dir="ltr">
                {comp.inPersonDetails.lat}, {comp.inPersonDetails.lng}
              </p>
            </div>
          </div>

          {comp.inPersonDetails.accessInstructions && (
            <div className="pt-3 border-t border-border/70 space-y-1">
              <p className="text-xs font-bold text-foreground">تعليمات الوصول والدخول</p>
              <p className="text-sm text-muted-foreground whitespace-pre-line leading-relaxed">
                {comp.inPersonDetails.accessInstructions}
              </p>
            </div>
          )}

          {comp.inPersonDetails.attendanceConditions && (
            <div className="pt-3 border-t border-border/70 space-y-1">
              <p className="text-xs font-bold text-foreground">شروط الحضور</p>
              <p className="text-sm text-muted-foreground whitespace-pre-line leading-relaxed">
                {comp.inPersonDetails.attendanceConditions}
              </p>
            </div>
          )}
        </div>
      ) : (
        comp.remoteDetails && (
          <div className="rounded-xl border border-border bg-card p-6 space-y-4">
            <h2 className="text-lg font-extrabold text-foreground flex items-center gap-2">
              <Laptop className="w-5 h-5 text-primary" />
              طريقة وتفاصيل المشاركة عن بُعد
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
              <div>
                <p className="text-xs text-muted-foreground">طريقة المشاركة</p>
                <p className="font-bold text-foreground">
                  {comp.remoteDetails.method || "يُحدد في التعليمات"}
                </p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">المنصة</p>
                <p className="font-bold text-foreground">
                  {comp.remoteDetails.platform || "غير محددة"}
                </p>
              </div>
              {(comp.remoteDetails.windowStartAt || comp.remoteDetails.windowEndAt) && (
                <div className="sm:col-span-2">
                  <p className="text-xs text-muted-foreground">فترة إتاحة المشاركة</p>
                  <p className="text-foreground tabular-nums">
                    من {formatArabicDate(comp.remoteDetails.windowStartAt, true)} إلى{" "}
                    {formatArabicDate(comp.remoteDetails.windowEndAt, true)}
                  </p>
                </div>
              )}
            </div>

            {comp.remoteDetails.entryInstructions && (
              <div className="pt-3 border-t border-border/70 space-y-1">
                <p className="text-xs font-bold text-foreground">تعليمات الدخول والمشاركة</p>
                <p className="text-sm text-muted-foreground whitespace-pre-line leading-relaxed">
                  {comp.remoteDetails.entryInstructions}
                </p>
              </div>
            )}

            {comp.remoteDetails.participationUrl ? (
              <a
                href={comp.remoteDetails.participationUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-primary text-primary-foreground text-sm font-bold hover:opacity-95"
              >
                الانتقال إلى رابط المشاركة
                <ExternalLink className="w-4 h-4" />
              </a>
            ) : comp.remoteDetails.urlRestricted ? (
              <div className="flex items-center gap-2 p-3 rounded-lg border border-border bg-muted/40 text-xs text-muted-foreground">
                <Lock className="w-4 h-4 text-primary shrink-0" />
                يظهر رابط المشاركة بعد قبول تسجيلك في المسابقة.
              </div>
            ) : null}
          </div>
        )
      )}

      {/* Full Description & Terms */}
      {(comp.fullDescription || comp.participationTerms || comp.contactDetails) && (
        <div className="rounded-xl border border-border bg-card p-6 space-y-5">
          {comp.fullDescription && (
            <div className="space-y-1.5">
              <h2 className="text-base font-extrabold text-foreground">الوصف الكامل</h2>
              <p className="text-sm text-muted-foreground whitespace-pre-line leading-relaxed">
                {comp.fullDescription}
              </p>
            </div>
          )}
          {comp.participationTerms && (
            <div className="space-y-1.5 pt-4 border-t border-border/70">
              <h2 className="text-base font-extrabold text-foreground">شروط المشاركة</h2>
              <p className="text-sm text-muted-foreground whitespace-pre-line leading-relaxed">
                {comp.participationTerms}
              </p>
            </div>
          )}
          {comp.contactDetails && (
            <div className="pt-4 border-t border-border/70 flex items-center gap-2 text-sm text-muted-foreground">
              <Phone className="w-4 h-4 text-primary shrink-0" />
              <span>للتواصل: {comp.contactDetails}</span>
            </div>
          )}
        </div>
      )}

      {/* Awards / Winners if announced */}
      {awards.length > 0 && (
        <div className="rounded-xl border border-border bg-card p-6 space-y-4">
          <h2 className="text-base font-extrabold text-foreground flex items-center gap-2">
            <Award className="w-5 h-5 text-primary" />
            الجوائز والنتائج
          </h2>
          <div className="divide-y divide-border/70">
            {awards.map((a) => (
              <div key={a.id} className="py-3 first:pt-0 last:pb-0 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-bold text-foreground">{a.title}</span>
                  <span className="text-xs font-semibold text-primary">{a.rankLabel}</span>
                </div>
                {a.description && <p className="text-xs text-muted-foreground">{a.description}</p>}
                {a.winners?.length > 0 && (
                  <p className="text-xs text-foreground pt-1">
                    الفائزون: {a.winners.map((w) => w.displayName).join("، ")}
                  </p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Registration Status / QR Ticket / Registration Form */}
      <div id="register" className="scroll-mt-24 space-y-4">
        {myRegistration ? (
          <>
            <div className="rounded-xl border border-border bg-card p-6 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                  <h2 className="text-base font-extrabold text-foreground">
                    حالة تسجيلك: {REGISTRATION_STATUS_LABELS[myRegistration.status] || myRegistration.status}
                  </h2>
                </div>
                {myAttendance && (
                  <span className="text-xs font-bold text-emerald-600">
                    {myAttendance.status === "present" ? "تم تسجيل حضورك" : "مسجل غياب"}
                  </span>
                )}
              </div>
              {myRegistration.rejectionReason && (
                <p className="text-xs text-rose-600 dark:text-rose-400">
                  ملاحظة الإدارة: {myRegistration.rejectionReason}
                </p>
              )}
              <div className="flex flex-wrap items-center gap-2 pt-2">
                <Link
                  to="/competitions/history"
                  className="px-4 py-2 rounded-lg border border-border text-xs font-bold hover:bg-muted"
                >
                  عرض سجل تسجيلاتي
                </Link>
                <button
                  type="button"
                  onClick={handleCancel}
                  disabled={cancelling}
                  className="px-4 py-2 rounded-lg border border-rose-500/40 text-rose-600 dark:text-rose-400 text-xs font-bold hover:bg-rose-500/10 disabled:opacity-50"
                >
                  {cancelling ? "جارٍ الإلغاء..." : "إلغاء التسجيل"}
                </button>
              </div>
            </div>

            {isInPerson && myRegistration.status === "approved" && myRegistration.checkInCode && (
              <QrTicketCard
                code={myRegistration.checkInCode}
                competitionTitle={comp.title}
                participantName={myRegistration.displayName}
                venueName={comp.inPersonDetails?.venueName}
              />
            )}
          </>
        ) : comp.registrationOpenNow ? (
          <div className="rounded-xl border border-border bg-card p-6 space-y-4">
            <h2 className="text-lg font-extrabold text-foreground">التسجيل في المسابقة</h2>
            {!isAuthenticated ? (
              <div className="space-y-3">
                <p className="text-sm text-muted-foreground">
                  يرجى تسجيل الدخول بحسابك لإتمام التسجيل وحفظ تذكرة المشاركة والشهادات.
                </p>
                <Link
                  to="/login"
                  className="inline-flex items-center px-5 py-2.5 rounded-xl bg-primary text-primary-foreground text-sm font-bold hover:opacity-95"
                >
                  تسجيل الدخول للمتابعة
                </Link>
              </div>
            ) : (
              <form onSubmit={handleRegister} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="space-y-1 text-xs font-semibold text-foreground sm:col-span-2">
                  الاسم الكامل *
                  <input
                    type="text"
                    required
                    value={form.displayName}
                    onChange={(e) => setForm({ ...form, displayName: e.target.value })}
                    className="w-full h-10 px-3 rounded-lg border border-border bg-background text-sm font-normal"
                  />
                </label>
                <label className="space-y-1 text-xs font-semibold text-foreground">
                  رقم الجوال (اختياري)
                  <input
                    type="tel"
                    dir="ltr"
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                    className="w-full h-10 px-3 rounded-lg border border-border bg-background text-sm font-normal text-right"
                  />
                </label>
                <label className="space-y-1 text-xs font-semibold text-foreground">
                  المدينة (اختياري)
                  <input
                    type="text"
                    value={form.city}
                    onChange={(e) => setForm({ ...form, city: e.target.value })}
                    className="w-full h-10 px-3 rounded-lg border border-border bg-background text-sm font-normal"
                  />
                </label>
                <label className="space-y-1 text-xs font-semibold text-foreground sm:col-span-2">
                  ملاحظات إضافية (اختياري)
                  <textarea
                    rows={2}
                    value={form.notes}
                    onChange={(e) => setForm({ ...form, notes: e.target.value })}
                    className="w-full p-3 rounded-lg border border-border bg-background text-sm font-normal"
                  />
                </label>
                <div className="sm:col-span-2 flex items-center justify-between gap-3 pt-1">
                  <p className="text-xs text-muted-foreground">
                    {comp.requiresApproval
                      ? "يتطلب هذا التسجيل موافقة الإدارة قبل التفعيل."
                      : "سيتم تأكيد تسجيلك فور إرسال الطلب."}
                  </p>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="px-6 py-2.5 rounded-xl bg-primary text-primary-foreground text-sm font-bold hover:opacity-95 disabled:opacity-50 whitespace-nowrap"
                  >
                    {submitting ? "جارٍ التسجيل..." : "تأكيد التسجيل"}
                  </button>
                </div>
              </form>
            )}
          </div>
        ) : (
          <div className="rounded-xl border border-border bg-card p-5 text-sm text-muted-foreground text-center">
            {comp.isFull
              ? "اكتمل الحد الأقصى للمقاعد في هذه المسابقة."
              : "التسجيل غير مفتوح لهذه المسابقة حالياً."}
          </div>
        )}
      </div>
    </div>
  );
}
