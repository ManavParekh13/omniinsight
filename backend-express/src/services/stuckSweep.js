const Document = require("../models/Document");

const IN_PROGRESS = ["uploading", "parsing", "embedding"];

// A document must never sit in "parsing" forever: if the AI service crashed or restarted mid-job
// (free-tier hosts do this), nothing would ever report back. Anything in progress for longer than
// the timeout is marked failed with a message the dashboard shows next to a Retry button.
async function sweepStuckDocuments(timeoutMs) {
  const cutoff = new Date(Date.now() - timeoutMs);
  const result = await Document.updateMany(
    { status: { $in: IN_PROGRESS }, updatedAt: { $lt: cutoff } },
    {
      $set: {
        status: "failed",
        errorMessage: "Processing took too long and was stopped. Try again.",
      },
    }
  );
  return result.modifiedCount;
}

function startStuckSweep() {
  const minutes = Number(process.env.PROCESSING_TIMEOUT_MINUTES) || 15;
  const run = () =>
    sweepStuckDocuments(minutes * 60 * 1000)
      .then((n) => n && console.log(`Marked ${n} stuck document(s) as failed`))
      .catch((err) => console.error("Stuck-document sweep failed:", err.message));
  run();
  return setInterval(run, 60 * 1000).unref();
}

module.exports = { sweepStuckDocuments, startStuckSweep };
