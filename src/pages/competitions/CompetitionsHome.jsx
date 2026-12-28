import { Link } from "react-router-dom";
import { ArrowLeft, Laptop, MapPin } from "lucide-react";

/**
 * Redesigned Dar Al Tawhid Competitions Home.
 * Strictly presents ONLY two clear, balanced pathways: حضوري & عن بُعد.
 * Zero 3D globe here, zero stat clutter, zero redundant cards or decorations.
 */
export default function CompetitionsHome() {
  return (
    <section
      dir="rtl"
      className="min-h-[calc(100dvh-9rem)] w-full max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-16 flex flex-col justify-center"
    >
      <header className="text-center max-w-xl mx-auto mb-10 sm:mb-12 space-y-3">
        <h1 className="text-3xl sm:text-5xl font-extrabold text-foreground tracking-tight">
          المسابقات
        </h1>
        <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
          اختر طريقة المشاركة المناسبة لاستعراض المسابقات المتاحة
        </p>
      </header>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5 sm:gap-6 items-stretch">
        {/* In-Person Pathway */}
        <Link
          to="/competitions/in-person"
          className="group relative overflow-hidden rounded-2xl border border-border bg-card p-8 sm:p-10 flex flex-col justify-between min-h-[260px] transition-all duration-300 hover:border-primary/70 hover:-translate-y-0.5 hover:shadow-xl hover:shadow-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-20 -left-20 w-56 h-56 rounded-full bg-primary/10 blur-3xl transition-opacity duration-300 opacity-60 group-hover:opacity-100"
          />

          <div className="relative space-y-5">
            <div className="w-14 h-14 rounded-2xl bg-primary/10 text-primary border border-primary/20 flex items-center justify-center transition-colors duration-300 group-hover:bg-primary group-hover:text-primary-foreground">
              <MapPin className="w-7 h-7" />
            </div>

            <div className="space-y-2">
              <h2 className="text-2xl sm:text-3xl font-extrabold text-foreground">
                حضوري
              </h2>
              <p className="text-sm sm:text-[15px] text-muted-foreground leading-relaxed max-w-sm">
                استعرض مواقع المسابقات الحضورية على الكرة الأرضية التفاعلية وسجّل حضورك مباشرة.
              </p>
            </div>
          </div>

          <div className="relative pt-8 flex items-center justify-between border-t border-border/60 mt-8">
            <span className="text-sm font-bold text-primary">استعراض المواقع الحضورية</span>
            <span className="w-9 h-9 rounded-full border border-border bg-background flex items-center justify-center text-primary transition-all duration-300 group-hover:bg-primary group-hover:text-primary-foreground group-hover:border-primary">
              <ArrowLeft className="w-4 h-4 transition-transform duration-300 group-hover:-translate-x-0.5" />
            </span>
          </div>
        </Link>

        {/* Remote Pathway */}
        <Link
          to="/competitions/remote"
          className="group relative overflow-hidden rounded-2xl border border-border bg-card p-8 sm:p-10 flex flex-col justify-between min-h-[260px] transition-all duration-300 hover:border-secondary/70 hover:-translate-y-0.5 hover:shadow-xl hover:shadow-secondary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-20 -left-20 w-56 h-56 rounded-full bg-secondary/10 blur-3xl transition-opacity duration-300 opacity-60 group-hover:opacity-100"
          />

          <div className="relative space-y-5">
            <div className="w-14 h-14 rounded-2xl bg-secondary/10 text-secondary border border-secondary/20 flex items-center justify-center transition-colors duration-300 group-hover:bg-secondary group-hover:text-white">
              <Laptop className="w-7 h-7" />
            </div>

            <div className="space-y-2">
              <h2 className="text-2xl sm:text-3xl font-extrabold text-foreground">
                عن بُعد
              </h2>
              <p className="text-sm sm:text-[15px] text-muted-foreground leading-relaxed max-w-sm">
                شارك في المسابقات واللقاءات المنظَّمة عبر المنصات الإلكترونية من أي مكان.
              </p>
            </div>
          </div>

          <div className="relative pt-8 flex items-center justify-between border-t border-border/60 mt-8">
            <span className="text-sm font-bold text-secondary">استعراض المسابقات عن بُعد</span>
            <span className="w-9 h-9 rounded-full border border-border bg-background flex items-center justify-center text-secondary transition-all duration-300 group-hover:bg-secondary group-hover:text-white group-hover:border-secondary">
              <ArrowLeft className="w-4 h-4 transition-transform duration-300 group-hover:-translate-x-0.5" />
            </span>
          </div>
        </Link>
      </div>
    </section>
  );
}
