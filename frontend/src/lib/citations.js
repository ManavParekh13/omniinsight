// Finds inline page citations in an answer, e.g. "(p. 4)", "(pp. 3, 5)", "(page 2)", "(p. 4-5)".
const CITATION_RE = /\((?:p|pp|page|pages)\.?\s*(\d+(?:\s*(?:,|-|–|and)\s*\d+)*)\)/gi;

function pagesIn(list) {
  const pages = [];
  for (const part of list.split(/\s*(?:,|and)\s*/)) {
    const range = part.match(/^(\d+)\s*[-–]\s*(\d+)$/);
    if (range) {
      const [from, to] = [Number(range[1]), Number(range[2])];
      for (let p = from; p <= Math.min(to, from + 20); p++) pages.push(p);
    } else if (/^\d+$/.test(part)) {
      pages.push(Number(part));
    }
  }
  return pages;
}

// Splits text into [{type: "text", value}, {type: "cite", pages: [..]}] segments for rendering.
export function splitCitations(text) {
  const segments = [];
  let last = 0;
  for (const match of text.matchAll(CITATION_RE)) {
    if (match.index > last) segments.push({ type: "text", value: text.slice(last, match.index) });
    segments.push({ type: "cite", pages: pagesIn(match[1]), raw: match[0] });
    last = match.index + match[0].length;
  }
  if (last < text.length) segments.push({ type: "text", value: text.slice(last) });
  return segments;
}
