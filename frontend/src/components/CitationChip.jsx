// The signature element: a bookmark-tab-shaped chip for each cited page. Clicking it jumps the
// PDF pane to that page and briefly tints the pane so the jump is noticeable.
export default function CitationChip({ page, onJump }) {
  return (
    <button
      type="button"
      onClick={() => onJump(page)}
      className="inline-flex items-center gap-1 align-middle mx-0.5 px-1.5 py-0.5
                 bg-gold/15 hover:bg-gold/25 border border-gold/40 rounded-sm
                 font-mono text-xs text-[#6f5330] transition-colors
                 relative before:content-[''] before:absolute before:-left-1 before:top-1/2
                 before:-translate-y-1/2 before:w-1 before:h-3 before:bg-gold/40"
      aria-label={`Jump to page ${page}`}
      title={`View source on page ${page}`}
    >
      p.{page}
    </button>
  );
}
