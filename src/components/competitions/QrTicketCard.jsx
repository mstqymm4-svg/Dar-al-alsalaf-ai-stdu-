import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { Copy, Check, QrCode } from "lucide-react";
import { toast } from "sonner";

export default function QrTicketCard({ code, competitionTitle, participantName, venueName }) {
  const [dataUrl, setDataUrl] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;
    if (!code) {
      setDataUrl("");
      return;
    }
    QRCode.toDataURL(code, {
      width: 240,
      margin: 2,
      color: {
        dark: "#0f2c38",
        light: "#ffffff",
      },
      errorCorrectionLevel: "M",
    })
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch(() => {
        if (active) setDataUrl("");
      });
    return () => {
      active = false;
    };
  }, [code]);

  if (!code) return null;

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      toast.success("تم نسخ رمز تذكرة الحضور");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("تعذر نسخ الرمز");
    }
  };

  return (
    <div className="rounded-xl border border-border bg-card p-5 space-y-4">
      <div className="flex items-center gap-2 text-foreground">
        <QrCode className="w-5 h-5 text-primary" />
        <h3 className="text-base font-bold">تذكرة الحضور الرقمية (QR)</h3>
      </div>

      <div className="flex flex-col sm:flex-row items-center gap-5">
        <div className="w-40 h-40 shrink-0 rounded-xl bg-white p-2 border border-border flex items-center justify-center">
          {dataUrl ? (
            <img
              src={dataUrl}
              alt="رمز التحقق للحضور"
              className="w-full h-full object-contain"
            />
          ) : (
            <div className="w-8 h-8 rounded-full border-2 border-primary/30 border-t-primary animate-spin" />
          )}
        </div>

        <div className="space-y-2 text-center sm:text-right flex-1 min-w-0">
          {competitionTitle && (
            <p className="text-sm font-bold text-foreground truncate">{competitionTitle}</p>
          )}
          {participantName && (
            <p className="text-xs text-muted-foreground">المشارك: {participantName}</p>
          )}
          {venueName && (
            <p className="text-xs text-muted-foreground">الموقع: {venueName}</p>
          )}
          <div className="pt-1 flex flex-wrap items-center justify-center sm:justify-start gap-2">
            <code
              dir="ltr"
              className="text-xs font-mono px-2.5 py-1.5 rounded-lg border border-border bg-muted/50 text-foreground"
            >
              {code}
            </code>
            <button
              type="button"
              onClick={copyCode}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border text-xs font-semibold text-foreground hover:bg-muted whitespace-nowrap shrink-0"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? "تم النسخ" : "نسخ الرمز"}
            </button>
          </div>
          <p className="text-xs text-muted-foreground pt-1">
            أبرز هذا الرمز لمشرف الموقع عند الوصول لتسجيل حضورك مباشرة.
          </p>
        </div>
      </div>
    </div>
  );
}
