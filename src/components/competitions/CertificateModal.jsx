import { Award, CheckCircle2, Copy, Printer, X } from "lucide-react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { formatArabicDate, MODE_LABELS } from "@/lib/competitionsApi";

export default function CertificateModal({ certificate, onClose }) {
  if (!certificate) return null;

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(certificate.code);
      toast.success("تم نسخ رمز التحقق من الشهادة");
    } catch {
      toast.error("تعذر نسخ الرمز");
    }
  };

  return (
    <div
      className="fixed inset-0 z-[90] bg-black/60 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="شهادة المسابقة"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl bg-card border border-border rounded-2xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-3 border-b border-border bg-muted/40">
          <span className="text-sm font-bold text-foreground">شهادة معتمدة — دار التوحيد</span>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="w-9 h-9 rounded-lg flex items-center justify-center hover:bg-muted text-muted-foreground"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 sm:p-8 text-center space-y-5 bg-gradient-to-b from-primary/5 via-card to-card border-b border-border">
          <div className="mx-auto w-14 h-14 rounded-2xl bg-primary text-primary-foreground flex items-center justify-center">
            <Award className="w-8 h-8" />
          </div>
          <div className="space-y-1">
            <p className="text-xs font-bold text-primary">تطبيق دار التوحيد — قسم المسابقات</p>
            <h2 className="text-2xl font-extrabold text-foreground">
              {certificate.kind === "winner" ? "شهادة فوز وتكريم" : "شهادة مشاركة"}
            </h2>
          </div>

          <div className="space-y-2 py-4 border-y border-border/70">
            <p className="text-sm text-muted-foreground">تُمنح هذه الشهادة إلى</p>
            <p className="text-xl font-extrabold text-foreground">{certificate.recipientName}</p>
            <p className="text-sm text-muted-foreground pt-1">
              للمشاركة في{" "}
              <span className="font-bold text-foreground">{certificate.competitionTitle}</span>
            </p>
            <p className="text-xs text-muted-foreground">
              {certificate.categoryName || "مسابقة عامة"} ·{" "}
              {MODE_LABELS[certificate.competitionMode] || "عن بُعد"}
              {certificate.rank ? ` · المركز ${certificate.rank}` : ""}
            </p>
            {certificate.awardTitle && (
              <p className="text-xs font-bold text-primary pt-1">{certificate.awardTitle}</p>
            )}
          </div>

          <div className="space-y-1.5">
            <div
              className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-border bg-background text-xs font-mono"
              dir="ltr"
            >
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
              <span>{certificate.code}</span>
            </div>
            <p className="text-xs text-muted-foreground">
              تاريخ الإصدار: {formatArabicDate(certificate.issuedAt)}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 p-4 bg-card">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={copyCode}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-border text-xs font-semibold hover:bg-muted whitespace-nowrap shrink-0"
            >
              <Copy className="w-3.5 h-3.5" />
              نسخ الرمز
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-border text-xs font-semibold hover:bg-muted whitespace-nowrap shrink-0"
            >
              <Printer className="w-3.5 h-3.5" />
              طباعة
            </button>
          </div>
          <Link
            to={`/competitions/verify/${certificate.code}`}
            onClick={onClose}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-bold hover:opacity-95 whitespace-nowrap shrink-0"
          >
            صفحة التحقق
          </Link>
        </div>
      </div>
    </div>
  );
}
