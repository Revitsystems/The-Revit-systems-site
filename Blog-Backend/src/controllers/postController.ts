import { Request, Response } from "express";
import {
  createPost,
  getPosts,
  getPostStats,
  getPostById,
  getPostBySlug,
  updatePost,
  publishPost,
  deletePost,
  schedulePost,
} from "@/models/postModel.js";
import { notifyRoles, notifyUser } from "@/services/notificationService.js";
import { parsePagination, hasMorePage } from "@/utils/pagination.js";
import { sanitize, sanitizeHtml } from "@/utils/sanitize.js";
import {
  isValidHttpUrl,
  isValidRouteParam,
  isValidUuid,
} from "@/utils/validate.js";

const POST_STATUSES = ["draft", "published", "scheduled"] as const;
type PostStatus = (typeof POST_STATUSES)[number];

const isPostStatus = (val: unknown): val is PostStatus =>
  typeof val === "string" && (POST_STATUSES as readonly string[]).includes(val);

const canModifyPost = (role: string, authorId: string | null, userId: string) =>
  role === "admin" || role === "editor" || authorId === userId;

// =============================================
// Create a new post (draft, published, or scheduled)
// =============================================
export const createNewPost = async (req: Request, res: Response) => {
  const {
    categoryId,
    title,
    slug,
    content,
    excerpt,
    featuredImage,
    status,
    scheduledDate,
  }: {
    categoryId?: string | null;
    title?: string;
    slug?: string;
    content?: string;
    excerpt?: string;
    featuredImage?: string;
    status?: PostStatus;
    scheduledDate?: string;
  } = req.body;

  if (
    typeof title !== "string" ||
    typeof slug !== "string" ||
    typeof content !== "string"
  ) {
    return res.status(400).json({
      message: "Title, slug, and content are required",
    });
  }

  const cleanTitle = sanitize(title);
  const cleanSlug = sanitize(slug).toLowerCase();
  const cleanContent = sanitizeHtml(content);
  const cleanExcerpt = typeof excerpt === "string" ? sanitize(excerpt) : "";

  if (!cleanTitle || !cleanSlug || !cleanContent) {
    return res.status(400).json({
      message: "Title, slug, and content are required",
    });
  }

  if (status !== undefined && !isPostStatus(status)) {
    return res.status(400).json({ message: "Invalid post status" });
  }

  if (categoryId && !isValidUuid(categoryId)) {
    return res.status(400).json({ message: "Invalid category ID" });
  }

  if (featuredImage && !isValidHttpUrl(featuredImage)) {
    return res.status(400).json({ message: "Invalid featuredImage URL" });
  }

  let scheduleTime: Date | undefined;
  if (status === "scheduled" || scheduledDate) {
    if (!scheduledDate) {
      return res.status(400).json({
        message: "scheduledDate is required for scheduled posts",
      });
    }
    scheduleTime = new Date(scheduledDate);
    if (isNaN(scheduleTime.getTime()) || scheduleTime <= new Date()) {
      return res.status(400).json({
        message: "Scheduled date must be a valid future date",
      });
    }
  }

  try {
    const post = await createPost({
      authorId: req.user!.id,
      // categoryId is optional — a post can exist without a category
      categoryId: categoryId || null,
      title: cleanTitle,
      slug: cleanSlug,
      content: cleanContent,
      excerpt: cleanExcerpt,
      featuredImage: featuredImage ? featuredImage.trim() : "",
      status: status || "draft",
      ...(scheduleTime && { scheduledDate: scheduleTime }),
    });

    res.status(201).json(post);
  } catch (error: any) {
    if (error.code === "23505") {
      return res.status(409).json({ message: "Slug already exists" });
    }
    console.error("createNewPost error:", error);
    res.status(500).json({ message: "Server error" });
  }
};

// =============================================
// Fetch posts — supports status filter, category filter, and pagination
// Unauthenticated callers can only fetch published posts.
// =============================================
export const fetchPosts = async (req: Request, res: Response) => {
  try {
    const { limit, offset } = parsePagination(req, 10);

    const rawStatus =
      typeof req.query.status === "string" ? req.query.status : undefined;

    let status: string | null = "published";
    if (req.user) {
      if (!rawStatus || rawStatus === "all") {
        status = null;
      } else if (isPostStatus(rawStatus)) {
        status = rawStatus;
      } else {
        return res.status(400).json({ message: "Invalid status filter" });
      }
    }

    const rawCategory =
      typeof req.query.categories === "string"
        ? req.query.categories
        : typeof req.query.category === "string"
        ? req.query.category
        : undefined;
    const category =
      rawCategory && rawCategory.trim() && rawCategory.toLowerCase() !== "all"
        ? rawCategory.trim()
        : null;

    const posts = await getPosts(status, limit, offset, category);

    res.json({ posts, limit, offset, hasMore: hasMorePage(posts.length, limit) });
  } catch (err) {
    console.error("fetchPosts error:", err);
    res.status(500).json({ error: "Failed to fetch posts" });
  }
};

// =============================================
// Fetch single post by ID (staff)
// =============================================
export const fetchPostById = async (req: Request, res: Response) => {
  const { id } = req.params;

  if (!isValidUuid(id)) {
    return res.status(400).json({ message: "Invalid post ID" });
  }

  try {
    const post = await getPostById(id);
    if (!post) {
      return res.status(404).json({ message: "Post not found" });
    }

    if (
      post.status !== "published" &&
      !canModifyPost(req.user!.role, post.author_id, req.user!.id)
    ) {
      return res.status(403).json({ message: "Not allowed" });
    }

    res.json(post);
  } catch (error) {
    console.error("fetchPostById error:", error);
    res.status(500).json({ message: "Server error" });
  }
};

// =============================================
// Fetch aggregate post counts by status
// =============================================
export const fetchPostStats = async (_req: Request, res: Response) => {
  try {
    const stats = await getPostStats();
    res.json(stats);
  } catch (err) {
    console.error("fetchPostStats error:", err);
    res.status(500).json({ error: "Failed to fetch stats" });
  }
};

// =============================================
// Update an existing post's content fields
// =============================================
export const updateExistingPost = async (req: Request, res: Response) => {
  const { categoryId, title, slug, content, excerpt, featuredImage, status } =
    req.body;
  const id = req.params.id;

  if (!isValidUuid(id)) {
    return res.status(400).json({ message: "Invalid post ID" });
  }

  let post;
  try {
    post = await getPostById(id);
  } catch (error) {
    console.error("updateExistingPost lookup error:", error);
    return res
      .status(503)
      .json({ message: "Service temporarily unavailable. Please try again." });
  }

  if (!post) {
    return res.status(404).json({ message: "Post not found" });
  }

  // Admins and editors can edit any post; authors can only edit their own
  if (!canModifyPost(req.user!.role, post.author_id, req.user!.id)) {
    return res.status(403).json({ message: "Not allowed" });
  }

  if (categoryId !== undefined && categoryId !== null && categoryId !== "" && !isValidUuid(categoryId)) {
    return res.status(400).json({ message: "Invalid category ID" });
  }
  if (status !== undefined && !isPostStatus(status)) {
    return res.status(400).json({ message: "Invalid post status" });
  }
  if (
    featuredImage !== undefined &&
    featuredImage !== null &&
    featuredImage !== "" &&
    !isValidHttpUrl(featuredImage)
  ) {
    return res.status(400).json({ message: "Invalid featuredImage URL" });
  }

  const updates: {
    categoryId?: string | null;
    title?: string;
    slug?: string;
    content?: string;
    excerpt?: string;
    featuredImage?: string;
    status?: string;
  } = {};

  if (categoryId !== undefined) updates.categoryId = categoryId || null;
  if (typeof title === "string") updates.title = sanitize(title);
  if (typeof slug === "string") updates.slug = sanitize(slug).toLowerCase();
  if (typeof content === "string") updates.content = sanitizeHtml(content);
  if (typeof excerpt === "string") updates.excerpt = sanitize(excerpt);
  if (featuredImage !== undefined) {
    updates.featuredImage =
      typeof featuredImage === "string" ? featuredImage.trim() : "";
  }
  if (status !== undefined) updates.status = status;

  try {
    const updated = await updatePost(id, updates);
    res.json(updated);
  } catch (error: any) {
    if (error.message === "No fields provided for update") {
      return res.status(400).json({ message: error.message });
    }
    if (error.code === "23505") {
      return res.status(409).json({ message: "Slug already exists" });
    }
    console.error("updateExistingPost error:", error);
    res.status(500).json({ message: "Server error" });
  }
};

// =============================================
// Publish a draft or scheduled post
// =============================================
export const publishExistingPost = async (req: Request, res: Response) => {
  const id = req.params.id;

  if (!isValidUuid(id)) {
    return res.status(400).json({ message: "Invalid post ID" });
  }

  let post;
  try {
    post = await getPostById(id);
  } catch (error) {
    console.error("publishExistingPost lookup error:", error);
    return res
      .status(503)
      .json({ message: "Service temporarily unavailable. Please try again." });
  }

  if (!post) {
    return res.status(404).json({ message: "Post not found" });
  }

  if (!canModifyPost(req.user!.role, post.author_id, req.user!.id)) {
    return res.status(403).json({ message: "Not allowed" });
  }

  if (post.status === "published") {
    return res.status(400).json({ message: "Already published" });
  }

  try {
    const updated = await publishPost(id);

    if (post.author_id && post.author_id !== req.user!.id) {
      notifyUser({
        userId: post.author_id,
        type: "post",
        message: `Your post "${post.title}" has been published.`,
      });
    }

    notifyRoles({
      roles: ["editor"],
      type: "post",
      message: `Post "${post.title}" has been published.`,
      excludeUserId: req.user!.id,
    });

    res.json(updated);
  } catch (err) {
    console.error("publishExistingPost error:", err);
    res.status(500).json({ message: "Server error" });
  }
};

// =============================================
// Delete a post — author and admins only
// =============================================
export const removePost = async (req: Request, res: Response) => {
  const id = req.params.id;

  if (!isValidUuid(id)) {
    return res.status(400).json({ message: "Invalid post ID" });
  }

  let post;
  try {
    post = await getPostById(id);
  } catch (error) {
    console.error("removePost lookup error:", error);
    return res
      .status(503)
      .json({ message: "Service temporarily unavailable. Please try again." });
  }

  if (!post) {
    return res.status(404).json({ message: "Post not found" });
  }

  // Admins can delete any post; authors/editors can only delete their own
  if (req.user!.role !== "admin" && post.author_id !== req.user!.id) {
    return res.status(403).json({ message: "Not allowed" });
  }

  try {
    await deletePost(id);

    if (post.author_id && post.author_id !== req.user!.id) {
      notifyUser({
        userId: post.author_id,
        type: "post",
        message: `Your post "${post.title}" has been deleted by an admin.`,
      });
    }

    notifyRoles({
      roles: ["admin"],
      type: "post",
      message: `Post "${post.title}" was deleted by ${req.user!.id}.`,
      excludeUserId: req.user!.id,
    });

    res.json({ message: "Post deleted" });
  } catch (err) {
    console.error("removePost error:", err);
    res.status(500).json({ message: "Server error" });
  }
};

// =============================================
// Schedule an existing draft post
// =============================================
export const scheduleExistingPost = async (req: Request, res: Response) => {
  const id = req.params.id;
  const { scheduledDate } = req.body;

  if (!isValidUuid(id)) {
    return res.status(400).json({ message: "Invalid post ID" });
  }

  if (!scheduledDate) {
    return res.status(400).json({ message: "scheduledDate is required" });
  }

  const scheduleTime = new Date(scheduledDate);
  if (isNaN(scheduleTime.getTime()) || scheduleTime <= new Date()) {
    return res.status(400).json({
      message: "Scheduled date must be a valid future date",
    });
  }

  let post;
  try {
    post = await getPostById(id);
  } catch (error) {
    console.error("scheduleExistingPost lookup error:", error);
    return res
      .status(503)
      .json({ message: "Service temporarily unavailable. Please try again." });
  }

  if (!post) {
    return res.status(404).json({ message: "Post not found" });
  }

  if (!canModifyPost(req.user!.role, post.author_id, req.user!.id)) {
    return res.status(403).json({ message: "Not allowed" });
  }

  if (post.status === "published") {
    return res.status(400).json({
      message: "Cannot schedule already published posts",
    });
  }

  try {
    const updated = await schedulePost(id, scheduleTime);
    res.json(updated);
  } catch (err) {
    console.error("scheduleExistingPost error:", err);
    res.status(500).json({ message: "Server error" });
  }
};

// =============================================
// Create a scheduled post directly
// =============================================
export const createScheduledPost = async (req: Request, res: Response) => {
  const {
    categoryId,
    title,
    slug,
    content,
    excerpt,
    featuredImage,
    scheduledDate,
  } = req.body;

  if (
    typeof title !== "string" ||
    typeof slug !== "string" ||
    typeof content !== "string" ||
    !scheduledDate
  ) {
    return res.status(400).json({
      message: "Title, slug, content, and scheduledDate are required",
    });
  }

  const cleanTitle = sanitize(title);
  const cleanSlug = sanitize(slug).toLowerCase();
  const cleanContent = sanitizeHtml(content);

  if (!cleanTitle || !cleanSlug || !cleanContent) {
    return res.status(400).json({
      message: "Title, slug, content, and scheduledDate are required",
    });
  }

  if (categoryId && !isValidUuid(categoryId)) {
    return res.status(400).json({ message: "Invalid category ID" });
  }
  if (featuredImage && !isValidHttpUrl(featuredImage)) {
    return res.status(400).json({ message: "Invalid featuredImage URL" });
  }

  const scheduleTime = new Date(scheduledDate);
  if (isNaN(scheduleTime.getTime()) || scheduleTime <= new Date()) {
    return res.status(400).json({
      message: "Scheduled date must be a valid future date",
    });
  }

  try {
    const post = await createPost({
      authorId: req.user!.id,
      categoryId: categoryId || null,
      title: cleanTitle,
      slug: cleanSlug,
      content: cleanContent,
      ...(typeof excerpt === "string" ? { excerpt: sanitize(excerpt) } : {}),
      ...(typeof featuredImage === "string" && featuredImage.trim()
        ? { featuredImage: featuredImage.trim() }
        : {}),
      status: "scheduled",
      scheduledDate: scheduleTime,
    });

    res.status(201).json(post);
  } catch (error: any) {
    if (error.code === "23505") {
      return res.status(409).json({ message: "Slug already exists" });
    }
    console.error("createScheduledPost error:", error);
    res.status(500).json({ message: "Server error" });
  }
};

// =============================================
// GET /posts/slug/:slug
// Public endpoint — no auth required.
// =============================================
export const fetchPostBySlug = async (req: Request, res: Response) => {
  const { slug } = req.params;

  if (!isValidRouteParam(slug)) {
    return res.status(400).json({ message: "Invalid slug" });
  }

  try {
    const post = await getPostBySlug(slug);

    if (!post) {
      return res.status(404).json({ message: "Post not found" });
    }

    res.json(post);
  } catch (error) {
    console.error("fetchPostBySlug error:", error);
    res.status(500).json({ message: "Server error" });
  }
};
