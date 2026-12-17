import { Effect } from "effect";
import { calculatePayoffPlan } from "../../src/domain/payoff.ts";
import type { ApiClientShape } from "../../src/ui/ApiClient.ts";

export function makeDefaultDebtApiStub(): Pick<
  ApiClientShape,
  "listDebts" | "createDebt" | "updateDebt" | "getPayoffPlan"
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
  };
}
