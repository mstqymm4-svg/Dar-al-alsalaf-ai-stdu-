import { Link } from "react-router-dom";
import {
  BookOpen,
  Video,
  Heart,
  Download,
  Sparkles,
  Target,
  Compass,
  ShieldCheck,
  Info,
  MessageCircle,
  Layers,
  Globe,
} from "lucide-react";
import { useT } from "@/lib/i18n";
import { getSetting } from "@/lib/settingsStore";
import { DEFAULT_PROFILE_COVER } from "@/lib/activeUser";
import SettingsPageHeader from "@/components/settings/SettingsPageHeader";
import pkg from "../../package.json";

export default function About() {
  const t = useT();
  const isRtl = (t.dir || "rtl") === "rtl";

  const rawName = (getSetting("app_name") || "").trim();
  const appName =
    isRtl &&
    rawName &&
    rawName !== "." &&
    rawName !== "المكتبة الدينية" &&
    rawName.toUpperCase() !== "DAR AL ULOOM"
      ? rawName
      : t.brandName || t.appName || "DAR AL TAWHID";

  const logoUrl = getSetting("logo_url") || "/assets/app-logo.png";
  const appVersion = pkg?.version || "1.0.0";

  const capabilities = [
    {
      icon: BookOpen,
      title: isRtl ? "مكتبة الكتب الإسلامية" : "Islamic Books Library",
      desc: isRtl
        ? "مجموعة واسعة من الكتب والمؤلفات الشرعية مع قارئ ذكي يدعم البحث، العلامات المرجعية، وتخصيص الخطوط."
        : "A curated collection of authentic Islamic books with an intelligent reader supporting search, bookmarks, and typography controls.",
    },
    {
      icon: Video,
      title: isRtl ? "الدروس والمحاضرات المرئية" : "Educational Videos",
      desc: isRtl
        ? "مشغل مرئي متكامل للمحاضرات والدروس العلمية مع إمكانية تدوين الفوائد وحفظ المواضع الزمنية."
        : "Integrated video player for scholarly lectures and lessons with timestamped notes and bookmarks.",
    },
    {
      icon: Layers,
      title: isRtl ? "موارد التعلم الرقمي" : "Digital Learning Resources",
      desc: isRtl
        ? "فهارس موضوعية وتصنيفات علمية دقيقة تسهّل الوصول إلى العقيدة والفقه والحديث والتفسير."
        : "Structured categories and tables of contents across Aqeedah, Fiqh, Hadith, Tafsir, and Seerah.",
    },
    {
      icon: Heart,
      title: isRtl ? "قائمة المفضلة الموحدة" : "Favorites & Collections",
      desc: isRtl
        ? "احفظ كتبك ومقاطعك المرئية المفضلة في مكان واحد مع مزامنة سحابية عبر بريدك الموثق."
        : "Save your favorite books and video lectures in one place with cloud backup across your devices.",
    },
    {
      icon: Download,
      title: isRtl ? "التحميل والقراءة دون إنترنت" : "Offline Downloads",
      desc: isRtl
        ? "حمّل الكتب والمواد العلمية لقراءتها وتصفحها في أي وقت دون الحاجة لاتصال بالإنترنت."
        : "Download books and study materials for reliable offline reading anytime, anywhere.",
    },
    {
      icon: Globe,
      title: isRtl ? "دعم متعدد اللغات" : "Multilingual Experience",
      desc: isRtl
        ? "واجهة تدعم العربية والإنجليزية بشكل كامل مع تبديل فوري لاتجاه العرض (RTL / LTR)."
        : "Full bilingual interface supporting Arabic and English with instant RTL and LTR layout switching.",
    },
  ];

  return (
    <div
      dir={t.dir || "rtl"}
      className="max-w-3xl mx-auto px-4 sm:px-6 py-6 sm:py-10 space-y-6"
    >
      {/* Page Header with Back Button */}
      <SettingsPageHeader
        title={
          t.settingsCardAboutTitle ||
          (isRtl ? "عن دار التوحيد" : "About DAR AL TAWHID")
        }
        subtitle={
          t.settingsCardAboutDesc ||
          (isRtl
            ? "تعرف على المزيد حول التطبيق"
            : "Learn more about the application")
        }
      />

      {/* A. Application Branding with Selective Geometric Header */}
      <div className="relative overflow-hidden rounded-3xl border border-border bg-card shadow-xs">
        <div className="relative h-44 sm:h-52 w-full overflow-hidden">
          <img
            src={DEFAULT_PROFILE_COVER}
            alt="DAR AL TAWHID Geometric Header"
            className="w-full h-full object-cover object-center"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/40 to-black/20" />
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-6">
            <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-card/95 p-1.5 shadow-lg border border-white/25 mb-3 flex items-center justify-center overflow-hidden">
              {logoUrl ? (
                <img
                  src={logoUrl}
                  alt={appName}
                  className="w-full h-full object-contain rounded-xl"
                />
              ) : (
                <BookOpen className="w-8 h-8 text-primary" />
              )}
            </div>
            <h2 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight drop-shadow-xs">
              {appName}
            </h2>
            <p className="text-xs sm:text-sm text-white/90 mt-1 max-w-lg font-medium">
              {isRtl
                ? "منصة رقمية متكاملة لنشر العلم الشرعي الأصيل والكتب الإسلامية والدروس المرئية"
                : "A dedicated digital platform for authentic Islamic books, scholarly lectures, and structured knowledge"}
            </p>
          </div>
        </div>

        {/* B. About the Application */}
        <div className="p-5 sm:p-6 space-y-3">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-primary/10 text-primary text-xs font-bold">
            <Sparkles className="w-3.5 h-3.5" />
            <span>{isRtl ? "نبذة عن التطبيق" : "About the Application"}</span>
          </div>
          <p className="text-sm sm:text-base text-foreground leading-relaxed">
            {isRtl
              ? `تطبيق ${appName} هو مكتبة إسلامية رقمية حديثة تجمع بين أصالة المحتوى الشرعي وأحدث تقنيات القراءة والمشاهدة الرقمية. يوفّر التطبيق لطلبة العلم والقراء بيئة هادئة وموثوقة خالية من الإعلانات للوصول إلى أمهات الكتب والدروس العلمية في مختلف الفنون الشرعية.`
              : `${appName} is a modern digital Islamic library uniting authentic scholarly works with a refined reading and viewing experience. It provides students of knowledge and general readers with a distraction-free, ad-free environment to explore foundational Islamic texts and lectures.`}
          </p>
        </div>
      </div>

      {/* C. Mission & D. Vision */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="bg-card border border-border rounded-2xl p-5 sm:p-6 shadow-xs space-y-2.5">
          <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
            <Target className="w-5 h-5" />
          </div>
          <h3 className="text-base sm:text-lg font-bold text-foreground">
            {isRtl ? "رسالتنا" : "Our Mission"}
          </h3>
          <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
            {isRtl
              ? "تيسير الوصول إلى العلم الشرعي الصحيح على منهج الكتاب والسنة، وتقديمه في قالب تقني احترافي يخدم القارئ والباحث في كل مكان مجاناً وبأعلى معايير الجودة."
              : "To make authentic Islamic knowledge rooted in the Quran and Sunnah easily accessible worldwide through a free, high-craft digital platform tailored for readers and researchers."}
          </p>
        </div>

        <div className="bg-card border border-border rounded-2xl p-5 sm:p-6 shadow-xs space-y-2.5">
          <div className="w-10 h-10 rounded-xl bg-secondary/10 text-secondary flex items-center justify-center">
            <Compass className="w-5 h-5" />
          </div>
          <h3 className="text-base sm:text-lg font-bold text-foreground">
            {isRtl ? "رؤيتنا" : "Our Vision"}
          </h3>
          <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
            {isRtl
              ? "أن تكون منصة دار التوحيد المرجع الرقمي الأول والمتكامل للمكتبة الإسلامية الموثوقة، مع دعم القراءة الذكية والعمل دون اتصال بالإنترنت بلغات متعددة."
              : "To become a premier, trusted digital reference for Islamic literature and audio-visual learning, empowering continuous study online and offline across languages."}
          </p>
        </div>
      </div>

      {/* E. Application Features */}
      <div className="bg-card border border-border rounded-2xl p-5 sm:p-6 shadow-xs space-y-4">
        <h3 className="text-base sm:text-lg font-bold text-foreground flex items-center gap-2">
          <ShieldCheck className="w-5 h-5 text-primary" />
          <span>{isRtl ? "مزايا وإمكانات التطبيق" : "Application Features"}</span>
        </h3>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          {capabilities.map((cap, idx) => {
            const IconComponent = cap.icon;
            return (
              <div
                key={idx}
                className="p-4 rounded-2xl bg-muted/35 border border-border/80 flex items-start gap-3.5"
              >
                <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                  <IconComponent className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h4 className="text-sm font-bold text-foreground">
                    {cap.title}
                  </h4>
                  <p className="text-xs text-muted-foreground leading-relaxed mt-1">
                    {cap.desc}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* F. Application Information (Read from actual project configuration) */}
      <div className="bg-card border border-border rounded-2xl p-5 sm:p-6 shadow-xs space-y-4">
        <h3 className="text-base sm:text-lg font-bold text-foreground flex items-center gap-2">
          <Info className="w-5 h-5 text-primary" />
          <span>
            {isRtl ? "معلومات الإصدار والتطبيق" : "Application Information"}
          </span>
        </h3>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs sm:text-sm">
          <div className="p-3.5 rounded-xl bg-muted/40 border border-border/70">
            <p className="text-xs text-muted-foreground">
              {isRtl ? "اسم التطبيق" : "Application Name"}
            </p>
            <p className="font-bold text-foreground mt-0.5">{appName}</p>
          </div>
          <div className="p-3.5 rounded-xl bg-muted/40 border border-border/70">
            <p className="text-xs text-muted-foreground">
              {isRtl ? "رقم الإصدار" : "Version Number"}
            </p>
            <p className="font-bold font-mono text-foreground mt-0.5" dir="ltr">
              v{appVersion}
            </p>
          </div>
          <div className="p-3.5 rounded-xl bg-muted/40 border border-border/70">
            <p className="text-xs text-muted-foreground">
              {isRtl ? "البيئة والمنصة" : "Platform Engine"}
            </p>
            <p className="font-bold text-foreground mt-0.5">
              {isRtl ? "ويب وتطبيق أندرويد (PWA)" : "Web & Android (PWA)"}
            </p>
          </div>
        </div>

        <div className="pt-2 border-t border-border/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="text-xs text-muted-foreground">
            © {new Date().getFullYear()} {appName}.{" "}
            {isRtl ? "جميع الحقوق محفوظة." : "All rights reserved."}
          </p>
          <Link
            to="/settings/contact"
            className="inline-flex items-center gap-1.5 text-xs font-bold text-primary hover:underline"
          >
            <MessageCircle className="w-4 h-4" />
            <span>
              {t.settingsCardContactTitle ||
                (isRtl ? "تواصل مع فريقنا" : "Contact Our Team")}
            </span>
          </Link>
        </div>
      </div>
    </div>
  );
}