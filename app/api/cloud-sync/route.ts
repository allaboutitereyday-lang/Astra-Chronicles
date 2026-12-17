import { NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import crypto from "crypto";

export const runtime = "nodejs";

interface StoredAccount {
  id: string;
  email: string;
  displayName: string;
  /** `scrypt$<saltHex>$<hashHex>`, or a legacy unsalted SHA-256 hex digest (upgraded on next sign-in). */
  passwordHash: string;
  createdAt: string;
}

interface StoredCloudBundle {
  userId: string;
  email?: string;
  updatedAt: string;
  bundle: any;
}

const CLOUD_DIR = path.join(process.cwd(), "data", "cloud_saves");
const ACCOUNTS_FILE = path.join(CLOUD_DIR, "accounts.json");
const SECRET_FILE = path.join(CLOUD_DIR, ".session_secret");
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const SCRYPT_KEYLEN = 64;

// In-memory fallback for environments where disk writes are restricted
const memoryAccounts: Record<string, StoredAccount> = {};
const memoryBundles: Record<string, StoredCloudBundle> = {};
let cachedSecret: Buffer | null = null;

function ensureDir() {
  try {
    if (!fs.existsSync(CLOUD_DIR)) {
      fs.mkdirSync(CLOUD_DIR, { recursive: true });
    }
  } catch {}
}

// ---------------------------------------------------------------------------
// Session tokens (HMAC-signed, stateless)
// ---------------------------------------------------------------------------

/**
 * Signing secret: CLOUD_SYNC_SECRET env var, else a random secret persisted
 * next to the saves (generated on first use). If neither can be persisted,
 * a per-process secret is used and sessions end when the server restarts.
 */
function getSessionSecret(): Buffer {
  if (cachedSecret) return cachedSecret;

  const envSecret = process.env.CLOUD_SYNC_SECRET?.trim();
  if (envSecret) {
    cachedSecret = Buffer.from(envSecret, "utf-8");
    return cachedSecret;
  }

  try {
    if (fs.existsSync(SECRET_FILE)) {
      const stored = fs.readFileSync(SECRET_FILE, "utf-8").trim();
      if (stored.length >= 64) {
        cachedSecret = Buffer.from(stored, "hex");
        return cachedSecret;
      }
    }
  } catch {}

  const generated = crypto.randomBytes(32);
  try {
    ensureDir();
    fs.writeFileSync(SECRET_FILE, generated.toString("hex"), { encoding: "utf-8", mode: 0o600 });
  } catch {
    console.warn("[cloud-sync] Could not persist session secret; sessions will reset on server restart.");
  }
  cachedSecret = generated;
  return cachedSecret;
}

function sign(payload: string): string {
  return crypto.createHmac("sha256", getSessionSecret()).update(payload).digest("base64url");
}

function issueSessionToken(userId: string): string {
  const payload = Buffer.from(
    JSON.stringify({ uid: userId, exp: Date.now() + SESSION_TTL_MS })
  ).toString("base64url");
  return `${payload}.${sign(payload)}`;
}

/** Returns the authenticated user id, or null if the token is missing, forged or expired. */
function verifySessionToken(req: Request): string | null {
  const header = req.headers.get("authorization") || "";
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  if (!match) return null;

  const [payload, signature] = match[1].split(".");
  if (!payload || !signature) return null;

  const expected = Buffer.from(sign(payload));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) {
    return null;
  }

  try {
    const decoded = JSON.parse(Buffer.from(payload, "base64url").toString("utf-8"));
    if (typeof decoded?.uid !== "string" || typeof decoded?.exp !== "number") return null;
    if (decoded.exp < Date.now()) return null;
    return decoded.uid;
  } catch {
    return null;
  }
}

function unauthorized() {
  return NextResponse.json(
    { error: "Cloud session expired or missing. Please sign in again." },
    { status: 401 }
  );
}

// ---------------------------------------------------------------------------
// Password hashing
// ---------------------------------------------------------------------------

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, SCRYPT_KEYLEN);
  return `scrypt$${salt.toString("hex")}$${hash.toString("hex")}`;
}

function legacyHash(email: string, password: string): string {
  return crypto
    .createHash("sha256")
    .update(`astra_salt_v1:${email.toLowerCase().trim()}:${password}`)
    .digest("hex");
}

function safeEqualHex(a: string, b: string): boolean {
  const ab = Buffer.from(a, "hex");
  const bb = Buffer.from(b, "hex");
  return ab.length === bb.length && ab.length > 0 && crypto.timingSafeEqual(ab, bb);
}

function verifyPassword(account: StoredAccount, password: string): boolean {
  const stored = account.passwordHash || "";
  if (stored.startsWith("scrypt$")) {
    const [, saltHex, hashHex] = stored.split("$");
    if (!saltHex || !hashHex) return false;
    const computed = crypto.scryptSync(password, Buffer.from(saltHex, "hex"), SCRYPT_KEYLEN);
    return safeEqualHex(computed.toString("hex"), hashHex);
  }
  return safeEqualHex(legacyHash(account.email, password), stored);
}

// ---------------------------------------------------------------------------
// Storage
// ---------------------------------------------------------------------------

function sanitizeUserId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 80);
}

function loadAccounts(): Record<string, StoredAccount> {
  try {
    if (fs.existsSync(ACCOUNTS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(ACCOUNTS_FILE, "utf-8"));
      return { ...parsed, ...memoryAccounts };
    }
  } catch {}
  return { ...memoryAccounts };
}

function saveAccounts(accounts: Record<string, StoredAccount>) {
  Object.assign(memoryAccounts, accounts);
  try {
    ensureDir();
    fs.writeFileSync(ACCOUNTS_FILE, JSON.stringify(accounts, null, 2), "utf-8");
  } catch {}
}

function getBundlePath(userId: string): string {
  return path.join(CLOUD_DIR, `bundle_${sanitizeUserId(userId)}.json`);
}

function authResponse(account: StoredAccount) {
  return NextResponse.json({
    user: {
      id: account.id,
      email: account.email,
      displayName: account.displayName,
    },
    token: issueSessionToken(account.id),
  });
}

// ---------------------------------------------------------------------------
// Handlers
// ---------------------------------------------------------------------------

export async function GET(req: Request) {
  try {
    const userId = verifySessionToken(req);
    if (!userId) return unauthorized();

    const safeId = sanitizeUserId(userId);
    const filePath = getBundlePath(safeId);

    if (memoryBundles[safeId]) {
      return NextResponse.json({
        found: true,
        updatedAt: memoryBundles[safeId].updatedAt,
        bundle: memoryBundles[safeId].bundle,
      });
    }

    if (fs.existsSync(filePath)) {
      const raw = fs.readFileSync(filePath, "utf-8");
      const parsed = JSON.parse(raw) as StoredCloudBundle;
      return NextResponse.json({
        found: true,
        updatedAt: parsed.updatedAt,
        bundle: parsed.bundle,
      });
    }

    return NextResponse.json({
      found: false,
      updatedAt: null,
      bundle: null,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Failed to read cloud progression." },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const action = body?.action;

    if (action === "register" || action === "login") {
      const email = String(body.email || "").trim().toLowerCase();
      const password = String(body.password || "");
      const displayName = String(body.displayName || email.split("@")[0] || "Traveler").trim();

      if (!email || !email.includes("@")) {
        return NextResponse.json({ error: "Valid email address is required." }, { status: 400 });
      }
      if (!password || password.length < 6) {
        return NextResponse.json({ error: "Password must be at least 6 characters." }, { status: 400 });
      }

      const accounts = loadAccounts();
      const existing = accounts[email];

      if (existing) {
        if (!verifyPassword(existing, password)) {
          return NextResponse.json(
            {
              error:
                action === "register"
                  ? "An account with this email already exists. Please sign in instead."
                  : "Incorrect email or password.",
            },
            { status: action === "register" ? 409 : 401 }
          );
        }
        // Upgrade legacy unsalted hashes transparently on successful sign-in.
        if (!existing.passwordHash.startsWith("scrypt$")) {
          existing.passwordHash = hashPassword(password);
          accounts[email] = existing;
          saveAccounts(accounts);
        }
        return authResponse(existing);
      }

      if (action === "login") {
        return NextResponse.json({ error: "Incorrect email or password." }, { status: 401 });
      }

      const newAccount: StoredAccount = {
        id: `usr_${crypto.randomUUID().replace(/-/g, "").slice(0, 20)}`,
        email,
        displayName,
        passwordHash: hashPassword(password),
        createdAt: new Date().toISOString(),
      };
      accounts[email] = newAccount;
      saveAccounts(accounts);
      return authResponse(newAccount);
    }

    if (action === "push") {
      const userId = verifySessionToken(req);
      if (!userId) return unauthorized();

      const bundle = body.bundle;
      if (!bundle) {
        return NextResponse.json({ error: "Missing progression bundle." }, { status: 400 });
      }

      const account = Object.values(loadAccounts()).find((a) => a.id === userId);
      const safeId = sanitizeUserId(userId);
      const updatedAt = new Date().toISOString();
      const record: StoredCloudBundle = {
        userId: safeId,
        email: account?.email,
        updatedAt,
        bundle,
      };

      memoryBundles[safeId] = record;

      try {
        ensureDir();
        fs.writeFileSync(getBundlePath(safeId), JSON.stringify(record), "utf-8");
      } catch (diskErr) {
        console.warn("Disk write skipped for cloud save (stored in memory):", diskErr);
      }

      return NextResponse.json({
        success: true,
        updatedAt,
      });
    }

    return NextResponse.json({ error: "Invalid action." }, { status: 400 });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Cloud sync server error." },
      { status: 500 }
    );
  }
}
