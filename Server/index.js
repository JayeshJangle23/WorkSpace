require("dotenv").config();
const express = require("express");
const app = express();
const port = process.env.PORT || 3000;
const path = require("path");
const cookieParser = require("cookie-parser");
const authRoutes = require("./routes/authRoutes.js");
const userRoutes = require("./routes/userRoutes.js");
const teamRoutes = require("./routes/teamRoutes.js");
const taskRoutes = require("./routes/taskRoutes.js");
const dashboardRoutes = require("./routes/dashboardRoutes.js");
const notificationRoutes = require("./routes/notificationRoutes.js");
const conversationRoutes = require("./routes/conversationRoutes.js");
const settingsRoutes = require("./routes/settingsRoutes.js");
const swaggerUi = require("swagger-ui-express");
const swaggerDocument = require("./utils/swagger-output.json");
const cors = require("cors");
const http = require("http");
const { Server } = require("socket.io");
const { redis } = require("./config/redis");
const prisma = require("./config/db");
const { getRuntimeConfig } = require("./config/runtimeConfig");
const { requestBodyMiddleware } = require("./utils/inputValidation");
const { avatarDirectory } = require("./utils/avatarUtils");
const { startTaskReminderJob } = require("./services/taskReminderJob");
const { allowedOrigins } = getRuntimeConfig();
const server = http.createServer(app);

app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true, limit: "1mb", parameterLimit: 1000 }));
app.use(requestBodyMiddleware);
app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      return callback(new Error("Origin is not allowed by CORS"));
    },
    credentials: true,
  }),
);
app.use(cookieParser());

app.use("/uploads/avatars", express.static(avatarDirectory));
app.use("/uploads", express.static(path.join(__dirname, "uploads")));
const io = new Server(server, {
  cors: {
    origin: allowedOrigins,
    methods: ["GET", "POST"],
    credentials: true,
  },
});
app.set("io",io);
if (process.env.NODE_ENV !== "production" || process.env.ENABLE_API_DOCS === "true") {
  app.use("/api-docs", swaggerUi.serve, swaggerUi.setup(swaggerDocument));
}
app.use("/api/auth", authRoutes);
app.use("/api/users", userRoutes);
app.use("/api/teams", teamRoutes);
app.use("/api/tasks", taskRoutes);
app.use("/api/dashboard", dashboardRoutes);
app.use("/api/notifications", notificationRoutes);
app.use("/api/conversations", conversationRoutes);
app.use("/api/settings", settingsRoutes);
app.get("/healthz", async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.status(200).json({ status: "ok" });
  } catch (error) {
    console.error("Health check failed:", error.message);
    res.status(503).json({ status: "unavailable" });
  }
});
app.use((error, _req, res, next) => {
  if (error.type === "entity.too.large") {
    return res.status(413).json({ message: "Request body must be 1 MB or smaller" });
  }
  if (error instanceof SyntaxError && error.status === 400 && "body" in error) {
    return res.status(400).json({ message: "Request body contains invalid JSON" });
  }
  return next(error);
});
require("./socket/socketHandler")(io)

app.get("/", (req, res) => {
  res.send("Hello, World!");
});

const startServer = async () => {
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch (error) {
    console.error("Database startup check failed:", error.message);
    process.exitCode = 1;
    return;
  }

  redis.connect().catch(() => {
    // Redis is optional; the client emits an actionable warning when unavailable.
  });
  startTaskReminderJob(io);
  server.listen(port, "0.0.0.0", () => {
    console.log(`Server is running on port ${port}`);
  });
};

startServer();
