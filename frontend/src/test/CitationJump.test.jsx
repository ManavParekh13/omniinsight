import { describe, test, expect, vi, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("../lib/api", () => {
  const api = { get: vi.fn(), post: vi.fn(), delete: vi.fn() };
  return { default: api, API_URL: "/api", authFetch: vi.fn() };
});

// pdf.js needs a canvas; a 5-page stand-in shows which page the viewer is on.
vi.mock("react-pdf", () => ({
  pdfjs: { GlobalWorkerOptions: {} },
  Document: ({ onLoadSuccess, children }) => {
    queueMicrotask(() => onLoadSuccess({ numPages: 5 }));
    return <div data-testid="pdf-document">{children}</div>;
  },
  Page: ({ pageNumber }) => <div data-testid="pdf-page">rendered page {pageNumber}</div>,
}));

import api from "../lib/api";
import Workspace from "../pages/Workspace";

const history = [
  { role: "user", content: "What was spent on acquisitions?" },
  {
    role: "assistant",
    content: "Book and media acquisitions cost $212,000 (p. 4).",
    sourceChunks: [
      { page: 4, text: "Budget", score: 0.76 },
      { page: 2, text: "Members", score: 0.7 },
    ],
  },
];

beforeEach(() => {
  vi.clearAllMocks();
  api.get.mockImplementation(async (url, config) => {
    if (url === "/documents/doc1") return { data: { _id: "doc1", filename: "report.pdf", status: "ready" } };
    if (url === "/documents/doc1/file") {
      expect(config).toMatchObject({ responseType: "blob" }); // fetched with auth, as a blob (bug #1)
      return { data: new Blob(["%PDF-1.4"]) };
    }
    if (url === "/chat/doc1/history") return { data: history };
    throw new Error(`unexpected GET ${url}`);
  });
});

function renderWorkspace() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={["/documents/doc1"]}>
        <Routes>
          <Route path="/documents/:docId" element={<Workspace />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe("citation → page jump", () => {
  test("clicking an inline citation moves the viewer to that page", async () => {
    renderWorkspace();
    expect(await screen.findByText("rendered page 1")).toBeInTheDocument();
    expect(await screen.findByText("Page 1 of 5")).toBeInTheDocument();

    // Regression (bug #6): the earlier conversation is loaded when the workspace opens.
    const answer = await screen.findByText(/acquisitions cost \$212,000/);
    await userEvent.click(within(answer.closest("[data-role]")).getAllByRole("button", { name: "Jump to page 4" })[0]);

    expect(await screen.findByText("rendered page 4")).toBeInTheDocument();
    expect(screen.getByText("Page 4 of 5")).toBeInTheDocument();
  });

  test("the retrieved-page chips jump too", async () => {
    renderWorkspace();
    await screen.findByText("Page 1 of 5");
    await userEvent.click(await screen.findByRole("button", { name: "Jump to page 2" }));
    expect(await screen.findByText("rendered page 2")).toBeInTheDocument();
  });
});
