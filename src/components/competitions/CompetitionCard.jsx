import { Link } from "react-router-dom";
import { Calendar, MapPin, Users, ArrowLeft, Laptop } from "lucide-react";
import CompetitionIcon from "./CompetitionIcon";
import { formatArabicDate, STATUS_LABELS } from "@/lib/competitionsApi";

const STATUS_DOT = {
  registration_open: "text-emerald-600 dark:text-emerald-400",
  ongoing: "text-sky-600 dark:text-sky-400",
  published: "text-primary",
  registration_closed: "text-amber-600 dark:text-amber-400",
  completed: "text-muted-foreground",
  cancelled: "text-rose-600 dark:text-rose-400",
};

export default function CompetitionCard({ competition }) {
  const isInPerson = competition.mode === "in_person";
  const statusLabel = STATUS_LABELS[competition.status] || competition.status;
  const statusTone = STATUS_DOT[competition.status] || "text-muted-foreground";

  return (
    <article className="group rounded-xl border border-border bg-card overflow-hidden flex flex-col transition-colors hover:border-primary/50">
      <div className="relative h-44 w-full bg-muted overflow-hidden">
        {competition.coverImageUrl ? (
          <img
            src={competition.coverImageUrl}
            alt={competition.title}
            className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
            loading="lazy"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-primary/15 via-muted to-secondary/10">
            <CompetitionIcon
              name={competition.categoryIcon}
              className="w-12 h-12 text-primary/70"
            />
          </div>
        )}
      </div>

      <div className="p-5 flex-1 flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="text-muted-foreground truncate">
            {competition.categoryName || "مسابقة"} · {competition.organizer || "دار التوحيد"}
          </span>
          <span className={`font-bold whitespace-nowrap shrink-0 ${statusTone}`}>
            {statusLabel}
          </span>
        </div>

        <h3 className="text-lg font-extrabold text-foreground leading-snug line-clamp-2">
          {competition.title}
        </h3>

        {competition.shortDescription && (
          <p className="text-sm text-muted-foreground leading-relaxed line-clamp-2">
            {competition.shortDescription}
          </p>
        )}

        <div className="pt-1 space-y-1.5 text-xs text-muted-foreground mt-auto">
          <div className="flex items-center gap-2">
            <Calendar className="w-3.5 h-3.5 text-primary shrink-0" />
            <span className="tabular-nums truncate">
              {competition.startAt
                ? formatArabicDate(competition.startAt, true)
                : "الموعد سيُحدد قريباً"}
              {competition.registrationDeadline
                ? ` · آخر تسجيل ${formatArabicDate(competition.registrationDeadline)}`
                : ""}
            </span>
          </div>

          {isInPerson && competition.inPersonDetails ? (
            <div className="flex items-center gap-2">
              <MapPin className="w-3.5 h-3.5 text-primary shrink-0" />
              <span className="truncate">
                {competition.inPersonDetails.venueName} — {competition.inPersonDetails.city}،{" "}
                {competition.inPersonDetails.country}
              </span>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <Laptop className="w-3.5 h-3.5 text-primary shrink-0" />
              <span className="truncate">
                {competition.remoteDetails?.method || "عن بُعد"}
                {competition.remoteDetails?.platform
                  ? ` · ${competition.remoteDetails.platform}`
                  : ""}
              </span>
            </div>
          )}

          {competition.remainingSeats !== null && competition.remainingSeats !== undefined && (
            <div className="flex items-center gap-2">
              <Users className="w-3.5 h-3.5 text-primary shrink-0" />
              <span className="tabular-nums">
                المقاعد المتاحة: {competition.remainingSeats}
                {competition.maxSeats ? ` من ${competition.maxSeats}` : ""}
              </span>
            </div>
          )}
        </div>

        <div className="pt-3 mt-2 border-t border-border/70 flex items-center justify-between gap-3">
          <Link
            to={`/competitions/${competition.id}`}
            className="inline-flex items-center gap-1.5 text-sm font-bold text-primary hover:underline whitespace-nowrap shrink-0"
          >
            التفاصيل
            <ArrowLeft className="w-4 h-4" />
          </Link>

          {competition.myRegistration ? (
            <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400 whitespace-nowrap shrink-0">
              {competition.myRegistration.status === "approved"
                ? "تم قبول تسجيلك"
                : competition.myRegistration.status === "pending"
                ? "طلبك قيد المراجعة"
                : "مسجّل"}
            </span>
          ) : competition.registrationOpenNow ? (
            <Link
              to={`/competitions/${competition.id}#register`}
              className="px-3.5 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-bold hover:opacity-95 whitespace-nowrap shrink-0"
            >
              تسجيل / مشاركة
            </Link>
          ) : (
            <span className="text-xs text-muted-foreground whitespace-nowrap shrink-0">
              {competition.isFull ? "مكتمل العدد" : "عرض فقط"}
            </span>
          )}
        </div>
      </div>
    </article>
  );
}
