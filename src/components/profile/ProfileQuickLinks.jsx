import { Link } from "react-router-dom";
import { Heart, BookOpen, Video, ChevronLeft } from "lucide-react";
import { useT } from "@/lib/i18n";

export default function ProfileQuickLinks({ counts = {} }) {
  const t = useT();
  const links = [
    {
      to: "/favorites",
      icon: Heart,
      label: t.navFav || "المفضلة",
      count: counts.favorites,
      tone: "text-rose-600 dark:text-rose-400 bg-rose-500/10 group-hover:bg-rose-500/15",
    },
    {
      to: "/books",
      icon: BookOpen,
      label: t.navBooks || "المكتبة",
      count: counts.books,
      tone: "text-primary bg-primary/10 group-hover:bg-primary/15",
    },
    {
      to: "/videos",
      icon: Video,
      label: t.navVideos || "فيديوهات",
      count: counts.videos,
      tone: "text-amber-600 dark:text-amber-400 bg-amber-500/10 group-hover:bg-amber-500/15",
    },
  ];

  return (
    <div className="grid grid-cols-3 gap-2.5">
      {links.map(({ to, icon: Icon, label, count, tone }) => (
        <Link
          key={to}
          to={to}
          className="group flex flex-col sm:flex-row items-center justify-center sm:justify-between gap-2 px-3 py-3 min-h-[52px] bg-muted/35 hover:bg-primary/[0.07] text-foreground border border-border/75 hover:border-primary/35 transition-all duration-200 rounded-[4px_20px_4px_20px] active:scale-[0.98]"
        >
          <div className="flex flex-col sm:flex-row items-center gap-2 min-w-0">
            <span className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 transition-colors ${tone}`}>
              <Icon className="w-4 h-4" />
            </span>
            <span className="text-xs sm:text-sm font-bold text-foreground truncate whitespace-nowrap">
              {label}
            </span>
          </div>
          <div className="hidden sm:flex items-center gap-1 shrink-0 text-muted-foreground group-hover:text-primary transition-colors">
            {typeof count === "number" && count > 0 && (
              <span className="text-xs font-bold tabular-nums">{count}</span>
            )}
            <ChevronLeft className="w-3.5 h-3.5 transition-transform group-hover:-translate-x-0.5" />
          </div>
        </Link>
      ))}
    </div>
  );
}