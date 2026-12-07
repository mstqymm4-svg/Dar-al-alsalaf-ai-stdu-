import { Link } from "react-router-dom";
import {
  User,
  Languages,
  Palette,
  SlidersHorizontal,
  ShieldCheck,
  Info,
  MessageCircle,
  ChevronLeft,
  ChevronRight,
  Settings as SettingsIcon,
} from "lucide-react";
import { useT } from "@/lib/i18n";

export default function Settings() {
  const t = useT();
  const isRtl = (t.dir || "rtl") === "rtl";
  const NavArrow = isRtl ? ChevronLeft : ChevronRight;

  const navigationCards = [
    {
      id: "profile",
      to: "/settings/profile",
      icon: User,
      title: t.settingsCardProfileTitle || (isRtl ? "الملف الشخصي" : "Profile"),
      description:
        t.settingsCardProfileDesc ||
        (isRtl
          ? "إدارة معلوماتك الشخصية ونشاطك."
          : "Manage your personal information and activity."),
    },
    {
      id: "language",
      to: "/settings/language",
      icon: Languages,
      title:
        t.settingsCardLangTitle ||
        (isRtl ? "لغة واجهة التطبيق" : "App Interface Language"),
      description:
        t.settingsCardLangDesc ||
        (isRtl
          ? "اختر لغتك المفضلة للتطبيق."
          : "Choose your preferred application language."),
    },
    {
      id: "appearance",
      to: "/settings/appearance",
      icon: Palette,
      title: t.settingsCardAppearanceTitle || (isRtl ? "المظهر" : "Appearance"),
      description:
        t.settingsCardAppearanceDesc ||
        (isRtl
          ? "تخصيص المظهر البصري للتطبيق."
          : "Customize the application's visual appearance."),
    },
    {
      id: "preferences",
      to: "/settings/preferences",
      icon: SlidersHorizontal,
      title:
        t.settingsCardPreferencesTitle || (isRtl ? "التفضيلات" : "Preferences"),
      description:
        t.settingsCardPreferencesDesc ||
        (isRtl
          ? "تخصيص تجربتك داخل التطبيق."
          : "Personalize your application experience."),
    },
    {
      id: "security",
      to: "/settings/security",
      icon: ShieldCheck,
      title:
        t.settingsCardSecurityTitle ||
        (isRtl ? "الأمان والخصوصية" : "Security & Privacy"),
      description:
        t.settingsCardSecurityDesc ||
        (isRtl
          ? "إدارة أمان الحساب والخصوصية."
          : "Manage account security and privacy."),
    },
    {
      id: "about",
      to: "/settings/about",
      icon: Info,
      title:
        t.settingsCardAboutTitle ||
        (isRtl ? "عن دار التوحيد" : "About DAR AL TAWHID"),
      description:
        t.settingsCardAboutDesc ||
        (isRtl
          ? "تعرف على المزيد حول التطبيق."
          : "Learn more about the application."),
    },
    {
      id: "contact",
      to: "/settings/contact",
      icon: MessageCircle,
      title:
        t.settingsCardContactTitle || (isRtl ? "تواصل معنا" : "Contact Us"),
      description:
        t.settingsCardContactDesc ||
        (isRtl
          ? "احصل على المساعدة وتواصل مع فريقنا."
          : "Get assistance and contact our team."),
    },
  ];

  return (
    <div
      dir={t.dir || "rtl"}
      className="max-w-3xl mx-auto px-4 sm:px-6 py-6 sm:py-10"
    >
      {/* Main Settings Header */}
      <div className="mb-7 flex items-center gap-3.5">
        <div className="w-12 h-12 rounded-2xl bg-primary/10 border border-primary/20 flex items-center justify-center shrink-0">
          <SettingsIcon className="w-6 h-6 text-primary" />
        </div>
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-foreground tracking-tight">
            {t.settingsPageTitle || (isRtl ? "الإعدادات" : "Settings")}
          </h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            {t.settingsPageSub ||
              (isRtl
                ? "إدارة إعدادات التطبيق وتفضيلاتك"
                : "Manage your application settings")}
          </p>
        </div>
      </div>

      {/* Seven Independent Navigation Cards */}
      <div className="grid grid-cols-1 gap-3.5">
        {navigationCards.map((card) => {
          const IconComponent = card.icon;
          return (
            <Link
              key={card.id}
              to={card.to}
              data-testid={`settings-card-${card.id}`}
              className="group relative flex items-center justify-between gap-4 p-4 sm:p-5 rounded-2xl bg-card border border-border shadow-xs hover:border-primary/40 hover:shadow-md hover:-translate-y-0.5 active:translate-y-0 transition-all duration-200"
            >
              <div className="flex items-center gap-4 min-w-0">
                <div className="w-12 h-12 rounded-xl bg-primary/10 border border-primary/15 flex items-center justify-center shrink-0 group-hover:bg-primary group-hover:text-primary-foreground text-primary transition-colors duration-200">
                  <IconComponent className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-base sm:text-lg font-bold text-foreground group-hover:text-primary transition-colors truncate">
                    {card.title}
                  </h2>
                  <p className="text-xs sm:text-sm text-muted-foreground mt-0.5 line-clamp-2">
                    {card.description}
                  </p>
                </div>
              </div>

              <div className="w-9 h-9 rounded-xl bg-muted/60 group-hover:bg-primary/10 flex items-center justify-center shrink-0 text-muted-foreground group-hover:text-primary transition-all duration-200">
                <NavArrow
                  className={`w-5 h-5 transition-transform duration-200 ${
                    isRtl
                      ? "group-hover:-translate-x-0.5"
                      : "group-hover:translate-x-0.5"
                  }`}
                />
              </div>
            </Link>
          );
        })}
      </div>
    </div>
  );
}