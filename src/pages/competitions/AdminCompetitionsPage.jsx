import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import AdminCompetitionsPanel from "@/components/competitions/AdminCompetitionsPanel";

export default function AdminCompetitionsPage() {
  return (
    <div dir="rtl" className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <Link to="/competitions" className="inline-flex items-center gap-1 hover:text-primary">
          <ArrowRight className="w-3.5 h-3.5" />
          العودة إلى صفحة المسابقات
        </Link>
        <Link to="/dev" className="hover:text-primary">
          الانتقال إلى لوحة المطور
        </Link>
      </div>
      <AdminCompetitionsPanel />
    </div>
  );
}
