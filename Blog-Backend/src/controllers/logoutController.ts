import { Request, Response } from "express";
import {
  revokeSessionByTokenId,
  revokeAllSessions,
} from "@/models/sessionModel.js";

const getRefreshCookieOptions = (req: Request) => {
  const isHttps =
    req.secure ||
    req.headers["x-forwarded-proto"] === "https" ||
    process.env.NODE_ENV === "production";
  return {
    httpOnly: true,
    secure: isHttps,
    sameSite: (isHttps ? "none" : "lax") as "none" | "lax",
    path: "/auth/refresh",
  };
};

// ============================================
// POST /auth/logout
// Revokes the single session tied to the current access token.
// Requires authenticate middleware (wired in authRoutes.ts) which
// guarantees req.user is populated with id, role, and sid.
// ============================================
export const logout = async (req: Request, res: Response) => {
  const sid = req.user!.sid;

  try {
    await revokeSessionByTokenId(sid);
    res.clearCookie("refreshToken", getRefreshCookieOptions(req));
    res.json({ message: "Logged out successfully" });
  } catch (error) {
    console.error("logout error:", error);
    res.status(500).json({ message: "Internal server error" });
  }
};

// ============================================
// POST /auth/logout-all
// Revokes every active session for the logged-in user across all devices.
// ============================================
export const logoutAll = async (req: Request, res: Response) => {
  const userId = req.user!.id;

  try {
    await revokeAllSessions(userId);
    res.clearCookie("refreshToken", getRefreshCookieOptions(req));
    res.json({ message: "All sessions revoked" });
  } catch (error) {
    console.error("logoutAll error:", error);
    res.status(500).json({ message: "Internal server error" });
  }
};
