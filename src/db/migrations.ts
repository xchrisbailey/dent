import { Clock, Effect } from "effect";
import { SqlClient } from "effect/sql";

interface Migration {
  readonly id: number;
  readonly name: string;
  readonly statements: ReadonlyArray<string>;
}

const MIGRATIONS: ReadonlyArray<Migration> = [
  {
    id: 1,
    name: "001_accounts_and_transactions",
    statements: [
      `CREATE TABLE IF NOT EXISTS accounts (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        type TEXT NOT NULL CHECK (type IN ('checking', 'savings', 'credit_card', 'loan')),
        source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'teller')),
        balance_cents INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS transactions (
        id TEXT PRIMARY KEY,
        account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
        date TEXT NOT NULL,
        merchant TEXT NOT NULL,
        amount_cents INTEGER NOT NULL,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_transactions_account_date ON transactions(account_id, date DESC, created_at DESC)`,
    ],
  },
  {
    id: 2,
    name: "002_categories_and_rules",
    statements: [
      `CREATE TABLE IF NOT EXISTS categories (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL UNIQUE COLLATE NOCASE,
        archived_at TEXT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS categorization_rules (
        id TEXT PRIMARY KEY,
        pattern TEXT NOT NULL,
        category_id TEXT NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
        priority INTEGER NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `ALTER TABLE transactions ADD COLUMN category_id TEXT NULL REFERENCES categories(id)`,
      `ALTER TABLE transactions ADD COLUMN category_user_modified INTEGER NOT NULL DEFAULT 0`,
      `CREATE INDEX IF NOT EXISTS idx_transactions_category ON transactions(category_id)`,
      `CREATE INDEX IF NOT EXISTS idx_transactions_date ON transactions(date DESC, created_at DESC)`,
    ],
  },
  {
    id: 3,
    name: "003_transaction_kind_and_transfers",
    statements: [
      `ALTER TABLE transactions ADD COLUMN kind TEXT NOT NULL DEFAULT 'spending' CHECK (kind IN ('spending', 'income', 'transfer'))`,
      `ALTER TABLE transactions ADD COLUMN kind_user_modified INTEGER NOT NULL DEFAULT 0`,
      `ALTER TABLE transactions ADD COLUMN linked_transfer_id TEXT NULL REFERENCES transactions(id) ON DELETE SET NULL`,
      `ALTER TABLE transactions ADD COLUMN transfer_candidate_id TEXT NULL REFERENCES transactions(id) ON DELETE SET NULL`,
      `CREATE INDEX IF NOT EXISTS idx_transactions_kind ON transactions(kind)`,
      `CREATE INDEX IF NOT EXISTS idx_transactions_amount_date ON transactions(amount_cents, date)`,
    ],
  },
  {
    id: 4,
    name: "004_settings_passkeys_and_backups",
    statements: [
      `CREATE TABLE IF NOT EXISTS app_settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS passkey_credentials (
        id TEXT PRIMARY KEY,
        public_key TEXT NOT NULL,
        counter INTEGER NOT NULL DEFAULT 0,
        transports TEXT NULL,
        name TEXT NOT NULL,
        created_at TEXT NOT NULL,
        last_used_at TEXT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS webauthn_challenges (
        id TEXT PRIMARY KEY,
        challenge TEXT NOT NULL,
        kind TEXT NOT NULL CHECK (kind IN ('registration', 'authentication')),
        expires_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS backup_runs (
        id TEXT PRIMARY KEY,
        filename TEXT NOT NULL,
        size_bytes INTEGER NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('ok', 'error')),
        error_message TEXT NULL,
        created_at TEXT NOT NULL
      )`,
    ],
  },
  {
    id: 5,
    name: "005_budgets_and_overrides",
    statements: [
      `CREATE TABLE IF NOT EXISTS budget_templates (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        expected_income_cents INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS budget_template_categories (
        category_id TEXT PRIMARY KEY REFERENCES categories(id) ON DELETE CASCADE,
        limit_cents INTEGER NOT NULL DEFAULT 0,
        is_buffer INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS budget_month_overrides (
        month TEXT PRIMARY KEY,
        expected_income_cents INTEGER NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS budget_month_category_overrides (
        month TEXT NOT NULL,
        category_id TEXT NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
        limit_cents INTEGER NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (month, category_id)
      )`,
    ],
  },
  {
    id: 6,
    name: "006_transaction_import_dedup",
    statements: [
      `ALTER TABLE transactions ADD COLUMN provider_tx_id TEXT NULL`,
      `ALTER TABLE transactions ADD COLUMN import_fingerprint TEXT NULL`,
      `CREATE UNIQUE INDEX IF NOT EXISTS idx_transactions_account_provider_tx ON transactions(account_id, provider_tx_id) WHERE provider_tx_id IS NOT NULL`,
      `CREATE UNIQUE INDEX IF NOT EXISTS idx_transactions_account_fingerprint ON transactions(account_id, import_fingerprint) WHERE import_fingerprint IS NOT NULL`,
    ],
  },
  {
    id: 7,
    name: "007_debts_and_payoff",
    statements: [
      `CREATE TABLE IF NOT EXISTS debts (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        account_id TEXT NULL UNIQUE REFERENCES accounts(id) ON DELETE SET NULL,
        balance_cents INTEGER NOT NULL,
        apr_bps INTEGER NOT NULL,
        minimum_payment_cents INTEGER NOT NULL,
        due_day INTEGER NOT NULL CHECK (due_day BETWEEN 1 AND 31),
        status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paid_off')),
        paid_off_at TEXT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_debts_status ON debts(status)`,
    ],
  },
  {
    id: 8,
    name: "008_debt_snapshots_and_due_dates",
    statements: [
      `CREATE TABLE IF NOT EXISTS debt_balance_snapshots (
        id TEXT PRIMARY KEY,
        debt_id TEXT NOT NULL REFERENCES debts(id) ON DELETE CASCADE,
        balance_cents INTEGER NOT NULL,
        recorded_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_debt_snapshots_debt_time ON debt_balance_snapshots(debt_id, recorded_at ASC)`,
      `CREATE TABLE IF NOT EXISTS debt_monthly_payments (
        debt_id TEXT NOT NULL REFERENCES debts(id) ON DELETE CASCADE,
        month TEXT NOT NULL,
        marked_paid_at TEXT NOT NULL,
        PRIMARY KEY (debt_id, month)
      )`,
      `INSERT INTO debt_balance_snapshots (id, debt_id, balance_cents, recorded_at)
       SELECT id || '-init', id, balance_cents, updated_at
       FROM debts
       WHERE NOT EXISTS (
         SELECT 1 FROM debt_balance_snapshots s WHERE s.debt_id = debts.id
       )`,
    ],
  },
  {
    id: 9,
    name: "009_bank_sync_and_enrollments",
    statements: [
      `CREATE TABLE IF NOT EXISTS bank_enrollments (
        id TEXT PRIMARY KEY,
        provider TEXT NOT NULL,
        institution_name TEXT NOT NULL,
        encrypted_access_token TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'relink_required', 'error')),
        last_error TEXT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `ALTER TABLE accounts ADD COLUMN enrollment_id TEXT NULL REFERENCES bank_enrollments(id) ON DELETE SET NULL`,
      `ALTER TABLE accounts ADD COLUMN provider_account_id TEXT NULL`,
      `ALTER TABLE accounts ADD COLUMN last_synced_at TEXT NULL`,
      `ALTER TABLE accounts ADD COLUMN sync_status TEXT NOT NULL DEFAULT 'idle' CHECK (sync_status IN ('idle', 'syncing', 'ok', 'error', 'relink_required'))`,
      `ALTER TABLE accounts ADD COLUMN sync_error TEXT NULL`,
      `ALTER TABLE accounts ADD COLUMN sync_cursor TEXT NULL`,
      `CREATE UNIQUE INDEX IF NOT EXISTS idx_accounts_enrollment_provider_account ON accounts(enrollment_id, provider_account_id) WHERE provider_account_id IS NOT NULL`,
      `ALTER TABLE transactions ADD COLUMN pending INTEGER NOT NULL DEFAULT 0`,
    ],
  },
];

export const runMigrations = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const nowMillis = yield* Clock.currentTimeMillis;
  const appliedAt = new Date(nowMillis).toISOString();

  yield* sql`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    )
  `;

  const appliedRows = yield* sql<{ readonly id: number }>`
    SELECT id FROM schema_migrations
  `;
  const appliedIds = new Set(appliedRows.map((row) => row.id));

  for (const migration of MIGRATIONS) {
    if (appliedIds.has(migration.id)) continue;
    yield* sql.withTransaction(
      Effect.gen(function* () {
        for (const statement of migration.statements) {
          yield* sql.unsafe(statement);
        }
        yield* sql`
          INSERT INTO schema_migrations (id, name, applied_at)
          VALUES (${migration.id}, ${migration.name}, ${appliedAt})
        `;
      }),
    );
  }
});
