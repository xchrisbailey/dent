import { randomBytes } from "node:crypto";
import { Clock, Context, Effect, Layer } from "effect";
import { SqlClient } from "effect/sql";
import type { SqlError } from "effect/sql/SqlError";

export interface AppConfigValues {
  readonly sessionSecret?: string;
  readonly backupDir?: string;
  readonly backupRetentionCount?: number;
  readonly rpId?: string;
  readonly origin?: string;
  readonly encryptionKey?: string;
  readonly tellerCertPath?: string;
  readonly tellerKeyPath?: string;
  readonly tellerAppId?: string;
  readonly tellerEnv?: string;
  readonly tellerApiUrl?: string;
}

export interface BankSyncConfigValues {
  readonly encryptionKey: string | undefined;
  readonly tellerCertPath: string | undefined;
  readonly tellerKeyPath: string | undefined;
  readonly tellerAppId: string | undefined;
  readonly tellerEnv: string;
  readonly tellerApiUrl: string | undefined;
  readonly tellerConfigured: boolean;
}

function parseRetentionCount(raw: string | undefined): number {
  if (raw === undefined || raw.trim() === "") {
    return 14;
  }
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new Error(`Invalid DENT_BACKUP_RETENTION: ${raw}`);
  }
  return parsed;
}

export class AppConfig extends Context.Service<AppConfig, AppConfigValues>()(
  "AppConfig",
) {
  static readonly fromEnv = Layer.sync(AppConfig, () => ({
    sessionSecret: process.env.DENT_SESSION_SECRET,
    backupDir: process.env.DENT_BACKUP_DIR ?? "./data/backups",
    backupRetentionCount: parseRetentionCount(
      process.env.DENT_BACKUP_RETENTION,
    ),
    rpId: process.env.DENT_RP_ID,
    origin: process.env.DENT_ORIGIN,
    encryptionKey: process.env.DENT_ENCRYPTION_KEY,
    tellerCertPath: process.env.DENT_TELLER_CERT_PATH,
    tellerKeyPath: process.env.DENT_TELLER_KEY_PATH,
    tellerAppId: process.env.DENT_TELLER_APP_ID,
    tellerEnv: process.env.DENT_TELLER_ENV ?? "sandbox",
    tellerApiUrl: process.env.DENT_TELLER_API_URL,
  }));

  static readonly make = (values: AppConfigValues) =>
    Layer.succeed(AppConfig, values);
}

const PASSKEY_AUTH_KEY = "passkey_auth_enabled";
const SESSION_SECRET_KEY = "session_secret";

export class SettingsService extends Context.Service<
  SettingsService,
  {
    readonly isPasskeyAuthEnabled: () => Effect.Effect<boolean, SqlError>;
    readonly setPasskeyAuthEnabled: (
      enabled: boolean,
    ) => Effect.Effect<boolean, SqlError>;
    readonly getSessionSecret: () => Effect.Effect<string, SqlError>;
    readonly getBackupConfig: () => Effect.Effect<{
      readonly backupDir: string;
      readonly retentionCount: number;
    }>;
    readonly getWebAuthnOverrides: () => Effect.Effect<{
      readonly rpId: string | undefined;
      readonly origin: string | undefined;
    }>;
    readonly getBankSyncConfig: () => Effect.Effect<BankSyncConfigValues>;
  }
>()("SettingsService") {
  static readonly layer = Layer.effect(
    SettingsService,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const clock = yield* Clock.Clock;
      const config = yield* AppConfig;

      const isPasskeyAuthEnabled = () =>
        sql<{ readonly value: string }>`
          SELECT value FROM app_settings WHERE key = ${PASSKEY_AUTH_KEY}
        `.pipe(Effect.map((rows) => rows[0]?.value === "true"));

      const setPasskeyAuthEnabled = (enabled: boolean) =>
        Effect.gen(function* () {
          const nowIso = new Date(yield* clock.currentTimeMillis).toISOString();
          const value = enabled ? "true" : "false";
          yield* sql`
            INSERT INTO app_settings (key, value, updated_at)
            VALUES (${PASSKEY_AUTH_KEY}, ${value}, ${nowIso})
            ON CONFLICT(key) DO UPDATE SET
              value = excluded.value,
              updated_at = excluded.updated_at
          `;
          return enabled;
        });

      const getSessionSecret = () =>
        Effect.gen(function* () {
          if (config.sessionSecret && config.sessionSecret.trim().length > 0) {
            return config.sessionSecret;
          }
          const existing = yield* sql<{ readonly value: string }>`
            SELECT value FROM app_settings WHERE key = ${SESSION_SECRET_KEY}
          `;
          if (existing[0]?.value) {
            return existing[0].value;
          }
          const generated = randomBytes(32).toString("hex");
          const nowIso = new Date(yield* clock.currentTimeMillis).toISOString();
          yield* sql`
            INSERT INTO app_settings (key, value, updated_at)
            VALUES (${SESSION_SECRET_KEY}, ${generated}, ${nowIso})
            ON CONFLICT(key) DO NOTHING
          `;
          const rows = yield* sql<{ readonly value: string }>`
            SELECT value FROM app_settings WHERE key = ${SESSION_SECRET_KEY}
          `;
          return rows[0]!.value;
        });

      const getBackupConfig = () =>
        Effect.succeed({
          backupDir: config.backupDir ?? "./data/backups",
          retentionCount: config.backupRetentionCount ?? 14,
        });

      const getWebAuthnOverrides = () =>
        Effect.succeed({
          rpId: config.rpId,
          origin: config.origin,
        });

      const getBankSyncConfig = (): Effect.Effect<BankSyncConfigValues> => {
        const hasEncryptionKey = Boolean(config.encryptionKey?.trim());
        const hasMtls =
          Boolean(config.tellerCertPath?.trim()) &&
          Boolean(config.tellerKeyPath?.trim());
        const isLocalHttp = Boolean(
          config.tellerApiUrl?.trim().startsWith("http://"),
        );
        return Effect.succeed({
          encryptionKey: config.encryptionKey,
          tellerCertPath: config.tellerCertPath,
          tellerKeyPath: config.tellerKeyPath,
          tellerAppId: config.tellerAppId,
          tellerEnv: config.tellerEnv?.trim() || "sandbox",
          tellerApiUrl: config.tellerApiUrl,
          tellerConfigured: hasEncryptionKey && (hasMtls || isLocalHttp),
        });
      };

      return SettingsService.of({
        isPasskeyAuthEnabled,
        setPasskeyAuthEnabled,
        getSessionSecret,
        getBackupConfig,
        getWebAuthnOverrides,
        getBankSyncConfig,
      });
    }),
  );
}
