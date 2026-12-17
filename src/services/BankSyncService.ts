import {
  Clock,
  Context,
  type Duration,
  Effect,
  Layer,
  Schedule,
  Semaphore,
} from "effect";
import { SqlClient } from "effect/sql";
import type { SqlError } from "effect/sql/SqlError";
import {
  type Account,
  AccountNotFoundError,
  type AccountSource,
  type AccountSyncResult,
  type AccountSyncStatus,
  type AccountType,
  type BankEnrollment,
  BankSyncConfigError,
  BankSyncProviderError,
  EnrollmentExpiredError,
  type EnrollmentStatus,
  type EnrollTellerInput,
  type EnrollTellerResult,
  type SyncedAccountStatus,
  type SyncRunResult,
  type SyncStatus,
  type TransactionKind,
  ValidationError,
} from "../domain/schemas.ts";
import { BankSyncProvider, type ProviderTransaction } from "./BankSyncProvider.ts";
import { syncLinkedDebtBalanceWithSql } from "./debtSync.ts";
import { RuleService } from "./RuleService.ts";
import { decryptSecret, encryptSecret } from "./SecretCrypto.ts";
import { SettingsService } from "./SettingsService.ts";
import { detectCandidatesWithSql } from "./TransferService.ts";

interface EnrollmentRow {
  readonly id: string;
  readonly provider: string;
  readonly institution_name: string;
  readonly encrypted_access_token: string;
  readonly status: EnrollmentStatus;
  readonly last_error: string | null;
  readonly created_at: string;
  readonly updated_at: string;
}

interface SyncAccountRow {
  readonly id: string;
  readonly name: string;
  readonly type: AccountType;
  readonly source: AccountSource;
  readonly balance_cents: number;
  readonly enrollment_id: string | null;
  readonly provider_account_id: string | null;
  readonly last_synced_at: string | null;
  readonly sync_status: AccountSyncStatus;
  readonly sync_error: string | null;
  readonly sync_cursor: string | null;
  readonly created_at: string;
  readonly updated_at: string;
}

interface ExistingTxRow {
  readonly id: string;
  readonly date: string;
  readonly merchant: string;
  readonly amount_cents: number;
  readonly category_id: string | null;
  readonly category_user_modified: number;
  readonly kind: TransactionKind;
  readonly kind_user_modified: number;
  readonly linked_transfer_id: string | null;
  readonly pending: number;
}

const LOOKBACK_DAYS = 7;
const MAX_SYNC_PAGES = 50;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

interface SyncWatermarkState {
  readonly watermarkDate: string | null;
  readonly providerCursor: string | null;
}

function parseSyncCursorState(raw: string | null): SyncWatermarkState {
  if (!raw || raw.trim().length === 0) {
    return { watermarkDate: null, providerCursor: null };
  }
  const trimmed = raw.trim();
  if (ISO_DATE_RE.test(trimmed)) {
    return { watermarkDate: trimmed, providerCursor: null };
  }
  try {
    const parsed = JSON.parse(trimmed) as {
      watermarkDate?: unknown;
      providerCursor?: unknown;
    };
    return {
      watermarkDate:
        typeof parsed.watermarkDate === "string" &&
        ISO_DATE_RE.test(parsed.watermarkDate)
          ? parsed.watermarkDate
          : null,
      providerCursor:
        typeof parsed.providerCursor === "string" &&
        parsed.providerCursor.length > 0
          ? parsed.providerCursor
          : null,
    };
  } catch {
    return { watermarkDate: null, providerCursor: null };
  }
}

function serializeSyncCursorState(state: SyncWatermarkState): string {
  return JSON.stringify(state);
}

function shiftIsoDateDays(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d! + deltaDays));
  return dt.toISOString().slice(0, 10);
}

function computeWatermarkFromDate(
  watermarkDate: string | null,
  lastSyncedAt: string | null,
  earliestPendingDate: string | null,
): string | null {
  const baseDate =
    watermarkDate && ISO_DATE_RE.test(watermarkDate)
      ? watermarkDate
      : lastSyncedAt && ISO_DATE_RE.test(lastSyncedAt.slice(0, 10))
        ? lastSyncedAt.slice(0, 10)
        : null;
  if (baseDate === null) {
    return null;
  }
  const lookbackDate = shiftIsoDateDays(baseDate, -LOOKBACK_DAYS);
  if (
    earliestPendingDate &&
    ISO_DATE_RE.test(earliestPendingDate) &&
    earliestPendingDate < lookbackDate
  ) {
    return earliestPendingDate;
  }
  return lookbackDate;
}

function computeNextWatermarkDate(
  transactions: ReadonlyArray<ProviderTransaction>,
  previousDate: string | null,
  nowDate: string,
): string {
  let latest = previousDate && ISO_DATE_RE.test(previousDate) ? previousDate : "";
  for (const tx of transactions) {
    if (!tx.pending && ISO_DATE_RE.test(tx.date) && tx.date > latest) {
      latest = tx.date;
    }
  }
  return latest.length === 0 ? nowDate : latest;
}

function rowToEnrollment(row: EnrollmentRow): BankEnrollment {
  return {
    id: row.id,
    provider: row.provider,
    institutionName: row.institution_name,
    status: row.status,
    lastError: row.last_error,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function rowToAccount(row: SyncAccountRow): Account {
  return {
    id: row.id,
    name: row.name,
    type: row.type,
    source: row.source,
    balanceCents: row.balance_cents,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function rowToSyncedAccountStatus(row: SyncAccountRow): SyncedAccountStatus {
  return {
    accountId: row.id,
    accountName: row.name,
    type: row.type,
    source: row.source,
    enrollmentId: row.enrollment_id,
    providerAccountId: row.provider_account_id,
    lastSyncedAt: row.last_synced_at,
    syncStatus: row.sync_status,
    syncError: row.sync_error,
  };
}

function dedupIncomingBatch(
  transactions: ReadonlyArray<ProviderTransaction>,
): ReadonlyArray<ProviderTransaction> {
  const byId = new Map<string, ProviderTransaction>();
  for (const tx of transactions) {
    const existing = byId.get(tx.providerTxId);
    if (!existing || (existing.pending && !tx.pending)) {
      byId.set(tx.providerTxId, tx);
    }
  }
  return Array.from(byId.values());
}

export type EnrollTellerError =
  | EnrollmentExpiredError
  | BankSyncProviderError
  | BankSyncConfigError
  | ValidationError
  | SqlError;

export type BankSyncError = AccountNotFoundError | EnrollTellerError;

export class BankSyncService extends Context.Service<
  BankSyncService,
  {
    readonly getStatus: () => Effect.Effect<SyncStatus, SqlError>;
    readonly enrollTeller: (
      input: EnrollTellerInput,
    ) => Effect.Effect<EnrollTellerResult, EnrollTellerError>;
    readonly syncAccount: (
      accountId: string,
    ) => Effect.Effect<AccountSyncResult, BankSyncError>;
    readonly syncAll: () => Effect.Effect<SyncRunResult, SqlError>;
  }
>()("BankSyncService") {
  static readonly layer = Layer.effect(
    BankSyncService,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const clock = yield* Clock.Clock;
      const provider = yield* BankSyncProvider;
      const rules = yield* RuleService;
      const settings = yield* SettingsService;

      const accountSemaphores = new Map<string, Semaphore.Semaphore>();
      const dbWriteSemaphore = Semaphore.makeUnsafe(1);

      const getAccountSemaphore = (accountId: string): Semaphore.Semaphore => {
        let sem = accountSemaphores.get(accountId);
        if (!sem) {
          sem = Semaphore.makeUnsafe(1);
          accountSemaphores.set(accountId, sem);
        }
        return sem;
      };

      const withDbWrite = <A, E, R>(eff: Effect.Effect<A, E, R>) =>
        dbWriteSemaphore.withPermits(1)(eff);

      const nowIsoEffect = () =>
        clock.currentTimeMillis.pipe(Effect.map((ms) => new Date(ms).toISOString()));

      const getStatus = () =>
        Effect.gen(function* () {
          const syncCfg = yield* settings.getBankSyncConfig();
          const enrollmentRows = yield* sql<EnrollmentRow>`
            SELECT id, provider, institution_name, encrypted_access_token, status, last_error, created_at, updated_at
            FROM bank_enrollments
            ORDER BY created_at ASC, rowid ASC
          `;
          const accountRows = yield* sql<SyncAccountRow>`
            SELECT id, name, type, source, balance_cents, enrollment_id, provider_account_id, last_synced_at, sync_status, sync_error, sync_cursor, created_at, updated_at
            FROM accounts
            ORDER BY created_at ASC, rowid ASC
          `;
          return {
            tellerConfigured: syncCfg.tellerConfigured,
            tellerAppId: syncCfg.tellerAppId?.trim() || null,
            tellerEnv: syncCfg.tellerEnv,
            enrollments: enrollmentRows.map(rowToEnrollment),
            accounts: accountRows.map(rowToSyncedAccountStatus),
          } satisfies SyncStatus;
        });

      const loadAccountAndEnrollment = (accountId: string) =>
        Effect.gen(function* () {
          const accRows = yield* sql<SyncAccountRow>`
            SELECT id, name, type, source, balance_cents, enrollment_id, provider_account_id, last_synced_at, sync_status, sync_error, sync_cursor, created_at, updated_at
            FROM accounts
            WHERE id = ${accountId}
          `;
          const account = accRows[0];
          if (!account) {
            return yield* new AccountNotFoundError({ accountId });
          }
          if (!account.enrollment_id || !account.provider_account_id) {
            return yield* new ValidationError({
              message: "Account is not linked to a bank sync enrollment",
            });
          }
          const enrRows = yield* sql<EnrollmentRow>`
            SELECT id, provider, institution_name, encrypted_access_token, status, last_error, created_at, updated_at
            FROM bank_enrollments
            WHERE id = ${account.enrollment_id}
          `;
          const enrollment = enrRows[0];
          if (!enrollment) {
            return yield* new EnrollmentExpiredError({
              message: "Bank enrollment is missing; re-link required",
            });
          }
          return { account, enrollment };
        });

      const recordSyncFailure = (
        accountId: string,
        enrollmentId: string,
        err:
          | EnrollmentExpiredError
          | BankSyncProviderError
          | BankSyncConfigError,
      ) =>
        withDbWrite(
          sql.withTransaction(
            Effect.gen(function* () {
              const nowIso = yield* nowIsoEffect();
              if (err._tag === "EnrollmentExpiredError") {
                yield* sql`
                  UPDATE bank_enrollments
                  SET status = 'relink_required',
                      last_error = ${err.message},
                      updated_at = ${nowIso}
                  WHERE id = ${enrollmentId}
                `;
                yield* sql`
                  UPDATE accounts
                  SET sync_status = 'relink_required',
                      sync_error = ${err.message},
                      updated_at = ${nowIso}
                  WHERE enrollment_id = ${enrollmentId}
                `;
              } else {
                yield* sql`
                  UPDATE accounts
                  SET sync_status = 'error',
                      sync_error = ${err.message},
                      updated_at = ${nowIso}
                  WHERE id = ${accountId}
                `;
              }
            }),
          ),
        );

      const syncAccountInner = (
        accountId: string,
      ): Effect.Effect<AccountSyncResult, BankSyncError> =>
        Effect.gen(function* () {
          const { account, enrollment } =
            yield* loadAccountAndEnrollment(accountId);
          const syncCfg = yield* settings.getBankSyncConfig();
          const accessToken = yield* decryptSecret(
            enrollment.encrypted_access_token,
            syncCfg.encryptionKey,
          ).pipe(
            Effect.tapError((err) =>
              recordSyncFailure(accountId, enrollment.id, err),
            ),
          );

          yield* withDbWrite(
            Effect.gen(function* () {
              const nowIso = yield* nowIsoEffect();
              yield* sql`
                UPDATE accounts
                SET sync_status = 'syncing',
                    sync_error = NULL,
                    updated_at = ${nowIso}
                WHERE id = ${accountId}
              `;
            }),
          );

          const pendingRows = yield* sql<{ readonly min_date: string | null }>`
            SELECT MIN(date) AS min_date
            FROM transactions
            WHERE account_id = ${accountId} AND pending = 1
          `;
          const prevWatermark = parseSyncCursorState(account.sync_cursor);
          const fromDate = computeWatermarkFromDate(
            prevWatermark.watermarkDate,
            account.last_synced_at,
            pendingRows[0]?.min_date ?? null,
          );

          const providerAccountId = account.provider_account_id!;
          const fetched = yield* Effect.gen(function* () {
            const balance = yield* provider.fetchBalance(
              accessToken,
              providerAccountId,
            );
            const allTransactions: ProviderTransaction[] = [];
            let cursor = prevWatermark.providerCursor;
            for (let page = 0; page < MAX_SYNC_PAGES; page++) {
              const txPage = yield* provider.fetchTransactions(
                accessToken,
                providerAccountId,
                { fromDate, cursor },
              );
              allTransactions.push(...txPage.transactions);
              cursor = txPage.nextCursor;
              if (!txPage.hasMore || !cursor) {
                break;
              }
            }
            return { balance, transactions: allTransactions, nextCursor: cursor };
          }).pipe(
            Effect.tapError((err) =>
              recordSyncFailure(accountId, enrollment.id, err),
            ),
          );

          const dedupedTxs = dedupIncomingBatch(fetched.transactions);

          return yield* withDbWrite(
            sql.withTransaction(
              Effect.gen(function* () {
                const nowIso = yield* nowIsoEffect();
                const matchCategory = yield* rules.loadMatcher();

                let addedCount = 0;
                let updatedCount = 0;
                let skippedCount = 0;

                for (const ptx of dedupedTxs) {
                  const existingRows = yield* sql<ExistingTxRow>`
                    SELECT id, date, merchant, amount_cents, category_id, category_user_modified, kind, kind_user_modified, linked_transfer_id, pending
                    FROM transactions
                    WHERE account_id = ${accountId}
                      AND provider_tx_id = ${ptx.providerTxId}
                    LIMIT 1
                  `;
                  const existing = existingRows[0];
                  const pendingInt = ptx.pending ? 1 : 0;

                  if (!existing) {
                    const matchedCategoryId = matchCategory(ptx.merchant);
                    const txId = crypto.randomUUID();
                    yield* sql`
                      INSERT INTO transactions (
                        id,
                        account_id,
                        date,
                        merchant,
                        amount_cents,
                        category_id,
                        category_user_modified,
                        kind,
                        kind_user_modified,
                        provider_tx_id,
                        pending,
                        created_at
                      )
                      VALUES (
                        ${txId},
                        ${accountId},
                        ${ptx.date},
                        ${ptx.merchant},
                        ${ptx.amountCents},
                        ${matchedCategoryId},
                        0,
                        'spending',
                        0,
                        ${ptx.providerTxId},
                        ${pendingInt},
                        ${nowIso}
                      )
                    `;
                    addedCount += 1;
                    continue;
                  }

                  const bankChanged =
                    existing.date !== ptx.date ||
                    existing.merchant !== ptx.merchant ||
                    existing.amount_cents !== ptx.amountCents ||
                    existing.pending !== pendingInt;

                  const nextCategoryId =
                    existing.category_user_modified !== 0
                      ? existing.category_id
                      : existing.merchant !== ptx.merchant
                        ? matchCategory(ptx.merchant)
                        : (existing.category_id ?? matchCategory(ptx.merchant));

                  const categoryChanged =
                    nextCategoryId !== existing.category_id;

                  if (bankChanged || categoryChanged) {
                    yield* sql`
                      UPDATE transactions
                      SET date = ${ptx.date},
                          merchant = ${ptx.merchant},
                          amount_cents = ${ptx.amountCents},
                          pending = ${pendingInt},
                          category_id = CASE
                            WHEN category_user_modified = 0 THEN ${nextCategoryId}
                            ELSE category_id
                          END
                      WHERE id = ${existing.id}
                    `;
                    if (bankChanged) {
                      updatedCount += 1;
                    } else {
                      skippedCount += 1;
                    }
                  } else {
                    skippedCount += 1;
                  }
                }

                const nextWatermarkDate = computeNextWatermarkDate(
                  dedupedTxs,
                  prevWatermark.watermarkDate,
                  nowIso.slice(0, 10),
                );
                const nextCursor = serializeSyncCursorState({
                  watermarkDate: nextWatermarkDate,
                  providerCursor: fetched.nextCursor,
                });
                const balanceCents = fetched.balance.balanceCents;

                yield* sql`
                  UPDATE accounts
                  SET balance_cents = ${balanceCents},
                      last_synced_at = ${nowIso},
                      sync_status = 'ok',
                      sync_error = NULL,
                      sync_cursor = ${nextCursor},
                      updated_at = ${nowIso}
                  WHERE id = ${accountId}
                `;

                yield* sql`
                  UPDATE bank_enrollments
                  SET status = 'active',
                      last_error = NULL,
                      updated_at = ${nowIso}
                  WHERE id = ${enrollment.id}
                    AND (status != 'active' OR last_error IS NOT NULL)
                `;

                yield* syncLinkedDebtBalanceWithSql(
                  sql,
                  accountId,
                  balanceCents,
                  nowIso,
                );
                yield* detectCandidatesWithSql(sql);

                return {
                  accountId,
                  addedCount,
                  updatedCount,
                  skippedCount,
                  balanceCents,
                  syncStatus: "ok",
                  syncError: null,
                  lastSyncedAt: nowIso,
                } satisfies AccountSyncResult;
              }),
            ),
          );
        });

      const syncAccount = (accountId: string) =>
        Effect.gen(function* () {
          // Validate upfront so unknown/manual accounts fail fast without allocating semaphores.
          yield* loadAccountAndEnrollment(accountId);
          return yield* getAccountSemaphore(accountId).withPermits(1)(
            syncAccountInner(accountId),
          );
        });

      const syncAccountIds = (accountIds: ReadonlyArray<string>) =>
        Effect.gen(function* () {
          const results: AccountSyncResult[] = [];
          let syncedAccounts = 0;
          let failedAccounts = 0;

          for (const accountId of accountIds) {
            const outcome = yield* syncAccount(accountId).pipe(Effect.result);
            if (outcome._tag === "Success") {
              results.push(outcome.success);
              syncedAccounts += 1;
            } else {
              const err = outcome.failure;
              if (err._tag === "SqlError") {
                return yield* err;
              }
              const syncStatus: AccountSyncStatus =
                err._tag === "EnrollmentExpiredError"
                  ? "relink_required"
                  : "error";
              const syncError =
                err._tag === "AccountNotFoundError"
                  ? `Account not found: ${err.accountId}`
                  : err.message;
              const accRows = yield* sql<{
                readonly balance_cents: number;
                readonly last_synced_at: string | null;
              }>`
                SELECT balance_cents, last_synced_at
                FROM accounts
                WHERE id = ${accountId}
              `;
              results.push({
                accountId,
                addedCount: 0,
                updatedCount: 0,
                skippedCount: 0,
                balanceCents: accRows[0]?.balance_cents ?? 0,
                syncStatus,
                syncError,
                lastSyncedAt: accRows[0]?.last_synced_at ?? null,
              });
              failedAccounts += 1;
            }
          }

          return {
            syncedAccounts,
            failedAccounts,
            results,
          } satisfies SyncRunResult;
        });

      const syncAll = () =>
        Effect.gen(function* () {
          const rows = yield* sql<{ readonly id: string }>`
            SELECT id
            FROM accounts
            WHERE enrollment_id IS NOT NULL
              AND provider_account_id IS NOT NULL
            ORDER BY created_at ASC, rowid ASC
          `;
          return yield* syncAccountIds(rows.map((r) => r.id));
        });

      const enrollTeller = (input: EnrollTellerInput) =>
        Effect.gen(function* () {
          const accessToken = input.accessToken.trim();
          if (accessToken.length === 0) {
            return yield* new ValidationError({
              message: "Teller access token cannot be empty",
            });
          }

          const syncCfg = yield* settings.getBankSyncConfig();
          const encryptedToken = yield* encryptSecret(
            accessToken,
            syncCfg.encryptionKey,
          );
          const providerAccounts = yield* provider.listAccounts(accessToken);
          const openAccounts = providerAccounts.filter(
            (a) => a.status !== "closed",
          );
          const accountsToLink =
            openAccounts.length > 0 ? openAccounts : providerAccounts;

          const institutionName =
            input.institutionName?.trim() ||
            accountsToLink[0]?.institutionName ||
            "Connected Bank";

          const { enrollment, accountIds } = yield* withDbWrite(
            sql.withTransaction(
              Effect.gen(function* () {
                const nowIso = yield* nowIsoEffect();
                const requestedId = input.enrollmentId?.trim();
                const existingEnrollment =
                  requestedId && requestedId.length > 0
                    ? (yield* sql<EnrollmentRow>`
                        SELECT id, provider, institution_name, encrypted_access_token, status, last_error, created_at, updated_at
                        FROM bank_enrollments
                        WHERE id = ${requestedId}
                      `)[0]
                    : undefined;

                let enrollmentRow: EnrollmentRow;
                if (existingEnrollment) {
                  const updated = yield* sql<EnrollmentRow>`
                    UPDATE bank_enrollments
                    SET encrypted_access_token = ${encryptedToken},
                        institution_name = ${institutionName},
                        status = 'active',
                        last_error = NULL,
                        updated_at = ${nowIso}
                    WHERE id = ${existingEnrollment.id}
                    RETURNING id, provider, institution_name, encrypted_access_token, status, last_error, created_at, updated_at
                  `;
                  enrollmentRow = updated[0]!;
                  yield* sql`
                    UPDATE accounts
                    SET sync_status = 'idle',
                        sync_error = NULL,
                        updated_at = ${nowIso}
                    WHERE enrollment_id = ${enrollmentRow.id}
                      AND sync_status = 'relink_required'
                  `;
                } else {
                  const enrollmentId =
                    requestedId && requestedId.length > 0
                      ? requestedId
                      : crypto.randomUUID();
                  const inserted = yield* sql<EnrollmentRow>`
                    INSERT INTO bank_enrollments (
                      id,
                      provider,
                      institution_name,
                      encrypted_access_token,
                      status,
                      last_error,
                      created_at,
                      updated_at
                    )
                    VALUES (
                      ${enrollmentId},
                      ${provider.providerName},
                      ${institutionName},
                      ${encryptedToken},
                      'active',
                      NULL,
                      ${nowIso},
                      ${nowIso}
                    )
                    RETURNING id, provider, institution_name, encrypted_access_token, status, last_error, created_at, updated_at
                  `;
                  enrollmentRow = inserted[0]!;
                }

                const linkedIds: string[] = [];
                for (const pa of accountsToLink) {
                  const existingAcc = (yield* sql<SyncAccountRow>`
                    SELECT id, name, type, source, balance_cents, enrollment_id, provider_account_id, last_synced_at, sync_status, sync_error, sync_cursor, created_at, updated_at
                    FROM accounts
                    WHERE enrollment_id = ${enrollmentRow.id}
                      AND provider_account_id = ${pa.providerAccountId}
                  `)[0];

                  if (existingAcc) {
                    yield* sql`
                      UPDATE accounts
                      SET name = ${pa.name},
                          type = ${pa.type},
                          updated_at = ${nowIso}
                      WHERE id = ${existingAcc.id}
                    `;
                    linkedIds.push(existingAcc.id);
                  } else {
                    const accId = crypto.randomUUID();
                    yield* sql`
                      INSERT INTO accounts (
                        id,
                        name,
                        type,
                        source,
                        balance_cents,
                        enrollment_id,
                        provider_account_id,
                        sync_status,
                        created_at,
                        updated_at
                      )
                      VALUES (
                        ${accId},
                        ${pa.name},
                        ${pa.type},
                        'teller',
                        ${pa.balanceCents},
                        ${enrollmentRow.id},
                        ${pa.providerAccountId},
                        'idle',
                        ${nowIso},
                        ${nowIso}
                      )
                    `;
                    linkedIds.push(accId);
                  }
                }

                return {
                  enrollment: rowToEnrollment(enrollmentRow),
                  accountIds: linkedIds,
                };
              }),
            ),
          );

          const syncResult = yield* syncAccountIds(accountIds);
          const refreshedEnrollments = yield* sql<EnrollmentRow>`
            SELECT id, provider, institution_name, encrypted_access_token, status, last_error, created_at, updated_at
            FROM bank_enrollments
            WHERE id = ${enrollment.id}
          `;
          const refreshedAccounts = yield* sql<SyncAccountRow>`
            SELECT id, name, type, source, balance_cents, enrollment_id, provider_account_id, last_synced_at, sync_status, sync_error, sync_cursor, created_at, updated_at
            FROM accounts
            WHERE enrollment_id = ${enrollment.id}
            ORDER BY created_at ASC, rowid ASC
          `;

          return {
            enrollment: refreshedEnrollments[0]
              ? rowToEnrollment(refreshedEnrollments[0])
              : enrollment,
            accounts: refreshedAccounts.map(rowToAccount),
            syncResult,
          } satisfies EnrollTellerResult;
        });

      return BankSyncService.of({
        getStatus,
        enrollTeller,
        syncAccount,
        syncAll,
      });
    }),
  );
}

export function makeBankSyncSchedulerLayer(options?: {
  readonly interval?: Duration.Input;
}) {
  const interval = options?.interval ?? "24 hours";
  return Layer.effectDiscard(
    Effect.gen(function* () {
      const bankSync = yield* BankSyncService;
      const runScheduled = bankSync.syncAll().pipe(
        Effect.catchCause((cause) =>
          Effect.logError("Scheduled bank sync failed", cause),
        ),
      );
      yield* runScheduled.pipe(
        Effect.andThen(
          Effect.sleep(interval).pipe(
            Effect.andThen(
              runScheduled.pipe(Effect.repeat(Schedule.spaced(interval))),
            ),
          ),
        ),
        Effect.forkScoped,
      );
    }),
  );
}
