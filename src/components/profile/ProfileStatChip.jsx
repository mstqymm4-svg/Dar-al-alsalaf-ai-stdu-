import { motion } from "framer-motion";
import { Link } from "react-router-dom";

const TONES = {
  accent: {
    iconWrap: "bg-accent/15 text-accent dark:bg-accent/20",
    hover: "hover:border-accent/40 hover:bg-accent/[0.04]",
  },
  primary: {
    iconWrap: "bg-primary/12 text-primary dark:bg-primary/20",
    hover: "hover:border-primary/40 hover:bg-primary/[0.04]",
  },
  success: {
    iconWrap: "bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 dark:bg-emerald-500/20",
    hover: "hover:border-emerald-500/40 hover:bg-emerald-500/[0.04]",
  },
  muted: {
    iconWrap: "bg-muted text-foreground",
    hover: "hover:border-border hover:bg-muted/50",
  },
};

export default function ProfileStatChip({ icon, value, label, tone = "primary", to = null, delay = 0 }) {
  const style = TONES[tone] || TONES.muted;

  const content = (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25, delay }}
      className={`group rounded-2xl border border-border/75 bg-background/60 dark:bg-muted/25 px-3 py-3.5 flex flex-col items-center justify-center gap-1.5 min-h-[92px] transition-all duration-200 ${style.hover} ${
        to ? "cursor-pointer active:scale-[0.98]" : ""
      }`}
    >
      <div
        className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 transition-transform duration-200 group-hover:scale-105 ${style.iconWrap}`}
      >
        {icon}
      </div>
      <span className="text-xl sm:text-2xl font-extrabold leading-none tracking-tight text-foreground tabular-nums mt-0.5">
        {value}
      </span>
      <span className="text-[11px] font-medium text-muted-foreground text-center leading-tight line-clamp-1">
        {label}
      </span>
    </motion.div>
  );

  if (to) {
    return (
      <Link to={to} className="block focus:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-2xl">
        {content}
      </Link>
    );
  }

  return content;
}