import { Database } from "bun:sqlite";
import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect, Layer } from "effect";
import { ValidationError } from "../src/domain/schemas.ts";
import {
  SESSION_TTL_SECONDS,
  WebAuthnVerifier,
} from "../src/services/AuthService.ts";
import {
  jsonRequest,
  makeTestApp,
  type TestApp,
} from "./helpers/testApp.ts";

function makeFakeWebAuthnVerifier() {
  const calls: Array<{
    readonly kind: "regOpts" | "regVerify" | "authOpts" | "authVerify";
    readonly rpID?: string | string[];
    readonly expectedOrigin?: string | string[];
    readonly counter?: number;
  }> = [];
  let seq = 1;

  const layer = Layer.succeed(WebAuthnVerifier, {
    generateRegistrationOptions: (opts) =>
      Effect.sync(() => {
        calls.push({ kind: "regOpts", rpID: opts.rpID });
        const n = seq++;
        return {
          rp: { name: opts.rpName, id: opts.rpID },
          user: {
            id: "ZGVudC1vd25lcg",
            name: opts.userName,
            displayName: opts.userDisplayName ?? opts.userName,
          },
          challenge: `reg-challenge-${n}`,
          pubKeyCredParams: [{ alg: -7, type: "public-key" as const }],
        };
      }),
    verifyRegistrationResponse: (opts) =>
      Effect.sync(() => {
        calls.push({
          kind: "regVerify",
          rpID: opts.expectedRPID,
          expectedOrigin: opts.expectedOrigin,
        });
        const valid =
          typeof opts.response?.id === "string" &&
          opts.response.id.length > 0 &&
          (opts.response as any).challenge === opts.expectedChallenge;
        if (!valid) {
          return { verified: false as const };
        }
        return {
          verified: true as const,
          registrationInfo: {
            fmt: "none" as const,
            aaguid: "00000000-0000-0000-0000-000000000000",
            credential: {
              id: opts.response.id,
              publicKey: new Uint8Array([1, 2, 3, 4]),
              counter: 0,
              transports: ["internal"],
            },
            credentialType: "public-key" as const,
            attestationObject: new Uint8Array([5]),
            userVerified: true,
            credentialDeviceType: "multiDevice" as const,
            credentialBackedUp: true,
            origin: Array.isArray(opts.expectedOrigin)
              ? opts.expectedOrigin[0]!
              : opts.expectedOrigin,
            rpID: Array.isArray(opts.expectedRPID)
              ? opts.expectedRPID[0]
              : opts.expectedRPID,
          },
        };
      }),
    generateAuthenticationOptions: (opts) =>
      Effect.sync(() => {
        calls.push({ kind: "authOpts", rpID: opts.rpID });
        const n = seq++;
        return {
          challenge: `auth-challenge-${n}`,
          rpId: opts.rpID,
          allowCredentials: opts.allowCredentials?.map((c) => ({
            id: c.id,
            type: "public-key" as const,
          })),
        };
      }),
    verifyAuthenticationResponse: (opts) => {
      calls.push({
        kind: "authVerify",
        rpID: opts.expectedRPID,
        expectedOrigin: opts.expectedOrigin,
        counter: opts.credential.counter,
      });
      const valid =
        opts.response.id === opts.credential.id &&
        (opts.response as any).challenge === opts.expectedChallenge;
      if (!valid) {
        return Effect.fail(
          new ValidationError({ message: "Invalid assertion" }),
        );
      }
      return Effect.succeed({
        verified: true,
        authenticationInfo: {
          credentialID: opts.credential.id,
          newCounter: opts.credential.counter + 1,
          userVerified: true,
          credentialDeviceType: "multiDevice" as const,
          credentialBackedUp: true,
          origin: Array.isArray(opts.expectedOrigin)
            ? opts.expectedOrigin[0]!
            : opts.expectedOrigin,
          rpID: Array.isArray(opts.expectedRPID)
            ? opts.expectedRPID[0]!
            : opts.expectedRPID,
        },
      });
    },
  });

  return { layer, calls };
}

function extractCookiePair(setCookieHeader: string | null): string {
  expect(setCookieHeader).toBeTruthy();
  return setCookieHeader!.split(";")[0]!;
}

describe("passkey auth & automated SQLite backups", () => {
  const apps: TestApp[] = [];
  const tempDirs: string[] = [];

  afterEach(async () => {
    while (apps.length > 0) {
      await apps.pop()!.dispose();
    }
    while (tempDirs.length > 0) {
      rmSync(tempDirs.pop()!, { recursive: true, force: true });
    }
  });

  function makeTempBackupDir(): string {
    const dir = mkdtempSync(join(tmpdir(), "dent-backup-test-"));
    tempDirs.push(dir);
    return dir;
  }

  test("passkey auth is off by default, leaves API/UI open, and rejects enabling with 0 passkeys", async () => {
    const backupDir = makeTempBackupDir();
    const app = await makeTestApp({ backupDir });
    apps.push(app);

    const status = await jsonRequest(app, "GET", "/api/auth/status");
    expect(status.status).toBe(200);
    expect(status.data).toEqual({
      passkeyAuthEnabled: false,
      authenticated: false,
      hasPasskeys: false,
      passkeys: [],
    });

    const accountsRes = await jsonRequest(app, "GET", "/api/accounts");
    expect(accountsRes.status).toBe(200);

    const uiRes = await app.handler(new Request("http://localhost/"));
    expect(uiRes.status).toBe(200);

    const enableWithoutPasskeys = await jsonRequest(
      app,
      "PATCH",
      "/api/settings/auth",
      { passkeyAuthEnabled: true },
    );
    expect(enableWithoutPasskeys.status).toBe(400);
  });

  test("registers passkey, gates API/UI routes when enabled, enforces signed HTTP-only session cookie & expiry, and supports logout + disabling", async () => {
    const backupDir = makeTempBackupDir();
    const verifier = makeFakeWebAuthnVerifier();
    const t0 = Date.UTC(2026, 11, 17, 14, 0, 0);
    const app = await makeTestApp({
      initialTimeMs: t0,
      backupDir,
      webAuthnVerifier: verifier.layer,
    });
    apps.push(app);

    // Spoofed Origin header must not override Host-derived rpID/expectedOrigin
    const spoofedOpts = await jsonRequest(
      app,
      "POST",
      "/api/auth/register/options",
      undefined,
      {
        host: "dent.tailnet-abc.ts.net",
        "x-forwarded-proto": "https",
        origin: "https://evil.example",
      },
    );
    expect(spoofedOpts.status).toBe(200);
    expect(spoofedOpts.data.options.rp.id).toBe("dent.tailnet-abc.ts.net");

    // 1. Register passkey while auth is off; verify Tailscale proxy headers derive rpID/origin
    const regOpts = await jsonRequest(
      app,
      "POST",
      "/api/auth/register/options",
      undefined,
      {
        host: "dent.tailnet-abc.ts.net",
        "x-forwarded-proto": "https",
        origin: "https://dent.tailnet-abc.ts.net",
      },
    );
    expect(regOpts.status).toBe(200);
    expect(regOpts.data.options.rp.id).toBe("dent.tailnet-abc.ts.net");

    // Expired challenge is rejected (advance 6 minutes)
    app.advanceTime(6 * 60 * 1000);
    const expiredReg = await jsonRequest(
      app,
      "POST",
      "/api/auth/register/verify",
      {
        challengeId: regOpts.data.challengeId,
        name: "MacBook Touch ID",
        response: {
          id: "cred-1",
          challenge: regOpts.data.options.challenge,
        },
      },
      {
        host: "dent.tailnet-abc.ts.net",
        "x-forwarded-proto": "https",
        origin: "https://dent.tailnet-abc.ts.net",
      },
    );
    expect(expiredReg.status).toBe(400);

    // Re-issue challenge and complete registration on localhost:3000
    const regOpts2 = await jsonRequest(
      app,
      "POST",
      "/api/auth/register/options",
      undefined,
      { host: "localhost:3000", origin: "http://localhost:3000" },
    );
    expect(regOpts2.status).toBe(200);
    expect(regOpts2.data.options.rp.id).toBe("localhost");

    const regVerify = await jsonRequest(
      app,
      "POST",
      "/api/auth/register/verify",
      {
        challengeId: regOpts2.data.challengeId,
        name: "MacBook Touch ID",
        response: {
          id: "cred-1",
          challenge: regOpts2.data.options.challenge,
        },
      },
      { host: "localhost:3000", origin: "http://localhost:3000" },
    );
    expect(regVerify.status).toBe(201);
    expect(regVerify.data).toMatchObject({
      id: "cred-1",
      name: "MacBook Touch ID",
      lastUsedAt: null,
    });

    // Single-use challenge cannot be replayed
    const replayReg = await jsonRequest(
      app,
      "POST",
      "/api/auth/register/verify",
      {
        challengeId: regOpts2.data.challengeId,
        name: "Replay",
        response: {
          id: "cred-2",
          challenge: regOpts2.data.options.challenge,
        },
      },
      { host: "localhost:3000", origin: "http://localhost:3000" },
    );
    expect(replayReg.status).toBe(400);

    // 2. Enable passkey auth
    const enabled = await jsonRequest(app, "PATCH", "/api/settings/auth", {
      passkeyAuthEnabled: true,
    });
    expect(enabled.status).toBe(200);
    expect(enabled.data.passkeyAuthEnabled).toBe(true);
    expect(enabled.data.hasPasskeys).toBe(true);

    // 3. Unauthenticated gating checks
    expect((await jsonRequest(app, "GET", "/api/accounts")).status).toBe(401);
    expect((await jsonRequest(app, "POST", "/api/accounts", { name: "x", type: "checking", initialBalanceCents: 0 })).status).toBe(401);
    expect((await jsonRequest(app, "PATCH", "/api/settings/auth", { passkeyAuthEnabled: false })).status).toBe(401);
    expect((await jsonRequest(app, "POST", "/api/auth/register/options")).status).toBe(401);

    const unauthHome = await app.handler(new Request("http://localhost/"));
    expect(unauthHome.status).toBe(302);
    expect(unauthHome.headers.get("location")).toBe("/login");

    const unauthNonApi = await app.handler(new Request("http://localhost/apiv2"));
    expect(unauthNonApi.status).toBe(302);
    expect(unauthNonApi.headers.get("location")).toBe("/login");

    // Public endpoints & assets remain open
    expect((await jsonRequest(app, "GET", "/api/health")).status).toBe(200);
    const unauthStatus = await jsonRequest(app, "GET", "/api/auth/status");
    expect(unauthStatus.status).toBe(200);
    expect(unauthStatus.data).toEqual({
      passkeyAuthEnabled: true,
      authenticated: false,
      hasPasskeys: true,
      passkeys: [],
    });
    expect((await app.handler(new Request("http://localhost/login"))).status).toBe(200);
    expect((await app.handler(new Request("http://localhost/app.js"))).status).toBe(200);
    expect((await app.handler(new Request("http://localhost/styles.css"))).status).toBe(200);

    // Forged cookie is rejected
    expect(
      (
        await jsonRequest(app, "GET", "/api/accounts", undefined, {
          cookie: "dent_session=forged.signature",
        })
      ).status,
    ).toBe(401);

    // 4. Login via passkey (over HTTPS proxy to verify Secure cookie flag)
    const loginOpts = await jsonRequest(
      app,
      "POST",
      "/api/auth/login/options",
      undefined,
      {
        host: "dent.tailnet-abc.ts.net",
        "x-forwarded-proto": "https",
        origin: "https://dent.tailnet-abc.ts.net",
      },
    );
    expect(loginOpts.status).toBe(200);
    expect(loginOpts.data.options.rpId).toBe("dent.tailnet-abc.ts.net");

    const loginVerify = await jsonRequest(
      app,
      "POST",
      "/api/auth/login/verify",
      {
        challengeId: loginOpts.data.challengeId,
        response: {
          id: "cred-1",
          challenge: loginOpts.data.options.challenge,
        },
      },
      {
        host: "dent.tailnet-abc.ts.net",
        "x-forwarded-proto": "https",
        origin: "https://dent.tailnet-abc.ts.net",
      },
    );
    expect(loginVerify.status).toBe(200);
    expect(loginVerify.data).toEqual({ authenticated: true });

    const setCookie = loginVerify.headers.get("set-cookie");
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("SameSite=Lax");
    expect(setCookie).toContain("Path=/");
    expect(setCookie).toContain("Secure");
    const cookie = extractCookiePair(setCookie);

    // 5. Authenticated requests succeed
    const authedStatus = await jsonRequest(
      app,
      "GET",
      "/api/auth/status",
      undefined,
      { cookie },
    );
    expect(authedStatus.status).toBe(200);
    expect(authedStatus.data.authenticated).toBe(true);
    expect(authedStatus.data.passkeys).toHaveLength(1);
    expect(authedStatus.data.passkeys[0].lastUsedAt).not.toBeNull();

    const authedHome = await app.handler(
      new Request("http://localhost/", { headers: { cookie } }),
    );
    expect(authedHome.status).toBe(200);

    const createdAcc = await jsonRequest(
      app,
      "POST",
      "/api/accounts",
      { name: "Main Checking", type: "checking", initialBalanceCents: 10000 },
      { cookie },
    );
    expect(createdAcc.status).toBe(201);

    // 6. Session expires deterministically via Clock
    app.advanceTime(SESSION_TTL_SECONDS * 1000 + 1000);
    const expiredAcc = await jsonRequest(
      app,
      "GET",
      "/api/accounts",
      undefined,
      { cookie },
    );
    expect(expiredAcc.status).toBe(401);

    // 7. Re-login on HTTP localhost (no Secure flag), check counter incremented, then logout
    const loginOpts2 = await jsonRequest(
      app,
      "POST",
      "/api/auth/login/options",
      undefined,
      { host: "localhost:3000", origin: "http://localhost:3000" },
    );
    const loginVerify2 = await jsonRequest(
      app,
      "POST",
      "/api/auth/login/verify",
      {
        challengeId: loginOpts2.data.challengeId,
        response: {
          id: "cred-1",
          challenge: loginOpts2.data.options.challenge,
        },
      },
      { host: "localhost:3000", origin: "http://localhost:3000" },
    );
    expect(loginVerify2.status).toBe(200);
    expect(loginVerify2.headers.get("set-cookie")).not.toContain("Secure");
    const cookie2 = extractCookiePair(loginVerify2.headers.get("set-cookie"));
    // Second auth verification observed counter=1 from first login
    const authVerifyCalls = verifier.calls.filter((c) => c.kind === "authVerify");
    expect(authVerifyCalls[1]?.counter).toBe(1);

    const logoutRes = await jsonRequest(
      app,
      "POST",
      "/api/auth/logout",
      undefined,
      { cookie: cookie2 },
    );
    expect(logoutRes.status).toBe(200);
    expect(logoutRes.data).toEqual({ authenticated: false });
    expect(logoutRes.headers.get("set-cookie")).toContain("Max-Age=0");

    // 8. Re-authenticate and toggle passkey login off
    const loginOpts3 = await jsonRequest(app, "POST", "/api/auth/login/options");
    const loginVerify3 = await jsonRequest(app, "POST", "/api/auth/login/verify", {
      challengeId: loginOpts3.data.challengeId,
      response: {
        id: "cred-1",
        challenge: loginOpts3.data.options.challenge,
      },
    });
    const cookie3 = extractCookiePair(loginVerify3.headers.get("set-cookie"));
    const disabled = await jsonRequest(
      app,
      "PATCH",
      "/api/settings/auth",
      { passkeyAuthEnabled: false },
      { cookie: cookie3 },
    );
    expect(disabled.status).toBe(200);
    expect(disabled.data.passkeyAuthEnabled).toBe(false);

    // Open access restored
    expect((await jsonRequest(app, "GET", "/api/accounts")).status).toBe(200);
  });

  test("creates online SQLite backup snapshots, verifies snapshot contents, and prunes beyond retentionCount", async () => {
    const backupDir = makeTempBackupDir();
    const t0 = Date.UTC(2026, 11, 17, 15, 30, 0);
    const app = await makeTestApp({
      initialTimeMs: t0,
      backupDir,
      backupRetentionCount: 3,
    });
    apps.push(app);

    // Unrelated file in backupDir must never be deleted by retention pruning
    writeFileSync(join(backupDir, "keep-me.txt"), "safe");

    const initialStatus = await jsonRequest(app, "GET", "/api/backups/status");
    expect(initialStatus.status).toBe(200);
    expect(initialStatus.data).toEqual({
      backupDir,
      retentionCount: 3,
      lastBackup: null,
      recentBackups: [],
    });

    // Seed account + transaction before first backup
    const acc = await jsonRequest(app, "POST", "/api/accounts", {
      name: "Backup Checking",
      type: "checking",
      initialBalanceCents: 50000,
    });
    expect(acc.status).toBe(201);

    const run1 = await jsonRequest(app, "POST", "/api/backups/run");
    expect(run1.status).toBe(200);
    expect(run1.data).toMatchObject({
      filename: "dent-backup-20261217-153000-000.sqlite",
      status: "ok",
      errorMessage: null,
      createdAt: new Date(t0).toISOString(),
    });
    expect(run1.data.sizeBytes).toBeGreaterThan(0);

    // Verify snapshot is a real readable SQLite database containing our Account
    const snapDb = new Database(join(backupDir, run1.data.filename), {
      readonly: true,
    });
    try {
      const rows = snapDb
        .query("SELECT name, balance_cents FROM accounts")
        .all() as Array<{ name: string; balance_cents: number }>;
      expect(rows).toEqual([
        { name: "Backup Checking", balance_cents: 50000 },
      ]);
    } finally {
      snapDb.close();
    }

    // Run 4 more backups advancing Clock by 1 minute each -> total 5 runs, keep 3 newest
    const createdFilenames = [run1.data.filename as string];
    for (let i = 1; i <= 4; i++) {
      app.advanceTime(60_000);
      const run = await jsonRequest(app, "POST", "/api/backups/run");
      expect(run.status).toBe(200);
      expect(run.data.status).toBe("ok");
      createdFilenames.push(run.data.filename);
    }

    const files = readdirSync(backupDir).sort();
    expect(files).toEqual([
      createdFilenames[2]!,
      createdFilenames[3]!,
      createdFilenames[4]!,
      "keep-me.txt",
    ]);

    const finalStatus = await jsonRequest(app, "GET", "/api/backups/status");
    expect(finalStatus.status).toBe(200);
    expect(finalStatus.data.lastBackup.filename).toBe(createdFilenames[4]);
    expect(finalStatus.data.recentBackups).toHaveLength(5);
  });

  test("gates backup endpoints behind passkey session when enabled", async () => {
    const backupDir = makeTempBackupDir();
    const verifier = makeFakeWebAuthnVerifier();
    const app = await makeTestApp({
      backupDir,
      webAuthnVerifier: verifier.layer,
    });
    apps.push(app);

    const regOpts = await jsonRequest(app, "POST", "/api/auth/register/options");
    await jsonRequest(app, "POST", "/api/auth/register/verify", {
      challengeId: regOpts.data.challengeId,
      name: "Key",
      response: { id: "cred-b1", challenge: regOpts.data.options.challenge },
    });
    await jsonRequest(app, "PATCH", "/api/settings/auth", {
      passkeyAuthEnabled: true,
    });

    expect((await jsonRequest(app, "GET", "/api/backups/status")).status).toBe(
      401,
    );
    expect((await jsonRequest(app, "POST", "/api/backups/run")).status).toBe(
      401,
    );

    const loginOpts = await jsonRequest(app, "POST", "/api/auth/login/options");
    const loginVerify = await jsonRequest(app, "POST", "/api/auth/login/verify", {
      challengeId: loginOpts.data.challengeId,
      response: { id: "cred-b1", challenge: loginOpts.data.options.challenge },
    });
    const cookie = extractCookiePair(loginVerify.headers.get("set-cookie"));

    expect(
      (
        await jsonRequest(app, "GET", "/api/backups/status", undefined, {
          cookie,
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await jsonRequest(app, "POST", "/api/backups/run", undefined, {
          cookie,
        })
      ).status,
    ).toBe(200);
  });

  test("same-millisecond backup collisions prune oldest first and failed backups record error status", async () => {
    const backupDir = makeTempBackupDir();
    const t0 = Date.UTC(2026, 11, 17, 16, 0, 0);
    const app = await makeTestApp({
      initialTimeMs: t0,
      backupDir,
      backupRetentionCount: 2,
    });
    apps.push(app);

    // 4 backups at identical Clock timestamp: base, -1, -2, -3 -> keep -2 and -3
    const runs = [];
    for (let i = 0; i < 4; i++) {
      const r = await jsonRequest(app, "POST", "/api/backups/run");
      expect(r.status).toBe(200);
      expect(r.data.status).toBe("ok");
      runs.push(r.data.filename as string);
    }
    expect(runs).toEqual([
      "dent-backup-20261217-160000-000.sqlite",
      "dent-backup-20261217-160000-000-1.sqlite",
      "dent-backup-20261217-160000-000-2.sqlite",
      "dent-backup-20261217-160000-000-3.sqlite",
    ]);
    expect(readdirSync(backupDir).sort()).toEqual([
      "dent-backup-20261217-160000-000-2.sqlite",
      "dent-backup-20261217-160000-000-3.sqlite",
    ]);

    // Unwritable backupDir (regular file) records status='error'
    const badDir = join(backupDir, "not-a-directory");
    writeFileSync(badDir, "blocker");
    const badApp = await makeTestApp({
      initialTimeMs: t0,
      backupDir: badDir,
    });
    apps.push(badApp);

    const errRun = await jsonRequest(badApp, "POST", "/api/backups/run");
    expect(errRun.status).toBe(200);
    expect(errRun.data.status).toBe("error");
    expect(errRun.data.errorMessage).toBeTruthy();
  });
});
