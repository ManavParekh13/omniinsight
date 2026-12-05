require("dotenv").config();
const { connectDB } = require("./config/db");
const { createApp } = require("./app");
const { startStuckSweep } = require("./services/stuckSweep");

const REQUIRED = ["MONGO_URI", "JWT_ACCESS_SECRET", "JWT_REFRESH_SECRET", "INTERNAL_API_SECRET", "FASTAPI_URL"];
const missing = REQUIRED.filter((name) => !process.env[name]);
if (missing.length) {
  console.error(`Missing required environment variables: ${missing.join(", ")} (see .env.example)`);
  process.exit(1);
}

const PORT = process.env.PORT || 5000;

connectDB()
  .then(() => {
    createApp().listen(PORT, () => console.log(`Express API running on port ${PORT}`));
    startStuckSweep();
  })
  .catch((err) => {
    console.error("Failed to connect to MongoDB:", err.message);
    process.exit(1);
  });
