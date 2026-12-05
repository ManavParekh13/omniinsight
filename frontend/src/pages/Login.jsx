import { useState } from "react";
import { useAuth } from "../context/AuthContext";

export default function Login() {
  const [mode, setMode] = useState("login"); // "login" | "register"
  const [form, setForm] = useState({ email: "", password: "", name: "" });
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);
  const { signIn } = useAuth();

  // On success the auth state flips to "authenticated" and GuestRoute redirects away from here.
  async function submit(e) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      await signIn(mode, form);
    } catch (err) {
      setError(err.response?.data?.error || "Something went wrong. Is the server running?");
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center px-4">
      <form onSubmit={submit} className="w-full max-w-sm bg-white border border-ink/10 rounded-lg p-6">
        <h1 className="font-display text-2xl font-semibold text-ink mb-1">OmniInsight</h1>
        <p className="font-sans text-sm text-ink/60 mb-6">
          {mode === "login" ? "Welcome back." : "Create an account to get started."}
        </p>

        {mode === "register" && (
          <input
            placeholder="Name"
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            className="w-full mb-3 px-3 py-2 border border-ink/15 rounded-md text-sm font-sans focus:border-indigo outline-none"
          />
        )}
        <input
          type="email"
          placeholder="Email"
          required
          value={form.email}
          onChange={(e) => setForm({ ...form, email: e.target.value })}
          className="w-full mb-3 px-3 py-2 border border-ink/15 rounded-md text-sm font-sans focus:border-indigo outline-none"
        />
        <input
          type="password"
          placeholder="Password"
          required
          minLength={8}
          value={form.password}
          onChange={(e) => setForm({ ...form, password: e.target.value })}
          className="w-full mb-4 px-3 py-2 border border-ink/15 rounded-md text-sm font-sans focus:border-indigo outline-none"
        />

        {error && <p className="text-sm text-brick font-sans mb-3">{error}</p>}

        <button
          type="submit"
          disabled={loading}
          className="w-full py-2 bg-ink text-paper rounded-md text-sm font-sans hover:bg-ink/90 disabled:opacity-50"
        >
          {loading ? "Please wait…" : mode === "login" ? "Log in" : "Create account"}
        </button>

        <button
          type="button"
          onClick={() => setMode(mode === "login" ? "register" : "login")}
          className="w-full mt-3 text-xs font-sans text-ink/50 hover:text-indigo"
        >
          {mode === "login" ? "Need an account? Register" : "Already have an account? Log in"}
        </button>
      </form>
    </div>
  );
}
