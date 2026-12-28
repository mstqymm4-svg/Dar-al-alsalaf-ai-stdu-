import {
  Award,
  BookOpen,
  CalendarCheck,
  Compass,
  Crown,
  Flag,
  Flame,
  GitBranch,
  Globe,
  GraduationCap,
  Landmark,
  Layers,
  PenTool,
  Quote,
  Scale,
  ScrollText,
  Sparkles,
  Target,
  Trophy,
} from "lucide-react";

const ICON_MAP = {
  Award,
  BookOpen,
  CalendarCheck,
  Compass,
  Crown,
  Flag,
  Flame,
  GitBranch,
  Globe,
  GraduationCap,
  Landmark,
  Layers,
  PenTool,
  Quote,
  Scale,
  ScrollText,
  Sparkles,
  Target,
  Trophy,
};

export default function CompetitionIcon({ name, className = "w-5 h-5" }) {
  const Icon = ICON_MAP[name] || Award;
  return <Icon className={className} />;
}
