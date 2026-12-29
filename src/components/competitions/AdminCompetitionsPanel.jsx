import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Award,
  BarChart3,
  Bell,
  ClipboardCheck,
  History,
  List,
  MapPin,
  MoreHorizontal,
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

const PRIMARY_TABS = [
  { id: "competitions", label: "المسابقات", icon: List, perm: "competitions.view" },
  { id: "venues", label: "المواقع", icon: MapPin, perm: "venues.view" },
  { id: "registrations", label: "التسجيلات", icon: Users, perm: "registrations.view" },
  { id: "attendance", label: "الحضور", icon: ClipboardCheck, perm: "attendance.view" },
  { id: "more", label: "المزيد", icon: MoreHorizontal, perm: "overview.view" },
];

const MORE_SUB_TABS = [
  { id: "awards", label: "الجوائز", icon: Award, perm: "awards.view" },
  { id: "notifications", label: "الإشعارات", icon: Bell, perm: "notifications.view" },
  { id: "reports", label: "التقارير", icon: BarChart3, perm: "reports.view" },
  { id: "roles", label: "المشرفون", icon: Shield, perm: "roles.view" },
  { id: "settings", label: "الإعدادات", icon: Settings, perm: "settings.view" },
  { id: "audit", label: "السجل", icon: History, perm: "audit.view" },
];

export default function AdminCompetitionsPanel() {
  const [staff, setStaff] = useState(null);
  const [authError, setAuthError] = useState("");
  const [loadingRole, setLoadingRole] = useState(true);
  const [refError, setRefError] = useState("");
  const [venuesLoading, setVenuesLoading] = useState(false);

  const [tab, setTab] = useState("competitions");
  const [moreSubTab, setMoreSubTab] = useState("awards");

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
      setRefError(err?.message || "تعذر تحميل البيانات");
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
        setAuthError(err.message || "ليس لديك صلاحية للوصول");
      } finally {
        if (active) setLoadingRole(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [loadReferenceData]);

  const visibleMoreSubTabs = useMemo(
    () => MORE_SUB_TABS.filter((s) => hasPerm(s.perm)),
    [staff]
  );

  const visibleTabs = useMemo(
    () =>
      PRIMARY_TABS.filter((t) =>
        t.id === "more"
          ? visibleMoreSubTabs.length > 0 || hasPerm("overview.view")
          : hasPerm(t.perm)
      ),
    [staff, visibleMoreSubTabs]
  );

  useEffect(() => {
    if (!staff || visibleTabs.length === 0) return;
    if (!visibleTabs.some((t) => t.id === tab)) {
      setTab(visibleTabs[0].id);
    }
  }, [staff, visibleTabs, tab]);

  useEffect(() => {
    if (!staff || visibleMoreSubTabs.length === 0) return;
    if (!visibleMoreSubTabs.some((s) => s.id === moreSubTab)) {
      setMoreSubTab(visibleMoreSubTabs[0].id);
    }
  }, [staff, visibleMoreSubTabs, moreSubTab]);

  if (loadingRole) {
    return (
      <div dir="rtl" className="p-6 space-y-4">
        <div className="h-9 w-48 rounded-lg bg-muted/50 animate-pulse" />
        <div className="h-56 rounded-xl bg-muted/40 animate-pulse border border-border" />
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
          {authError || "الوصول مقيّد"}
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
          إعادة المحاولة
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
    <div dir="rtl" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
        <h2 className="text-lg font-extrabold text-foreground">إدارة المسابقات</h2>
        <span className="text-xs text-muted-foreground">{staff.roleLabelAr}</span>
      </div>

      {refError && (
        <div
          role="alert"
          className="p-3 rounded-xl border border-amber-500/35 bg-amber-500/10 text-xs text-amber-800 dark:text-amber-300 flex items-center justify-between gap-3"
        >
          <span>{refError}</span>
          <button
            type="button"
            onClick={loadReferenceData}
            className="px-3 py-1 rounded-md border border-amber-500/40 font-bold shrink-0"
          >
            إعادة
          </button>
        </div>
      )}

      {/* Clean 5-tab bar */}
      <div className="flex items-center gap-1 p-1 rounded-xl bg-muted/50 border border-border overflow-x-auto">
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
              className={`inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 transition-colors ${
                active
                  ? "bg-background text-foreground shadow-sm border border-border/70"
                  : "text-muted-foreground hover:text-foreground"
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
        {tab === "competitions" &&
          (formOpen ? (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base font-extrabold text-foreground">
                  {editingCompetition ? "تعديل المسابقة" : "إضافة مسابقة"}
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    setFormOpen(false);
                    setEditingCompetition(null);
                  }}
                  className="px-3.5 py-1.5 rounded-lg border border-border text-xs font-bold hover:bg-muted whitespace-nowrap"
                >
                  رجوع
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
          ))}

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

        {tab === "more" && (
          <div className="space-y-4">
            {visibleMoreSubTabs.length > 0 && (
              <div className="flex items-center gap-1 overflow-x-auto pb-1 border-b border-border">
                {visibleMoreSubTabs.map((s) => {
                  const Icon = s.icon;
                  const active = moreSubTab === s.id;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setMoreSubTab(s.id)}
                      className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                        active
                          ? "border-primary text-primary"
                          : "border-transparent text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      {s.label}
                    </button>
                  );
                })}
              </div>
            )}

            {moreSubTab === "awards" && (
              <AdminAwardsCertificatesSection
                competitions={competitions}
                canManageAwards={hasPerm("awards.manage")}
                canIssueCert={hasPerm("certificates.issue")}
                canRevokeCert={hasPerm("certificates.revoke")}
              />
            )}

            {moreSubTab === "notifications" && (
              <AdminNotificationsSection
                competitions={competitions}
                canManage={hasPerm("notifications.manage")}
              />
            )}

            {moreSubTab === "reports" && <AdminReportsSection />}

            {moreSubTab === "roles" && (
              <AdminRolesSection canManage={hasPerm("roles.manage")} />
            )}

            {moreSubTab === "settings" && (
              <AdminSettingsSection canManage={hasPerm("settings.manage")} />
            )}

            {moreSubTab === "audit" && <AdminAuditLogsSection />}
          </div>
        )}
      </div>
    </div>
  );
}
