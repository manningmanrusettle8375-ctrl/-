import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { AppConfig } from "../config.js";
import type { AppStore, User } from "../domain.js";
import { HttpError, nowIso } from "../domain.js";
import { id, sha256 } from "../utils.js";

export interface AuthSession {
  token: string;
  user: PublicUser;
}

export interface PublicUser {
  id: string;
  email?: string;
  display_name?: string;
  tier: User["tier"];
  credits: number;
  locked_credits: number;
  invite_code: string;
}

export class UserService {
  constructor(
    private readonly store: AppStore,
    private readonly config: AppConfig
  ) {}

  async register(input: { email: string; password: string; displayName?: string }): Promise<AuthSession> {
    const email = normalizeEmail(input.email);
    validatePassword(input.password);
    const existing = await this.store.getUserByEmail(email);
    if (existing) throw new HttpError(409, "email_exists", "这个邮箱已经注册，请直接登录。");

    const now = nowIso();
    const salt = randomBytes(16).toString("hex");
    const user: User = {
      id: id("user"),
      email,
      display_name: normalizeDisplayName(input.displayName, email),
      password_hash: hashPassword(input.password, salt),
      password_salt: salt,
      tier: "free",
      credits: this.config.devInitialCredits,
      locked_credits: 0,
      invite_code: sha256(`${email}:${id("invite")}`).slice(0, 10).toUpperCase(),
      created_at: now,
      updated_at: now
    };
    await this.store.createUser(user);
    return { token: createSessionToken(user), user: toPublicUser(user) };
  }

  async login(input: { email: string; password: string }): Promise<AuthSession> {
    const email = normalizeEmail(input.email);
    const user = await this.store.getUserByEmail(email);
    if (!user || !user.password_hash || !user.password_salt || !verifyPassword(input.password, user.password_salt, user.password_hash)) {
      throw new HttpError(401, "invalid_credentials", "邮箱或密码不正确。");
    }
    const refreshed = await this.replenishDevCredits(user);
    return { token: createSessionToken(refreshed), user: toPublicUser(refreshed) };
  }

  async currentUser(headers: Headers): Promise<PublicUser> {
    return toPublicUser(await this.requireUser(headers));
  }

  async requireUser(headers: Headers): Promise<User> {
    const tokenUserId = parseSessionToken(headers.get("authorization"));
    const userId = tokenUserId || headers.get("x-user-id")?.trim();
    if (!userId) {
      throw new HttpError(401, "missing_user", "请先登录。");
    }
    const existing = await this.store.getUser(userId);
    if (existing) {
      return this.replenishDevCredits(existing);
    }
    if (tokenUserId) throw new HttpError(401, "invalid_session", "登录状态已失效，请重新登录。");
    if (this.config.nodeEnv === "production") {
      throw new HttpError(401, "unknown_user", "用户不存在或未登录。");
    }
    const created: User = {
      id: userId,
      tier: "free",
      credits: this.config.devInitialCredits,
      locked_credits: 0,
      invite_code: sha256(`${userId}:${id("invite")}`).slice(0, 10).toUpperCase(),
      created_at: nowIso(),
      updated_at: nowIso()
    };
    await this.store.createUser(created);
    return created;
  }

  private async replenishDevCredits(user: User): Promise<User> {
    if (this.config.nodeEnv !== "production" && user.credits < this.config.devInitialCredits) {
      const replenished = {
        ...user,
        credits: this.config.devInitialCredits,
        updated_at: nowIso()
      };
      await this.store.updateUser(replenished);
      return replenished;
    }
    return user;
  }
}

function normalizeEmail(email: string): string {
  const normalized = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(normalized)) {
    throw new HttpError(400, "invalid_email", "请输入有效邮箱。");
  }
  return normalized;
}

function normalizeDisplayName(displayName: string | undefined, email: string): string {
  const trimmed = displayName?.trim();
  if (trimmed) return trimmed.slice(0, 40);
  return email.split("@")[0]?.slice(0, 40) || "新用户";
}

function validatePassword(password: string): void {
  if (typeof password !== "string" || password.length < 8) {
    throw new HttpError(400, "weak_password", "密码至少需要 8 位。");
  }
}

function hashPassword(password: string, salt: string): string {
  return createHash("sha256").update(`${salt}:${password}`).digest("hex");
}

function verifyPassword(password: string, salt: string, expectedHash: string): boolean {
  const actual = Buffer.from(hashPassword(password, salt), "hex");
  const expected = Buffer.from(expectedHash, "hex");
  return actual.byteLength === expected.byteLength && timingSafeEqual(actual, expected);
}

function createSessionToken(user: User): string {
  return Buffer.from(JSON.stringify({ sub: user.id, iat: Date.now() }), "utf8").toString("base64url");
}

function parseSessionToken(header: string | null): string | undefined {
  if (!header?.startsWith("Bearer ")) return undefined;
  try {
    const payload = JSON.parse(Buffer.from(header.slice("Bearer ".length), "base64url").toString("utf8")) as { sub?: unknown };
    return typeof payload.sub === "string" && payload.sub ? payload.sub : undefined;
  } catch {
    throw new HttpError(401, "invalid_session", "登录状态无效，请重新登录。");
  }
}

function toPublicUser(user: User): PublicUser {
  return {
    id: user.id,
    email: user.email,
    display_name: user.display_name,
    tier: user.tier,
    credits: user.credits,
    locked_credits: user.locked_credits,
    invite_code: user.invite_code
  };
}
