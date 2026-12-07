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

  const rawName = (getSetting("app_name") || "").trim();
  const appName =
    t.langCode === "ar" &&
    rawName &&
    rawName !== "." &&
    rawName !== "المكتبة الدينية" &&
    rawName.toUpperCase() !== "DAR AL ULOOM"
      ? rawName
      : t.brandName || t.appName || "DAR AL TAWHID";

  const logoUrl = getSetting("logo_url") || "/assets/app-logo.png";
  const appVersion = pkg?.version || "1.0.0";

  const capabilities = [
    { icon: BookOpen, title: t.aboutCap1Title, desc: t.aboutCap1Desc },
    { icon: Video, title: t.aboutCap2Title, desc: t.aboutCap2Desc },
    { icon: Layers, title: t.aboutCap3Title, desc: t.aboutCap3Desc },
    { icon: Heart, title: t.aboutCap4Title, desc: t.aboutCap4Desc },
    { icon: Download, title: t.aboutCap5Title, desc: t.aboutCap5Desc },
    { icon: Globe, title: t.aboutCap6Title, desc: t.aboutCap6Desc },
  ];

  return (
    <div
      dir="rtl"
      className="max-w-3xl mx-auto px-4 sm:px-6 py-6 sm:py-10 space-y-6"
    >
      {/* Page Header with Back Button */}
      <SettingsPageHeader
        title={t.settingsCardAboutTitle}
        subtitle={t.settingsCardAboutDesc}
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
              {t.aboutHeroTagline}
            </p>
          </div>
        </div>

        {/* B. About the Application */}
        <div className="p-5 sm:p-6 space-y-3">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-primary/10 text-primary text-xs font-bold">
            <Sparkles className="w-3.5 h-3.5" />
            <span>{t.aboutAppBadge}</span>
          </div>
          <p className="text-sm sm:text-base text-foreground leading-relaxed">
            {(t.aboutAppBody || "").replace("{appName}", appName)}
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
            {t.aboutMissionTitle}
          </h3>
          <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
            {t.aboutMissionBody}
          </p>
        </div>

        <div className="bg-card border border-border rounded-2xl p-5 sm:p-6 shadow-xs space-y-2.5">
          <div className="w-10 h-10 rounded-xl bg-secondary/10 text-secondary flex items-center justify-center">
            <Compass className="w-5 h-5" />
          </div>
          <h3 className="text-base sm:text-lg font-bold text-foreground">
            {t.aboutVisionTitle}
          </h3>
          <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
            {t.aboutVisionBody}
          </p>
        </div>
      </div>

      {/* E. Application Features */}
      <div className="bg-card border border-border rounded-2xl p-5 sm:p-6 shadow-xs space-y-4">
        <h3 className="text-base sm:text-lg font-bold text-foreground flex items-center gap-2">
          <ShieldCheck className="w-5 h-5 text-primary" />
          <span>{t.aboutCapabilitiesTitle}</span>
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

      {/* F. Application Information */}
      <div className="bg-card border border-border rounded-2xl p-5 sm:p-6 shadow-xs space-y-4">
        <h3 className="text-base sm:text-lg font-bold text-foreground flex items-center gap-2">
          <Info className="w-5 h-5 text-primary" />
          <span>{t.aboutInfoTitle}</span>
        </h3>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs sm:text-sm">
          <div className="p-3.5 rounded-xl bg-muted/40 border border-border/70">
            <p className="text-xs text-muted-foreground">
              {t.aboutAppNameLabel}
            </p>
            <p className="font-bold text-foreground mt-0.5">{appName}</p>
          </div>
          <div className="p-3.5 rounded-xl bg-muted/40 border border-border/70">
            <p className="text-xs text-muted-foreground">
              {t.aboutVersionLabel}
            </p>
            <p className="font-bold font-mono text-foreground mt-0.5" dir="ltr">
              v{appVersion}
            </p>
          </div>
          <div className="p-3.5 rounded-xl bg-muted/40 border border-border/70">
            <p className="text-xs text-muted-foreground">
              {t.aboutPlatformLabel}
            </p>
            <p className="font-bold text-foreground mt-0.5">
              {t.aboutPlatformValue}
            </p>
          </div>
        </div>

        <div className="pt-2 border-t border-border/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="text-xs text-muted-foreground">
            © {new Date().getFullYear()} {appName}. {t.aboutAllRightsReserved}
          </p>
          <Link
            to="/settings/contact"
            className="inline-flex items-center gap-1.5 text-xs font-bold text-primary hover:underline"
          >
            <MessageCircle className="w-4 h-4" />
            <span>{t.settingsCardContactTitle}</span>
          </Link>
        </div>
      </div>
    </div>
  );
}