import { useNavigate } from "react-router-dom";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { useT } from "@/lib/i18n";

export default function SettingsPageHeader({
  title,
  subtitle,
  backTo = "/settings",
  rightAction = null,
}) {
  const navigate = useNavigate();
  const t = useT();
  const isRtl = (t.dir || "rtl") === "rtl";
  const BackIcon = isRtl ? ArrowRight : ArrowLeft;

  const handleBack = () => {
    navigate(backTo);
  };

  return (
    <div className="mb-6 flex items-center justify-between gap-4">
      <div className="flex items-center gap-3.5 min-w-0">
        <button
          type="button"
          onClick={handleBack}
          aria-label={t.settingsBackToSettings || (isRtl ? "رجوع" : "Back")}
          className="w-10 h-10 rounded-xl bg-card border border-border flex items-center justify-center text-foreground hover:bg-primary/10 hover:text-primary hover:border-primary/30 active:scale-95 transition-all shrink-0 shadow-xs"
        >
          <BackIcon className="w-5 h-5" />
        </button>
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-bold text-foreground tracking-tight truncate">
            {title}
          </h1>
          {subtitle && (
            <p className="text-xs sm:text-sm text-muted-foreground mt-0.5 truncate">
              {subtitle}
            </p>
          )}
        </div>
      </div>
      {rightAction && <div className="shrink-0">{rightAction}</div>}
    </div>
  );
}
