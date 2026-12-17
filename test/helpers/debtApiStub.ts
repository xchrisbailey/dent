import { Effect } from "effect";
import { calculatePayoffPlan } from "../../src/domain/payoff.ts";
import type { ApiClientShape } from "../../src/ui/ApiClient.ts";

export function makeDefaultDebtApiStub(): Pick<
  ApiClientShape,
  | "listDebts"
  | "createDebt"
  | "updateDebt"
  | "getPayoffPlan"
  | "getDebtProgress"
  | "getDebtDueDates"
  | "archiveDebt"
  | "markDebtPaid"
  | "unmarkDebtPaid"
> {
  return {
    listDebts: () => Effect.succeed([]),
    createDebt: () => Effect.fail(new Error("Unused")),
    updateDebt: () => Effect.fail(new Error("Unused")),
    getPayoffPlan: (query) =>
      Effect.succeed(
        calculatePayoffPlan({
          debts: [],
          strategy: query?.strategy ?? "avalanche",
          month: query?.month ?? "2026-12",
          monthlySurplusCents: query?.monthlySurplusCents ?? 0,
          windfallCents: query?.windfallCents ?? 0,
        }),
      ),
    getDebtProgress: () =>
      Effect.succeed({
        currentTotalBalanceCents: 0,
        peakTotalBalanceCents: 0,
        series: [],
        debts: [],
        milestones: [],
      }),
    getDebtDueDates: (month) =>
      Effect.succeed({
        month: month ?? "2026-12",
        asOfDate: "2026-12-17",
        items: [],
      }),
    archiveDebt: () => Effect.fail(new Error("Unused")),
    markDebtPaid: () => Effect.fail(new Error("Unused")),
    unmarkDebtPaid: () => Effect.fail(new Error("Unused")),
  };
}
