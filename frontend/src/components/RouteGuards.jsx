import { useEffect, useState } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "../context/AuthContext";

// Shown while the session is being restored. Free-tier hosting sleeps when idle, so after a few
// seconds it explains the wait instead of looking frozen.
export function SessionSplash() {
  const { status, retry } = useAuth();
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    if (status !== "loading") return;
    setSlow(false);
    const t = setTimeout(() => setSlow(true), 3000);
    return () => clearTimeout(t);
  }, [status]);

  return (
    <div className="min-h-screen flex items-center justify-center px-6" role="status" aria-live="polite">
      <div className="text-center max-w-sm">
        <p className="font-display text-xl text-ink">OmniInsight</p>
        {status === "unreachable" ? (
          <>
            <p className="font-sans text-sm text-ink/60 mt-2">
              The server isn't responding. If it was asleep, it may need another few seconds.
            </p>
            <button
              onClick={retry}
              className="mt-4 px-4 py-2 bg-ink text-paper rounded-md text-sm font-sans hover:bg-ink/90"
            >
              Try again
            </button>
          </>
        ) : (
          <p className="font-sans text-sm text-ink/60 mt-2">
            {slow
              ? "Waking up the server. Free hosting sleeps when idle; this can take up to a minute."
              : "Opening your desk…"}
          </p>
        )}
      </div>
    </div>
  );
}

export function ProtectedRoute({ children }) {
  const { status } = useAuth();
  const location = useLocation();
  if (status === "loading" || status === "unreachable") return <SessionSplash />;
  if (status !== "authenticated") return <Navigate to="/login" replace state={{ from: location }} />;
  return children;
}

// The login page is for signed-out users only.
export function GuestRoute({ children }) {
  const { status } = useAuth();
  const location = useLocation();
  if (status === "loading" || status === "unreachable") return <SessionSplash />;
  if (status === "authenticated") return <Navigate to={location.state?.from?.pathname || "/"} replace />;
  return children;
}
