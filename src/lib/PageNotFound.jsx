import { useLocation } from "react-router-dom";
import { useT } from "@/lib/i18n";

export default function PageNotFound() {
  const location = useLocation();
  const t = useT();
  const pageName = location.pathname.substring(1);

  return (
    <div
      dir="rtl"
      className="min-h-screen flex items-center justify-center p-6 bg-background text-foreground"
    >
      <div className="max-w-md w-full">
        <div className="text-center space-y-6">
          {/* 404 Error Code */}
          <div className="space-y-2">
            <h1 className="text-7xl font-light text-muted-foreground/40">404</h1>
            <div className="h-0.5 w-16 bg-border mx-auto" />
          </div>

          {/* Main Message */}
          <div className="space-y-3">
            <h2 className="text-2xl font-bold text-foreground">
              {t.notFoundTitle || "الصفحة غير موجودة"}
            </h2>
            <p className="text-muted-foreground leading-relaxed text-sm">
              {t.notFoundDesc || "لم يتم العثور على الصفحة المطلوبة في هذا التطبيق."}
              {pageName ? (
                <span className="block mt-1 font-mono text-xs text-primary" dir="ltr">
                  /{pageName}
                </span>
              ) : null}
            </p>
          </div>

          {/* Action Button */}
          <div className="pt-4">
            <button
              type="button"
              onClick={() => (window.location.href = "/")}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-bold text-primary-foreground bg-primary rounded-xl hover:opacity-95 transition-opacity cursor-pointer"
            >
              <svg
                className="w-4 h-4"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6"
                />
              </svg>
              <span>{t.notFoundGoHome || "العودة للرئيسية"}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}