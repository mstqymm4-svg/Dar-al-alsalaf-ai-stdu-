import React from "react";
import { useT } from "@/lib/i18n";

const UserNotRegisteredError = () => {
  const t = useT();
  return (
    <div
      dir="rtl"
      className="flex flex-col items-center justify-center min-h-screen bg-background text-foreground p-6"
    >
      <div className="max-w-md w-full p-8 bg-card rounded-2xl shadow-lg border border-border">
        <div className="text-center space-y-4">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-amber-500/15">
            <svg
              className="w-8 h-8 text-amber-500"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2"
                d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
              />
            </svg>
          </div>
          <h1 className="text-2xl font-bold text-foreground">
            {t.accessRestrictedTitle || "الوصول مقيد"}
          </h1>
          <p className="text-sm text-muted-foreground leading-relaxed">
            {t.accessRestrictedDesc || "حسابك غير مسجّل لاستخدام هذا القسم حالياً."}
          </p>
          <div className="pt-2">
            <button
              type="button"
              onClick={() => (window.location.href = "/")}
              className="inline-flex items-center justify-center px-5 py-2.5 rounded-xl bg-primary text-primary-foreground text-sm font-bold hover:opacity-95 transition-opacity cursor-pointer"
            >
              {t.notFoundGoHome || t.backToHome || "العودة للرئيسية"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default UserNotRegisteredError;
