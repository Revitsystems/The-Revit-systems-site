import { Request, Response } from "express";
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import * as UserModel from "@/models/userModel.js";
import { revokeAllSessions } from "@/models/sessionModel.js";
import {
  createResetToken,
  deleteResetTokensForUser,
} from "@/models/passwordResetTokenModel.js";
import { parsePagination, hasMorePage } from "@/utils/pagination.js";
import { isValidEmail, isValidUuid } from "@/utils/validate.js";
import { sanitize } from "@/utils/sanitize.js";
import { sendEmail } from "@/utils/sendEmail.js";
import { userInviteEmailHtml } from "@/utils/emailTemplates.js";
import { FRONTEND_URL } from "@/utils/env.js";
import { USER_STATUSES, USER_ROLES, isUserStatus, isUserRole } from "@/utils/constants.js";

// ── GET /users ───────────────────────────────────────────────
export const fetchAllUsers = async (req: Request, res: Response) => {
  const { limit, offset } = parsePagination(req);
  const status = req.query.status as string | undefined;
  const role = req.query.role as string | undefined;

  if (status && !isUserStatus(status)) {
    return res.status(400).json({
      message: `Invalid status filter. Must be one of: ${USER_STATUSES.join(", ")}`,
    });
  }
  if (role && !isUserRole(role)) {
    return res.status(400).json({
      message: `Invalid role filter. Must be one of: ${USER_ROLES.join(", ")}`,
    });
  }

  try {
    const filters: {
      limit: number;
      offset: number;
      status?: string;
      role?: string;
    } = { limit, offset };

    if (status) filters.status = status;
    if (role) filters.role = role;

    const users = await UserModel.findManyUsers(filters);

    res.json({ users, limit, offset, hasMore: hasMorePage(users.length, limit) });
  } catch (error) {
    console.error("fetchAllUsers error:", error);
    res.status(500).json({ message: "Internal server error" });
  }
};

// ── GET /users/:id ───────────────────────────────────────────
export const fetchUserById = async (req: Request, res: Response) => {
  const { id } = req.params;

  if (!isValidUuid(id)) {
    return res.status(400).json({ message: "Invalid user ID format" });
  }

  try {
    const user = await UserModel.findUserById(id);
    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }
    res.json(user);
  } catch (error) {
    console.error("fetchUserById error:", error);
    res.status(500).json({ message: "Internal server error" });
  }
};

// ── POST /users/invite ───────────────────────────────────────
export const inviteUser = async (req: Request, res: Response) => {
  const { email, role, firstName, lastName } = req.body;

  if (!isValidEmail(email)) {
    return res.status(400).json({ message: "Valid email is required" });
  }

  const targetRole = role ?? "author";
  if (!isUserRole(targetRole)) {
    return res.status(400).json({ message: "Invalid role" });
  }

  const cleanEmail = email.trim().toLowerCase();
  const cleanFirstName =
    typeof firstName === "string" && sanitize(firstName).length > 0
      ? sanitize(firstName)
      : cleanEmail.split("@")[0] || "Team";
  const cleanLastName =
    typeof lastName === "string" && sanitize(lastName).length > 0
      ? sanitize(lastName)
      : "Member";

  try {
    const existing = await UserModel.findUserByEmail(cleanEmail);
    if (existing) {
      return res.status(409).json({ message: "User already exists" });
    }

    const randomPassword = crypto.randomBytes(32).toString("hex");
    const passwordHash = await bcrypt.hash(randomPassword, 10);

    const user = await UserModel.createUser(
      cleanFirstName,
      cleanLastName,
      cleanEmail,
      passwordHash,
      targetRole,
      "active"
    );

    const rawToken = crypto.randomBytes(32).toString("hex");
    const tokenHash = crypto
      .createHash("sha256")
      .update(rawToken)
      .digest("hex");
    const expiresAt = new Date(Date.now() + 24 * 3600000);

    await deleteResetTokensForUser(user.id);
    await createResetToken(user.id, tokenHash, expiresAt);

    const inviteLink = `${FRONTEND_URL}/pages/reset-password.html?token=${rawToken}&id=${user.id}`;
    let emailSent = true;
    try {
      await sendEmail({
        email: user.email,
        subject: "Invitation to Revit Systems Blog Admin",
        message: userInviteEmailHtml(inviteLink, targetRole),
      });
    } catch (emailErr) {
      emailSent = false;
      console.error("inviteUser email send failed:", emailErr);
    }

    res.status(201).json({
      user,
      emailSent,
      message: emailSent
        ? "User invited and setup link sent via email."
        : "User created, but invitation email failed to send. They can use Forgot Password to set a password.",
    });
  } catch (error) {
    console.error("inviteUser error:", error);
    res.status(500).json({ message: "Internal server error" });
  }
};

// ── PATCH /users/:id ─────────────────────────────────────────
export const editUser = async (req: Request, res: Response) => {
  const { id } = req.params;

  if (!isValidUuid(id)) {
    return res.status(400).json({ message: "Invalid user ID format" });
  }

  if (id === req.user!.id) {
    return res
      .status(403)
      .json({ message: "Cannot edit your own account from this endpoint" });
  }

  const { firstName, lastName, role, status } = req.body;

  if (role !== undefined && !isUserRole(role)) {
    return res.status(400).json({ message: "Invalid role" });
  }
  if (status !== undefined && !isUserStatus(status)) {
    return res.status(400).json({ message: "Invalid status" });
  }

  const updates: {
    firstName?: string;
    lastName?: string;
    role?: string;
    status?: string;
  } = {};

  if (typeof firstName === "string") {
    const clean = sanitize(firstName);
    if (clean.length === 0) {
      return res.status(400).json({ message: "First name cannot be empty" });
    }
    updates.firstName = clean;
  }
  if (typeof lastName === "string") {
    const clean = sanitize(lastName);
    if (clean.length === 0) {
      return res.status(400).json({ message: "Last name cannot be empty" });
    }
    updates.lastName = clean;
  }
  if (role !== undefined) updates.role = role;
  if (status !== undefined) updates.status = status;

  try {
    const updatedUser = await UserModel.updateUserData(id, updates);

    if (!updatedUser) {
      return res
        .status(400)
        .json({ message: "No valid fields provided or user not found" });
    }

    if (
      role !== undefined ||
      status === "suspended" ||
      status === "pending"
    ) {
      await revokeAllSessions(id);
    }

    res.json(updatedUser);
  } catch (error) {
    console.error("editUser error:", error);
    res.status(500).json({ message: "Internal server error" });
  }
};

// ── DELETE /users/:id ────────────────────────────────────────
export const removeUser = async (req: Request, res: Response) => {
  const { id } = req.params;

  if (!isValidUuid(id)) {
    return res.status(400).json({ message: "Invalid user ID format" });
  }

  if (id === req.user!.id) {
    return res.status(403).json({ message: "Cannot delete your own account" });
  }

  try {
    const success = await UserModel.deleteUserById(id);
    if (!success) {
      return res.status(404).json({ message: "User not found" });
    }

    res.json({ message: "User deleted successfully" });
  } catch (error) {
    console.error("removeUser error:", error);
    res.status(500).json({ message: "Internal server error" });
  }
};
