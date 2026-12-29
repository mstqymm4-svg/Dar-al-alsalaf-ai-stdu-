import { useRef, useState } from "react";
import { ChevronDown, ChevronUp, Edit, ExternalLink, MapPin, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import {
  competitionsApi,
  getGoogleMapsDirectionsUrl,
  normalizeCoordinateValue,
  normalizeNumericText,
  normalizeUrlInput,
  parseCoordinatePair,
} from "@/lib/competitionsApi";
import QuickLocationPicker from "./QuickLocationPicker";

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
  const [showMore, setShowMore] = useState(false);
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
    setShowMore(false);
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

  const handlePickedLocation = (loc) => {
    setFormError("");
    setForm((prev) => ({
      ...prev,
      lat: loc.lat ?? prev.lat,
      lng: loc.lng ?? prev.lng,
      name: loc.name && !prev.name.trim() ? loc.name : prev.name,
      city: loc.city || prev.city,
      country: loc.country || prev.country,
      address: loc.address || prev.address,
    }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (saving) return;
    setFormError("");

    const name = form.name.trim();
    const country = form.country.trim();
    const city = form.city.trim();

    if (!name || !country || !city) {
      showError("أدخل اسم الموقع والدولة والمدينة");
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

    let capacity = null;
    if (String(form.capacity).trim() !== "") {
      const capNum = Number(normalizeNumericText(form.capacity));
      if (!Number.isFinite(capNum) || capNum < 1) {
        showError("السعة غير صالحة");
        return;
      }
      capacity = Math.round(capNum);
    }

    const imageUrl = normalizeUrlInput(form.imageUrl);
    if (imageUrl && !/^https?:\/\//i.test(imageUrl) && !imageUrl.startsWith("/")) {
      showError("رابط الصورة غير صالح");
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
        toast.success("تم التحديث");
      } else {
        await competitionsApi.admin.createVenue(payload);
        toast.success("تمت إضافة الموقع");
      }
      reset();
      await onChanged?.();
    } catch (err) {
      showError(err?.message || "تعذر الحفظ");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (venue) => {
    setDeletingId(venue.id);
    setFormError("");
    try {
      await competitionsApi.admin.deleteVenue(venue.id);
      toast.success("تم الحذف");
      if (editingId === venue.id) reset();
      setConfirmDelete(null);
      await onChanged?.();
    } catch (err) {
      showError(err?.message || "تعذر الحذف");
      setConfirmDelete(null);
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-5">
      {canManage && (
        <form
          onSubmit={handleSubmit}
          noValidate
          className="rounded-xl border border-border bg-card p-4 sm:p-5 space-y-4"
        >
          <h3 className="text-sm font-extrabold text-foreground flex items-center gap-2">
            <MapPin className="w-4 h-4 text-primary" />
            {editingId ? "تعديل موقع" : "إضافة موقع"}
          </h3>

          {formError && (
            <div
              ref={errorRef}
              role="alert"
              className="p-3 rounded-lg border border-rose-500/35 bg-rose-500/10 text-xs font-semibold text-rose-700 dark:text-rose-300"
            >
              {formError}
            </div>
          )}

          <QuickLocationPicker
            lat={form.lat}
            lng={form.lng}
            venueName={form.name}
            onSelectLocation={handlePickedLocation}
            onManualChange={handleCoordinateChange}
          />

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="space-y-1 text-xs font-semibold">
              اسم الموقع *
              <input
                type="text"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="w-full h-10 px-3 rounded-lg border border-border bg-background text-sm font-normal"
              />
            </label>
            <label className="space-y-1 text-xs font-semibold">
              الدولة *
              <input
                type="text"
                value={form.country}
                onChange={(e) => setForm({ ...form, country: e.target.value })}
                className="w-full h-10 px-3 rounded-lg border border-border bg-background text-sm font-normal"
              />
            </label>
            <label className="space-y-1 text-xs font-semibold">
              المدينة *
              <input
                type="text"
                value={form.city}
                onChange={(e) => setForm({ ...form, city: e.target.value })}
                className="w-full h-10 px-3 rounded-lg border border-border bg-background text-sm font-normal"
              />
            </label>
          </div>

          <div className="border-t border-border pt-3">
            <button
              type="button"
              onClick={() => setShowMore((v) => !v)}
              className="inline-flex items-center gap-1 text-xs font-bold text-muted-foreground hover:text-foreground"
            >
              {showMore ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              خيارات إضافية
            </button>

            {showMore && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3">
                <label className="space-y-1 text-xs font-semibold sm:col-span-2">
                  العنوان
                  <input
                    type="text"
                    value={form.address}
                    onChange={(e) => setForm({ ...form, address: e.target.value })}
                    className="w-full h-9 px-3 rounded-lg border border-border bg-background text-sm font-normal"
                  />
                </label>
                <label className="space-y-1 text-xs font-semibold">
                  السعة
                  <input
                    type="text"
                    inputMode="numeric"
                    value={form.capacity}
                    onChange={(e) => setForm({ ...form, capacity: e.target.value })}
                    className="w-full h-9 px-3 rounded-lg border border-border bg-background text-sm font-normal tabular-nums"
                  />
                </label>
                <label className="space-y-1 text-xs font-semibold">
                  التواصل
                  <input
                    type="text"
                    value={form.contactInfo}
                    onChange={(e) => setForm({ ...form, contactInfo: e.target.value })}
                    className="w-full h-9 px-3 rounded-lg border border-border bg-background text-sm font-normal"
                  />
                </label>
                <label className="space-y-1 text-xs font-semibold sm:col-span-2">
                  صورة الموقع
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
                <label className="space-y-1 text-xs font-semibold sm:col-span-2">
                  إرشادات الوصول
                  <textarea
                    rows={2}
                    value={form.directionsNote}
                    onChange={(e) => setForm({ ...form, directionsNote: e.target.value })}
                    className="w-full p-2.5 rounded-lg border border-border bg-background text-sm font-normal"
                  />
                </label>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2">
            {editingId && (
              <button
                type="button"
                onClick={reset}
                className="px-4 py-2 rounded-lg border border-border text-xs font-bold hover:bg-muted"
              >
                إلغاء
              </button>
            )}
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-bold hover:opacity-95 disabled:opacity-50"
            >
              <Plus className="w-4 h-4" />
              {saving ? "جارٍ الحفظ..." : editingId ? "حفظ" : "إضافة"}
            </button>
          </div>
        </form>
      )}

      {loadError && !formError && (
        <div className="p-3.5 rounded-xl border border-amber-500/35 bg-amber-500/10 text-xs text-amber-800 dark:text-amber-300 flex items-center justify-between gap-2">
          <span>{loadError}</span>
          <button
            type="button"
            onClick={() => onChanged?.()}
            className="px-3 py-1 rounded-md border border-amber-500/40 font-bold"
          >
            إعادة
          </button>
        </div>
      )}

      {loading && venues.length === 0 ? (
        <div className="h-32 rounded-xl border border-border bg-muted/40 animate-pulse" />
      ) : venues.length === 0 ? (
        <div className="p-10 rounded-xl border border-border bg-card text-center text-xs text-muted-foreground">
          لا توجد مواقع محفوظة
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {venues.map((v) => (
            <div key={v.id} className="p-4 rounded-xl border border-border bg-card flex items-start justify-between gap-3">
              <div className="min-w-0 space-y-1">
                <p className="text-sm font-bold text-foreground truncate">{v.name}</p>
                <p className="text-xs text-muted-foreground">
                  {[v.city, v.country].filter(Boolean).join(" · ")}
                  {v.capacity ? ` · سعة ${v.capacity}` : ""}
                  {` · ${v.linkedCompetitionsCount ?? 0} مسابقة`}
                </p>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <a
                  href={getGoogleMapsDirectionsUrl(v.lat, v.lng, v.name)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-8 h-8 rounded-lg border border-border flex items-center justify-center hover:bg-muted"
                  title="الخريطة"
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
                      title="تعديل"
                      className="w-8 h-8 rounded-lg border border-border flex items-center justify-center hover:bg-muted"
                    >
                      <Edit className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={deletingId === v.id}
                      onClick={() => setConfirmDelete(v)}
                      title="حذف"
                      className="w-8 h-8 rounded-lg border border-rose-500/30 text-rose-600 flex items-center justify-center hover:bg-rose-500/10 disabled:opacity-40"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </>
                )}
              </div>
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
            <h3 className="text-base font-extrabold text-foreground">حذف الموقع</h3>
            <p className="text-xs text-foreground font-semibold">{confirmDelete.name}</p>
            {(confirmDelete.linkedCompetitionsCount ?? 0) > 0 && (
              <p className="text-xs text-amber-600 dark:text-amber-400 font-bold">
                مرتبط بـ {confirmDelete.linkedCompetitionsCount} مسابقة
              </p>
            )}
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
