import { type Component } from "effect/ui";
import { Html } from "effect/ui/html";
import { parseCsvRaw, suggestCsvMapping } from "../domain/importParsers.ts";
import {
  formatBpsForInput,
  formatCentsForInput,
  parsePercentToBps,
  parseUsdToCents,
} from "../domain/money.ts";
import type {
  AuthStatus,
  BackupStatus,
  BudgetTemplate,
  CsvColumnMapping,
  ImportFormat,
} from "../domain/schemas.ts";
import { isValidIsoMonth } from "../domain/validation.ts";
import {
  ApplyRulesCmd,
  ArchiveDebtCmd,
  ConfirmTransferCmd,
  ConnectTellerCmd,
  CreateAccountCmd,
  CreateCategoryCmd,
  CreateDebtCmd,
  CreateRuleCmd,
  CreateTransactionCmd,
  DeleteRuleCmd,
  DentCommandsLive,
  EnrollTellerTokenCmd,
  ImportCsvCmd,
  ImportOfxCmd,
  LoadAccounts,
  LoadAllTransactions,
  LoadAuthStatus,
  LoadBackupStatus,
  LoadBudgetTemplate,
  LoadCategories,
  LoadDebtDueDates,
  LoadDebtProgress,
  LoadDebts,
  LoadMonthlyBudget,
  LoadPayoffPlan,
  LoadRules,
  LoadSpendingSummary,
  LoadSyncStatus,
  LoadTransactions,
  LoadTransferCandidates,
  LoginWithPasskeyCmd,
  LogoutCmd,
  MarkDebtPaidCmd,
  ReadImportFileCmd,
  RecategorizeTransactionCmd,
  RegisterPasskeyCmd,
  ReorderRulesCmd,
  RunBackupCmd,
  RunSyncAllCmd,
  SyncAccountCmd,
  TogglePasskeyAuthCmd,
  UnlinkTransferCmd,
  UnmarkDebtPaidCmd,
  UpdateAccountCmd,
  UpdateBudgetMonthOverrideCmd,
  UpdateBudgetTemplateCmd,
  UpdateCategoryCmd,
  UpdateDebtCmd,
  UpdateRuleCmd,
  UpdateTransactionKindCmd,
} from "./commands.ts";
import {
  type BudgetTemplateDraftCategory,
  emptyImportState,
  initialModel,
  isLoginRequired,
  Message,
  Model,
  resolveImportAccountId,
} from "./model.ts";
import { renderAccountsView } from "./views/AccountsView.ts";
import { renderBudgetView } from "./views/BudgetView.ts";
import { renderCategoriesRulesView } from "./views/CategoriesRulesView.ts";
import { renderDebtsView } from "./views/DebtsView.ts";
import { renderImportView } from "./views/ImportView.ts";
import { renderLoginView, renderSettingsView } from "./views/SettingsView.ts";
import { resolveDefaultRuleCategoryId } from "./views/shared.ts";
import { renderSummaryBar } from "./views/SummaryBar.ts";
import { renderTransactionsView } from "./views/TransactionsView.ts";
import { renderTransferCandidatesBanner } from "./views/TransferCandidatesBanner.ts";

export { DentCommandsLive };

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

function buildFilterQuery(model: {
  readonly filterMonth: string;
  readonly filterAccountId: string;
  readonly filterCategoryId: string;
  readonly filterUncategorized: boolean;
  readonly filterSearch: string;
}) {
  const monthTrimmed = model.filterMonth.trim();
  return {
    month: isValidIsoMonth(monthTrimmed) ? monthTrimmed : undefined,
    accountId:
      model.filterAccountId.length > 0 ? model.filterAccountId : undefined,
    categoryId:
      !model.filterUncategorized && model.filterCategoryId.length > 0
        ? model.filterCategoryId
        : undefined,
    uncategorized: model.filterUncategorized || undefined,
    search:
      model.filterSearch.trim().length > 0
        ? model.filterSearch.trim()
        : undefined,
  };
}

function replaceTransactions(
  list: ReadonlyArray<Model["transactions"][number]>,
  updates: ReadonlyArray<Model["transactions"][number]>,
) {
  const byId = new Map(updates.map((u) => [u.id, u]));
  return list.map((tx) => byId.get(tx.id) ?? tx);
}

function refreshTransactionsForTab(model: Model) {
  const filters = buildFilterQuery(model);
  if (model.activeTab === "transactions") {
    return [LoadAllTransactions.make(filters)] as const;
  }
  if (model.selectedAccountId !== null) {
    return [
      LoadTransactions.make({ accountId: model.selectedAccountId }),
    ] as const;
  }
  return [] as const;
}

function templateToDrafts(
  template: BudgetTemplate,
): ReadonlyArray<BudgetTemplateDraftCategory> {
  return template.categories.map((cat) => ({
    categoryId: cat.categoryId,
    categoryName: cat.categoryName,
    archivedAt: cat.archivedAt,
    limitInput: formatCentsForInput(cat.limitCents),
    isBuffer: cat.isBuffer,
  }));
}

function applyBudgetTemplate(template: BudgetTemplate) {
  return {
    budgetTemplate: template,
    templateIncomeInput: formatCentsForInput(template.expectedIncomeCents),
    templateCategoryDrafts: templateToDrafts(template),
  };
}

function activeBudgetMonth(model: Model): string {
  return model.monthlyBudget?.month ?? model.budgetMonth;
}

function parseWindfallCents(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return 0;
  const parsed = parseUsdToCents(trimmed);
  if (parsed === null || parsed < 0) return null;
  return parsed;
}

function parseDueDayInput(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const day = Number(trimmed);
  return Number.isSafeInteger(day) && day >= 1 && day <= 31 ? day : null;
}

function makeLoadPayoffPlanCmd(model: Model) {
  return LoadPayoffPlan.make({
    strategy: model.payoffStrategy,
    windfallCents: parseWindfallCents(model.payoffWindfallInput) ?? 0,
    month: activeBudgetMonth(model),
  });
}

function makeLoadDebtDueDatesCmd(model: Model) {
  const trimmed = model.dueDatesMonth.trim();
  return LoadDebtDueDates.make({
    month: trimmed.length > 0 && isValidIsoMonth(trimmed) ? trimmed : "",
  });
}

function refreshDebts<E, R, L>(
  step: Component.Step<Model, Message, E, R, L>,
  options?: { readonly includeList?: boolean; readonly includeBudget?: boolean },
) {
  const includeList = options?.includeList ?? true;
  const next = includeList ? step.run(LoadDebts.make()) : step;
  const withPlan = next.run(
    makeLoadPayoffPlanCmd(next.model),
    LoadDebtProgress.make(),
    makeLoadDebtDueDatesCmd(next.model),
  );
  return options?.includeBudget
    ? withPlan.run(
        LoadMonthlyBudget.make({ month: activeBudgetMonth(withPlan.model) }),
      )
    : withPlan;
}

function parseDebtFormFields(fields: {
  readonly name: string;
  readonly accountId: string;
  readonly balance: string;
  readonly apr: string;
  readonly minimum: string;
  readonly dueDay: string;
}):
  | {
      readonly ok: true;
      readonly value: {
        readonly name: string;
        readonly accountId: string | null;
        readonly balanceCents?: number;
        readonly aprBps: number;
        readonly minimumPaymentCents: number;
        readonly dueDay: number;
      };
    }
  | { readonly ok: false; readonly error: string } {
  const name = fields.name.trim();
  if (name.length === 0) {
    return { ok: false, error: "Debt name cannot be empty." };
  }
  const aprBps = parsePercentToBps(fields.apr);
  if (aprBps === null) {
    return {
      ok: false,
      error: "APR must be a non-negative percentage (e.g. 18.99).",
    };
  }
  const minimumPaymentCents = parseUsdToCents(fields.minimum);
  if (minimumPaymentCents === null || minimumPaymentCents < 0) {
    return {
      ok: false,
      error: "Minimum monthly payment must be a non-negative USD amount.",
    };
  }
  const dueDay = parseDueDayInput(fields.dueDay);
  if (dueDay === null) {
    return { ok: false, error: "Due day must be an integer between 1 and 31." };
  }
  const accountId =
    fields.accountId.trim().length > 0 ? fields.accountId.trim() : null;
  let balanceCents: number | undefined;
  if (accountId === null) {
    const parsedBalance = parseUsdToCents(fields.balance);
    if (parsedBalance === null || parsedBalance < 0) {
      return {
        ok: false,
        error: "Principal balance must be a non-negative USD amount.",
      };
    }
    balanceCents = parsedBalance;
  }
  return {
    ok: true,
    value: {
      name,
      accountId,
      ...(balanceCents !== undefined ? { balanceCents } : {}),
      aprBps,
      minimumPaymentCents,
      dueDay,
    },
  };
}

function refreshBudget<E, R, L>(
  step: Component.Step<Model, Message, E, R, L>,
) {
  return step.run(
    LoadBudgetTemplate.make(),
    LoadMonthlyBudget.make({ month: activeBudgetMonth(step.model) }),
  );
}

function refreshAfterTransactionChange<E, R, L>(
  step: Component.Step<Model, Message, E, R, L>,
) {
  const next = refreshDebts(
    step
      .run(LoadTransferCandidates.make())
      .run(LoadSpendingSummary.make({ month: step.model.summaryMonth })),
    { includeBudget: true },
  );
  const txCmds = refreshTransactionsForTab(next.model);
  return txCmds.length > 0 ? next.run(...txCmds) : next;
}

function refreshAfterBankSync<E, R, L>(
  step: Component.Step<Model, Message, E, R, L>,
) {
  return refreshAfterTransactionChange(
    step.run(LoadSyncStatus.make(), LoadAccounts.make()),
  );
}

function inferFormatFromFileName(fileName: string): ImportFormat | null {
  const lower = fileName.trim().toLowerCase();
  if (lower.endsWith(".ofx") || lower.endsWith(".qfx")) return "ofx";
  if (lower.endsWith(".csv")) return "csv";
  return null;
}

function headersEqual(
  a: ReadonlyArray<string>,
  b: ReadonlyArray<string>,
): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

function buildCsvPreviewState(
  format: ImportFormat,
  content: string,
  prev?: Model,
) {
  if (format !== "csv") {
    return {
      importCsvHeaders: [] as string[],
      importCsvPreviewRows: [] as string[][],
    };
  }
  const rows = parseCsvRaw(content);
  const headers = rows[0] ? [...rows[0]] : [];
  const previewRows = rows.slice(1, 6).map((r) => [...r]);
  if (headers.length === 0) {
    return {
      importCsvHeaders: [] as string[],
      importCsvPreviewRows: [] as string[][],
      importDateColumn: "",
      importMerchantColumn: "",
      importAmountMode: "signed" as const,
      importAmountColumn: "",
      importDebitColumn: "",
      importCreditColumn: "",
      importIdColumn: "",
    };
  }
  // Preserve manual mapping when headers haven't changed and user already has mapped columns.
  if (
    prev &&
    headersEqual(prev.importCsvHeaders, headers) &&
    (prev.importDateColumn.length > 0 || prev.importMerchantColumn.length > 0)
  ) {
    return {
      importCsvHeaders: headers,
      importCsvPreviewRows: previewRows,
    };
  }
  const suggested = suggestCsvMapping(headers);
  const useSplit =
    suggested.amountColumn === undefined &&
    (suggested.debitColumn !== undefined || suggested.creditColumn !== undefined);
  return {
    importCsvHeaders: headers,
    importCsvPreviewRows: previewRows,
    importDateColumn: suggested.dateColumn,
    importMerchantColumn: suggested.merchantColumn,
    importAmountMode: useSplit ? ("split" as const) : ("signed" as const),
    importAmountColumn: suggested.amountColumn ?? "",
    importDebitColumn: suggested.debitColumn ?? "",
    importCreditColumn: suggested.creditColumn ?? "",
    importIdColumn: suggested.idColumn ?? "",
  };
}

export const DentApp = Html.component({
  name: "DentApp",
  model: Model,
  message: Message,
}).make({
  init: ($) =>
    $.set(initialModel(todayIsoDate())).run(LoadAuthStatus.make()),

  update: ($, message) =>
    Message.match(message, {
      LoadedAuthStatus: ({ authStatus }) => {
        const locked =
          authStatus.passkeyAuthEnabled && !authStatus.authenticated;
        const next = $.evolve({
          authStatus,
          loadingAuth: false,
          loadingAccounts: !locked,
          loadingCategories: !locked,
          loadingRules: !locked,
          loadingBudget: !locked,
          loadingDebts: !locked,
          loadingSync: !locked,
        });
        return locked
          ? next
          : refreshDebts(
              next.run(
                LoadAccounts.make(),
                LoadSyncStatus.make(),
                LoadCategories.make({ includeArchived: true }),
                LoadRules.make(),
                LoadTransferCandidates.make(),
                LoadSpendingSummary.make({ month: next.model.summaryMonth }),
                LoadBudgetTemplate.make(),
                LoadMonthlyBudget.make({ month: next.model.budgetMonth }),
              ),
            );
      },

      LoadedBackupStatus: ({ backupStatus }) =>
        $.evolve({ backupStatus, busyBackup: false }),

      SwitchedTab: ({ tab }) => {
        const next = $.evolve({
          activeTab: tab,
          error: null,
          notice: null,
          loadingAllTransactions:
            tab === "transactions" ? true : $.model.loadingAllTransactions,
        });
        if (tab === "settings") {
          return next.run(LoadBackupStatus.make(), LoadSyncStatus.make());
        }
        if (tab === "budget") {
          return refreshBudget(next);
        }
        if (tab === "debts") {
          return refreshDebts(next);
        }
        if (tab === "transactions") {
          return next.run(
            LoadAllTransactions.make(buildFilterQuery(next.model)),
          );
        }
        if (tab === "accounts") {
          const withSync = next.run(LoadSyncStatus.make());
          return withSync.model.selectedAccountId !== null
            ? withSync.run(
                LoadTransactions.make({
                  accountId: withSync.model.selectedAccountId,
                }),
              )
            : withSync;
        }
        return next;
      },

      UpdatedPasskeyName: ({ value }) =>
        $.evolve({ passkeyName: value, error: null }),

      ClickedRegisterPasskey: () => {
        const name = $.model.passkeyName.trim() || "Passkey";
        return $.evolve({ busyPasskey: true, error: null }).run(
          RegisterPasskeyCmd.make({ name }),
        );
      },

      RegisteredPasskey: ({ passkey }) => {
        const prev = $.model.authStatus;
        const nextAuth: AuthStatus = prev
          ? {
              ...prev,
              hasPasskeys: true,
              passkeys: [...prev.passkeys, passkey],
            }
          : {
              passkeyAuthEnabled: false,
              authenticated: false,
              hasPasskeys: true,
              passkeys: [passkey],
            };
        return $.evolve({
          authStatus: nextAuth,
          passkeyName: "",
          busyPasskey: false,
          error: null,
        });
      },

      ClickedTogglePasskeyAuth: ({ enabled }) =>
        $.evolve({ busyPasskey: true, error: null }).run(
          TogglePasskeyAuthCmd.make({ enabled }),
        ),

      UpdatedAuthSettings: ({ authStatus }) =>
        $.evolve({
          authStatus,
          busyPasskey: false,
          error: null,
        }),

      ClickedLoginWithPasskey: () =>
        $.evolve({ busyPasskey: true, error: null }).run(
          LoginWithPasskeyCmd.make(),
        ),

      LoggedIn: ({ authStatus }) =>
        refreshDebts(
          $.evolve({
            authStatus,
            busyPasskey: false,
            loadingAccounts: true,
            loadingCategories: true,
            loadingRules: true,
            loadingBudget: true,
            loadingDebts: true,
            loadingSync: true,
            error: null,
          }).run(
            LoadAccounts.make(),
            LoadSyncStatus.make(),
            LoadCategories.make({ includeArchived: true }),
            LoadRules.make(),
            LoadTransferCandidates.make(),
            LoadSpendingSummary.make({ month: $.model.summaryMonth }),
            LoadBudgetTemplate.make(),
            LoadMonthlyBudget.make({ month: $.model.budgetMonth }),
          ),
        ),

      ClickedLogout: () =>
        $.evolve({ busyPasskey: true, error: null }).run(LogoutCmd.make()),

      LoggedOut: () => {
        const prev = $.model.authStatus;
        return $.evolve({
          authStatus: prev
            ? { ...prev, authenticated: false, passkeys: [] }
            : null,
          activeTab: "accounts",
          accounts: [],
          transactions: [],
          allTransactions: [],
          categories: [],
          rules: [],
          transferCandidates: [],
          summary: null,
          budgetTemplate: null,
          monthlyBudget: null,
          templateCategoryDrafts: [],
          debts: [],
          payoffPlan: null,
          debtProgress: null,
          debtDueDates: null,
          editingDebtId: null,
          selectedAccountId: null,
          backupStatus: null,
          syncStatus: null,
          loadingSync: false,
          syncingAll: false,
          syncingAccountId: null,
          busyEnrollTeller: false,
          manualTellerToken: "",
          manualTellerInstitution: "",
          busyPasskey: false,
          importAccountId: "",
          ...emptyImportState(),
          error: null,
          notice: null,
        });
      },

      ClickedRunBackup: () =>
        $.evolve({ busyBackup: true, error: null }).run(RunBackupCmd.make()),

      CompletedBackup: ({ run }) => {
        const prev = $.model.backupStatus;
        const nextBackupStatus: BackupStatus | null = prev
          ? {
              ...prev,
              lastBackup: run,
              recentBackups: [run, ...prev.recentBackups].slice(0, 10),
            }
          : null;
        return $.evolve({
          backupStatus: nextBackupStatus,
          busyBackup: false,
          error:
            run.status === "error"
              ? (run.errorMessage ?? "Backup failed")
              : null,
        });
      },

      LoadedSyncStatus: ({ syncStatus }) =>
        $.evolve({
          syncStatus,
          loadingSync: false,
        }),

      ClickedConnectTeller: ({ enrollmentId }) => {
        const cfg = $.model.syncStatus;
        if (!cfg || !cfg.tellerConfigured || !cfg.tellerAppId) {
          return $.evolve({
            error:
              "Teller Connect is not configured on this server (set DENT_ENCRYPTION_KEY, DENT_TELLER_APP_ID, DENT_TELLER_CERT_PATH, DENT_TELLER_KEY_PATH).",
          });
        }
        return $.evolve({
          busyEnrollTeller: true,
          error: null,
          notice: null,
        }).run(
          ConnectTellerCmd.make({
            applicationId: cfg.tellerAppId,
            environment: cfg.tellerEnv,
            enrollmentId,
          }),
        );
      },

      UpdatedManualTellerToken: ({ value }) =>
        $.evolve({ manualTellerToken: value, error: null }),

      UpdatedManualTellerInstitution: ({ value }) =>
        $.evolve({ manualTellerInstitution: value, error: null }),

      SubmittedManualTellerEnroll: () => {
        const accessToken = $.model.manualTellerToken.trim();
        if (accessToken.length === 0) {
          return $.evolve({ error: "Teller access token cannot be empty." });
        }
        const institutionName = $.model.manualTellerInstitution.trim();
        return $.evolve({
          busyEnrollTeller: true,
          error: null,
          notice: null,
        }).run(
          EnrollTellerTokenCmd.make({
            accessToken,
            ...(institutionName.length > 0 ? { institutionName } : {}),
          }),
        );
      },

      CompletedTellerEnroll: ({ result }) =>
        refreshAfterBankSync(
          $.evolve({
            busyEnrollTeller: false,
            manualTellerToken: "",
            manualTellerInstitution: "",
            error: null,
            notice: `Connected ${result.enrollment.institutionName} (${result.accounts.length} account${result.accounts.length === 1 ? "" : "s"}).`,
          }),
        ),

      ClickedSyncAll: () =>
        $.evolve({
          syncingAll: true,
          error: null,
          notice: null,
        }).run(RunSyncAllCmd.make()),

      CompletedSyncAll: ({ result }) => {
        const firstFailure = result.results.find(
          (r) => r.syncStatus !== "ok" && r.syncError,
        );
        const totalAdded = result.results.reduce(
          (sum, r) => sum + r.addedCount,
          0,
        );
        return refreshAfterBankSync(
          $.evolve({
            syncingAll: false,
            error:
              result.failedAccounts > 0
                ? (firstFailure?.syncError ??
                  `${result.failedAccounts} account(s) failed to sync.`)
                : null,
            notice:
              result.syncedAccounts > 0
                ? `Synced ${result.syncedAccounts} account${result.syncedAccounts === 1 ? "" : "s"} (${totalAdded} new transaction${totalAdded === 1 ? "" : "s"}).`
                : result.failedAccounts === 0
                  ? "No synced accounts connected yet."
                  : null,
          }),
        );
      },

      ClickedSyncAccount: ({ accountId }) =>
        $.evolve({
          syncingAccountId: accountId,
          error: null,
          notice: null,
        }).run(SyncAccountCmd.make({ accountId })),

      CompletedAccountSync: ({ result }) =>
        refreshAfterBankSync(
          $.evolve({
            syncingAccountId: null,
            error: null,
            notice: `Synced account (${result.addedCount} new, ${result.updatedCount} updated).`,
          }),
        ),
      LoadedAccounts: ({ accounts }) => {
        const currentSelected = $.model.selectedAccountId;
        const stillExists =
          currentSelected !== null &&
          accounts.some((a) => a.id === currentSelected);
        const nextSelected = stillExists
          ? currentSelected
          : (accounts[0]?.id ?? null);

        const importAccValid =
          $.model.importAccountId.length > 0 &&
          accounts.some((a) => a.id === $.model.importAccountId);

        const next = $.evolve({
          accounts,
          selectedAccountId: nextSelected,
          importAccountId: importAccValid
            ? $.model.importAccountId
            : (nextSelected ?? ""),
          loadingAccounts: false,
          loadingTransactions: nextSelected !== null,
        });

        return nextSelected !== null
          ? next.run(LoadTransactions.make({ accountId: nextSelected }))
          : next;
      },

      LoadedTransactions: ({ accountId, transactions }) => {
        if ($.model.selectedAccountId !== accountId) {
          return $.evolve({ loadingTransactions: false });
        }
        return $.evolve({
          transactions,
          loadingTransactions: false,
        });
      },

      LoadedAllTransactions: ({ transactions }) =>
        $.evolve({
          allTransactions: transactions,
          loadingAllTransactions: false,
        }),

      LoadedCategories: ({ categories }) =>
        $.evolve({
          categories,
          loadingCategories: false,
          newRuleCategoryId: resolveDefaultRuleCategoryId(
            $.model.newRuleCategoryId,
            categories,
          ),
        }),

      LoadedRules: ({ rules }) =>
        $.evolve({
          rules,
          loadingRules: false,
        }),

      LoadedTransferCandidates: ({ candidates }) =>
        $.evolve({ transferCandidates: candidates }),

      LoadedSummary: ({ summary }) => $.evolve({ summary }),

      UpdatedSummaryMonth: ({ value }) => {
        const trimmed = value.trim();
        const next = $.evolve({ summaryMonth: value, error: null });
        if (trimmed === "" || isValidIsoMonth(trimmed)) {
          return next.run(LoadSpendingSummary.make({ month: trimmed }));
        }
        return next;
      },

      SelectedAccount: ({ accountId }) =>
        $.evolve({
          selectedAccountId: accountId,
          transactions: [],
          loadingTransactions: true,
          error: null,
        }).run(LoadTransactions.make({ accountId })),

      FailedRequest: ({ message: errMsg }) => {
        const wasSyncAction =
          $.model.syncingAll ||
          $.model.syncingAccountId !== null ||
          $.model.busyEnrollTeller;
        const next = $.evolve({
          loadingAuth: false,
          loadingAccounts: false,
          loadingTransactions: false,
          loadingAllTransactions: false,
          loadingCategories: false,
          loadingRules: false,
          loadingBudget: false,
          loadingDebts: false,
          loadingSync: false,
          busyPasskey: false,
          busyBackup: false,
          syncingAll: false,
          syncingAccountId: null,
          busyEnrollTeller: false,
          importing: false,
          error: errMsg,
        });
        return wasSyncAction ? next.run(LoadSyncStatus.make()) : next;
      },

      DismissedError: () => $.evolve({ error: null }),
      DismissedNotice: () => $.evolve({ notice: null }),

      UpdatedNewAccountName: ({ value }) =>
        $.evolve({ newAccountName: value, error: null }),
      UpdatedNewAccountType: ({ value }) =>
        $.evolve({ newAccountType: value, error: null }),
      UpdatedNewAccountBalance: ({ value }) =>
        $.evolve({ newAccountBalance: value, error: null }),

      SubmittedNewAccount: () => {
        const name = $.model.newAccountName.trim();
        if (name.length === 0) {
          return $.evolve({ error: "Account name cannot be empty." });
        }
        const initialBalanceCents = parseUsdToCents($.model.newAccountBalance);
        if (initialBalanceCents === null) {
          return $.evolve({
            error:
              "Initial balance must be a valid USD amount (e.g. 1250.00 or -450.25).",
          });
        }
        return $.evolve({ error: null }).run(
          CreateAccountCmd.make({
            name,
            type: $.model.newAccountType,
            initialBalanceCents,
          }),
        );
      },

      CreatedAccount: ({ account }) =>
        $.evolve({
          accounts: [...$.model.accounts, account],
          selectedAccountId: account.id,
          importAccountId:
            $.model.importAccountId.length > 0
              ? $.model.importAccountId
              : account.id,
          transactions: [],
          newAccountName: "",
          newAccountBalance: "0.00",
          error: null,
        }),

      StartedEditAccount: ({ account }) =>
        $.evolve({
          editingAccountId: account.id,
          editAccountName: account.name,
          editAccountType: account.type,
          editAccountBalance: formatCentsForInput(account.balanceCents),
          error: null,
        }),

      CancelledEditAccount: () => $.evolve({ editingAccountId: null }),
      UpdatedEditAccountName: ({ value }) =>
        $.evolve({ editAccountName: value, error: null }),
      UpdatedEditAccountType: ({ value }) =>
        $.evolve({ editAccountType: value, error: null }),
      UpdatedEditAccountBalance: ({ value }) =>
        $.evolve({ editAccountBalance: value, error: null }),

      SubmittedEditAccount: () => {
        const id = $.model.editingAccountId;
        if (id === null) return $.model;
        const name = $.model.editAccountName.trim();
        if (name.length === 0) {
          return $.evolve({ error: "Account name cannot be empty." });
        }
        const balanceCents = parseUsdToCents($.model.editAccountBalance);
        if (balanceCents === null) {
          return $.evolve({
            error: "Balance must be a valid USD amount.",
          });
        }
        return $.evolve({ error: null }).run(
          UpdateAccountCmd.make({
            id,
            input: {
              name,
              type: $.model.editAccountType,
              balanceCents,
            },
          }),
        );
      },

      UpdatedAccount: ({ account }) =>
        refreshDebts(
          $.evolve({
            accounts: $.model.accounts.map((a) =>
              a.id === account.id ? account : a,
            ),
            editingAccountId: null,
            error: null,
          }),
        ),

      UpdatedNewTxDate: ({ value }) =>
        $.evolve({ newTxDate: value, error: null }),
      UpdatedNewTxMerchant: ({ value }) =>
        $.evolve({ newTxMerchant: value, error: null }),
      UpdatedNewTxDirection: ({ value }) =>
        $.evolve({ newTxDirection: value, error: null }),
      UpdatedNewTxAmount: ({ value }) =>
        $.evolve({ newTxAmount: value, error: null }),

      SubmittedNewTransaction: () => {
        const accountId = $.model.selectedAccountId;
        if (accountId === null) {
          return $.evolve({ error: "Select or create an Account first." });
        }
        const merchant = $.model.newTxMerchant.trim();
        if (merchant.length === 0) {
          return $.evolve({ error: "Merchant cannot be empty." });
        }
        const parsedCents = parseUsdToCents($.model.newTxAmount);
        if (parsedCents === null || parsedCents <= 0) {
          return $.evolve({
            error:
              "Amount must be a positive USD value (use Direction for outflow/inflow).",
          });
        }
        const amountCents =
          $.model.newTxDirection === "outflow" ? -parsedCents : parsedCents;

        return $.evolve({ error: null }).run(
          CreateTransactionCmd.make({
            accountId,
            input: {
              date: $.model.newTxDate.trim(),
              merchant,
              amountCents,
            },
          }),
        );
      },

      CreatedTransaction: ({ transaction }) => {
        const updatedAccounts = $.model.accounts.map((a) =>
          a.id === transaction.accountId
            ? {
                ...a,
                balanceCents: a.balanceCents + transaction.amountCents,
              }
            : a,
        );
        const updatedTransactions =
          $.model.selectedAccountId === transaction.accountId
            ? [transaction, ...$.model.transactions].sort(
                (a, b) =>
                  b.date.localeCompare(a.date) ||
                  b.createdAt.localeCompare(a.createdAt),
              )
            : $.model.transactions;
        return refreshAfterTransactionChange(
          $.evolve({
            accounts: updatedAccounts,
            transactions: updatedTransactions,
            newTxMerchant: "",
            newTxAmount: "",
            error: null,
          }),
        );
      },

      ChangedTransactionCategory: ({ transactionId, categoryId }) =>
        $.evolve({ error: null }).run(
          RecategorizeTransactionCmd.make({
            id: transactionId,
            input: { categoryId },
          }),
        ),

      RecategorizedTransaction: ({ transaction }) =>
        $.evolve({
          transactions: replaceTransactions($.model.transactions, [transaction]),
          allTransactions: replaceTransactions($.model.allTransactions, [
            transaction,
          ]),
          error: null,
        }).run(LoadMonthlyBudget.make({ month: activeBudgetMonth($.model) })),

      RequestedConfirmTransfer: ({ transactionId, counterpartId }) =>
        $.evolve({ error: null }).run(
          ConfirmTransferCmd.make({ transactionId, counterpartId }),
        ),

      ConfirmedTransfer: ({ transaction, counterpart }) =>
        refreshAfterTransactionChange(
          $.evolve({
            transactions: replaceTransactions($.model.transactions, [
              transaction,
              counterpart,
            ]),
            allTransactions: replaceTransactions($.model.allTransactions, [
              transaction,
              counterpart,
            ]),
            error: null,
          }),
        ),

      RequestedUnlinkTransfer: ({ transactionId }) =>
        $.evolve({ error: null }).run(
          UnlinkTransferCmd.make({ transactionId }),
        ),

      UnlinkedTransfer: ({ transaction, counterpart }) =>
        refreshAfterTransactionChange(
          $.evolve({
            transactions: replaceTransactions($.model.transactions, [
              transaction,
              counterpart,
            ]),
            allTransactions: replaceTransactions($.model.allTransactions, [
              transaction,
              counterpart,
            ]),
            error: null,
          }),
        ),

      RequestedUpdateTransactionKind: ({ transactionId, kind }) =>
        $.evolve({ error: null }).run(
          UpdateTransactionKindCmd.make({ transactionId, kind }),
        ),

      UpdatedTransactionKind: ({ transaction }) =>
        refreshAfterTransactionChange(
          $.evolve({
            transactions: replaceTransactions($.model.transactions, [transaction]),
            allTransactions: replaceTransactions($.model.allTransactions, [
              transaction,
            ]),
            error: null,
          }),
        ),

      UpdatedFilterMonth: ({ value }) => {
        const next = $.evolve({ filterMonth: value, error: null });
        const trimmed = value.trim();
        if (trimmed.length > 0 && !isValidIsoMonth(trimmed)) {
          return next;
        }
        return next.run(
          LoadAllTransactions.make(buildFilterQuery(next.model)),
        );
      },

      UpdatedFilterAccount: ({ value }) => {
        const next = $.evolve({ filterAccountId: value, error: null });
        return next.run(
          LoadAllTransactions.make(buildFilterQuery(next.model)),
        );
      },

      UpdatedFilterCategory: ({ value }) => {
        const next = $.evolve({
          filterCategoryId: value,
          filterUncategorized: value.length > 0 ? false : $.model.filterUncategorized,
          error: null,
        });
        return next.run(
          LoadAllTransactions.make(buildFilterQuery(next.model)),
        );
      },

      ToggledFilterUncategorized: () => {
        const nextUncategorized = !$.model.filterUncategorized;
        const next = $.evolve({
          filterUncategorized: nextUncategorized,
          filterCategoryId: nextUncategorized ? "" : $.model.filterCategoryId,
          error: null,
        });
        return next.run(
          LoadAllTransactions.make(buildFilterQuery(next.model)),
        );
      },

      UpdatedFilterSearch: ({ value }) => {
        const next = $.evolve({ filterSearch: value, error: null });
        return next.run(
          LoadAllTransactions.make(buildFilterQuery(next.model)),
        );
      },

      ClearedTxFilters: () => {
        const next = $.evolve({
          filterMonth: "",
          filterAccountId: "",
          filterCategoryId: "",
          filterUncategorized: false,
          filterSearch: "",
          error: null,
        });
        return next.run(LoadAllTransactions.make({}));
      },

      UpdatedNewCategoryName: ({ value }) =>
        $.evolve({ newCategoryName: value, error: null }),

      SubmittedNewCategory: () => {
        const name = $.model.newCategoryName.trim();
        if (name.length === 0) {
          return $.evolve({ error: "Category name cannot be empty." });
        }
        return $.evolve({ error: null }).run(CreateCategoryCmd.make({ name }));
      },

      CreatedCategory: ({ category }) => {
        const nextCategories = [...$.model.categories, category];
        return refreshBudget(
          $.evolve({
            categories: nextCategories,
            newCategoryName: "",
            newRuleCategoryId: resolveDefaultRuleCategoryId(
              $.model.newRuleCategoryId,
              nextCategories,
            ),
            error: null,
          }),
        );
      },

      ToggledShowArchivedCategories: () =>
        $.evolve({ showArchivedCategories: !$.model.showArchivedCategories }),

      StartedEditCategory: ({ category }) =>
        $.evolve({
          editingCategoryId: category.id,
          editCategoryName: category.name,
          error: null,
        }),

      CancelledEditCategory: () => $.evolve({ editingCategoryId: null }),

      UpdatedEditCategoryName: ({ value }) =>
        $.evolve({ editCategoryName: value, error: null }),

      SubmittedEditCategory: () => {
        const id = $.model.editingCategoryId;
        if (id === null) return $.model;
        const name = $.model.editCategoryName.trim();
        if (name.length === 0) {
          return $.evolve({ error: "Category name cannot be empty." });
        }
        return $.evolve({ error: null }).run(
          UpdateCategoryCmd.make({ id, input: { name } }),
        );
      },

      ToggledArchiveCategory: ({ category }) =>
        $.evolve({ error: null }).run(
          UpdateCategoryCmd.make({
            id: category.id,
            input: { archived: category.archivedAt === null },
          }),
        ),

      UpdatedCategory: ({ category }) => {
        const nextCategories = $.model.categories.map((c) =>
          c.id === category.id ? category : c,
        );
        return refreshBudget(
          $.evolve({
            categories: nextCategories,
            editingCategoryId: null,
            newRuleCategoryId: resolveDefaultRuleCategoryId(
              $.model.newRuleCategoryId,
              nextCategories,
            ),
            error: null,
          }),
        );
      },

      UpdatedNewRulePattern: ({ value }) =>
        $.evolve({ newRulePattern: value, error: null }),
      UpdatedNewRuleCategoryId: ({ value }) =>
        $.evolve({ newRuleCategoryId: value, error: null }),

      SubmittedNewRule: () => {
        const pattern = $.model.newRulePattern.trim();
        if (pattern.length === 0) {
          return $.evolve({ error: "Merchant pattern cannot be empty." });
        }
        const categoryId = resolveDefaultRuleCategoryId(
          $.model.newRuleCategoryId,
          $.model.categories,
        );
        if (categoryId.length === 0) {
          return $.evolve({ error: "Create an active Category first." });
        }
        return $.evolve({ error: null }).run(
          CreateRuleCmd.make({ pattern, categoryId }),
        );
      },

      CreatedRule: ({ rule }) =>
        $.evolve({
          rules: [...$.model.rules, rule],
          newRulePattern: "",
          error: null,
        }),

      StartedEditRule: ({ rule }) =>
        $.evolve({
          editingRuleId: rule.id,
          editRulePattern: rule.pattern,
          editRuleCategoryId: resolveDefaultRuleCategoryId(
            rule.categoryId,
            $.model.categories,
          ),
          error: null,
        }),

      CancelledEditRule: () => $.evolve({ editingRuleId: null }),
      UpdatedEditRulePattern: ({ value }) =>
        $.evolve({ editRulePattern: value, error: null }),
      UpdatedEditRuleCategoryId: ({ value }) =>
        $.evolve({ editRuleCategoryId: value, error: null }),

      SubmittedEditRule: () => {
        const id = $.model.editingRuleId;
        if (id === null) return $.model;
        const pattern = $.model.editRulePattern.trim();
        if (pattern.length === 0) {
          return $.evolve({ error: "Merchant pattern cannot be empty." });
        }
        const categoryId = resolveDefaultRuleCategoryId(
          $.model.editRuleCategoryId,
          $.model.categories,
        );
        if (categoryId.length === 0) {
          return $.evolve({ error: "Select an active Category first." });
        }
        return $.evolve({ error: null }).run(
          UpdateRuleCmd.make({
            id,
            input: {
              pattern,
              categoryId,
            },
          }),
        );
      },

      UpdatedRule: ({ rule }) =>
        $.evolve({
          rules: $.model.rules.map((r) => (r.id === rule.id ? rule : r)),
          editingRuleId: null,
          error: null,
        }),

      MovedRule: ({ ruleId, direction }) => {
        const ids = $.model.rules.map((r) => r.id);
        const idx = ids.indexOf(ruleId);
        if (idx === -1) return $.model;
        const targetIdx = direction === "up" ? idx - 1 : idx + 1;
        if (targetIdx < 0 || targetIdx >= ids.length) return $.model;
        const nextIds = [...ids];
        [nextIds[idx], nextIds[targetIdx]] = [
          nextIds[targetIdx]!,
          nextIds[idx]!,
        ];
        return $.evolve({ error: null }).run(
          ReorderRulesCmd.make({ ruleIds: nextIds }),
        );
      },

      ReorderedRules: ({ rules }) => $.evolve({ rules, error: null }),

      ClickedDeleteRule: ({ ruleId }) =>
        $.evolve({ error: null }).run(DeleteRuleCmd.make({ id: ruleId })),

      DeletedRule: ({ ruleId }) =>
        $.evolve({
          rules: $.model.rules.filter((r) => r.id !== ruleId),
          error: null,
        }),

      ClickedApplyRules: () =>
        $.evolve({ error: null, notice: null }).run(ApplyRulesCmd.make()),

      AppliedRules: ({ updatedCount }) => {
        const noun = updatedCount === 1 ? "Transaction" : "Transactions";
        const next = $.evolve({
          notice: `Applied rules to ${updatedCount} ${noun}.`,
          error: null,
        }).run(LoadMonthlyBudget.make({ month: activeBudgetMonth($.model) }));
        const refresh = refreshTransactionsForTab(next.model);
        return refresh.length > 0 ? next.run(...refresh) : next;
      },

      UpdatedImportAccountId: ({ value }) =>
        $.evolve({ importAccountId: value, error: null }),

      UpdatedImportFormat: ({ value }) => {
        const preview = buildCsvPreviewState(value, $.model.importContent, $.model);
        return $.evolve({
          importFormat: value,
          ...preview,
          importResult: null,
          error: null,
        });
      },

      SelectedImportFile: ({ files }) => {
        const file = files[0];
        if (!file) return $.model;
        const inferred = inferFormatFromFileName(file.name);
        return $.evolve({
          importFormat: inferred ?? $.model.importFormat,
          importFileName: file.name,
          importResult: null,
          error: null,
        }).run(ReadImportFileCmd.make({ file }));
      },

      LoadedImportFile: ({ fileName, content }) => {
        const inferred = inferFormatFromFileName(fileName);
        const nextFormat = inferred ?? $.model.importFormat;
        const preview = buildCsvPreviewState(nextFormat, content);
        return $.evolve({
          importFormat: nextFormat,
          importFileName: fileName,
          importContent: content,
          ...preview,
          importResult: null,
          error: null,
        });
      },

      UpdatedImportContent: ({ value }) => {
        const trimmedUpper = value.trimStart().toUpperCase();
        const looksOfx =
          trimmedUpper.startsWith("OFXHEADER:") ||
          trimmedUpper.startsWith("<OFX") ||
          trimmedUpper.includes("<STMTTRN>");
        const nextFormat =
          $.model.importContent.trim().length === 0 && looksOfx
            ? ("ofx" as const)
            : $.model.importFormat;
        const preview = buildCsvPreviewState(nextFormat, value, $.model);
        return $.evolve({
          importFormat: nextFormat,
          importContent: value,
          ...preview,
          importResult: null,
          error: null,
        });
      },

      UpdatedImportDateColumn: ({ value }) =>
        $.evolve({ importDateColumn: value, error: null }),
      UpdatedImportMerchantColumn: ({ value }) =>
        $.evolve({ importMerchantColumn: value, error: null }),
      UpdatedImportAmountMode: ({ value }) =>
        $.evolve({ importAmountMode: value, error: null }),
      UpdatedImportAmountColumn: ({ value }) =>
        $.evolve({ importAmountColumn: value, error: null }),
      UpdatedImportDebitColumn: ({ value }) =>
        $.evolve({ importDebitColumn: value, error: null }),
      UpdatedImportCreditColumn: ({ value }) =>
        $.evolve({ importCreditColumn: value, error: null }),
      UpdatedImportIdColumn: ({ value }) =>
        $.evolve({ importIdColumn: value, error: null }),
      ToggledImportInvertSign: () =>
        $.evolve({
          importInvertSign: !$.model.importInvertSign,
          error: null,
        }),

      SubmittedImport: () => {
        const accountId = resolveImportAccountId($.model);
        if (accountId.length === 0) {
          return $.evolve({ error: "Select an Account first." });
        }
        if ($.model.importContent.trim().length === 0) {
          return $.evolve({
            error: "Upload a statement file or paste CSV / OFX content first.",
          });
        }
        if ($.model.importFormat === "ofx") {
          return $.evolve({ importing: true, error: null, importResult: null }).run(
            ImportOfxCmd.make({
              accountId,
              input: { content: $.model.importContent },
            }),
          );
        }
        const mapping: CsvColumnMapping = {
          dateColumn: $.model.importDateColumn,
          merchantColumn: $.model.importMerchantColumn,
          ...( $.model.importAmountMode === "signed"
            ? {
                amountColumn: $.model.importAmountColumn,
                invertSign: $.model.importInvertSign,
              }
            : {
                debitColumn: $.model.importDebitColumn,
                creditColumn: $.model.importCreditColumn,
              }),
          ...( $.model.importIdColumn.trim().length > 0
            ? { idColumn: $.model.importIdColumn.trim() }
            : {}),
        };
        return $.evolve({ importing: true, error: null, importResult: null }).run(
          ImportCsvCmd.make({
            accountId,
            input: { content: $.model.importContent, mapping },
          }),
        );
      },

      LoadedBudgetTemplate: ({ template }) =>
        $.evolve(applyBudgetTemplate(template)),

      LoadedMonthlyBudget: ({ budget }) =>
        $.evolve({
          monthlyBudget: budget,
          budgetMonth: budget.month,
          loadingBudget: false,
        }),

      UpdatedBudgetMonth: ({ value }) => {
        const trimmed = value.trim();
        if (isValidIsoMonth(trimmed)) {
          return $.evolve({
            budgetMonth: value,
            editingMonthIncome: false,
            editingMonthCategoryId: null,
            error: null,
          }).run(LoadMonthlyBudget.make({ month: trimmed }));
        }
        return $.evolve({ budgetMonth: value, error: null });
      },

      UpdatedTemplateIncomeInput: ({ value }) =>
        $.evolve({ templateIncomeInput: value, error: null }),

      UpdatedTemplateCategoryLimit: ({ categoryId, value }) =>
        $.evolve({
          templateCategoryDrafts: $.model.templateCategoryDrafts.map((d) =>
            d.categoryId === categoryId ? { ...d, limitInput: value } : d,
          ),
          error: null,
        }),

      ToggledTemplateCategoryBuffer: ({ categoryId }) =>
        $.evolve({
          templateCategoryDrafts: $.model.templateCategoryDrafts.map((d) =>
            d.categoryId === categoryId ? { ...d, isBuffer: !d.isBuffer } : d,
          ),
          error: null,
        }),

      SubmittedBudgetTemplate: () => {
        const expectedIncomeCents = parseUsdToCents(
          $.model.templateIncomeInput,
        );
        if (expectedIncomeCents === null || expectedIncomeCents < 0) {
          return $.evolve({
            error: "Expected monthly net income must be a non-negative USD amount.",
          });
        }
        const categories: Array<{
          categoryId: string;
          limitCents: number;
          isBuffer: boolean;
        }> = [];
        for (const draft of $.model.templateCategoryDrafts) {
          const limitCents = parseUsdToCents(draft.limitInput);
          if (limitCents === null || limitCents < 0) {
            return $.evolve({
              error: `Limit for ${draft.categoryName} must be a non-negative USD amount.`,
            });
          }
          categories.push({
            categoryId: draft.categoryId,
            limitCents,
            isBuffer: draft.isBuffer,
          });
        }
        return $.evolve({ error: null, notice: null }).run(
          UpdateBudgetTemplateCmd.make({
            expectedIncomeCents,
            categories,
          }),
        );
      },

      CompletedImport: ({ result }) =>
        refreshDebts(
          $.evolve({
            importing: false,
            importResult: result,
            error: null,
          }).run(
            LoadAccounts.make(),
            LoadAllTransactions.make(buildFilterQuery($.model)),
            LoadTransferCandidates.make(),
            LoadSpendingSummary.make({ month: $.model.summaryMonth }),
          ),
          { includeBudget: true },
        ),

      ClearedImport: () =>
        $.evolve({
          ...emptyImportState(),
          error: null,
        }),

      SavedBudgetTemplate: ({ template }) =>
        $.evolve({
          ...applyBudgetTemplate(template),
          notice: "Saved default Budget template.",
          error: null,
        }).run(
          LoadMonthlyBudget.make({ month: activeBudgetMonth($.model) }),
          makeLoadPayoffPlanCmd($.model),
        ),

      StartedEditMonthIncomeOverride: () => {
        const current = $.model.monthlyBudget?.effectiveExpectedIncomeCents ?? 0;
        return $.evolve({
          editingMonthIncome: true,
          monthIncomeOverrideInput: formatCentsForInput(current),
          error: null,
        });
      },

      CancelledEditMonthIncomeOverride: () =>
        $.evolve({ editingMonthIncome: false, error: null }),

      UpdatedMonthIncomeOverrideInput: ({ value }) =>
        $.evolve({ monthIncomeOverrideInput: value, error: null }),

      SubmittedMonthIncomeOverride: () => {
        const cents = parseUsdToCents($.model.monthIncomeOverrideInput);
        if (cents === null || cents < 0) {
          return $.evolve({
            error: "Expected income override must be a non-negative USD amount.",
          });
        }
        return $.evolve({ error: null }).run(
          UpdateBudgetMonthOverrideCmd.make({
            month: activeBudgetMonth($.model),
            input: { expectedIncomeCents: cents },
          }),
        );
      },

      ClearedMonthIncomeOverride: () =>
        $.evolve({ error: null }).run(
          UpdateBudgetMonthOverrideCmd.make({
            month: activeBudgetMonth($.model),
            input: { expectedIncomeCents: null },
          }),
        ),

      StartedEditMonthCategoryOverride: ({ categoryId }) => {
        const row = $.model.monthlyBudget?.categories.find(
          (c) => c.categoryId === categoryId,
        );
        return $.evolve({
          editingMonthCategoryId: categoryId,
          monthCategoryOverrideInput: formatCentsForInput(
            row?.effectiveLimitCents ?? 0,
          ),
          error: null,
        });
      },

      CancelledEditMonthCategoryOverride: () =>
        $.evolve({ editingMonthCategoryId: null, error: null }),

      UpdatedMonthCategoryOverrideInput: ({ value }) =>
        $.evolve({ monthCategoryOverrideInput: value, error: null }),

      SubmittedMonthCategoryOverride: () => {
        const categoryId = $.model.editingMonthCategoryId;
        if (categoryId === null) return $.model;
        const limitCents = parseUsdToCents($.model.monthCategoryOverrideInput);
        if (limitCents === null || limitCents < 0) {
          return $.evolve({
            error: "Category limit override must be a non-negative USD amount.",
          });
        }
        return $.evolve({ error: null }).run(
          UpdateBudgetMonthOverrideCmd.make({
            month: activeBudgetMonth($.model),
            input: {
              categoryOverrides: [{ categoryId, limitCents }],
            },
          }),
        );
      },

      ClearedMonthCategoryOverride: ({ categoryId }) =>
        $.evolve({ error: null }).run(
          UpdateBudgetMonthOverrideCmd.make({
            month: activeBudgetMonth($.model),
            input: {
              categoryOverrides: [{ categoryId, limitCents: null }],
            },
          }),
        ),

      SavedBudgetMonthOverride: ({ budget }) =>
        $.evolve({
          monthlyBudget: budget,
          editingMonthIncome: false,
          editingMonthCategoryId: null,
          error: null,
        }).run(makeLoadPayoffPlanCmd($.model)),

      LoadedDebts: ({ debts }) =>
        $.evolve({
          debts,
          loadingDebts: false,
        }),

      LoadedPayoffPlan: ({ plan }) =>
        $.evolve({
          payoffPlan: plan,
          loadingDebts: false,
        }),

      LoadedDebtProgress: ({ progress }) =>
        $.evolve({
          debtProgress: progress,
        }),

      LoadedDebtDueDates: ({ dueDates }) =>
        $.evolve({
          debtDueDates: dueDates,
        }),

      UpdatedDueDatesMonth: ({ value }) => {
        const next = $.evolve({ dueDatesMonth: value, error: null });
        const trimmed = value.trim();
        if (trimmed === "" || isValidIsoMonth(trimmed)) {
          return next.run(makeLoadDebtDueDatesCmd(next.model));
        }
        return next;
      },

      SelectedPayoffStrategy: ({ strategy }) => {
        const next = $.evolve({ payoffStrategy: strategy, error: null });
        return next.run(makeLoadPayoffPlanCmd(next.model));
      },

      UpdatedPayoffWindfallInput: ({ value }) => {
        const windfallCents = parseWindfallCents(value);
        if (windfallCents === null) {
          return $.evolve({
            payoffWindfallInput: value,
            error: "Windfall must be a non-negative USD amount (e.g. 500.00).",
          });
        }
        const next = $.evolve({ payoffWindfallInput: value, error: null });
        return next.run(makeLoadPayoffPlanCmd(next.model));
      },

      UpdatedNewDebtName: ({ value }) =>
        $.evolve({ newDebtName: value, error: null }),
      UpdatedNewDebtAccountId: ({ value }) =>
        $.evolve({ newDebtAccountId: value, error: null }),
      UpdatedNewDebtBalance: ({ value }) =>
        $.evolve({ newDebtBalance: value, error: null }),
      UpdatedNewDebtApr: ({ value }) =>
        $.evolve({ newDebtApr: value, error: null }),
      UpdatedNewDebtMinimum: ({ value }) =>
        $.evolve({ newDebtMinimum: value, error: null }),
      UpdatedNewDebtDueDay: ({ value }) =>
        $.evolve({ newDebtDueDay: value, error: null }),

      SubmittedNewDebt: () => {
        const parsed = parseDebtFormFields({
          name: $.model.newDebtName,
          accountId: $.model.newDebtAccountId,
          balance: $.model.newDebtBalance,
          apr: $.model.newDebtApr,
          minimum: $.model.newDebtMinimum,
          dueDay: $.model.newDebtDueDay,
        });
        if (!parsed.ok) {
          return $.evolve({ error: parsed.error });
        }
        return $.evolve({ error: null, notice: null }).run(
          CreateDebtCmd.make(parsed.value),
        );
      },

      CreatedDebt: ({ debt }) =>
        refreshDebts(
          $.evolve({
            debts: [...$.model.debts, debt],
            newDebtName: "",
            newDebtAccountId: "",
            newDebtBalance: "",
            newDebtApr: "",
            newDebtMinimum: "",
            newDebtDueDay: "15",
            error: null,
          }),
          { includeList: false, includeBudget: true },
        ),

      StartedEditDebt: ({ debt }) =>
        $.evolve({
          editingDebtId: debt.id,
          editDebtName: debt.name,
          editDebtAccountId: debt.accountId ?? "",
          editDebtBalance: formatCentsForInput(debt.balanceCents),
          editDebtApr: formatBpsForInput(debt.aprBps),
          editDebtMinimum: formatCentsForInput(debt.minimumPaymentCents),
          editDebtDueDay: String(debt.dueDay),
          error: null,
        }),

      CancelledEditDebt: () => $.evolve({ editingDebtId: null, error: null }),
      UpdatedEditDebtName: ({ value }) =>
        $.evolve({ editDebtName: value, error: null }),
      UpdatedEditDebtAccountId: ({ value }) =>
        $.evolve({ editDebtAccountId: value, error: null }),
      UpdatedEditDebtBalance: ({ value }) =>
        $.evolve({ editDebtBalance: value, error: null }),
      UpdatedEditDebtApr: ({ value }) =>
        $.evolve({ editDebtApr: value, error: null }),
      UpdatedEditDebtMinimum: ({ value }) =>
        $.evolve({ editDebtMinimum: value, error: null }),
      UpdatedEditDebtDueDay: ({ value }) =>
        $.evolve({ editDebtDueDay: value, error: null }),

      SubmittedEditDebt: () => {
        const id = $.model.editingDebtId;
        if (id === null) return $.model;
        const parsed = parseDebtFormFields({
          name: $.model.editDebtName,
          accountId: $.model.editDebtAccountId,
          balance: $.model.editDebtBalance,
          apr: $.model.editDebtApr,
          minimum: $.model.editDebtMinimum,
          dueDay: $.model.editDebtDueDay,
        });
        if (!parsed.ok) {
          return $.evolve({ error: parsed.error });
        }
        return $.evolve({ error: null }).run(
          UpdateDebtCmd.make({
            id,
            input: parsed.value,
          }),
        );
      },

      ToggledDebtStatus: ({ debt }) =>
        $.evolve({ error: null }).run(
          UpdateDebtCmd.make({
            id: debt.id,
            input: {
              status: debt.status === "active" ? "paid_off" : "active",
            },
          }),
        ),

      UpdatedDebt: ({ debt }) =>
        refreshDebts(
          $.evolve({
            debts: $.model.debts.map((d) => (d.id === debt.id ? debt : d)),
            editingDebtId: null,
            error: null,
          }),
          { includeList: false, includeBudget: true },
        ),

      ClickedArchiveDebt: ({ debt }) =>
        $.evolve({ error: null, notice: null }).run(
          ArchiveDebtCmd.make({ id: debt.id }),
        ),

      ArchivedDebt: ({ debt }) =>
        refreshDebts(
          $.evolve({
            debts: $.model.debts.map((d) => (d.id === debt.id ? debt : d)),
            editingDebtId:
              $.model.editingDebtId === debt.id ? null : $.model.editingDebtId,
            error: null,
            notice: `Archived "${debt.name}" as paid off.`,
          }),
          { includeList: false, includeBudget: true },
        ),

      ClickedMarkDebtPaid: ({ debtId, month }) =>
        $.evolve({ error: null }).run(
          MarkDebtPaidCmd.make({ id: debtId, month }),
        ),

      ClickedUnmarkDebtPaid: ({ debtId, month }) =>
        $.evolve({ error: null }).run(
          UnmarkDebtPaidCmd.make({ id: debtId, month }),
        ),

      UpdatedDebtDueDateItem: ({ item }) => {
        const prev = $.model.debtDueDates;
        const nextDueDates = prev
          ? {
              ...prev,
              items: prev.items.map((existing) =>
                existing.debtId === item.debtId ? item : existing,
              ),
            }
          : prev;
        return $.evolve({
          debtDueDates: nextDueDates,
          error: null,
        }).run(makeLoadDebtDueDatesCmd($.model));
      },
    }),

  view: (h, model) => {
    const locked = isLoginRequired(model);
    const errorAlert =
      model.error !== null
        ? h.div.class("dent-alert").attr("role", "alert").children(
            h.span.children(model.error),
            h.button
              .class("btn btn-ghost")
              .attr("type", "button")
              .on("click", Message.DismissedError())
              .children("Dismiss"),
          )
        : "";

    return h.div.class("dent-shell").children(
      h.header.class("dent-header").children(
        h.div.class("dent-brand").children(
          h.span
            .class("dent-mark")
            .attr("aria-hidden", "true")
            .children(
              h.svg
                .attrs({ viewBox: "0 0 24 24", width: "22", height: "22" })
                .children(
                  h.path.attrs({
                    fill: "currentColor",
                    d: "M2.5 21.5V12a9.5 9.5 0 0 1 19 0v9.5h-6V12a3.5 3.5 0 0 0-7 0v9.5z",
                  }),
                ),
            ),
          h.div.class("dent-brand-text").children(
            h.h1.class("dent-title").children("dent"),
            h.p
              .class("dent-subtitle")
              .children("Self-hosted budgeting & debt payoff"),
          ),
        ),
        !locked && !model.loadingAuth
          ? h.nav
              .class("dent-nav")
              .attrs({ "aria-label": "Primary navigation" })
              .children(
                h.button
                  .class("nav-tab", model.activeTab === "accounts" && "active")
                  .attr("type", "button")
                  .on("click", Message.SwitchedTab({ tab: "accounts" }))
                  .children("Accounts"),
                h.button
                  .class(
                    "nav-tab",
                    model.activeTab === "transactions" && "active",
                  )
                  .attr("type", "button")
                  .on("click", Message.SwitchedTab({ tab: "transactions" }))
                  .children("Transactions"),
                h.button
                  .class("nav-tab", model.activeTab === "budget" && "active")
                  .attr("type", "button")
                  .on("click", Message.SwitchedTab({ tab: "budget" }))
                  .children("Budget"),
                h.button
                  .class("nav-tab", model.activeTab === "debts" && "active")
                  .attr("type", "button")
                  .on("click", Message.SwitchedTab({ tab: "debts" }))
                  .children("Debts"),
                h.button
                  .class(
                    "nav-tab",
                    model.activeTab === "categories" && "active",
                  )
                  .attr("type", "button")
                  .on("click", Message.SwitchedTab({ tab: "categories" }))
                  .children("Categories & Rules"),
                h.button
                  .class("nav-tab", model.activeTab === "import" && "active")
                  .attr("type", "button")
                  .on("click", Message.SwitchedTab({ tab: "import" }))
                  .children("Import"),
                h.button
                  .class("nav-tab", model.activeTab === "settings" && "active")
                  .attr("type", "button")
                  .on("click", Message.SwitchedTab({ tab: "settings" }))
                  .children("Settings"),
              )
          : "",
      ),

      model.loadingAuth
        ? h.div.children(errorAlert, h.p.class("muted").children("Loading..."))
        : locked
          ? h.div.children(errorAlert, renderLoginView(h, model))
          : h.div.children(
              renderSummaryBar(h, model),

              renderTransferCandidatesBanner(h, model),

              errorAlert,

              model.notice !== null
                ? h.div.class("dent-notice").attr("role", "status").children(
                    h.span.children(model.notice),
                    h.button
                      .class("btn btn-ghost")
                      .attr("type", "button")
                      .on("click", Message.DismissedNotice())
                      .children("Dismiss"),
                  )
                : "",

              model.activeTab === "settings"
                ? renderSettingsView(h, model)
                : h.main.children(
                    model.activeTab === "accounts"
                      ? renderAccountsView(h, model)
                      : model.activeTab === "transactions"
                        ? renderTransactionsView(h, model)
                        : model.activeTab === "import"
                          ? renderImportView(h, model)
                          : model.activeTab === "budget"
                            ? renderBudgetView(h, model)
                            : model.activeTab === "debts"
                              ? renderDebtsView(h, model)
                              : renderCategoriesRulesView(h, model),
                  ),
            ),
    );
  },
});
