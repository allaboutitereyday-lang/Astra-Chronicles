export interface ClientUserStatus {
  key: string;
  name: string;
  role: string;
  maxTurns: number;
  turnsUsed: number;
  remainingTurns: number;
  totalTokens: number;
}

/**
 * Client-side key check, used only when `/api/auth/verify` can't be reached.
 *
 * Access keys used to be listed here, which shipped them to every visitor in the
 * JavaScript bundle. Keys are now verified only on the server (lib/userAccess.ts),
 * so this rejects every key with a message explaining why.
 */
export function validateKeyClientSide(rawKey?: string | null): {
  valid: boolean;
  user?: ClientUserStatus;
  error?: string;
} {
  if (!rawKey || typeof rawKey !== "string" || !rawKey.trim()) {
    return { valid: false, error: "Please enter an access key." };
  }

  return {
    valid: false,
    error: "Could not verify this access key with the server. Check your connection and try again.",
  };
}
