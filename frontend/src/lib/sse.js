// Incremental parser for the chat stream (Server-Sent Events, one JSON object per `data:` frame).
// Network reads don't respect frame boundaries, so an incomplete frame is kept in `buffer` until
// its blank-line terminator arrives, and flush() handles whatever is left when the stream ends.
export function createSseParser(onEvent) {
  let buffer = "";

  const handleFrame = (frame) => {
    const data = frame
      .split("\n")
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trimStart())
      .join("\n");
    if (!data) return;
    try {
      onEvent(JSON.parse(data));
    } catch {
      // A malformed frame is skipped rather than aborting the whole answer.
    }
  };

  return {
    push(text) {
      buffer += text.replace(/\r\n/g, "\n");
      const frames = buffer.split("\n\n");
      buffer = frames.pop();
      frames.forEach(handleFrame);
    },
    flush() {
      if (buffer.trim()) handleFrame(buffer);
      buffer = "";
    },
  };
}
