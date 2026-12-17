import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { Effect } from "effect";
import { BankSyncConfigError } from "../domain/schemas.ts";

const ENVELOPE_PREFIX = "v1";
const IV_BYTES = 12;
const KEY_BYTES = 32;
const HEX_KEY_RE = /^[0-9a-fA-F]{64}$/;

export interface MtlsCredentials {
  readonly cert: string;
  readonly key: string;
}

function deriveKeyBytes(
  rawKey: string | undefined,
): Effect.Effect<Buffer, BankSyncConfigError> {
  if (!rawKey || rawKey.trim().length === 0) {
    return Effect.fail(
      new BankSyncConfigError({
        message: "DENT_ENCRYPTION_KEY is required to encrypt or decrypt bank access tokens",
      }),
    );
  }
  const trimmed = rawKey.trim();
  if (HEX_KEY_RE.test(trimmed)) {
    return Effect.succeed(Buffer.from(trimmed, "hex"));
  }
  const b64 = Buffer.from(trimmed, "base64");
  if (
    b64.length === KEY_BYTES &&
    b64.toString("base64").replace(/=+$/, "") === trimmed.replace(/=+$/, "")
  ) {
    return Effect.succeed(b64);
  }
  if (trimmed.length < 16) {
    return Effect.fail(
      new BankSyncConfigError({
        message:
          "DENT_ENCRYPTION_KEY must be a 64-char hex key, 32-byte base64 key, or passphrase of at least 16 characters",
      }),
    );
  }
  return Effect.succeed(createHash("sha256").update(trimmed, "utf8").digest());
}

/**
 * Encrypts a sensitive string using AES-256-GCM with a random 96-bit IV.
 */
export function encryptSecret(
  plaintext: string,
  encryptionKey: string | undefined,
): Effect.Effect<string, BankSyncConfigError> {
  return Effect.gen(function* () {
    const key = yield* deriveKeyBytes(encryptionKey);
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    const encrypted = Buffer.concat([
      cipher.update(plaintext, "utf8"),
      cipher.final(),
    ]);
    const tag = cipher.getAuthTag();
    return [
      ENVELOPE_PREFIX,
      iv.toString("base64"),
      tag.toString("base64"),
      encrypted.toString("base64"),
    ].join(":");
  });
}

/**
 * Decrypts and authenticates an AES-256-GCM encrypted envelope.
 */
export function decryptSecret(
  envelope: string,
  encryptionKey: string | undefined,
): Effect.Effect<string, BankSyncConfigError> {
  return Effect.gen(function* () {
    const key = yield* deriveKeyBytes(encryptionKey);
    const parts = envelope.split(":");
    if (parts.length !== 4 || parts[0] !== ENVELOPE_PREFIX) {
      return yield* new BankSyncConfigError({
        message: "Stored access token has an invalid encrypted envelope format",
      });
    }
    return yield* Effect.try({
      try: () => {
        const iv = Buffer.from(parts[1]!, "base64");
        const tag = Buffer.from(parts[2]!, "base64");
        const ciphertext = Buffer.from(parts[3]!, "base64");
        const decipher = createDecipheriv("aes-256-gcm", key, iv);
        decipher.setAuthTag(tag);
        const decrypted = Buffer.concat([
          decipher.update(ciphertext),
          decipher.final(),
        ]);
        return decrypted.toString("utf8");
      },
      catch: () =>
        new BankSyncConfigError({
          message:
            "Failed to decrypt stored access token (check DENT_ENCRYPTION_KEY)",
        }),
    });
  });
}

function readStrictMode0600File(
  filePath: string | undefined,
  label: string,
): Effect.Effect<string, BankSyncConfigError> {
  if (!filePath || filePath.trim().length === 0) {
    return Effect.fail(
      new BankSyncConfigError({
        message: `${label} path is not configured`,
      }),
    );
  }
  const resolved = filePath.trim();
  return Effect.try({
    try: () => {
      const stat = statSync(resolved);
      if (!stat.isFile()) {
        throw new Error(`${label} "${resolved}" is not a regular file`);
      }
      const mode = stat.mode & 0o777;
      if (mode !== 0o600) {
        throw new Error(
          `${label} "${resolved}" must have 0600 permissions (got 0${mode.toString(8)})`,
        );
      }
      return readFileSync(resolved, "utf8");
    },
    catch: (err) =>
      new BankSyncConfigError({
        message: err instanceof Error ? err.message : String(err),
      }),
  });
}

/**
 * Loads Teller mTLS certificate and private key from disk after verifying
 * strict 0600 permissions on both files.
 */
export function loadMtlsCredentials(
  certPath: string | undefined,
  keyPath: string | undefined,
): Effect.Effect<MtlsCredentials, BankSyncConfigError> {
  return Effect.gen(function* () {
    const cert = yield* readStrictMode0600File(certPath, "Teller mTLS cert");
    const key = yield* readStrictMode0600File(keyPath, "Teller mTLS key");
    return { cert, key };
  });
}
