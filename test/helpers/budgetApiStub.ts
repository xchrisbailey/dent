import { Effect } from "effect";
import type { ApiClientShape } from "../../src/ui/ApiClient.ts";

export function makeDefaultBudgetApiStub(): Pick<
  ApiClientShape,
  | "getBudgetTemplate"
  | "updateBudgetTemplate"
  | "getMonthlyBudget"
  | "updateBudgetMonthOverride"
> {
  return {
    getBudgetTemplate: () =>
      Effect.succeed({
        expectedIncomeCents: 0,
        categories: [],
        updatedAt: null,
      }),
    updateBudgetTemplate: () => Effect.fail(new Error("Unused")),
    getMonthlyBudget: (month?: string) =>
      Effect.succeed({
        month: month ?? "2026-12",
        defaultExpectedIncomeCents: 0,
        overrideExpectedIncomeCents: null,
        effectiveExpectedIncomeCents: 0,
        isExpectedIncomeOverridden: false,
        actualIncomeCents: 0,
        totalCategoryBudgetsCents: 0,
        normalCategoryActualSpentCents: 0,
        uncategorizedSpendingCents: 0,
        bufferHoldbackCents: 0,
        minimumDebtPaymentsCents: 0,
        plannedSurplusCents: 0,
        actualSurplusCents: 0,
        surplusVarianceCents: 0,
        transferCount: 0,
        categories: [],
        anomalies: {
          uncategorizedSpendingCents: 0,
          uncategorizedTransactionCount: 0,
          incomeVarianceCents: 0,
          positiveSpendingCount: 0,
          positiveSpendingCents: 0,
          negativeIncomeCount: 0,
          negativeIncomeCents: 0,
          unusualSignTransactions: [],
        },
      }),
    updateBudgetMonthOverride: () => Effect.fail(new Error("Unused")),
  };
}
