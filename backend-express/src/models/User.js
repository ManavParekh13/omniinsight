const mongoose = require("mongoose");

const userSchema = new mongoose.Schema(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 254 },
    passwordHash: { type: String, required: true },
    name: { type: String, trim: true, maxlength: 100 },
    // SHA-256 hashes of the user's live refresh tokens, one per signed-in device. Rotated on each
    // refresh, removed on logout, capped so the list can't grow forever.
    refreshTokenHashes: [{ type: String }],
  },
  { timestamps: true }
);

module.exports = mongoose.model("User", userSchema);
