const mongoose = require("mongoose");

let gridFsBucket;

async function connectDB() {
  // dbName is explicit so Express and FastAPI always use the same database, whether or not
  // MONGO_URI includes a path (without one, the driver silently falls back to "test").
  await mongoose.connect(process.env.MONGO_URI, { dbName: process.env.MONGO_DB_NAME || "omniinsight" });
  gridFsBucket = new mongoose.mongo.GridFSBucket(mongoose.connection.db, { bucketName: "pdfs" });
  console.log("MongoDB connected, GridFS bucket ready");
}

function getGridFsBucket() {
  if (!gridFsBucket) throw new Error("GridFS bucket not initialized — call connectDB() first");
  return gridFsBucket;
}

module.exports = { connectDB, getGridFsBucket };
