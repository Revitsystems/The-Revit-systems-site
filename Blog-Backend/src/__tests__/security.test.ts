import { jest } from "@jest/globals";
import jwt from "jsonwebtoken";
import type { Request, Response } from "express";

process.env.JWT_SECRET = "test-secret-key";

const mockFindSessionByTokenId = jest.fn<any>();
const mockFindUserStatusAndRole = jest.fn<any>();
const mockFindUserByEmail = jest.fn<any>();
const mockCreateUser = jest.fn<any>();
const mockGetPosts = jest.fn<any>();
const mockGetPostById = jest.fn<any>();
const mockPublishPost = jest.fn<any>();
const mockUpdatePost = jest.fn<any>();
const mockNotifyUser = jest.fn<any>();
const mockNotifyRoles = jest.fn<any>();
const mockNotifyActiveAdmins = jest.fn<any>();

jest.unstable_mockModule("@/models/sessionModel.js", () => ({
  createSession: jest.fn(),
  findSessionByTokenId: mockFindSessionByTokenId,
  revokeSessionByTokenId: jest.fn(),
  revokeAllSessions: jest.fn(),
}));

jest.unstable_mockModule("@/models/userModel.js", () => ({
  findUserStatusAndRole: mockFindUserStatusAndRole,
  findUserByEmail: mockFindUserByEmail,
  createUser: mockCreateUser,
  findUserById: jest.fn(),
  updateLastLogin: jest.fn(),
  updateUserStatus: jest.fn(),
  updateUserData: jest.fn(),
}));

jest.unstable_mockModule("@/models/postModel.js", () => ({
  createPost: jest.fn(),
  getPosts: mockGetPosts,
  getPostStats: jest.fn(),
  getPostById: mockGetPostById,
  getPostBySlug: jest.fn(),
  updatePost: mockUpdatePost,
  publishPost: mockPublishPost,
  deletePost: jest.fn(),
  schedulePost: jest.fn(),
}));

jest.unstable_mockModule("@/services/notificationService.js", () => ({
  notifyUser: mockNotifyUser,
  notifyRoles: mockNotifyRoles,
  notifyActiveAdmins: mockNotifyActiveAdmins,
}));

const { authenticate, optionalAuthenticate } = await import(
  "@/middleware/authMiddleware.js"
);
const { register } = await import("@/controllers/authController.js");
const { fetchPosts, publishExistingPost, updateExistingPost } = await import(
  "@/controllers/postController.js"
);

const createMockRes = () => {
  const res: any = {
    statusCode: 200,
    body: undefined,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(payload: unknown) {
      this.body = payload;
      return this;
    },
  };
  return res as Response & { statusCode: number; body: any };
};

describe("authMiddleware", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("uses live DB role instead of stale JWT role", async () => {
    const token = jwt.sign(
      { id: "550e8400-e29b-41d4-a716-446655440001", role: "admin", sid: "sid-1" },
      process.env.JWT_SECRET as string
    );
    mockFindSessionByTokenId.mockResolvedValue({ is_revoked: false });
    mockFindUserStatusAndRole.mockResolvedValue({
      role: "author",
      status: "active",
    });

    const req = { headers: { authorization: `Bearer ${token}` } } as Request;
    const res = createMockRes();
    const next = jest.fn();

    await authenticate(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(req.user?.role).toBe("author");
  });

  it("blocks suspended users", async () => {
    const token = jwt.sign(
      { id: "550e8400-e29b-41d4-a716-446655440001", role: "author", sid: "sid-1" },
      process.env.JWT_SECRET as string
    );
    mockFindSessionByTokenId.mockResolvedValue({ is_revoked: false });
    mockFindUserStatusAndRole.mockResolvedValue({
      role: "author",
      status: "suspended",
    });

    const req = { headers: { authorization: `Bearer ${token}` } } as Request;
    const res = createMockRes();
    const next = jest.fn();

    await authenticate(req, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(403);
  });

  it("optionalAuthenticate allows anonymous requests without req.user", async () => {
    const req = { headers: {} } as Request;
    const res = createMockRes();
    const next = jest.fn();

    await optionalAuthenticate(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(req.user).toBeUndefined();
  });
});

describe("register & post authorization", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("rejects weak password on register and creates valid users as author/pending", async () => {
    const weakReq = {
      body: {
        first_name: "Ada",
        last_name: "Lovelace",
        email: "ada@example.com",
        password: "short",
      },
    } as Request;
    const weakRes = createMockRes();
    await register(weakReq, weakRes);
    expect(weakRes.statusCode).toBe(400);

    mockFindUserByEmail.mockResolvedValue(undefined);
    mockCreateUser.mockResolvedValue({
      id: "550e8400-e29b-41d4-a716-446655440099",
      email: "ada@example.com",
      status: "pending",
    });

    const okReq = {
      body: {
        first_name: "Ada",
        last_name: "Lovelace",
        email: "ada@example.com",
        password: "StrongPassword123",
      },
    } as Request;
    const okRes = createMockRes();
    await register(okReq, okRes);

    expect(okRes.statusCode).toBe(201);
    expect(mockCreateUser).toHaveBeenCalledWith(
      "Ada",
      "Lovelace",
      "ada@example.com",
      expect.any(String),
      "author",
      "pending"
    );
  });

  it("forces published status for unauthenticated fetchPosts and forwards categories", async () => {
    mockGetPosts.mockResolvedValue([]);
    const req = {
      query: { status: "draft", categories: "Software Development", limit: "9", offset: "0" },
    } as unknown as Request;
    const res = createMockRes();

    await fetchPosts(req, res);

    expect(res.statusCode).toBe(200);
    expect(mockGetPosts).toHaveBeenCalledWith(
      "published",
      9,
      0,
      "Software Development"
    );
  });

  it("prevents non-owner author from publishing another user's post", async () => {
    const postId = "550e8400-e29b-41d4-a716-446655440010";
    mockGetPostById.mockResolvedValue({
      id: postId,
      author_id: "550e8400-e29b-41d4-a716-446655440002",
      status: "draft",
      title: "Other Post",
    });

    const req = {
      params: { id: postId },
      user: {
        id: "550e8400-e29b-41d4-a716-446655440001",
        role: "author",
        sid: "sid-1",
      },
    } as unknown as Request;
    const res = createMockRes();

    await publishExistingPost(req, res);

    expect(res.statusCode).toBe(403);
    expect(mockPublishPost).not.toHaveBeenCalled();
  });

  it("allows editor to update another user's post", async () => {
    const postId = "550e8400-e29b-41d4-a716-446655440010";
    mockGetPostById.mockResolvedValue({
      id: postId,
      author_id: "550e8400-e29b-41d4-a716-446655440002",
      status: "draft",
      title: "Other Post",
    });
    mockUpdatePost.mockResolvedValue({ id: postId, title: "Updated" });

    const req = {
      params: { id: postId },
      body: { title: "Updated" },
      user: {
        id: "550e8400-e29b-41d4-a716-446655440003",
        role: "editor",
        sid: "sid-2",
      },
    } as unknown as Request;
    const res = createMockRes();

    await updateExistingPost(req, res);

    expect(res.statusCode).toBe(200);
    expect(mockUpdatePost).toHaveBeenCalledWith(postId, { title: "Updated" });
  });
});
