import {
  existsSync,
  mkdirSync,
  readdirSync,
  rmSync,
  statSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { Clock, Context, Effect, Layer, Schedule } from "effect";
import { SqlClient } from "effect/sql";
import type { SqlError } from "effect/sql/SqlError";
import type {
  BackupRun,
  BackupRunStatus,
  BackupStatus,
} from "../domain/schemas.ts";
import { SettingsService } from "./SettingsService.ts";

interface BackupRunRow {
  readonly id: string;
  readonly filename: string;
  readonly size_bytes: number;
  readonly status: BackupRunStatus;
  readonly error_message: string | null;
  readonly created_at: string;
}

const BACKUP_FILE_RE = /^dent-backup-.+\.sqlite$/;

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function pad3(n: number): string {
  return String(n).padStart(3, "0");
}

function formatBackupStamp(epochMs: number): string {
  const d = new Date(epochMs);
  return (
    `${d.getUTCFullYear()}${pad2(d.getUTCMonth() + 1)}${pad2(d.getUTCDate())}-` +
    `${pad2(d.getUTCHours())}${pad2(d.getUTCMinutes())}${pad2(d.getUTCSeconds())}-` +
    `${pad3(d.getUTCMilliseconds())}`
  );
}

function pickBackupFilename(dir: string, epochMs: number): string {
  const stamp = formatBackupStamp(epochMs);
  const base = `dent-backup-${stamp}.sqlite`;
  if (!existsSync(join(dir, base))) {
    return base;
  }
  let seq = 1;
  while (existsSync(join(dir, `dent-backup-${stamp}-${seq}.sqlite`))) {
    seq++;
  }
  return `dent-backup-${stamp}-${seq}.sqlite`;
}

function pruneOldBackups(dir: string, retentionCount: number): void {
  const entries = readdirSync(dir)
    .filter((name) => BACKUP_FILE_RE.test(name))
    .sort();
  if (entries.length <= retentionCount) return;
  const toDelete = entries.slice(0, entries.length - retentionCount);
  for (const name of toDelete) {
    rmSync(join(dir, name), { force: true });
  }
}

function rowToBackupRun(row: BackupRunRow): BackupRun {
  return {
    id: row.id,
    filename: row.filename,
    sizeBytes: row.size_bytes,
    status: row.status,
    errorMessage: row.error_message,
    createdAt: row.created_at,
  };
}

export class BackupService extends Context.Service<
  BackupService,
  {
    readonly runBackup: () => Effect.Effect<BackupRun, SqlError>;
    readonly getStatus: () => Effect.Effect<BackupStatus, SqlError>;
  }
>()("BackupService") {
  static readonly layer = Layer.effect(
    BackupService,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const clock = yield* Clock.Clock;
      const settings = yield* SettingsService;

      const recordRun = (run: BackupRun) =>
        sql<BackupRunRow>`
          INSERT INTO backup_runs (id, filename, size_bytes, status, error_message, created_at)
          VALUES (${run.id}, ${run.filename}, ${run.sizeBytes}, ${run.status}, ${run.errorMessage}, ${run.createdAt})
          RETURNING id, filename, size_bytes, status, error_message, created_at
        `.pipe(Effect.map((rows) => rowToBackupRun(rows[0]!)));

      const runBackup = () =>
        Effect.gen(function* () {
          const { backupDir, retentionCount } =
            yield* settings.getBackupConfig();
          const nowMillis = yield* clock.currentTimeMillis;
          const nowIso = new Date(nowMillis).toISOString();
          const resolvedDir = resolve(backupDir);
          const id = crypto.randomUUID();

          const result = yield* Effect.gen(function* () {
            mkdirSync(resolvedDir, { recursive: true });
            const filename = pickBackupFilename(resolvedDir, nowMillis);
            const destPath = join(resolvedDir, filename);
            yield* sql`VACUUM INTO ${destPath}`;
            const sizeBytes = statSync(destPath).size;
            pruneOldBackups(resolvedDir, retentionCount);
            return { filename, sizeBytes };
          }).pipe(
            Effect.matchEffect({
              onFailure: (err) =>
                recordRun({
                  id,
                  filename: `dent-backup-${formatBackupStamp(nowMillis)}.sqlite`,
                  sizeBytes: 0,
                  status: "error",
                  errorMessage:
                    err instanceof Error ? err.message : String(err),
                  createdAt: nowIso,
                }),
              onSuccess: ({ filename, sizeBytes }) =>
                recordRun({
                  id,
                  filename,
                  sizeBytes,
                  status: "ok",
                  errorMessage: null,
                  createdAt: nowIso,
                }),
            }),
          );

          return result;
        });

      const getStatus = () =>
        Effect.gen(function* () {
          const { backupDir, retentionCount } =
            yield* settings.getBackupConfig();
          const rows = yield* sql<BackupRunRow>`
            SELECT id, filename, size_bytes, status, error_message, created_at
            FROM backup_runs
            ORDER BY created_at DESC, rowid DESC
            LIMIT 10
          `;
          const recentBackups = rows.map(rowToBackupRun);
          return {
            backupDir,
            retentionCount,
            lastBackup: recentBackups[0] ?? null,
            recentBackups,
          };
        });

      return BackupService.of({ runBackup, getStatus });
    }),
  );
}

export function makeBackupSchedulerLayer() {
  return Layer.effectDiscard(
    Effect.gen(function* () {
      const backups = yield* BackupService;
      const runScheduled = backups.runBackup().pipe(
        Effect.catchCause((cause) =>
          Effect.logError("Scheduled SQLite backup failed", cause),
        ),
      );
      yield* Effect.sleep("24 hours").pipe(
        Effect.andThen(
          runScheduled.pipe(Effect.repeat(Schedule.spaced("24 hours"))),
        ),
        Effect.forkScoped,
      );
    }),
  );
}
