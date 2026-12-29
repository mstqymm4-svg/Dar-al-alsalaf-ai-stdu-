import { useEffect, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Loader2,
  LocateFixed,
  MapPin,
  Search,
} from "lucide-react";
import { toast } from "sonner";
import {
  competitionsApi,
  getGoogleMapsDirectionsUrl,
  normalizeCoordinateValue,
  parseMapLocationInput,
} from "@/lib/competitionsApi";

export default function QuickLocationPicker({
  lat,
  lng,
  venueName,
  onSelectLocation,
  onManualChange,
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [locating, setLocating] = useState(false);
  const [showResults, setShowResults] = useState(false);
  const [showManual, setShowManual] = useState(false);
  const boxRef = useRef(null);

  const numLat = normalizeCoordinateValue(lat);
  const numLng = normalizeCoordinateValue(lng);
  const hasValidCoords =
    Number.isFinite(numLat) &&
    numLat >= -90 &&
    numLat <= 90 &&
    Number.isFinite(numLng) &&
    numLng >= -180 &&
    numLng <= 180;

  useEffect(() => {
    const onOutside = (e) => {
      if (boxRef.current && !boxRef.current.contains(e.target)) {
        setShowResults(false);
      }
    };
    document.addEventListener("mousedown", onOutside);
    return () => document.removeEventListener("mousedown", onOutside);
  }, []);

  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setResults([]);
      setSearching(false);
      return;
    }

    // If user typed/pasted a URL or coordinates, don't run text search
    const parsed = parseMapLocationInput(trimmed);
    if (parsed) {
      setResults([]);
      setShowResults(false);
      return;
    }

    if (trimmed.length < 2) return;
    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const res = await competitionsApi.admin.geocode(trimmed);
        setResults(Array.isArray(res?.items) ? res.items : []);
        setShowResults(true);
      } catch {
        setResults([]);
      } finally {
        setSearching(false);
      }
    }, 350);

    return () => clearTimeout(timer);
  }, [query]);

  const applyParsedCoords = async (targetLat, targetLng, fallbackLabel = "") => {
    onSelectLocation?.({
      lat: String(Number(targetLat.toFixed(6))),
      lng: String(Number(targetLng.toFixed(6))),
      name: fallbackLabel || undefined,
    });
    try {
      const info = await competitionsApi.admin.reverseGeocode(targetLat, targetLng);
      onSelectLocation?.({
        lat: String(Number(targetLat.toFixed(6))),
        lng: String(Number(targetLng.toFixed(6))),
        name: info?.name || fallbackLabel || undefined,
        city: info?.city || undefined,
        country: info?.country || undefined,
        address: info?.address || undefined,
      });
    } catch {
      // Keep coords even if reverse-geocode is temporarily unreachable
    }
  };

  const handleSmartInput = async (value) => {
    setQuery(value);
    const parsed = parseMapLocationInput(value);
    if (!parsed) return;

    if (parsed.needsServerResolve) {
      setSearching(true);
      try {
        const res = await competitionsApi.admin.resolveMapLink(parsed.url);
        if (Number.isFinite(res?.lat) && Number.isFinite(res?.lng)) {
          onSelectLocation?.({
            lat: String(res.lat),
            lng: String(res.lng),
            name: res.name || undefined,
            city: res.city || undefined,
            country: res.country || undefined,
            address: res.address || undefined,
          });
          setQuery("");
          toast.success("تم تحديد الموقع من الرابط");
        }
      } catch (err) {
        toast.error(err?.message || "تعذر قراءة الرابط");
      } finally {
        setSearching(false);
      }
      return;
    }

    setSearching(true);
    await applyParsedCoords(parsed.lat, parsed.lng);
    setSearching(false);
    setQuery("");
    toast.success("تم تحديد الإحداثيات");
  };

  const handleGps = () => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      toast.error("تحديد الموقع غير مدعوم في هذا المتصفح");
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        await applyParsedCoords(pos.coords.latitude, pos.coords.longitude);
        setLocating(false);
        toast.success("تم التقاط موقعك الحالي");
      },
      () => {
        setLocating(false);
        toast.error("تعذر الوصول للموقع، فعّل إذن الموقع أو ابحث بالاسم");
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const pickSearchResult = (item) => {
    onSelectLocation?.({
      lat: String(item.lat),
      lng: String(item.lng),
      name: item.name || undefined,
      city: item.city || undefined,
      country: item.country || undefined,
      address: item.address || undefined,
    });
    setQuery("");
    setResults([]);
    setShowResults(false);
  };

  const mapEmbedUrl = hasValidCoords
    ? `https://www.openstreetmap.org/export/embed.html?bbox=${numLng - 0.015}%2C${numLat - 0.012}%2C${numLng + 0.015}%2C${numLat + 0.012}&layer=mapnik&marker=${numLat}%2C${numLng}`
    : "";

  return (
    <div ref={boxRef} className="space-y-3">
      <div className="flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1">
          {searching ? (
            <Loader2 className="w-4 h-4 text-primary animate-spin absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          ) : (
            <Search className="w-4 h-4 text-muted-foreground absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          )}
          <input
            type="text"
            value={query}
            onChange={(e) => handleSmartInput(e.target.value)}
            onFocus={() => results.length > 0 && setShowResults(true)}
            placeholder="ابحث عن المكان أو الصق رابط خرائط Google"
            className="w-full h-10 pr-9 pl-3 rounded-lg border border-border bg-background text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
          />

          {showResults && results.length > 0 && (
            <ul className="absolute z-30 inset-x-0 mt-1 rounded-xl border border-border bg-card shadow-xl max-h-60 overflow-y-auto divide-y divide-border/60">
              {results.map((item, idx) => (
                <li key={`${item.lat}-${item.lng}-${idx}`}>
                  <button
                    type="button"
                    onClick={() => pickSearchResult(item)}
                    className="w-full text-right px-3.5 py-2.5 hover:bg-muted/70 transition-colors flex items-start gap-2.5"
                  >
                    <MapPin className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                    <span className="min-w-0">
                      <span className="block text-xs font-bold text-foreground truncate">
                        {item.name || item.city || "موقع"}
                      </span>
                      <span className="block text-[11px] text-muted-foreground truncate">
                        {[item.city, item.country].filter(Boolean).join("، ") || item.address}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <button
          type="button"
          onClick={handleGps}
          disabled={locating}
          className="inline-flex items-center justify-center gap-1.5 h-10 px-4 rounded-lg border border-border bg-background text-xs font-bold text-foreground hover:bg-muted whitespace-nowrap shrink-0 disabled:opacity-50"
        >
          {locating ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <LocateFixed className="w-3.5 h-3.5 text-primary" />
          )}
          موقعي الحالي
        </button>
      </div>

      {hasValidCoords && (
        <div className="rounded-xl border border-border overflow-hidden bg-muted/20">
          <iframe
            title="معاينة الموقع"
            src={mapEmbedUrl}
            className="w-full h-40 border-0"
            loading="lazy"
            referrerPolicy="no-referrer"
          />
          <div className="px-3 py-2 flex items-center justify-between gap-2 text-xs bg-card border-t border-border">
            <span className="text-muted-foreground tabular-nums truncate" dir="ltr">
              {numLat.toFixed(5)}, {numLng.toFixed(5)}
            </span>
            <a
              href={getGoogleMapsDirectionsUrl(numLat, numLng, venueName)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-bold text-primary hover:underline whitespace-nowrap"
            >
              <ExternalLink className="w-3 h-3" />
              فتح بالخريطة
            </a>
          </div>
        </div>
      )}

      <div>
        <button
          type="button"
          onClick={() => setShowManual((v) => !v)}
          className="inline-flex items-center gap-1 text-[11px] font-semibold text-muted-foreground hover:text-foreground"
        >
          {showManual ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          إحداثيات يدوية
        </button>

        {showManual && (
          <div className="grid grid-cols-2 gap-3 mt-2">
            <label className="space-y-1 text-xs font-semibold text-foreground">
              خط العرض
              <input
                type="text"
                inputMode="decimal"
                dir="ltr"
                value={lat}
                onChange={(e) => onManualChange?.("lat", e.target.value)}
                placeholder="24.7136"
                className="w-full h-9 px-3 rounded-lg border border-border bg-background text-sm font-normal tabular-nums text-right"
              />
            </label>
            <label className="space-y-1 text-xs font-semibold text-foreground">
              خط الطول
              <input
                type="text"
                inputMode="decimal"
                dir="ltr"
                value={lng}
                onChange={(e) => onManualChange?.("lng", e.target.value)}
                placeholder="46.6753"
                className="w-full h-9 px-3 rounded-lg border border-border bg-background text-sm font-normal tabular-nums text-right"
              />
            </label>
          </div>
        )}
      </div>
    </div>
  );
}
