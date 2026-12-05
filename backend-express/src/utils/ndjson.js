const { StringDecoder } = require("string_decoder");

// Splits a byte stream of newline-delimited JSON into complete lines.
//
// Network chunks don't respect line boundaries: one JSON event can arrive split across two chunks
// (and a multi-byte UTF-8 character across two buffers). The decoder holds incomplete characters and
// `remainder` holds the unfinished line until its newline arrives, so no event is dropped or garbled.
function createLineSplitter(onLine) {
  const decoder = new StringDecoder("utf8");
  let remainder = "";
  return {
    push(chunk) {
      remainder += typeof chunk === "string" ? chunk : decoder.write(chunk);
      const lines = remainder.split("\n");
      remainder = lines.pop();
      for (const line of lines) if (line.trim()) onLine(line);
    },
    flush() {
      remainder += decoder.end();
      if (remainder.trim()) onLine(remainder);
      remainder = "";
    },
  };
}

module.exports = { createLineSplitter };
