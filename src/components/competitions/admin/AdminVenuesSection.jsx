import { useRef, useState } from "react";
import { Edit, ExternalLink, MapPin, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import {
  competitionsApi,
  getGoogleMapsDirectionsUrl,
  normalizeCoordinateValue,
  normalizeNumericText,
  normalizeUrlInput,
  parseCoordinatePair,
} from "@/lib/competitionsApi";

const EMPTY = {
  name: "",
  country: "",
  city: "",
  address: "",
  lat: "",
  lng: "",
  imageUrl: "",
  capacity: "",
  directionsNote: "",
  contactInfo: "",
};

export default function AdminVenuesSection({
  venues = [],
  loading = false,
  loadError = "",
  canManage = false,
  onChanged,
}) {
  const [form, setForm] = useState(EMPTY);
  const [editingId, setEditingId] = useState(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [deletingId, setDeletingId] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(null);
  const errorRef = useRef(null);

  const showError = (msg) => {
    setFormError(msg);
    toast.error(msg);
    setTimeout(() => {
      errorRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 20);
  };

  const reset = () => {
    setForm(EMPTY);
    setEditingId(null);
    setFormError("");
  };

  const handleCoordinateChange = (field, raw) => {
    const pair = parseCoordinatePair(raw);
    if (pair) {
      setForm((prev) => ({ ...prev, lat: pair.lat, lng: pair.lng }));
      setFormError("");
      return;
    }
    setForm((prev) => ({ ...prev, [field]: raw }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (saving) return;
    setFormError("");

    const name = form.name.trim();
    const country = form.country.trim();
    const city = form.city.trim();

    if (!name || !country || !city) {
      showError("اسم الموقع والدولة والمدينة حقول إلزامية");
      return;
    }

    const latNum = normalizeCoordinateValue(form.lat);
    const lngNum = normalizeCoordinateValue(form.lng);
    if (!Number.isFinite(latNum) || latNum < -90 || latNum > 90) {
      showError("خط العرض غير صالح — أدخل رقماً بين -90 و 90 (أو الصق الإحداثيتين معاً مثل 24.7136, 46.6753)");
      return;
    }
    if (!Number.isFinite(lngNum) || lngNum < -180 || lngNum > 180) {
      showError("خط الطول غير صالح — أدخل رقماً بين -180 و 180 (أو الصق الإحداثيتين معاً مثل 24.7136, 46.6753)");
      return;
    }

    let capacity = null;
    if (String(form.capacity).trim() !== "") {
      const capNum = Number(normalizeNumericText(form.capacity));
      if (!Number.isFinite(capNum) || capNum < 1) {
        showError("السعة الاستيعابية يجب أن تكون رقماً صحيحاً أكبر من 0");
        return;
      }
      capacity = Math.round(capNum);
    }

    const imageUrl = normalizeUrlInput(form.imageUrl);
    if (imageUrl && !/^https?:\/\//i.test(imageUrl) && !imageUrl.startsWith("/")) {
      showError("رابط صورة الموقع غير صالح (يجب أن يبدأ بـ https:// أو http://)");
      return;
    }

    setSaving(true);
    try {
      const payload = {
        name,
        country,
        city,
        address: form.address.trim(),
        lat: latNum,
        lng: lngNum,
        imageUrl,
        capacity,
        directionsNote: form.directionsNote.trim(),
        contactInfo: form.contactInfo.trim(),
      };
      if (editingId) {
        await competitionsApi.admin.updateVenue(editingId, payload);
        toast.success("تم تحديث بيانات الموقع بنجاح");
      } else {
        await competitionsApi.admin.createVenue(payload);
        toast.success("تمت إضافة الموقع الجغرافي بنجاح");
      }
      reset();
      await onChanged?.();
    } catch (err) {
      showError(err?.message || "تعذر حفظ الموقع الجغرافي");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (venue) => {
    setDeletingId(venue.id);
    setFormError("");
    try {
      await competitionsApi.admin.deleteVenue(venue.id);
      toast.success(`تم حذف الموقع «${venue.name}»`);
      if (editingId === venue.id) reset();
      setConfirmDelete(null);
      await onChanged?.();
    } catch (err) {
      showError(err?.message || "تعذر حذف الموقع");
      setConfirmDelete(null);
    } finally {
      setDeletingId(null);
    }
  };

  const previewLat = normalizeCoordinateValue(form.lat);
  const previewLng = normalizeCoordinateValue(form.lng);
  const hasValidPreviewCoords =
    Number.isFinite(previewLat) &&
    previewLat >= -90 &&
    previewLat <= 90 &&
    Number.isFinite(previewLng) &&
    previewLng >= -180 &&
    previewLng <= 180;

  return (
    <div className="space-y-6">
      {canManage && (
        <form
          onSubmit={handleSubmit}
          noValidate
          className="rounded-xl border border-border bg-card p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-extrabold text-foreground flex items-center gap-2">
              <MapPin className="w-4 h-4 text-primary" />
              {editingId ? "تعديل موقع جغرافي" : "إضافة موقع جغرافي جديد"}
            </h3>
            {hasValidPreviewCoords && (
              <a
                href={getGoogleMapsDirectionsUrl(previewLat, previewLng, form.name)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[11px] font-bold text-primary hover:underline"
              >
                <ExternalLink className="w-3 h-3" />
                معاينة الإحداثيات على الخريطة
              </a>
            )}
          </div>

          {formError && (
            <div
              ref={errorRef}
              role="alert"
              className="p-3 rounded-lg border border-rose-500/35 bg-rose-500/10 text-xs font-semibold text-rose-700 dark:text-rose-300"
            >
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <label className="space-y-1 text-xs font-semibold">
              اسم الموقع *
              <input
                type="text"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="مثال: جامع الملك خالد"
                className="w-full h-9 px-3 rounded-lg border border-border bg-background text-sm font-normal"
              />
            </label>
            <label className="space-y-1 text-xs font-semibold">
              الدولة *
              <input
                type="text"
                value={form.country}
                onChange={(e) => setForm({ ...form, country: e.target.value })}
                placeholder="مثال: السعودية"
                className="w-full h-9 px-3 rounded-lg border border-border bg-background text-sm font-normal"
              />
            </label>
            <label className="space-y-1 text-xs font-semibold">
              المدينة *
              <input
                type="text"
                value={form.city}
                onChange={(e) => setForm({ ...form, city: e.target.value })}
                placeholder="مثال: الرياض"
                className="w-full h-9 px-3 rounded-lg border border-border bg-background text-sm font-normal"
              />
            </label>
            <label className="space-y-1 text-xs font-semibold md:col-span-2">
              العنوان التفصيلي
              <input
                type="text"
                value={form.address}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
                placeholder="الحي والشارع وأقرب معلم"
                className="w-full h-9 px-3 rounded-lg border border-border bg-background text-sm font-normal"
              />
            </label>
            <label className="space-y-1 text-xs font-semibold">
              السعة الاستيعابية
              <input
                type="text"
                inputMode="numeric"
                value={form.capacity}
                onChange={(e) => setForm({ ...form, capacity: e.target.value })}
                placeholder="اختياري"
                className="w-full h-9 px-3 rounded-lg border border-border bg-background text-sm font-normal tabular-nums"
              />
            </label>
            <label className="space-y-1 text-xs font-semibold">
              خط العرض Latitude *
              <input
                type="text"
                inputMode="decimal"
                dir="ltr"
                value={form.lat}
                onChange={(e) => handleCoordinateChange("lat", e.target.value)}
                placeholder="24.7136 أو 24.7136, 46.6753"
                className="w-full h-9 px-3 rounded-lg border border-border bg-background text-sm font-normal tabular-nums text-right"
              />
            </label>
            <label className="space-y-1 text-xs font-semibold">
              خط الطول Longitude *
              <input
                type="text"
                inputMode="decimal"
                dir="ltr"
                value={form.lng}
                onChange={(e) => handleCoordinateChange("lng", e.target.value)}
                placeholder="46.6753"
                className="w-full h-9 px-3 rounded-lg border border-border bg-background text-sm font-normal tabular-nums text-right"
              />
            </label>
            <label className="space-y-1 text-xs font-semibold">
              بيانات التواصل
              <input
                type="text"
                value={form.contactInfo}
                onChange={(e) => setForm({ ...form, contactInfo: e.target.value })}
                placeholder="هاتف أو بريد اختياري"
                className="w-full h-9 px-3 rounded-lg border border-border bg-background text-sm font-normal"
              />
            </label>
            <label className="space-y-1 text-xs font-semibold md:col-span-3">
              رابط صورة الموقع (اختياري)
              <input
                type="text"
                inputMode="url"
                dir="ltr"
                value={form.imageUrl}
                onChange={(e) => setForm({ ...form, imageUrl: e.target.value })}
                placeholder="https://..."
                className="w-full h-9 px-3 rounded-lg border border-border bg-background text-sm font-normal text-right"
              />
            </label>
            <label className="space-y-1 text-xs font-semibold md:col-span-3">
              إرشادات الوصول (اختياري)
              <textarea
                rows={2}
                value={form.directionsNote}
                onChange={(e) => setForm({ ...form, directionsNote: e.target.value })}
                placeholder="مثال: المدخل الشمالي بجانب المواقف الرئيسية"
                className="w-full p-2.5 rounded-lg border border-border bg-background text-sm font-normal"
              />
            </label>
          </div>

          <p className="text-[11px] text-muted-foreground">
            يمكنك لصق الإحداثيتين معاً من خرائط Google مباشرة داخل حقل خط العرض (مثل: 24.7136, 46.6753) وسيتم تقسيمهما تلقائياً.
          </p>

          <div className="flex flex-wrap items-center justify-end gap-2">
            {editingId && (
              <button
                type="button"
                onClick={reset}
                className="px-4 py-2 rounded-lg border border-border text-xs font-bold hover:bg-muted"
              >
                إلغاء التعديل
              </button>
            )}
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-bold hover:opacity-95 disabled:opacity-50"
            >
              <Plus className="w-4 h-4" />
              {saving ? "جارٍ الحفظ..." : editingId ? "حفظ التحديث" : "إضافة الموقع"}
            </button>
          </div>
        </form>
      )}

      {loadError && !formError && (
        <div className="p-4 rounded-xl border border-amber-500/35 bg-amber-500/10 text-xs text-amber-800 dark:text-amber-300 flex items-center justify-between gap-2">
          <span>{loadError}</span>
          <button
            type="button"
            onClick={() => onChanged?.()}
            className="px-3 py-1 rounded-md border border-amber-500/40 font-bold"
          >
            إعادة المحاولة
          </button>
        </div>
      )}

      {loading && venues.length === 0 ? (
        <div className="h-32 rounded-xl border border-border bg-muted/40 animate-pulse" />
      ) : venues.length === 0 ? (
        <div className="p-10 rounded-xl border border-border bg-card text-center text-sm text-muted-foreground">
          لا توجد مواقع جغرافية مسجلة حالياً.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {venues.map((v) => (
            <div key={v.id} className="p-4 rounded-xl border border-border bg-card space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-bold text-foreground truncate">{v.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {v.city}، {v.country}
                    {v.capacity ? ` · سعة ${v.capacity}` : ""}
                  </p>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <a
                    href={getGoogleMapsDirectionsUrl(v.lat, v.lng, v.name)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-8 h-8 rounded-lg border border-border flex items-center justify-center hover:bg-muted"
                    title="معاينة على الخريطة"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                  {canManage && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(v.id);
                          setFormError("");
                          setForm({
                            name: v.name || "",
                            country: v.country || "",
                            city: v.city || "",
                            address: v.address || "",
                            lat: v.lat ?? "",
                            lng: v.lng ?? "",
                            imageUrl: v.imageUrl || "",
                            capacity: v.capacity ?? "",
                            directionsNote: v.directionsNote || "",
                            contactInfo: v.contactInfo || "",
                          });
                        }}
                        title="تعديل الموقع"
                        className="w-8 h-8 rounded-lg border border-border flex items-center justify-center hover:bg-muted"
                      >
                        <Edit className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={deletingId === v.id}
                        onClick={() => setConfirmDelete(v)}
                        title="حذف الموقع"
                        className="w-8 h-8 rounded-lg border border-rose-500/30 text-rose-600 flex items-center justify-center hover:bg-rose-500/10 disabled:opacity-40"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </>
                  )}
                </div>
              </div>
              <div className="text-[11px] font-mono text-muted-foreground tabular-nums" dir="ltr">
                {v.lat}, {v.lng}
              </div>
              <p className="text-xs text-muted-foreground tabular-nums">
                مرتبط بـ {v.linkedCompetitionsCount ?? 0} مسابقة
              </p>
            </div>
          ))}
        </div>
      )}

      {confirmDelete && (
        <div
          className="fixed inset-0 z-[95] bg-black/60 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => !deletingId && setConfirmDelete(null)}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-card border border-border p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-extrabold text-foreground">تأكيد حذف الموقع</h3>
            <p className="text-xs text-muted-foreground leading-relaxed">
              هل تريد حذف الموقع <strong className="text-foreground">{confirmDelete.name}</strong>؟
              {(confirmDelete.linkedCompetitionsCount ?? 0) > 0 && (
                <span className="block mt-1 text-amber-600 dark:text-amber-400 font-bold">
                  مرتبط حالياً بـ {confirmDelete.linkedCompetitionsCount} مسابقة ولا يمكن حذفه قبل فك الارتباط.
                </span>
              )}
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={Boolean(deletingId)}
                onClick={() => setConfirmDelete(null)}
                className="px-4 py-2 rounded-lg border border-border text-xs font-bold hover:bg-muted"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={Boolean(deletingId) || (confirmDelete.linkedCompetitionsCount ?? 0) > 0}
                onClick={() => handleDelete(confirmDelete)}
                className="px-4 py-2 rounded-lg bg-rose-600 text-white text-xs font-bold hover:opacity-95 disabled:opacity-40"
              >
                {deletingId ? "جارٍ الحذف..." : "حذف"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
