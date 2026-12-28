import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Laptop, Search, ClipboardList } from "lucide-react";
import { competitionsApi } from "@/lib/competitionsApi";
import CompetitionCard from "@/components/competitions/CompetitionCard";

export default function RemoteCompetitions() {
  const [items, setItems] = useState([]);
  const [categories, setCategories] = useState([]);
  const [category, setCategory] = useState("");
  const [status, setStatus] = useState("");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    competitionsApi
      .getMeta()
      .then((res) => {
        if (active) setCategories(res.categories || []);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    const timer = setTimeout(() => {
      competitionsApi
        .list({ mode: "remote", category, status, search, limit: 48 })
        .then((res) => {
          if (active) setItems(res.items || []);
        })
        .catch((err) => {
          if (active) setError(err.message || "تعذر تحميل المسابقات عن بُعد");
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }, 180);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [category, status, search]);

  return (
    <div dir="rtl" className="w-full max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Link to="/competitions" className="inline-flex items-center gap-1 hover:text-primary">
              <ArrowRight className="w-3.5 h-3.5" />
              المسابقات
            </Link>
            <span>/</span>
            <span className="text-foreground font-semibold">عن بُعد</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-foreground flex items-center gap-2.5">
            <Laptop className="w-6 h-6 text-primary" />
            المسابقات عن بُعد
          </h1>
        </div>

        <Link
          to="/competitions/history"
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-border bg-card text-xs font-bold text-foreground hover:bg-muted whitespace-nowrap shrink-0"
        >
          <ClipboardList className="w-4 h-4 text-primary" />
          تسجيلاتي وشهاداتي
        </Link>
      </div>

      {/* Filters */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-3 p-4 rounded-xl border border-border bg-card">
        <div className="md:col-span-6 relative">
          <Search className="w-4 h-4 text-muted-foreground absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="ابحث باسم المسابقة أو الجهة المنظمة..."
            className="w-full h-10 pr-9 pl-3 rounded-lg border border-border bg-background text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
          />
        </div>

        <div className="md:col-span-3">
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            aria-label="تصفية حسب التصنيف"
            className="w-full h-10 px-3 rounded-lg border border-border bg-background text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
          >
            <option value="">جميع التصنيفات</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nameAr}
              </option>
            ))}
          </select>
        </div>

        <div className="md:col-span-3">
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            aria-label="تصفية حسب الحالة"
            className="w-full h-10 px-3 rounded-lg border border-border bg-background text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
          >
            <option value="">جميع الحالات</option>
            <option value="registration_open">التسجيل مفتوح</option>
            <option value="ongoing">جارية حالياً</option>
            <option value="published">منشورة</option>
            <option value="registration_closed">التسجيل مغلق</option>
            <option value="completed">مكتملة</option>
          </select>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl border border-rose-500/30 bg-rose-500/10 text-sm text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-80 rounded-xl border border-border bg-muted/40 animate-pulse" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-2xl border border-border bg-card p-12 text-center space-y-3">
          <Laptop className="w-10 h-10 text-muted-foreground mx-auto" />
          <h2 className="text-lg font-bold text-foreground">
            لا توجد مسابقات عن بُعد متاحة حالياً
          </h2>
          <p className="text-sm text-muted-foreground max-w-md mx-auto">
            عند إضافة ونشر مسابقات جديدة عن بُعد عبر لوحة المطور، ستظهر هنا مباشرة مع مواعيدها وطريقة المشاركة.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {items.map((comp) => (
            <CompetitionCard key={comp.id} competition={comp} />
          ))}
        </div>
      )}
    </div>
  );
}
