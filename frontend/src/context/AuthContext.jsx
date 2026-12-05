import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import api, { refreshSession, setAccessToken, setSessionExpiredHandler } from "../lib/api";

const AuthContext = createContext(null);

// status: "loading" (restoring the session on first load) | "authenticated" | "anonymous"
//       | "unreachable" (the API didn't answer at all, e.g. still waking up)
export function AuthProvider({ children }) {
  const [state, setState] = useState({ status: "loading", user: null });
  const queryClient = useQueryClient();

  const restore = useCallback(() => {
    setState({ status: "loading", user: null });
    refreshSession()
      .then((data) => setState({ status: "authenticated", user: data.user }))
      .catch((err) => {
        // 401 = no valid session. Anything else (network error, 502/503 from a sleeping host)
        // isn't a sign-out, so offer a retry instead of bouncing to the login page.
        const status = err.response?.status;
        setState({ status: status === 401 || status === 400 ? "anonymous" : "unreachable", user: null });
      });
  }, []);

  useEffect(() => {
    setSessionExpiredHandler(() => {
      queryClient.clear();
      setState({ status: "anonymous", user: null });
    });
    restore();
  }, [restore, queryClient]);

  const signIn = useCallback(async (mode, form) => {
    const { data } = await api.post(`/auth/${mode}`, form);
    setAccessToken(data.accessToken);
    setState({ status: "authenticated", user: data.user });
  }, []);

  const signOut = useCallback(async () => {
    try {
      await api.post("/auth/logout");
    } finally {
      setAccessToken(null);
      queryClient.clear();
      setState({ status: "anonymous", user: null });
    }
  }, [queryClient]);

  const value = useMemo(() => ({ ...state, signIn, signOut, retry: restore }), [state, signIn, signOut, restore]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}
