import express from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import rateLimit from "express-rate-limit";

// ── Existing routes (unchanged) ───────────────────────────────
import postRoutes from "@/routes/postRoutes.js";
import authRoutes from "@/routes/authRoutes.js";
import refreshRoutes from "@/routes/refreshRoutes.js";

// ── New routes ────────────────────────────────────────────────
import categoryRoutes from "@/routes/categoryRoutes.js";
import { postCommentRouter, commentRouter } from "@/routes/commentRoutes.js";
import postAnalyticsRoutes from "@/routes/postAnalyticsRoutes.js";
import notificationRoutes from "@/routes/notificationRoutes.js";
import userRoutes from "@/routes/userRoutes.js";

// ── New: needed for the /auth/me and /analytics/overview endpoints ─
import { authenticate } from "@/middleware/authMiddleware.js";
import { authorize } from "@/middleware/roleMiddleware.js";
import {
  getCurrentUser,
  updateCurrentUser,
} from "@/controllers/authController.js";
import { fetchAnalyticsOverview } from "@/controllers/postViewsController.js";

const app = express();

app.set("trust proxy", 1);

app.use(helmet());

app.use(
  cors({
    origin: [
      "https://www.revitsystems.org",
      "https://revitsystems.org",
      "http://localhost:5500",
      "http://127.0.0.1:5500",
    ],
    credentials: true,
  })
);

app.use(cookieParser());

app.use(express.json({ limit: "10kb" }));
app.use(express.urlencoded({ extended: true, limit: "10kb" }));

const globalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 300,
  message: "Too many requests. Take a breather!",
});

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 15,
  message: {
    status: 429,
    message: "Too many attempts. Please try again in 15 minutes.",
  },
  standardHeaders: true,
  legacyHeaders: false,
});

app.get("/health", (req, res) => {
  try {
    res.status(200).json({ status: "ok" });
  } catch (err) {
    console.log("Health check failed:", err);
    res.status(503).json({ status: "error" });
  }
});

// ── Auth ──────────────────────────────────────────────────────
app.use("/auth/refresh", refreshRoutes);

app.get("/auth/me", authenticate, getCurrentUser);
app.patch("/auth/me", authenticate, updateCurrentUser);

app.use("/auth", authLimiter, authRoutes);

// ── Global rate limiter ───────────────────────────────────────
app.use(globalLimiter);

// ── Aggregated analytics overview ─────────────────────────────
app.get(
  "/analytics/overview",
  authenticate,
  authorize("admin", "editor"),
  fetchAnalyticsOverview
);

// ── Posts ─────────────────────────────────────────────────────
app.use("/posts", postRoutes);

// ── Post-scoped sub-resources ─────────────────────────────────
app.use("/posts/:postId/comments", postCommentRouter);
app.use("/posts/:postId", postAnalyticsRoutes);

// ── Standalone resource routes ────────────────────────────────
app.use("/categories", categoryRoutes);
app.use("/comments", commentRouter); // Admin moderation + replies
app.use("/notifications", notificationRoutes);

// ── User management ───────────────────────────────────────────
app.use("/users", userRoutes);

export default app;
