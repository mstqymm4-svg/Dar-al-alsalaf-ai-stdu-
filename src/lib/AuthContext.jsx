import React, { createContext, useState, useContext, useEffect, useRef, useCallback, useMemo } from "react";
import { onAuthStateChanged } from "firebase/auth";
import { appClient, auth } from "@/api/appClient";

const AuthContext = createContext();

const AUTH_STORAGE_KEYS = new Set([
  "dau_current_user_profile",
  "dau_verified_email",
  "dau_session_token",
  "dau_active_user",
]);

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isLoadingAuth, setIsLoadingAuth] = useState(true);
  const [isLoadingPublicSettings, setIsLoadingPublicSettings] = useState(false);
  const [authError, setAuthError] = useState(null);
  const [appPublicSettings] = useState({
    id: "dar-al-uloom",
    public_settings: {},
  });
  const hasInitializedRef = useRef(false);
  const inFlightRef = useRef(null);

  const checkAppState = useCallback(async ({ silent = false } = {}) => {
    if (inFlightRef.current) return inFlightRef.current;

    const run = (async () => {
      try {
        if (!hasInitializedRef.current && !silent) {
          setIsLoadingAuth(true);
        }
        setAuthError(null);
        const currentUser = await appClient.auth.me();
        if (currentUser) {
          setUser((prev) => {
            if (
              prev &&
              prev.email === currentUser.email &&
              prev.uid === currentUser.uid &&
              prev.role === currentUser.role &&
              prev.full_name === currentUser.full_name
            ) {
              return prev;
            }
            return currentUser;
          });
          setIsAuthenticated(true);
        } else {
          setUser((prev) => (prev === null ? prev : null));
          setIsAuthenticated(false);
        }
      } catch (error) {
        console.error("Auth check error:", error);
        setIsAuthenticated(false);
      } finally {
        hasInitializedRef.current = true;
        setIsLoadingPublicSettings(false);
        setIsLoadingAuth(false);
        inFlightRef.current = null;
      }
    })();

    inFlightRef.current = run;
    return run;
  }, []);

  const logout = useCallback(async (shouldRedirect = true) => {
    setUser(null);
    setIsAuthenticated(false);
    if (shouldRedirect) {
      await appClient.auth.logout("/");
    } else {
      await appClient.auth.logout();
    }
  }, []);

  const navigateToLogin = useCallback(() => {
    appClient.auth.redirectToLogin();
  }, []);

  useEffect(() => {
    checkAppState({ silent: false });
    const unsubscribe = onAuthStateChanged(auth, () => {
      checkAppState({ silent: true });
    });
    const onLocalAuthUpdate = () => {
      checkAppState({ silent: true });
    };
    const onStorageChange = (e) => {
      if (!e || !e.key || AUTH_STORAGE_KEYS.has(e.key)) {
        checkAppState({ silent: true });
      }
    };
    if (typeof window !== "undefined") {
      window.addEventListener("dau-email-verified", onLocalAuthUpdate);
      window.addEventListener("dau-email-change", onLocalAuthUpdate);
      window.addEventListener("storage", onStorageChange);
    }
    return () => {
      unsubscribe();
      if (typeof window !== "undefined") {
        window.removeEventListener("dau-email-verified", onLocalAuthUpdate);
        window.removeEventListener("dau-email-change", onLocalAuthUpdate);
        window.removeEventListener("storage", onStorageChange);
      }
    };
  }, [checkAppState]);

  const contextValue = useMemo(
    () => ({
      user,
      isAuthenticated,
      isLoadingAuth,
      authChecked: !isLoadingAuth,
      isLoadingPublicSettings,
      authError,
      appPublicSettings,
      logout,
      navigateToLogin,
      checkAppState,
      checkUserAuth: checkAppState,
    }),
    [
      user,
      isAuthenticated,
      isLoadingAuth,
      isLoadingPublicSettings,
      authError,
      appPublicSettings,
      logout,
      navigateToLogin,
      checkAppState,
    ]
  );

  return (
    <AuthContext.Provider value={contextValue}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
};