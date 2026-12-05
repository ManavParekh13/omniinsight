// Each test file gets a fresh in-memory MongoDB and test secrets. No network, no real services.
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");

process.env.NODE_ENV = "test";
process.env.JWT_ACCESS_SECRET = "test-access-secret";
process.env.JWT_REFRESH_SECRET = "test-refresh-secret";
process.env.INTERNAL_API_SECRET = "test-internal-secret";
process.env.FASTAPI_URL = "http://ai.invalid";
process.env.FRONTEND_URL = "http://localhost:5173";
process.env.MONGO_DB_NAME = "omniinsight-test";

let mongo;

beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  process.env.MONGO_URI = mongo.getUri();
  await require("../src/config/db").connectDB();
});

afterEach(async () => {
  const collections = await mongoose.connection.db.collections();
  await Promise.all(collections.map((c) => c.deleteMany({})));
  jest.clearAllMocks();
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongo.stop();
});
