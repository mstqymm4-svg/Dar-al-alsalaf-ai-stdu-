import { useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronUp, Laptop, MapPin, Save } from "lucide-react";
import { toast } from "sonner";
import {
  competitionsApi,
  makeIdempotencyKey,
  normalizeCoordinateValue,
  normalizeNumericText,
  normalizeUrlInput,
  parseCoordinatePair,
  safeLocalDatetimeToIso,
  STATUS_LABELS,
  toDatetimeLocalValue,
} from "@/lib/competitionsApi";
import QuickLocationPicker from "./QuickLocationPicker";

const INITIAL = {
  mode: "remote",
  title: "",
  shortDescription: "",
  fullDescription: "",
  categoryId: "general",
  organizer: "دار التوحيد",
  coverImageUrl: "",
  status: "draft",
  startAt: "",
  endAt: "",
  registrationOpenAt: "",
  registrationDeadline: "",
  participationTerms: "",
  contactDetails: "",
  maxSeats: "",
  requiresApproval: false,
  featured: false,
  // Remote fields
  method: "",
  platform: "",
  participationUrl: "",
  showUrlOnlyWhenApproved: false,
  entryInstructions: "",
  windowStartAt: "",
  windowEndAt: "",
  // In-person fields
  venueId: "",
  venueName: "",
  country: "",
  city: "",
  address: "",
  lat: "",
  lng: "",
  venueImageUrl: "",
  accessInstructions: "",
  attendanceConditions: "",
  checkInMethod: "both",
};

function resolveCategoryOption(rawId, categories) {
  if (!rawId) return categories[0]?.id || "general";
  if (categories.some((c) => c.id === rawId)) return rawId;
  const stripped = rawId.startsWith("cat_") ? rawId.slice(4) : rawId;
  if (categories.some((c) => c.id === stripped)) return stripped;
  return categories[0]?.id || "general";
}

export default function AdminCompetitionFormSection({
  initialCompetition = null,
  defaultMode = "remote",
  categories = [],
  venues = [],
  onOpenVenues,
  onSaved,
  onCancel,
}) {
  const [form, setForm] = useState(INITIAL);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [showMore, setShowMore] = useState(false);
  const idempKeyRef = useRef(makeIdempotencyKey());
  const errorRef = useRef(null);
  const initKeyRef = useRef("");

  const showError = (msg) => {
    setFormError(msg);
    toast.error(msg);
    setTimeout(() => {
      errorRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 20);
  };

  useEffect(() => {
    const nextKey = initialCompetition?.id
      ? `edit:${initialCompetition.id}`
      : `new:${defaultMode === "in_person" ? "in_person" : "remote"}`;
    if (initKeyRef.current === nextKey) return;
    initKeyRef.current = nextKey;

    setFormError("");
    setShowMore(false);
    idempKeyRef.current = makeIdempotencyKey();

    if (initialCompetition) {
      const c = initialCompetition;
      setForm({
        ...INITIAL,
        mode: c.mode || "remote",
        title: c.title || "",
        shortDescription: c.shortDescription || "",
        fullDescription: c.fullDescription || "",
        categoryId: resolveCategoryOption(c.categoryId, categories),
        organizer: c.organizer || "دار التوحيد",
        coverImageUrl: c.coverImageUrl || "",
        status: c.status || "draft",
        startAt: toDatetimeLocalValue(c.startAt),
        endAt: toDatetimeLocalValue(c.endAt),
        registrationOpenAt: toDatetimeLocalValue(c.registrationOpenAt),
        registrationDeadline: toDatetimeLocalValue(c.registrationDeadline),
        participationTerms: c.participationTerms || "",
        contactDetails: c.contactDetails || "",
        maxSeats: c.maxSeats ?? "",
        requiresApproval: Boolean(c.requiresApproval),
        featured: Boolean(c.featured),
        method: c.remoteDetails?.method || "",
        platform: c.remoteDetails?.platform || "",
        participationUrl: c.remoteDetails?.participationUrl || "",
        showUrlOnlyWhenApproved: Boolean(c.remoteDetails?.showUrlOnlyWhenApproved),
        entryInstructions: c.remoteDetails?.entryInstructions || "",
        windowStartAt: toDatetimeLocalValue(c.remoteDetails?.windowStartAt),
        windowEndAt: toDatetimeLocalValue(c.remoteDetails?.windowEndAt),
        venueId: c.inPersonDetails?.venueId || "",
        venueName: c.inPersonDetails?.venueName || "",
        country: c.inPersonDetails?.country || "",
        city: c.inPersonDetails?.city || "",
        address: c.inPersonDetails?.address || "",
        lat: c.inPersonDetails?.lat ?? "",
        lng: c.inPersonDetails?.lng ?? "",
        venueImageUrl: c.inPersonDetails?.venueImageUrl || "",
        accessInstructions: c.inPersonDetails?.accessInstructions || "",
        attendanceConditions: c.inPersonDetails?.attendanceConditions || "",
        checkInMethod: c.inPersonDetails?.checkInMethod || "both",
      });
    } else {
      setForm({
        ...INITIAL,
        mode: defaultMode === "in_person" ? "in_person" : "remote",
        categoryId: resolveCategoryOption("general", categories),
      });
    }
  }, [initialCompetition, defaultMode, categories]);

  useEffect(() => {
    if (!categories.length) return;
    setForm((prev) => {
      if (categories.some((c) => c.id === prev.categoryId)) return prev;
      return { ...prev, categoryId: resolveCategoryOption(prev.categoryId, categories) };
    });
  }, [categories]);

  const applyVenuePreset = (venueId) => {
    const v = venues.find((x) => x.id === venueId);
    if (!v) {
      setForm((prev) => ({ ...prev, venueId: "" }));
      return;
    }
    setForm((prev) => ({
      ...prev,
      venueId: v.id,
      venueName: v.name,
      country: v.country,
      city: v.city,
      address: v.address || "",
      lat: v.lat,
      lng: v.lng,
      venueImageUrl: v.imageUrl || prev.venueImageUrl,
    }));
  };

  const handleCoordinateChange = (field, raw) => {
    const pair = parseCoordinatePair(raw);
    if (pair) {
      setForm((prev) => ({ ...prev, lat: pair.lat, lng: pair.lng, venueId: "" }));
      setFormError("");
      return;
    }
    setForm((prev) => ({ ...prev, [field]: raw, venueId: "" }));
  };

  const handlePickedLocation = (loc) => {
    setFormError("");
    setForm((prev) => ({
      ...prev,
      venueId: "",
      lat: loc.lat ?? prev.lat,
      lng: loc.lng ?? prev.lng,
      venueName: loc.name && !prev.venueName.trim() ? loc.name : prev.venueName,
      city: loc.city || prev.city,
      country: loc.country || prev.country,
      address: loc.address || prev.address,
    }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (saving) return;
    setFormError("");

    const title = form.title.trim();
    if (title.length < 3) {
      showError("أدخل عنوان المسابقة");
      return;
    }

    const coverImageUrl = normalizeUrlInput(form.coverImageUrl);
    if (coverImageUrl && !/^https?:\/\//i.test(coverImageUrl) && !coverImageUrl.startsWith("/")) {
      showError("رابط صورة الغلاف غير صالح");
      return;
    }

    let maxSeats = null;
    if (String(form.maxSeats).trim() !== "") {
      const seatsNum = Number(normalizeNumericText(form.maxSeats));
      if (!Number.isFinite(seatsNum) || seatsNum < 1) {
        showError("عدد المقاعد غير صالح");
        return;
      }
      maxSeats = Math.round(seatsNum);
    }

    const startAt = safeLocalDatetimeToIso(form.startAt);
    const endAt = safeLocalDatetimeToIso(form.endAt);
    if (startAt && endAt && Date.parse(endAt) < Date.parse(startAt)) {
      showError("تاريخ النهاية يجب أن يكون بعد البداية");
      return;
    }

    const registrationOpenAt = safeLocalDatetimeToIso(form.registrationOpenAt);
    const registrationDeadline = safeLocalDatetimeToIso(form.registrationDeadline);
    if (
      registrationOpenAt &&
      registrationDeadline &&
      Date.parse(registrationDeadline) < Date.parse(registrationOpenAt)
    ) {
      showError("موعد إغلاق التسجيل يجب أن يكون بعد فتحه");
      return;
    }

    const categoryId = categories.length
      ? resolveCategoryOption(form.categoryId, categories)
      : form.categoryId || "general";

    const payload = {
      mode: form.mode,
      title,
      shortDescription: form.shortDescription.trim(),
      fullDescription: form.fullDescription.trim(),
      categoryId,
      organizer: form.organizer.trim() || "دار التوحيد",
      coverImageUrl,
      status: form.status,
      startAt,
      endAt,
      registrationOpenAt,
      registrationDeadline,
      participationTerms: form.participationTerms.trim(),
      contactDetails: form.contactDetails.trim(),
      maxSeats,
      requiresApproval: Boolean(form.requiresApproval),
      featured: Boolean(form.featured),
    };

    if (form.mode === "remote") {
      const participationUrl = normalizeUrlInput(form.participationUrl);
      if (participationUrl && !/^https?:\/\//i.test(participationUrl)) {
        showError("رابط المشاركة غير صالح");
        return;
      }
      const windowStartAt = safeLocalDatetimeToIso(form.windowStartAt);
      const windowEndAt = safeLocalDatetimeToIso(form.windowEndAt);
      if (windowStartAt && windowEndAt && Date.parse(windowEndAt) < Date.parse(windowStartAt)) {
        showError("نهاية الفترة يجب أن تكون بعد بدايتها");
        return;
      }
      payload.remoteDetails = {
        method: form.method.trim(),
        platform: form.platform.trim(),
        participationUrl,
        showUrlOnlyWhenApproved: Boolean(form.showUrlOnlyWhenApproved),
        entryInstructions: form.entryInstructions.trim(),
        windowStartAt,
        windowEndAt,
      };
    } else {
      if (!form.venueName.trim() || !form.country.trim() || !form.city.trim()) {
        showError("حدد اسم المكان والدولة والمدينة");
        return;
      }
      const latNum = normalizeCoordinateValue(form.lat);
      const lngNum = normalizeCoordinateValue(form.lng);
      if (
        !Number.isFinite(latNum) ||
        latNum < -90 ||
        latNum > 90 ||
        !Number.isFinite(lngNum) ||
        lngNum < -180 ||
        lngNum > 180
      ) {
        showError("اختر الموقع من البحث أو الصق رابط خرائط Google أو اضغط «موقعي الحالي»");
        return;
      }
      const venueImageUrl = normalizeUrlInput(form.venueImageUrl);
      if (venueImageUrl && !/^https?:\/\//i.test(venueImageUrl) && !venueImageUrl.startsWith("/")) {
        showError("رابط صورة الموقع غير صالح");
        return;
      }
      payload.inPersonDetails = {
        venueId: form.venueId || null,
        venueName: form.venueName.trim(),
        country: form.country.trim(),
        city: form.city.trim(),
        address: form.address.trim(),
        lat: latNum,
        lng: lngNum,
        venueImageUrl,
        accessInstructions: form.accessInstructions.trim(),
        attendanceConditions: form.attendanceConditions.trim(),
        checkInMethod: form.checkInMethod,
      };
    }

    setSaving(true);
    try {
      if (initialCompetition?.id) {
        await competitionsApi.admin.updateCompetition(initialCompetition.id, payload);
        toast.success("تم الحفظ");
      } else {
        await competitionsApi.admin.createCompetition(payload, idempKeyRef.current);
        idempKeyRef.current = makeIdempotencyKey();
        initKeyRef.current = "";
        toast.success("تم إنشاء المسابقة");
      }
      await onSaved?.();
    } catch (err) {
      showError(err?.message || "تعذر الحفظ");
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      {formError && (
        <div
          ref={errorRef}
          role="alert"
          className="p-3 rounded-xl border border-rose-500/35 bg-rose-500/10 text-xs font-semibold text-rose-700 dark:text-rose-300"
        >
          {formError}
        </div>
      )}

      {/* Essentials only */}
      <div className="rounded-xl border border-border bg-card p-4 sm:p-5 space-y-4">
        <div className="grid grid-cols-2 gap-2 max-w-xs">
          <button
            type="button"
            onClick={() => {
              setFormError("");
              setForm({ ...form, mode: "remote" });
            }}
            className={`h-10 rounded-lg border text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors ${
              form.mode === "remote"
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-background text-foreground hover:bg-muted"
            }`}
          >
            <Laptop className="w-4 h-4" />
            عن بُعد
          </button>
          <button
            type="button"
            onClick={() => {
              setFormError("");
              setForm({ ...form, mode: "in_person" });
            }}
            className={`h-10 rounded-lg border text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors ${
              form.mode === "in_person"
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-background text-foreground hover:bg-muted"
            }`}
          >
            <MapPin className="w-4 h-4" />
            حضوري
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          <label className="space-y-1 text-xs font-semibold text-foreground md:col-span-2">
            العنوان *
            <input
              type="text"
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              className="w-full h-10 px-3 rounded-lg border border-border bg-background text-sm font-normal"
            />
          </label>

          <label className="space-y-1 text-xs font-semibold text-foreground">
            التصنيف
            <select
              value={form.categoryId}
              onChange={(e) => setForm({ ...form, categoryId: e.target.value })}
              className="w-full h-10 px-3 rounded-lg border border-border bg-background text-sm font-normal"
            >
              {categories.length > 0 ? (
                categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nameAr}
                  </option>
                ))
              ) : (
                <option value="general">عام</option>
              )}
            </select>
          </label>

          <label className="space-y-1 text-xs font-semibold text-foreground">
            الحالة
            <select
              value={form.status}
              onChange={(e) => setForm({ ...form, status: e.target.value })}
              className="w-full h-10 px-3 rounded-lg border border-border bg-background text-sm font-normal"
            >
              {Object.entries(STATUS_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1 text-xs font-semibold text-foreground">
            البداية
            <input
              type="datetime-local"
              value={form.startAt}
              onChange={(e) => setForm({ ...form, startAt: e.target.value })}
              className="w-full h-10 px-3 rounded-lg border border-border bg-background text-sm font-normal"
            />
          </label>

          <label className="space-y-1 text-xs font-semibold text-foreground">
            النهاية
            <input
              type="datetime-local"
              value={form.endAt}
              onChange={(e) => setForm({ ...form, endAt: e.target.value })}
              className="w-full h-10 px-3 rounded-lg border border-border bg-background text-sm font-normal"
            />
          </label>

          {form.mode === "remote" ? (
            <>
              <label className="space-y-1 text-xs font-semibold text-foreground">
                المنصة
                <input
                  type="text"
                  placeholder="Zoom / YouTube..."
                  value={form.platform}
                  onChange={(e) => setForm({ ...form, platform: e.target.value })}
                  className="w-full h-10 px-3 rounded-lg border border-border bg-background text-sm font-normal"
                />
              </label>

              <label className="space-y-1 text-xs font-semibold text-foreground">
                رابط المشاركة
                <input
                  type="text"
                  inputMode="url"
                  dir="ltr"
                  value={form.participationUrl}
                  onChange={(e) => setForm({ ...form, participationUrl: e.target.value })}
                  placeholder="https://..."
                  className="w-full h-10 px-3 rounded-lg border border-border bg-background text-sm font-normal text-right"
                />
              </label>
            </>
          ) : (
            <div className="md:col-span-2 pt-2 border-t border-border space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-foreground">الموقع *</span>
                {onOpenVenues && (
                  <button
                    type="button"
                    onClick={onOpenVenues}
                    className="text-[11px] font-semibold text-muted-foreground hover:text-primary"
                  >
                    المواقع المحفوظة
                  </button>
                )}
              </div>

              {venues.length > 0 && (
                <select
                  value={form.venueId}
                  onChange={(e) => applyVenuePreset(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-border bg-background text-sm font-normal"
                >
                  <option value="">اختر موقعاً محفوظاً أو أضف موقعاً جديداً</option>
                  {venues.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name} — {v.city}
                    </option>
                  ))}
                </select>
              )}

              <QuickLocationPicker
                lat={form.lat}
                lng={form.lng}
                venueName={form.venueName}
                onSelectLocation={handlePickedLocation}
                onManualChange={handleCoordinateChange}
              />

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="space-y-1 text-xs font-semibold text-foreground">
                  اسم المكان *
                  <input
                    type="text"
                    value={form.venueName}
                    onChange={(e) => setForm({ ...form, venueName: e.target.value })}
                    className="w-full h-10 px-3 rounded-lg border border-border bg-background text-sm font-normal"
                  />
                </label>
                <label className="space-y-1 text-xs font-semibold text-foreground">
                  الدولة *
                  <input
                    type="text"
                    value={form.country}
                    onChange={(e) => setForm({ ...form, country: e.target.value })}
                    className="w-full h-10 px-3 rounded-lg border border-border bg-background text-sm font-normal"
                  />
                </label>
                <label className="space-y-1 text-xs font-semibold text-foreground">
                  المدينة *
                  <input
                    type="text"
                    value={form.city}
                    onChange={(e) => setForm({ ...form, city: e.target.value })}
                    className="w-full h-10 px-3 rounded-lg border border-border bg-background text-sm font-normal"
                  />
                </label>
              </div>
            </div>
          )}

          <label className="space-y-1 text-xs font-semibold text-foreground md:col-span-2">
            وصف مختصر
            <input
              type="text"
              maxLength={320}
              value={form.shortDescription}
              onChange={(e) => setForm({ ...form, shortDescription: e.target.value })}
              className="w-full h-10 px-3 rounded-lg border border-border bg-background text-sm font-normal"
            />
          </label>
        </div>
      </div>

      {/* Collapsible secondary options — keeps form crisp and fast */}
      <div className="rounded-xl border border-border bg-card overflow-hidden">
        <button
          type="button"
          onClick={() => setShowMore((v) => !v)}
          className="w-full px-4 py-3 flex items-center justify-between text-xs font-bold text-foreground hover:bg-muted/40 transition-colors"
        >
          <span>خيارات إضافية</span>
          {showMore ? <ChevronUp className="w-4 h-4 text-muted-foreground" /> : <ChevronDown className="w-4 h-4 text-muted-foreground" />}
        </button>

        {showMore && (
          <div className="p-4 sm:p-5 pt-2 border-t border-border grid grid-cols-1 md:grid-cols-2 gap-3.5">
            <label className="space-y-1 text-xs font-semibold text-foreground">
              الجهة المنظمة
              <input
                type="text"
                value={form.organizer}
                onChange={(e) => setForm({ ...form, organizer: e.target.value })}
                className="w-full h-10 px-3 rounded-lg border border-border bg-background text-sm font-normal"
              />
            </label>

            <label className="space-y-1 text-xs font-semibold text-foreground">
              الحد الأقصى للمقاعد
              <input
                type="text"
                inputMode="numeric"
                value={form.maxSeats}
                onChange={(e) => setForm({ ...form, maxSeats: e.target.value })}
                className="w-full h-10 px-3 rounded-lg border border-border bg-background text-sm font-normal tabular-nums"
              />
            </label>

            <label className="space-y-1 text-xs font-semibold text-foreground">
              فتح التسجيل
              <input
                type="datetime-local"
                value={form.registrationOpenAt}
                onChange={(e) => setForm({ ...form, registrationOpenAt: e.target.value })}
                className="w-full h-10 px-3 rounded-lg border border-border bg-background text-sm font-normal"
              />
            </label>

            <label className="space-y-1 text-xs font-semibold text-foreground">
              إغلاق التسجيل
              <input
                type="datetime-local"
                value={form.registrationDeadline}
                onChange={(e) => setForm({ ...form, registrationDeadline: e.target.value })}
                className="w-full h-10 px-3 rounded-lg border border-border bg-background text-sm font-normal"
              />
            </label>

            <label className="space-y-1 text-xs font-semibold text-foreground md:col-span-2">
              صورة الغلاف
              <input
                type="text"
                inputMode="url"
                dir="ltr"
                value={form.coverImageUrl}
                onChange={(e) => setForm({ ...form, coverImageUrl: e.target.value })}
                placeholder="https://..."
                className="w-full h-10 px-3 rounded-lg border border-border bg-background text-sm font-normal text-right"
              />
            </label>

            <label className="space-y-1 text-xs font-semibold text-foreground md:col-span-2">
              الوصف الكامل
              <textarea
                rows={3}
                value={form.fullDescription}
                onChange={(e) => setForm({ ...form, fullDescription: e.target.value })}
                className="w-full p-3 rounded-lg border border-border bg-background text-sm font-normal"
              />
            </label>

            <label className="space-y-1 text-xs font-semibold text-foreground md:col-span-2">
              الشروط
              <textarea
                rows={2}
                value={form.participationTerms}
                onChange={(e) => setForm({ ...form, participationTerms: e.target.value })}
                className="w-full p-3 rounded-lg border border-border bg-background text-sm font-normal"
              />
            </label>

            <label className="space-y-1 text-xs font-semibold text-foreground md:col-span-2">
              التواصل
              <input
                type="text"
                value={form.contactDetails}
                onChange={(e) => setForm({ ...form, contactDetails: e.target.value })}
                className="w-full h-10 px-3 rounded-lg border border-border bg-background text-sm font-normal"
              />
            </label>

            {form.mode === "remote" ? (
              <>
                <label className="space-y-1 text-xs font-semibold text-foreground md:col-span-2">
                  طريقة المشاركة
                  <input
                    type="text"
                    value={form.method}
                    onChange={(e) => setForm({ ...form, method: e.target.value })}
                    className="w-full h-10 px-3 rounded-lg border border-border bg-background text-sm font-normal"
                  />
                </label>
                <label className="space-y-1 text-xs font-semibold text-foreground">
                  بداية فترة المشاركة
                  <input
                    type="datetime-local"
                    value={form.windowStartAt}
                    onChange={(e) => setForm({ ...form, windowStartAt: e.target.value })}
                    className="w-full h-10 px-3 rounded-lg border border-border bg-background text-sm font-normal"
                  />
                </label>
                <label className="space-y-1 text-xs font-semibold text-foreground">
                  نهاية فترة المشاركة
                  <input
                    type="datetime-local"
                    value={form.windowEndAt}
                    onChange={(e) => setForm({ ...form, windowEndAt: e.target.value })}
                    className="w-full h-10 px-3 rounded-lg border border-border bg-background text-sm font-normal"
                  />
                </label>
                <label className="space-y-1 text-xs font-semibold text-foreground md:col-span-2">
                  تعليمات الدخول
                  <textarea
                    rows={2}
                    value={form.entryInstructions}
                    onChange={(e) => setForm({ ...form, entryInstructions: e.target.value })}
                    className="w-full p-3 rounded-lg border border-border bg-background text-sm font-normal"
                  />
                </label>
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-foreground md:col-span-2">
                  <input
                    type="checkbox"
                    checked={form.showUrlOnlyWhenApproved}
                    onChange={(e) =>
                      setForm({ ...form, showUrlOnlyWhenApproved: e.target.checked })
                    }
                  />
                  إظهار الرابط للمقبولين فقط
                </label>
              </>
            ) : (
              <>
                <label className="space-y-1 text-xs font-semibold text-foreground">
                  طريقة التحضير
                  <select
                    value={form.checkInMethod}
                    onChange={(e) => setForm({ ...form, checkInMethod: e.target.value })}
                    className="w-full h-10 px-3 rounded-lg border border-border bg-background text-sm font-normal"
                  >
                    <option value="both">يدوي + QR</option>
                    <option value="qr">QR فقط</option>
                    <option value="manual">يدوي فقط</option>
                  </select>
                </label>
                <label className="space-y-1 text-xs font-semibold text-foreground">
                  صورة الموقع
                  <input
                    type="text"
                    inputMode="url"
                    dir="ltr"
                    value={form.venueImageUrl}
                    onChange={(e) => setForm({ ...form, venueImageUrl: e.target.value })}
                    placeholder="https://..."
                    className="w-full h-10 px-3 rounded-lg border border-border bg-background text-sm font-normal text-right"
                  />
                </label>
                <label className="space-y-1 text-xs font-semibold text-foreground md:col-span-2">
                  العنوان
                  <input
                    type="text"
                    value={form.address}
                    onChange={(e) => setForm({ ...form, address: e.target.value })}
                    className="w-full h-10 px-3 rounded-lg border border-border bg-background text-sm font-normal"
                  />
                </label>
                <label className="space-y-1 text-xs font-semibold text-foreground md:col-span-2">
                  إرشادات الوصول
                  <textarea
                    rows={2}
                    value={form.accessInstructions}
                    onChange={(e) => setForm({ ...form, accessInstructions: e.target.value })}
                    className="w-full p-3 rounded-lg border border-border bg-background text-sm font-normal"
                  />
                </label>
                <label className="space-y-1 text-xs font-semibold text-foreground md:col-span-2">
                  شروط الحضور
                  <textarea
                    rows={2}
                    value={form.attendanceConditions}
                    onChange={(e) => setForm({ ...form, attendanceConditions: e.target.value })}
                    className="w-full p-3 rounded-lg border border-border bg-background text-sm font-normal"
                  />
                </label>
              </>
            )}

            <label className="inline-flex items-center gap-2 text-xs font-semibold text-foreground">
              <input
                type="checkbox"
                checked={form.requiresApproval}
                onChange={(e) => setForm({ ...form, requiresApproval: e.target.checked })}
                className="rounded border-border"
              />
              يتطلب موافقة الإدارة
            </label>

            <label className="inline-flex items-center gap-2 text-xs font-semibold text-foreground">
              <input
                type="checkbox"
                checked={form.featured}
                onChange={(e) => setForm({ ...form, featured: e.target.checked })}
                className="rounded border-border"
              />
              مميزة
            </label>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2">
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2.5 rounded-xl border border-border text-sm font-bold hover:bg-muted"
          >
            إلغاء
          </button>
        )}
        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-primary text-primary-foreground text-sm font-bold hover:opacity-95 disabled:opacity-50"
        >
          <Save className="w-4 h-4" />
          {saving ? "جارٍ الحفظ..." : initialCompetition ? "حفظ" : "إنشاء"}
        </button>
      </div>
    </form>
  );
}
