import { describe, test, expect } from "vitest";
import { createSseParser } from "../lib/sse";
import { splitCitations } from "../lib/citations";

// Regression (bug #7, browser side): frames split across reads must not be lost.
describe("SSE parser", () => {
  test("reassembles frames split across reads and flushes the last one", () => {
    const events = [];
    const parser = createSseParser((e) => events.push(e));
    const stream = 'data: {"type":"sources","chunks":[]}\n\ndata: {"type":"token","content":"Hel';
    parser.push(stream);
    parser.push('lo"}\n\ndata: {"type":"token","content":" world"}');
    expect(events).toHaveLength(2);
    parser.flush();
    expect(events.map((e) => e.content ?? e.type)).toEqual(["sources", "Hello", " world"]);
  });

  test("skips a malformed frame without stopping", () => {
    const events = [];
    const parser = createSseParser((e) => events.push(e));
    parser.push('data: {broken\n\ndata: {"type":"done"}\n\n');
    expect(events).toEqual([{ type: "done" }]);
  });
});

describe("citation splitting", () => {
  test("turns inline page references into citation segments", () => {
    const segs = splitCitations("Members rose (p. 2) and the budget held (pp. 4, 5). Plans (pages 3-4).");
    expect(segs.filter((s) => s.type === "cite").map((s) => s.pages)).toEqual([[2], [4, 5], [3, 4]]);
    expect(segs[0]).toEqual({ type: "text", value: "Members rose " });
  });

  test("leaves text without citations alone", () => {
    expect(splitCitations("No citations here.")).toEqual([{ type: "text", value: "No citations here." }]);
  });
});
