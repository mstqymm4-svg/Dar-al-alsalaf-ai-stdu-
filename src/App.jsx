import { Toaster } from "@/components/ui/toaster";
import { Toaster as SonnerToaster } from "@/components/ui/sonner";
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClientInstance } from '@/lib/query-client';
import { BrowserRouter as Router, Route, Routes, useLocation } from 'react-router-dom';
import PageNotFound from './lib/PageNotFound';
import { AuthProvider, useAuth } from '@/lib/AuthContext';
import UserNotRegisteredError from '@/components/UserNotRegisteredError';
import Layout from './components/Layout';
import { Component, useEffect, lazy, Suspense, useState } from 'react';
import { loadSettings } from '@/lib/settingsStore';
import { initThemeEngine } from '@/lib/themeEngine';
import { base44 } from '@/api/base44Client';
import { syncPendingFavorites } from '@/lib/offlineSync';
import { getAccountEmail } from '@/lib/activeUser';
import { startContentSyncEngine } from '@/lib/contentSyncEngine';
import { startAccountSyncEngine } from '@/lib/accountSync';
import SyncStatusBadge from './components/SyncStatusBadge';
import InstallPrompt from './components/InstallPrompt';
import { PageSpinner } from './components/Skeleton';
import { TRANSLATIONS } from '@/lib/i18n';

// Apply theme immediately from localStorage before any renders
try {
  const lsThemeMode = localStorage.getItem("devs_theme_mode");
  const lsDarkMode = localStorage.getItem("devs_dark_mode");
  const isLight = lsThemeMode === "light" && lsDarkMode !== "true";
  if (isLight) {
    document.documentElement.classList.remove("dark");
  } else {
    document.documentElement.classList.add("dark");
  }
} catch (e) {}

// Eagerly import core primary navigation tabs for zero-latency tab switching
import Home from './pages/Home';
import Books from './pages/Books';
import Videos from './pages/Videos';
import Favorites from './pages/Favorites';
import Settings from './pages/Settings';
import DarAlUloomSplash from './components/splash/DarAlUloomSplash';
import FloatingBackgroundAudioBar from './components/probook/FloatingBackgroundAudioBar';

// Lazy-load heavy reader, detail views, auth, settings sub-pages, and admin tools
const BookDetails = lazy(() => import('./pages/BookDetails'));
const ReadBook = lazy(() => import('./pages/ReadBook'));
const About = lazy(() => import('./pages/About'));
const Contact = lazy(() => import('./pages/Contact'));
const VerifyEmail = lazy(() => import('./pages/VerifyEmail'));
const ProfilePage = lazy(() => import('./pages/settings/ProfilePage'));
const LanguagePage = lazy(() => import('./pages/settings/LanguagePage'));
const AppearancePage = lazy(() => import('./pages/settings/AppearancePage'));
const PreferencesPage = lazy(() => import('./pages/settings/PreferencesPage'));
const SecurityPrivacyPage = lazy(() => import('./pages/settings/SecurityPrivacyPage'));
const Admin = lazy(() => import('./pages/Admin'));
const DevPanel = lazy(() => import('./pages/DevPanel'));
const SplashPreview = lazy(() => import('./pages/SplashPreview'));
const MeetRoutes = lazy(() => import('./meet/MeetRoutes'));

const PageLoader = () => (
  <div className="min-h-[60vh] w-full max-w-6xl mx-auto px-4 pt-6">
    <PageSpinner />
  </div>
);

class AppErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }
  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }
  componentDidCatch(error, info) {
    console.error("[AppErrorBoundary] Uncaught render error:", error, info);
  }
  render() {
    if (this.state.hasError) {
      let lang = "ar";
      try {
        lang = localStorage.getItem("dev_app_lang") || "ar";
      } catch {}
      const tr = TRANSLATIONS[lang] || TRANSLATIONS.ar;
      return (
        <div dir="rtl" className="min-h-screen flex items-center justify-center bg-background text-foreground p-6">
          <div className="max-w-md w-full bg-card border border-border rounded-2xl p-6 text-center space-y-4 shadow-lg">
            <h2 className="text-xl font-bold">{tr.unexpectedErrorTitle || "حدث خطأ غير متوقع في الصفحة"}</h2>
            <p className="text-sm text-muted-foreground">
              {this.state.error?.message || tr.unexpectedErrorSub || "تعذر عرض المحتوى بشكل مؤقت."}
            </p>
            <div className="flex items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => {
                  this.setState({ hasError: false, error: null });
                  window.location.href = "/";
                }}
                className="px-4 py-2 rounded-xl bg-primary text-primary-foreground text-sm font-semibold"
              >
                {tr.backToHome || "العودة للرئيسية"}
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="px-4 py-2 rounded-xl border border-border text-sm font-semibold"
              >
                {tr.reloadBtn || "إعادة تحميل"}
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    try {
      window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    } catch {
      window.scrollTo(0, 0);
    }
  }, [pathname]);
  return null;
}


const AuthenticatedApp = () => {
  const { isLoadingAuth, isLoadingPublicSettings, authError, navigateToLogin } = useAuth();
  const [splashDone, setSplashDone] = useState(
    () => { try { return sessionStorage.getItem('dar_splash_shown') === '1'; } catch { return false; } }
  );

  useEffect(() => {
    base44.auth.me()
      .then((u) => {
        if (u) syncPendingFavorites(getAccountEmail(u)).catch(() => {});
        return loadSettings(u?.email);
      })
      .catch(() => loadSettings())
      .finally(() => initThemeEngine());
  }, []);

  // Start the smart content sync engine (replaces manual fullSync calls)
  // — syncs on app open, every 5 min, on "online", and on tab focus
  useEffect(() => {
    const cleanup = startContentSyncEngine();
    return cleanup;
  }, []);

  // Cloud account backup — restores the user's data (avatar, favorites,
  // reading progress, watched videos) automatically after a fresh install
  useEffect(() => {
    const cleanup = startAccountSyncEngine();
    return cleanup;
  }, []);

  if (authError) {
    if (authError.type === 'user_not_registered') {
      return <UserNotRegisteredError />;
    } else if (authError.type === 'auth_required') {
      navigateToLogin();
      return null;
    }
  }

  return (
    <>
    {!splashDone && (
      <DarAlUloomSplash
        onComplete={() => {
          try { sessionStorage.setItem('dar_splash_shown', '1'); } catch {}
          setSplashDone(true);
        }}
      />
    )}
    <ScrollToTop />
    <SyncStatusBadge />
    <InstallPrompt />
    <Suspense fallback={<PageLoader />}>
      <Routes>
        <Route element={<Layout />}>
          <Route path="/" element={<Home />} />
          <Route path="/books" element={<Books />} />
          <Route path="/book/:id" element={<BookDetails />} />
          <Route path="/favorites" element={<Favorites />} />
          <Route path="/admin" element={<Admin />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/settings/profile" element={<ProfilePage />} />
          <Route path="/settings/language" element={<LanguagePage />} />
          <Route path="/settings/appearance" element={<AppearancePage />} />
          <Route path="/settings/preferences" element={<PreferencesPage />} />
          <Route path="/settings/security" element={<SecurityPrivacyPage />} />
          <Route path="/settings/about" element={<About />} />
          <Route path="/settings/contact" element={<Contact />} />
          <Route path="/dev" element={<DevPanel />} />
          <Route path="/read" element={<ReadBook />} />
          <Route path="/read/:id" element={<ReadBook />} />
          <Route path="/videos" element={<Videos />} />
          <Route path="/meet/*" element={<MeetRoutes />} />
          <Route path="/about" element={<About />} />
          <Route path="/contact" element={<Contact />} />
          <Route path="/login" element={<VerifyEmail />} />
          <Route path="/verify-email" element={<VerifyEmail />} />
          <Route path="/splash-preview" element={<SplashPreview />} />
          <Route path="*" element={<PageNotFound />} />
        </Route>
      </Routes>
      <FloatingBackgroundAudioBar />
    </Suspense>
    </>);

};

function App() {
  return (
    <AppErrorBoundary>
      <AuthProvider>
        <QueryClientProvider client={queryClientInstance}>
          <Router future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
            <AuthenticatedApp />
          </Router>
          <Toaster />
          <SonnerToaster />
        </QueryClientProvider>
      </AuthProvider>
    </AppErrorBoundary>);

}

export default App;