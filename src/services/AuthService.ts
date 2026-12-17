import { createHmac, timingSafeEqual } from "node:crypto";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type GenerateAuthenticationOptionsOpts,
  type GenerateRegistrationOptionsOpts,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
  type RegistrationResponseJSON,
  type VerifiedAuthenticationResponse,
  type VerifiedRegistrationResponse,
  type VerifyAuthenticationResponseOpts,
  type VerifyRegistrationResponseOpts,
} from "@simplewebauthn/server";
import { Clock, Context, Effect, Layer } from "effect";
import { Cookies, type Headers as HttpHeaders } from "effect/http";
import { SqlClient } from "effect/sql";
import type { SqlError } from "effect/sql/SqlError";
import {
  type AuthActionResult,
  type AuthenticationOptionsResponse,
  type AuthenticationVerifyInput,
  type AuthStatus,
  type PasskeyCredentialInfo,
  type RegistrationOptionsResponse,
  type RegistrationVerifyInput,
  UnauthorizedError,
  ValidationError,
} from "../domain/schemas.ts";
import { SettingsService } from "./SettingsService.ts";

export const SESSION_COOKIE_NAME = "dent_session";
export const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;
const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const OWNER_USER_ID = new TextEncoder().encode("dent-owner");

export interface RelyingPartyContext {
  readonly rpID: string;
  readonly origin: string;
  readonly isSecure: boolean;
}

export function resolveRelyingParty(
  headers: HttpHeaders.Headers,
  protocol: "http" | "https" | undefined,
  overrides: { readonly rpId?: string; readonly origin?: string },
): RelyingPartyContext {
  const rawForwardedProto = headers["x-forwarded-proto"]
    ?.split(",")[0]
    ?.trim()
    .toLowerCase();
  const rawHost =
    headers["x-forwarded-host"]?.split(",")[0]?.trim() ||
    headers["host"]?.trim() ||
    "localhost";

  let derivedOrigin: string;
  const originHeader = headers["origin"]?.trim();
  if (overrides.origin && overrides.origin.trim().length > 0) {
    derivedOrigin = overrides.origin.trim();
  } else if (originHeader) {
    try {
      derivedOrigin = new URL(originHeader).origin;
    } catch {
      const scheme =
        rawForwardedProto === "https" || protocol === "https"
          ? "https"
          : "http";
      derivedOrigin = `${scheme}://${rawHost}`;
    }
  } else {
    const scheme =
      rawForwardedProto === "https" || protocol === "https" ? "https" : "http";
    derivedOrigin = `${scheme}://${rawHost}`;
  }

  let derivedRpId: string;
  if (overrides.rpId && overrides.rpId.trim().length > 0) {
    derivedRpId = overrides.rpId.trim();
  } else {
    try {
      derivedRpId = new URL(derivedOrigin).hostname;
    } catch {
      derivedRpId = rawHost.replace(/:\d+$/, "");
    }
  }

  const isSecure =
    rawForwardedProto === "https" ||
    protocol === "https" ||
    derivedOrigin.startsWith("https://");

  return { rpID: derivedRpId, origin: derivedOrigin, isSecure };
}

export class WebAuthnVerifier extends Context.Service<
  WebAuthnVerifier,
  {
    readonly generateRegistrationOptions: (
      opts: GenerateRegistrationOptionsOpts,
    ) => Effect.Effect<PublicKeyCredentialCreationOptionsJSON, ValidationError>;
    readonly verifyRegistrationResponse: (
      opts: VerifyRegistrationResponseOpts,
    ) => Effect.Effect<VerifiedRegistrationResponse, ValidationError>;
    readonly generateAuthenticationOptions: (
      opts: GenerateAuthenticationOptionsOpts,
    ) => Effect.Effect<PublicKeyCredentialRequestOptionsJSON, ValidationError>;
    readonly verifyAuthenticationResponse: (
      opts: VerifyAuthenticationResponseOpts,
    ) => Effect.Effect<VerifiedAuthenticationResponse, ValidationError>;
  }
>()("WebAuthnVerifier") {}

function toValidationError(prefix: string) {
  return (err: unknown) =>
    new ValidationError({
      message: `${prefix}: ${err instanceof Error ? err.message : String(err)}`,
    });
}

export const SimpleWebAuthnVerifierLive = Layer.succeed(WebAuthnVerifier, {
  generateRegistrationOptions: (opts) =>
    Effect.tryPromise({
      try: () => generateRegistrationOptions(opts),
      catch: toValidationError("Failed to generate registration options"),
    }),
  verifyRegistrationResponse: (opts) =>
    Effect.tryPromise({
      try: () => verifyRegistrationResponse(opts),
      catch: toValidationError("Registration verification failed"),
    }),
  generateAuthenticationOptions: (opts) =>
    Effect.tryPromise({
      try: () => generateAuthenticationOptions(opts),
      catch: toValidationError("Failed to generate authentication options"),
    }),
  verifyAuthenticationResponse: (opts) =>
    Effect.tryPromise({
      try: () => verifyAuthenticationResponse(opts),
      catch: toValidationError("Authentication verification failed"),
    }),
});

interface PasskeyRow {
  readonly id: string;
  readonly public_key: string;
  readonly counter: number;
  readonly transports: string | null;
  readonly name: string;
  readonly created_at: string;
  readonly last_used_at: string | null;
}

interface ChallengeRow {
  readonly id: string;
  readonly challenge: string;
  readonly kind: "registration" | "authentication";
  readonly expires_at: string;
}

function parseTransports(raw: string | null): string[] | undefined {
  if (!raw) return undefined;
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === "string")
      : undefined;
  } catch {
    return undefined;
  }
}

function rowToPasskeyInfo(row: PasskeyRow): PasskeyCredentialInfo {
  return {
    id: row.id,
    name: row.name,
    createdAt: row.created_at,
    lastUsedAt: row.last_used_at,
  };
}

interface SessionPayload {
  readonly v: 1;
  readonly iat: number;
  readonly exp: number;
}

function signPayload(payloadB64: string, secret: string): string {
  return createHmac("sha256", secret).update(payloadB64).digest("base64url");
}

export function createSessionToken(nowMillis: number, secret: string): string {
  const payload: SessionPayload = {
    v: 1,
    iat: nowMillis,
    exp: nowMillis + SESSION_TTL_SECONDS * 1000,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), "utf8").toString(
    "base64url",
  );
  const sigB64 = signPayload(payloadB64, secret);
  return `${payloadB64}.${sigB64}`;
}

export function verifySessionToken(
  token: string,
  secret: string,
  nowMillis: number,
): boolean {
  const parts = token.split(".");
  if (parts.length !== 2) return false;
  const [payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return false;

  const expectedSig = signPayload(payloadB64, secret);
  const actualBuf = Buffer.from(sigB64, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (actualBuf.length !== expectedBuf.length) return false;
  if (!timingSafeEqual(actualBuf, expectedBuf)) return false;

  try {
    const decoded = JSON.parse(
      Buffer.from(payloadB64, "base64url").toString("utf8"),
    ) as Partial<SessionPayload>;
    return (
      decoded.v === 1 &&
      typeof decoded.exp === "number" &&
      Number.isFinite(decoded.exp) &&
      nowMillis < decoded.exp
    );
  } catch {
    return false;
  }
}

export class AuthService extends Context.Service<
  AuthService,
  {
    readonly verifySession: (
      cookieHeader: string | undefined,
    ) => Effect.Effect<boolean, SqlError>;
    readonly getStatus: (
      cookieHeader: string | undefined,
    ) => Effect.Effect<AuthStatus, SqlError>;
    readonly setPasskeyAuthEnabled: (
      enabled: boolean,
      cookieHeader: string | undefined,
    ) => Effect.Effect<AuthStatus, ValidationError | SqlError>;
    readonly startRegistration: (
      rp: RelyingPartyContext,
    ) => Effect.Effect<RegistrationOptionsResponse, ValidationError | SqlError>;
    readonly finishRegistration: (
      input: RegistrationVerifyInput,
      rp: RelyingPartyContext,
    ) => Effect.Effect<PasskeyCredentialInfo, ValidationError | SqlError>;
    readonly startAuthentication: (
      rp: RelyingPartyContext,
    ) => Effect.Effect<AuthenticationOptionsResponse, ValidationError | SqlError>;
    readonly finishAuthentication: (
      input: AuthenticationVerifyInput,
      rp: RelyingPartyContext,
    ) => Effect.Effect<
      {
        readonly result: AuthActionResult;
        readonly sessionToken: string;
        readonly maxAgeSeconds: number;
      },
      UnauthorizedError | ValidationError | SqlError
    >;
  }
>()("AuthService") {
  static readonly layer = Layer.effect(
    AuthService,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const clock = yield* Clock.Clock;
      const settings = yield* SettingsService;
      const verifier = yield* WebAuthnVerifier;

      const listPasskeys = () =>
        sql<PasskeyRow>`
          SELECT id, public_key, counter, transports, name, created_at, last_used_at
          FROM passkey_credentials
          ORDER BY created_at ASC, rowid ASC
        `;

      const createChallenge = (
        challenge: string,
        kind: "registration" | "authentication",
      ) =>
        Effect.gen(function* () {
          const nowMillis = yield* clock.currentTimeMillis;
          const nowIso = new Date(nowMillis).toISOString();
          const expiresAt = new Date(
            nowMillis + CHALLENGE_TTL_MS,
          ).toISOString();
          const id = crypto.randomUUID();

          yield* sql`
            DELETE FROM webauthn_challenges WHERE expires_at <= ${nowIso}
          `;
          yield* sql`
            INSERT INTO webauthn_challenges (id, challenge, kind, expires_at)
            VALUES (${id}, ${challenge}, ${kind}, ${expiresAt})
          `;
          return id;
        });

      const consumeChallenge = (
        challengeId: string,
        kind: "registration" | "authentication",
      ) =>
        Effect.gen(function* () {
          const rows = yield* sql<ChallengeRow>`
            DELETE FROM webauthn_challenges
            WHERE id = ${challengeId} AND kind = ${kind}
            RETURNING id, challenge, kind, expires_at
          `;
          const row = rows[0];
          const nowIso = new Date(yield* clock.currentTimeMillis).toISOString();
          if (!row || row.expires_at <= nowIso) {
            return yield* new ValidationError({
              message: "WebAuthn challenge is invalid or expired",
            });
          }
          return row.challenge;
        });

      const verifySession = (cookieHeader: string | undefined) =>
        Effect.gen(function* () {
          if (!cookieHeader) return false;
          const parsed = Cookies.parseHeader(cookieHeader);
          const token = parsed[SESSION_COOKIE_NAME];
          if (!token) return false;
          const secret = yield* settings.getSessionSecret();
          const nowMillis = yield* clock.currentTimeMillis;
          return verifySessionToken(token, secret, nowMillis);
        });

      const getStatus = (cookieHeader: string | undefined) =>
        Effect.gen(function* () {
          const passkeyAuthEnabled = yield* settings.isPasskeyAuthEnabled();
          const authenticated = yield* verifySession(cookieHeader);
          const rows = yield* listPasskeys();
          const hasPasskeys = rows.length > 0;
          const visiblePasskeys =
            !passkeyAuthEnabled || authenticated
              ? rows.map(rowToPasskeyInfo)
              : [];
          return {
            passkeyAuthEnabled,
            authenticated,
            hasPasskeys,
            passkeys: visiblePasskeys,
          };
        });

      const setPasskeyAuthEnabled = (
        enabled: boolean,
        cookieHeader: string | undefined,
      ) =>
        Effect.gen(function* () {
          const rows = yield* listPasskeys();
          if (enabled && rows.length === 0) {
            return yield* new ValidationError({
              message:
                "Register at least one passkey before enabling passkey login",
            });
          }
          yield* settings.setPasskeyAuthEnabled(enabled);
          return yield* getStatus(cookieHeader);
        });

      const startRegistration = (rp: RelyingPartyContext) =>
        Effect.gen(function* () {
          const existing = yield* listPasskeys();
          const options = yield* verifier.generateRegistrationOptions({
            rpName: "dent",
            rpID: rp.rpID,
            userName: "owner",
            userDisplayName: "dent Owner",
            userID: OWNER_USER_ID,
            attestationType: "none",
            excludeCredentials: existing.map((row) => ({
              id: row.id,
              transports: parseTransports(row.transports),
            })),
            authenticatorSelection: {
              residentKey: "preferred",
              userVerification: "preferred",
            },
          });
          const challengeId = yield* createChallenge(
            options.challenge,
            "registration",
          );
          return { challengeId, options };
        });

      const finishRegistration = (
        input: RegistrationVerifyInput,
        rp: RelyingPartyContext,
      ) =>
        Effect.gen(function* () {
          const expectedChallenge = yield* consumeChallenge(
            input.challengeId,
            "registration",
          );
          const verification = yield* verifier.verifyRegistrationResponse({
            response: input.response as RegistrationResponseJSON,
            expectedChallenge,
            expectedOrigin: rp.origin,
            expectedRPID: rp.rpID,
            requireUserVerification: false,
          });
          if (!verification.verified || !verification.registrationInfo) {
            return yield* new ValidationError({
              message: "Passkey registration could not be verified",
            });
          }

          const { credential } = verification.registrationInfo;
          const nowIso = new Date(yield* clock.currentTimeMillis).toISOString();
          const trimmedName = input.name?.trim();
          const name =
            trimmedName && trimmedName.length > 0 ? trimmedName : "Passkey";
          const publicKeyB64 = Buffer.from(credential.publicKey).toString(
            "base64url",
          );
          const transportsJson = credential.transports
            ? JSON.stringify(credential.transports)
            : null;

          const rows = yield* sql<PasskeyRow>`
            INSERT INTO passkey_credentials (id, public_key, counter, transports, name, created_at, last_used_at)
            VALUES (${credential.id}, ${publicKeyB64}, ${credential.counter}, ${transportsJson}, ${name}, ${nowIso}, ${null})
            RETURNING id, public_key, counter, transports, name, created_at, last_used_at
          `;
          return rowToPasskeyInfo(rows[0]!);
        });

      const startAuthentication = (rp: RelyingPartyContext) =>
        Effect.gen(function* () {
          const existing = yield* listPasskeys();
          if (existing.length === 0) {
            return yield* new ValidationError({
              message: "No passkeys registered",
            });
          }
          const options = yield* verifier.generateAuthenticationOptions({
            rpID: rp.rpID,
            allowCredentials: existing.map((row) => ({
              id: row.id,
              transports: parseTransports(row.transports),
            })),
            userVerification: "preferred",
          });
          const challengeId = yield* createChallenge(
            options.challenge,
            "authentication",
          );
          return { challengeId, options };
        });

      const finishAuthentication = (
        input: AuthenticationVerifyInput,
        rp: RelyingPartyContext,
      ) =>
        Effect.gen(function* () {
          const expectedChallenge = yield* consumeChallenge(
            input.challengeId,
            "authentication",
          );
          const response = input.response as AuthenticationResponseJSON;
          if (!response || typeof response.id !== "string") {
            return yield* new ValidationError({
              message: "Invalid authentication response payload",
            });
          }

          const rows = yield* sql<PasskeyRow>`
            SELECT id, public_key, counter, transports, name, created_at, last_used_at
            FROM passkey_credentials
            WHERE id = ${response.id}
          `;
          const credentialRow = rows[0];
          if (!credentialRow) {
            return yield* new UnauthorizedError({
              message: "Unknown passkey credential",
            });
          }

          const verification = yield* verifier
            .verifyAuthenticationResponse({
              response,
              expectedChallenge,
              expectedOrigin: rp.origin,
              expectedRPID: rp.rpID,
              requireUserVerification: false,
              credential: {
                id: credentialRow.id,
                publicKey: new Uint8Array(
                  Buffer.from(credentialRow.public_key, "base64url"),
                ),
                counter: credentialRow.counter,
                transports: parseTransports(credentialRow.transports),
              },
            })
            .pipe(
              Effect.mapError(
                (err) => new UnauthorizedError({ message: err.message }),
              ),
            );

          if (!verification.verified) {
            return yield* new UnauthorizedError({
              message: "Passkey authentication failed",
            });
          }

          const nowMillis = yield* clock.currentTimeMillis;
          const nowIso = new Date(nowMillis).toISOString();
          yield* sql`
            UPDATE passkey_credentials
            SET counter = ${verification.authenticationInfo.newCounter},
                last_used_at = ${nowIso}
            WHERE id = ${credentialRow.id}
          `;

          const secret = yield* settings.getSessionSecret();
          const sessionToken = createSessionToken(nowMillis, secret);

          return {
            result: { authenticated: true },
            sessionToken,
            maxAgeSeconds: SESSION_TTL_SECONDS,
          };
        });

      return AuthService.of({
        verifySession,
        getStatus,
        setPasskeyAuthEnabled,
        startRegistration,
        finishRegistration,
        startAuthentication,
        finishAuthentication,
      });
    }),
  );
}
