const mongoose = require("mongoose");

const documentSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    filename: { type: String, required: true },
    gridFsFileId: { type: mongoose.Schema.Types.ObjectId, required: true }, // points to GridFS bucket
    status: {
      type: String,
      enum: ["uploading", "parsing", "embedding", "ready", "failed"],
      default: "uploading",
    },
    pageCount: { type: Number, default: 0 },
    sizeBytes: { type: Number },
    errorMessage: { type: String }, // populated if status === "failed"
    processingNote: { type: String }, // e.g. warning that some pages looked scanned and were skipped
  },
  { timestamps: true }
);

module.exports = mongoose.model("Document", documentSchema);
