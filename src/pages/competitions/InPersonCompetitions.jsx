import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowLeft,
  ArrowRight,
  Calendar,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  ExternalLink,
  MapPin,
  Users,
  X,
} from "lucide-react";
import {
  competitionsApi,
  formatArabicDate,
  getGoogleMapsDirectionsUrl,
  STATUS_LABELS,
} from "@/lib/competitionsApi";
import EarthGlobe3D from "@/components/competitions/EarthGlobe3D";

export default function InPersonCompetitions() {
  const [venues, setVenues] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [dockOpen, setDockOpen] = useState(false);
  const [autoRotate, setAutoRotate] = useState(false);

  useEffect(() => {
    let active = true;
    Promise.all([competitionsApi.getVenues(), competitionsApi.getMeta().catch(() => null)])
      .then(([vRes, meta]) => {
        if (!active) return;
        setVenues(vRes.items || []);
        if (meta && typeof meta.defaultGlobeAutoRotate === "boolean") {
          setAutoRotate(meta.defaultGlobeAutoRotate);
        }
      })
      .catch((err) => {
        if (active) setError(err.message || "تعذر تحميل مواقع المسابقات الحضورية");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const selected = venues.find((v) => v.competitionId === selectedId) || null;

  return (
    <div dir="rtl" className="w-full max-w-6xl mx-auto px-4 sm:px-6 py-6 space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Link to="/competitions" className="inline-flex items-center gap-1 hover:text-primary">
              <ArrowRight className="w-3.5 h-3.5" />
              المسابقات
            </Link>
            <span>/</span>
            <span className="text-foreground font-semibold">حضوري</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-foreground flex items-center gap-2.5">
            <MapPin className="w-6 h-6 text-primary" />
            المسابقات الحضورية
          </h1>
        </div>

        <Link
          to="/competitions/history"
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-border bg-card text-xs font-bold text-foreground hover:bg-muted whitespace-nowrap shrink-0"
        >
          <ClipboardList className="w-4 h-4 text-primary" />
          تسجيلاتي وتذاكر الحضور
        </Link>
      </div>

      {error && (
        <div className="p-4 rounded-xl border border-rose-500/30 bg-rose-500/10 text-sm text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {/* Primary Interactive 3D Globe Explorer */}
      <div className="relative w-full h-[54vh] min-h-[400px] max-h-[640px]">
        <EarthGlobe3D
          venues={venues}
          selectedId={selectedId}
          onSelectVenue={(id) => setSelectedId(id)}
          autoRotate={autoRotate}
        />

        {/* Real empty state overlay — NO fake/demo markers */}
        {!loading && venues.length === 0 && (
          <div className="absolute inset-x-4 bottom-4 sm:inset-x-auto sm:right-4 sm:max-w-sm rounded-xl bg-[#0d1f2b]/95 border border-white/15 p-4 text-white space-y-1.5 z-10">
            <p className="text-sm font-bold">لا توجد مسابقات حضورية محددة المواقع حالياً</p>
            <p className="text-xs text-white/75 leading-relaxed">
              تظهر المؤشرات على الكرة الأرضية تلقائياً عند نشر مسابقات حضورية بإحداثيات جغرافية موثقة من لوحة المطور.
            </p>
          </div>
        )}

        {/* Selected Venue Info Card (solid surface, zero backdrop-filter over WebGL) */}
        {selected && (
          <div
            role="dialog"
            aria-label="تفاصيل موقع المسابقة"
            className="absolute inset-x-3 bottom-3 sm:inset-x-auto sm:right-3 sm:bottom-3 sm:w-[370px] rounded-xl bg-card border border-border shadow-2xl overflow-hidden z-20"
          >
            {selected.venueImageUrl && (
              <div className="h-28 w-full bg-muted overflow-hidden border-b border-border">
                <img
                  src={selected.venueImageUrl}
                  alt={selected.venueName}
                  className="w-full h-full object-cover"
                />
              </div>
            )}
            <div className="p-4 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div className="space-y-0.5 min-w-0">
                <p className="text-[11px] font-bold text-primary">
                  {selected.categoryName} · {STATUS_LABELS[selected.status] || selected.status}
                </p>
                <h2 className="text-base font-extrabold text-foreground leading-snug">
                  {selected.title}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSelectedId(null)}
                aria-label="إغلاق البطاقة"
                className="w-8 h-8 rounded-lg flex items-center justify-center hover:bg-muted text-muted-foreground shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {selected.shortDescription && (
              <p className="text-xs text-muted-foreground leading-relaxed line-clamp-2">
                {selected.shortDescription}
              </p>
            )}

            <div className="space-y-1.5 text-xs text-muted-foreground border-y border-border/70 py-2.5">
              <div className="flex items-center gap-2">
                <MapPin className="w-3.5 h-3.5 text-primary shrink-0" />
                <span className="truncate">
                  {selected.venueName} — {selected.city}، {selected.country}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <Calendar className="w-3.5 h-3.5 text-primary shrink-0" />
                <span className="tabular-nums">
                  {selected.startAt ? formatArabicDate(selected.startAt, true) : "الموعد قريباً"}
                </span>
              </div>
              {selected.remainingSeats !== null && selected.remainingSeats !== undefined && (
                <div className="flex items-center gap-2">
                  <Users className="w-3.5 h-3.5 text-primary shrink-0" />
                  <span className="tabular-nums">
                    المقاعد المتاحة: {selected.remainingSeats}
                    {selected.maxSeats ? ` من ${selected.maxSeats}` : ""}
                  </span>
                </div>
              )}
              {selected.attendanceConditions && (
                <p className="text-[11px] text-muted-foreground pt-1 line-clamp-2">
                  شروط الحضور: {selected.attendanceConditions}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Link
                to={`/competitions/${selected.competitionId}`}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-bold hover:opacity-95 whitespace-nowrap"
              >
                {selected.status === "registration_open" ? "التفاصيل والتسجيل" : "التفاصيل"}
                <ArrowLeft className="w-3.5 h-3.5" />
              </Link>
              <a
                href={getGoogleMapsDirectionsUrl(selected.lat, selected.lng, selected.venueName)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-border text-xs font-bold text-foreground hover:bg-muted whitespace-nowrap"
              >
                الاتجاهات
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
            </div>
          </div>
        )}
      </div>

      {/* Collapsible Real Venues Directory */}
      {venues.length > 0 && (
        <div className="rounded-xl border border-border bg-card overflow-hidden">
          <button
            type="button"
            onClick={() => setDockOpen((v) => !v)}
            className="w-full px-5 py-3.5 flex items-center justify-between text-sm font-bold text-foreground hover:bg-muted/40"
          >
            <span className="tabular-nums">
              قائمة المسابقات الحضورية المحددة على الكرة الأرضية ({venues.length})
            </span>
            {dockOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>

          {dockOpen && (
            <div className="border-t border-border divide-y divide-border/70">
              {venues.map((v) => (
                <div
                  key={v.competitionId}
                  className={`px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 transition-colors ${
                    selectedId === v.competitionId ? "bg-primary/5" : "hover:bg-muted/30"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setSelectedId(v.competitionId)}
                    className="text-right space-y-0.5 flex-1 min-w-[200px]"
                  >
                    <p className="text-sm font-bold text-foreground">{v.title}</p>
                    <p className="text-xs text-muted-foreground">
                      {v.venueName} · {v.city}، {v.country} ·{" "}
                      <span className={v.available ? "text-emerald-600 dark:text-emerald-400 font-semibold" : ""}>
                        {STATUS_LABELS[v.status] || v.status}
                      </span>
                    </p>
                  </button>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectedId(v.competitionId)}
                      className="px-3 py-1.5 rounded-lg border border-border text-xs font-semibold hover:bg-muted whitespace-nowrap"
                    >
                      عرض على الكرة
                    </button>
                    <Link
                      to={`/competitions/${v.competitionId}`}
                      className="px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-xs font-bold hover:opacity-95 whitespace-nowrap"
                    >
                      التفاصيل
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
