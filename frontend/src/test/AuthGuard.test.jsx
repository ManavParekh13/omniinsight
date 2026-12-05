import { describe, test, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("../lib/api", () => {
  const api = { get: vi.fn(), post: vi.fn(), delete: vi.fn() };
  return {
    default: api,
    API_URL: "/api",
    refreshSession: vi.fn(),
    setAccessToken: vi.fn(),
    setSessionExpiredHandler: vi.fn(),
    authFetch: vi.fn(),
  };
});
// The workspace (pdf.js) isn't under test here.
vi.mock("../pages/Workspace", () => ({ default: () => <p>Workspace page</p> }));

import api, { refreshSession } from "../lib/api";
import { AuthProvider } from "../context/AuthContext";
import { AppRoutes } from "../App";

function renderAt(path) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <MemoryRouter initialEntries={[path]}>
          <AppRoutes />
        </MemoryRouter>
      </AuthProvider>
    </QueryClientProvider>
  );
}

const signedIn = { accessToken: "t", user: { id: "1", email: "a@test.dev" } };

beforeEach(() => {
  vi.clearAllMocks();
  api.get.mockResolvedValue({ data: [] });
});

// Regression (bug #3): signed-out users could open protected pages.
describe("route guards", () => {
  test("a signed-out visitor to / is sent to the login page", async () => {
    refreshSession.mockRejectedValue({ response: { status: 401 } });
    renderAt("/");
    expect(await screen.findByRole("button", { name: "Log in" })).toBeInTheDocument();
    expect(screen.queryByText("Your documents")).not.toBeInTheDocument();
  });

  test("a signed-out visitor to a document is sent to the login page", async () => {
    refreshSession.mockRejectedValue({ response: { status: 401 } });
    renderAt("/documents/abc");
    expect(await screen.findByRole("button", { name: "Log in" })).toBeInTheDocument();
    expect(screen.queryByText("Workspace page")).not.toBeInTheDocument();
  });

  // Regression (bug #2): a reload lost the session even though the refresh cookie was valid.
  test("on load, a valid refresh cookie restores the session before rendering the page", async () => {
    refreshSession.mockResolvedValue(signedIn);
    renderAt("/");
    expect(await screen.findByText("Your documents")).toBeInTheDocument();
    expect(screen.getByText("a@test.dev")).toBeInTheDocument();
    expect(refreshSession).toHaveBeenCalledTimes(1);
  });

  test("a signed-in user visiting /login is sent to the dashboard", async () => {
    refreshSession.mockResolvedValue(signedIn);
    renderAt("/login");
    expect(await screen.findByText("Your documents")).toBeInTheDocument();
  });

  test("shows a splash while the session is being restored", () => {
    refreshSession.mockReturnValue(new Promise(() => {}));
    renderAt("/");
    expect(screen.getByRole("status")).toHaveTextContent("Opening your desk");
  });

  test("an unreachable server offers a retry instead of signing out", async () => {
    refreshSession.mockRejectedValue({ message: "Network Error" });
    renderAt("/");
    expect(await screen.findByRole("button", { name: "Try again" })).toBeInTheDocument();
  });
});
