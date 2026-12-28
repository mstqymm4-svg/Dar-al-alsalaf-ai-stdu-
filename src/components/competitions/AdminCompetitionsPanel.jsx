import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Award,
  BarChart3,
  Bell,
  ClipboardCheck,
  History,
  List,
  MapPin,
  Settings,
  Shield,
  Users,
} from "lucide-react";
import { competitionsApi, ensureCompetitionSession } from "@/lib/competitionsApi";
import AdminCompetitionsListSection from "./admin/AdminCompetitionsListSection";
import AdminCompetitionFormSection from "./admin/AdminCompetitionFormSection";
import AdminVenuesSection from "./admin/AdminVenuesSection";
import AdminRegistrationsSection from "./admin/AdminRegistrationsSection";
import AdminAttendanceSection from "./admin/AdminAttendanceSection";
import AdminRolesSection from "./admin/AdminRolesSection";
import AdminReportsSection from "./admin/AdminReportsSection";
import AdminAwardsCertificatesSection from "./admin/AdminAwardsCertificatesSection";
import AdminNotificationsSection from "./admin/AdminNotificationsSection";
import AdminSettingsSection from "./admin/AdminSettingsSection";
import AdminAuditLogsSection from "./admin/AdminAuditLogsSection";

/**
 * Clean, practical 7-section Competitions Manager for Dar Al Tawhid Developer Panel.
 * Eliminates redundant duplicate tabs and stat clutter while keeping every
 * server-authoritative management workflow fully functional.
 */
const PRIMARY_TABS = [
  { id: "competitions", label: "المسابقات", icon: List, perm: "competitions.view" },
  { id: "venues", label: "المواقع", icon: MapPin, perm: "venues.view" },
  { id: "registrations", label: "التسجيلات", icon: Users, perm: "registrations.view" },
  { id: "attendance", label: "الحضور", icon: ClipboardCheck, perm: "attendance.view" },
  { id: "awards", label: "الجوائز والشهادات", icon: Award, perm: "awards.view" },
  { id: "notifications", label: "الإشعارات", icon: Bell, perm: "notifications.view" },
  { id: "system", label: "التقارير والإدارة", icon: Settings, perm: "overview.view" },
];

const SYSTEM_SUB_TABS = [
  { id: "reports", label: "التقارير والملخص", icon: BarChart3, perm: "reports.view" },
  { id: "roles", label: "الصلاحيات والمشرفون", icon: Shield, perm: "roles.view" },
  { id: "settings", label: "الإعدادات", icon: Settings, perm: "settings.view" },
  { id: "audit", label: "سجل العمليات", icon: History, perm: "audit.view" },
];

export default function AdminCompetitionsPanel() {
  const [staff, setStaff] = useState(null);
  const [authError, setAuthError] = useState("");
  const [loadingRole, setLoadingRole] = useState(true);
  const [refError, setRefError] = useState("");
  const [venuesLoading, setVenuesLoading] = useState(false);

  const [tab, setTab] = useState("competitions");
  const [systemSubTab, setSystemSubTab] = useState("reports");

  const [categories, setCategories] = useState([]);
  const [venues, setVenues] = useState([]);
  const [competitions, setCompetitions] = useState([]);

  const [formOpen, setFormOpen] = useState(false);
  const [editingCompetition, setEditingCompetition] = useState(null);
  const [createDefaultMode, setCreateDefaultMode] = useState("in_person");
  const [focusCompetitionId, setFocusCompetitionId] = useState("");
  const [listRefreshKey, setListRefreshKey] = useState(0);

  const perms = useMemo(() => new Set(staff?.permissions || []), [staff]);
  const hasPerm = (p) => perms.has(p);

  const loadReferenceData = useCallback(async () => {
    setVenuesLoading(true);
    setRefError("");
    try {
      const [catRes, venRes, cmpRes] = await Promise.all([
        competitionsApi.admin.listCategories(),
        competitionsApi.admin.listVenues(),
        competitionsApi.admin.listCompetitions({ limit: 100 }),
      ]);
      setCategories(catRes?.items || []);
      setVenues(venRes?.items || []);
      setCompetitions(cmpRes?.items || []);
    } catch (err) {
      setRefError(err?.message || "تعذر تحميل البيانات المرجعية للمسابقات والمواقع");
    } finally {
      setVenuesLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    setLoadingRole(true);
    (async () => {
      try {
        await ensureCompetitionSession(false);
        const res = await competitionsApi.admin.getMyRole();
        if (!active) return;
        setStaff(res.staff);
        setAuthError("");
        await loadReferenceData();
      } catch (err) {
        if (!active) return;
        setAuthError(err.message || "ليس لديك صلاحية للوصول إلى إدارة المسابقات");
      } finally {
        if (active) setLoadingRole(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [loadReferenceData]);

  const visibleTabs = useMemo(
    () =>
      PRIMARY_TABS.filter((t) =>
        t.id === "system"
          ? SYSTEM_SUB_TABS.some((s) => hasPerm(s.perm)) || hasPerm("overview.view")
          : hasPerm(t.perm)
      ),
    [staff]
  );

  const visibleSystemSubTabs = useMemo(
    () => SYSTEM_SUB_TABS.filter((s) => hasPerm(s.perm)),
    [staff]
  );

  useEffect(() => {
    if (!staff || visibleTabs.length === 0) return;
    if (!visibleTabs.some((t) => t.id === tab)) {
      setTab(visibleTabs[0].id);
    }
  }, [staff, visibleTabs, tab]);

  useEffect(() => {
    if (!staff || visibleSystemSubTabs.length === 0) return;
    if (!visibleSystemSubTabs.some((s) => s.id === systemSubTab)) {
      setSystemSubTab(visibleSystemSubTabs[0].id);
    }
  }, [staff, visibleSystemSubTabs, systemSubTab]);

  if (loadingRole) {
    return (
      <div dir="rtl" className="p-6 space-y-4">
        <div className="h-10 w-64 rounded-lg bg-muted/50 animate-pulse" />
        <div className="h-64 rounded-xl bg-muted/40 animate-pulse border border-border" />
      </div>
    );
  }

  if (authError || !staff) {
    return (
      <div
        dir="rtl"
        className="p-8 rounded-xl border border-rose-500/30 bg-rose-500/10 text-center space-y-3"
      >
        <p className="text-sm font-bold text-rose-700 dark:text-rose-300">
          {authError || "الوصول مقيّد بالصلاحيات"}
        </p>
        <p className="text-xs text-muted-foreground">
          تُدار المسابقات من قِبل مدير النظام أو المشرفين المعيّنين في قسم الصلاحيات.
        </p>
        <button
          type="button"
          onClick={async () => {
            setLoadingRole(true);
            setAuthError("");
            try {
              await ensureCompetitionSession(true);
              const res = await competitionsApi.admin.getMyRole();
              setStaff(res.staff);
              await loadReferenceData();
            } catch (err) {
              setAuthError(err.message || "تعذر التحقق من الصلاحيات");
            } finally {
              setLoadingRole(false);
            }
          }}
          className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-bold hover:opacity-95"
        >
          إعادة التحقق من الجلسة
        </button>
      </div>
    );
  }

  const openCreate = (mode = "in_person") => {
    setEditingCompetition(null);
    setCreateDefaultMode(mode);
    setTab("competitions");
    setFormOpen(true);
  };

  const openEdit = (comp) => {
    setEditingCompetition(comp);
    setTab("competitions");
    setFormOpen(true);
  };

  return (
    <div dir="rtl" className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
        <div>
          <h2 className="text-xl font-extrabold text-foreground">إدارة المسابقات</h2>
          <p className="text-xs text-muted-foreground">
            إدارة المسابقات الحضورية وعن بُعد · الصلاحية:{" "}
            <span className="font-bold text-primary">{staff.roleLabelAr}</span>
          </p>
        </div>
      </div>

      {refError && (
        <div
          role="alert"
          className="p-3.5 rounded-xl border border-amber-500/35 bg-amber-500/10 text-xs text-amber-800 dark:text-amber-300 flex items-center justify-between gap-3"
        >
          <span>{refError}</span>
          <button
            type="button"
            onClick={loadReferenceData}
            className="px-3 py-1 rounded-md border border-amber-500/40 font-bold shrink-0"
          >
            إعادة المحاولة
          </button>
        </div>
      )}

      {/* Primary Navigation (7 focused tabs — clean on mobile & desktop) */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {visibleTabs.map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setTab(t.id);
                if (t.id !== "competitions") setFormOpen(false);
                if (t.id === "venues") loadReferenceData();
              }}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 transition-colors ${
                active
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "border border-border bg-card text-foreground hover:bg-muted"
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* Active Workspace */}
      <div>
        {tab === "competitions" && (
          formOpen ? (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base font-extrabold text-foreground">
                  {editingCompetition
                    ? `تعديل مسابقة: ${editingCompetition.title}`
                    : "إضافة مسابقة جديدة"}
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    setFormOpen(false);
                    setEditingCompetition(null);
                  }}
                  className="px-3.5 py-1.5 rounded-lg border border-border text-xs font-bold hover:bg-muted"
                >
                  العودة للقائمة
                </button>
              </div>
              <AdminCompetitionFormSection
                initialCompetition={editingCompetition}
                defaultMode={createDefaultMode}
                categories={categories}
                venues={venues}
                onOpenVenues={() => {
                  setFormOpen(false);
                  setTab("venues");
                }}
                onCancel={() => {
                  setFormOpen(false);
                  setEditingCompetition(null);
                }}
                onSaved={async () => {
                  setFormOpen(false);
                  setEditingCompetition(null);
                  setListRefreshKey((k) => k + 1);
                  await loadReferenceData();
                }}
              />
            </div>
          ) : (
            <AdminCompetitionsListSection
              key={listRefreshKey}
              categories={categories}
              canCreate={hasPerm("competitions.create")}
              canEdit={hasPerm("competitions.edit")}
              canStatus={hasPerm("competitions.status")}
              canDelete={hasPerm("competitions.delete")}
              onCreate={openCreate}
              onEdit={openEdit}
              onDataChanged={loadReferenceData}
              onOpenRegistrations={(id) => {
                setFocusCompetitionId(id);
                setTab("registrations");
              }}
              onOpenAttendance={(id) => {
                setFocusCompetitionId(id);
                setTab("attendance");
              }}
            />
          )
        )}

        {tab === "venues" && (
          <AdminVenuesSection
            venues={venues}
            loading={venuesLoading}
            loadError={refError}
            canManage={hasPerm("venues.manage")}
            onChanged={loadReferenceData}
          />
        )}

        {tab === "registrations" && (
          <AdminRegistrationsSection
            initialCompetitionId={focusCompetitionId}
            competitions={competitions}
            canReview={hasPerm("registrations.review")}
          />
        )}

        {tab === "attendance" && (
          <AdminAttendanceSection
            initialCompetitionId={focusCompetitionId}
            competitions={competitions}
            canMark={hasPerm("attendance.mark")}
            canQr={hasPerm("attendance.qr")}
          />
        )}

        {tab === "awards" && (
          <AdminAwardsCertificatesSection
            competitions={competitions}
            canManageAwards={hasPerm("awards.manage")}
            canIssueCert={hasPerm("certificates.issue")}
            canRevokeCert={hasPerm("certificates.revoke")}
          />
        )}

        {tab === "notifications" && (
          <AdminNotificationsSection
            competitions={competitions}
            canManage={hasPerm("notifications.manage")}
          />
        )}

        {tab === "system" && (
          <div className="space-y-5">
            {visibleSystemSubTabs.length > 0 && (
              <div className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-border bg-muted/40 p-1">
                {visibleSystemSubTabs.map((s) => {
                  const Icon = s.icon;
                  const active = systemSubTab === s.id;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setSystemSubTab(s.id)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition-colors ${
                        active
                          ? "bg-background text-foreground shadow-sm border border-border/70"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      {s.label}
                    </button>
                  );
                })}
              </div>
            )}

            {systemSubTab === "reports" && <AdminReportsSection />}

            {systemSubTab === "roles" && (
              <AdminRolesSection canManage={hasPerm("roles.manage")} />
            )}

            {systemSubTab === "settings" && (
              <AdminSettingsSection canManage={hasPerm("settings.manage")} />
            )}

            {systemSubTab === "audit" && <AdminAuditLogsSection />}
          </div>
        )}
      </div>
    </div>
  );
}
