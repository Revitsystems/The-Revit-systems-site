import { Router } from "express";
import {
  createNewPost,
  fetchPosts,
  fetchPostById,
  fetchPostStats,
  updateExistingPost,
  publishExistingPost,
  removePost,
  scheduleExistingPost,
  createScheduledPost,
  fetchPostBySlug,
} from "@/controllers/postController.js";
// CHANGED: getPostOGMeta now lives in its own controller — see
// ogMetaController.ts for why.
import { getPostOGMeta } from "@/controllers/ogMetaController.js";

import { authenticate, optionalAuthenticate } from "@/middleware/authMiddleware.js";
import { authorize } from "@/middleware/roleMiddleware.js";

const router = Router();
const staffRoles = authorize("admin", "editor", "author");

// Open Graph meta route — public, no auth required.
// Must be registered BEFORE /:id routes to avoid slug being parsed as an id.
router.get("/og/:slug", getPostOGMeta);

// Fetch a single published post by slug — public, no auth required.
// Must also be registered BEFORE /:id routes.
router.get("/slug/:slug", fetchPostBySlug);

// Get stats (must come before /:id)
router.get("/stats", authenticate, staffRoles, fetchPostStats);

// Get posts — unauthenticated callers only receive published posts;
// authenticated staff can filter by status (published, draft, scheduled, all).
router.get("/", optionalAuthenticate, fetchPosts);

// Get single post by ID (staff)
router.get("/:id", authenticate, staffRoles, fetchPostById);

// Create post (draft by default, or pass status: 'scheduled' | 'published')
router.post("/", authenticate, staffRoles, createNewPost);

// Create scheduled post directly
router.post("/schedule", authenticate, staffRoles, createScheduledPost);

// Edit post
router.put("/:id", authenticate, staffRoles, updateExistingPost);

// Schedule existing post
router.patch("/:id/schedule", authenticate, staffRoles, scheduleExistingPost);

// Publish post (works for draft or scheduled)
router.patch("/:id/publish", authenticate, staffRoles, publishExistingPost);

// Delete post
router.delete("/:id", authenticate, staffRoles, removePost);

export default router;
