import React, { createContext, useState, useContext, useEffect, useRef, useCallback } from "react";
import { onAuthStateChanged } from "firebase/auth";
import { base44, auth } from "@/api/base44Client";

const AuthContext = createContext();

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
        const currentUser = await base44.auth.me();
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
          setUser(null);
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
      await base44.auth.logout("/");
    } else {
      await base44.auth.logout();
    }
  }, []);

  const navigateToLogin = useCallback(() => {
    base44.auth.redirectToLogin();
  }, []);

  useEffect(() => {
    checkAppState({ silent: false });
    const unsubscribe = onAuthStateChanged(auth, () => {
      checkAppState({ silent: true });
    });
    const onLocalAuthUpdate = () => {
      checkAppState({ silent: true });
    };
    if (typeof window !== "undefined") {
      window.addEventListener("dau-email-verified", onLocalAuthUpdate);
      window.addEventListener("dau-email-change", onLocalAuthUpdate);
      window.addEventListener("dau-avatar-change", onLocalAuthUpdate);
      window.addEventListener("storage", onLocalAuthUpdate);
    }
    return () => {
      unsubscribe();
      if (typeof window !== "undefined") {
        window.removeEventListener("dau-email-verified", onLocalAuthUpdate);
        window.removeEventListener("dau-email-change", onLocalAuthUpdate);
        window.removeEventListener("dau-avatar-change", onLocalAuthUpdate);
        window.removeEventListener("storage", onLocalAuthUpdate);
      }
    };
  }, [checkAppState]);

  return (
    <AuthContext.Provider
      value={{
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
      }}
    >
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