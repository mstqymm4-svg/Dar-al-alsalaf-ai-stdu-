import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Award, CheckCircle2, XCircle, ArrowRight } from "lucide-react";
import { competitionsApi, formatArabicDate, MODE_LABELS } from "@/lib/competitionsApi";

export default function VerifyCertificate() {
  const { code } = useParams();
  const [state, setState] = useState({ loading: true, result: null, error: "" });

  useEffect(() => {
    let active = true;
    setState({ loading: true, result: null, error: "" });
    competitionsApi
      .verifyCertificate(code || "")
      .then((res) => {
        if (active) setState({ loading: false, result: res, error: "" });
      })
      .catch((err) => {
        if (active)
          setState({
            loading: false,
            result: null,
            error: err.message || "تعذر التحقق من صحة الشهادة",
          });
      });
    return () => {
      active = false;
    };
  }, [code]);

  return (
    <div dir="rtl" className="max-w-xl mx-auto px-4 py-12 space-y-6">
      <Link
        to="/competitions"
        className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-primary"
      >
        <ArrowRight className="w-3.5 h-3.5" />
        العودة إلى المسابقات
      </Link>

      <div className="rounded-2xl border border-border bg-card p-6 sm:p-8 text-center space-y-4">
        <div className="mx-auto w-14 h-14 rounded-2xl bg-primary/10 text-primary flex items-center justify-center">
          <Award className="w-7 h-7" />
        </div>
        <h1 className="text-xl font-extrabold text-foreground">التحقق من الشهادة</h1>
        <code
          dir="ltr"
          className="inline-block px-3 py-1.5 rounded-lg border border-border bg-muted/40 text-xs font-mono"
        >
          {code}
        </code>

        {state.loading ? (
          <p className="text-sm text-muted-foreground py-4">جارٍ التحقق...</p>
        ) : state.error || !state.result?.certificate ? (
          <div className="p-4 rounded-xl border border-rose-500/30 bg-rose-500/10 text-sm text-rose-700 dark:text-rose-300 space-y-1">
            <XCircle className="w-6 h-6 mx-auto" />
            <p className="font-bold">{state.error || "الشهادة غير موجودة"}</p>
          </div>
        ) : state.result.valid ? (
          <div className="space-y-3 pt-2 text-right border-t border-border/70">
            <div className="flex items-center justify-center gap-2 text-emerald-600 dark:text-emerald-400 font-bold text-sm">
              <CheckCircle2 className="w-5 h-5" />
              شهادة صالحة وموثّقة من دار التوحيد
            </div>
            <div className="space-y-1.5 text-sm">
              <p>
                <span className="text-muted-foreground">اسم المستفيد: </span>
                <span className="font-bold text-foreground">
                  {state.result.certificate.recipientName}
                </span>
              </p>
              <p>
                <span className="text-muted-foreground">المسابقة: </span>
                <span className="font-bold text-foreground">
                  {state.result.certificate.competitionTitle}
                </span>
              </p>
              <p>
                <span className="text-muted-foreground">النوع: </span>
                <span className="text-foreground">
                  {state.result.certificate.kind === "winner" ? "فوز وتكريم" : "مشاركة"} ·{" "}
                  {MODE_LABELS[state.result.certificate.competitionMode] || "عن بُعد"}
                </span>
              </p>
              {state.result.certificate.awardTitle && (
                <p>
                  <span className="text-muted-foreground">الجائزة: </span>
                  <span className="text-foreground">{state.result.certificate.awardTitle}</span>
                </p>
              )}
              <p>
                <span className="text-muted-foreground">تاريخ الإصدار: </span>
                <span className="text-foreground tabular-nums">
                  {formatArabicDate(state.result.certificate.issuedAt)}
                </span>
              </p>
            </div>
          </div>
        ) : (
          <div className="p-4 rounded-xl border border-rose-500/30 bg-rose-500/10 text-sm text-rose-700 dark:text-rose-300 space-y-1">
            <XCircle className="w-6 h-6 mx-auto" />
            <p className="font-bold">تم إلغاء هذه الشهادة من الإدارة</p>
            {state.result.certificate.revokedReason && (
              <p className="text-xs">{state.result.certificate.revokedReason}</p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
