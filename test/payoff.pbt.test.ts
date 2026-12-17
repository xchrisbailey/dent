import { describe, expect, test } from "bun:test";
import { gen, property } from "@anomaly/tear/pbt";
import { propTest } from "@anomaly/tear/pbt/bun";
import {
  calculateMonthlyInterestCents,
  calculatePayoffPlan,
  type PayoffDebtInput,
} from "../src/domain/payoff.ts";

describe("calculatePayoffPlan (unit & edge cases)", () => {
  test("calculateMonthlyInterestCents uses integer half-up rounding for APR / 12", () => {
    expect(calculateMonthlyInterestCents(10_000, 1200)).toBe(100);
    expect(calculateMonthlyInterestCents(10_000, 0)).toBe(0);
    expect(calculateMonthlyInterestCents(0, 2400)).toBe(0);
    // $1.00 at 6.00% APR => 0.5 cents/month -> rounds half-up to 1 cent
    expect(calculateMonthlyInterestCents(100, 600)).toBe(1);
    // $0.50 at 6.00% APR => 0.25 cents/month -> rounds down to 0 cents
    expect(calculateMonthlyInterestCents(50, 600)).toBe(0);
  });

  test("handles 0 active Debts cleanly (ignores paid_off and zero-balance Debts)", () => {
    const plan = calculatePayoffPlan({
      debts: [
        {
          id: "d-paid",
          name: "Old Loan",
          balanceCents: 0,
          aprBps: 800,
          minimumPaymentCents: 10_000,
          status: "paid_off",
        },
        {
          id: "d-zero",
          name: "Zero Card",
          balanceCents: 0,
          aprBps: 1800,
          minimumPaymentCents: 2_500,
          status: "active",
        },
      ],
      strategy: "avalanche",
      month: "2026-12",
      monthlySurplusCents: 50_000,
      windfallCents: 10_000,
    });

    expect(plan.activeDebtCount).toBe(0);
    expect(plan.totalDebtBalanceCents).toBe(0);
    expect(plan.monthsToPayoff).toBe(0);
    expect(plan.debtFreeDate).toBe("2026-12");
    expect(plan.totalInterestCents).toBe(0);
    expect(plan.totalPaidCents).toBe(0);
    expect(plan.payoffOrder).toEqual([]);
    expect(plan.monthlySchedule).toEqual([]);
    expect(plan.warnings).toEqual([]);
  });

  test("compares Avalanche (default) vs Snowball, rolls freed minimums forward, and applies one-time windfall", () => {
    // Debt A: $3,000 at 24% APR (2% / mo = $60 initial), min $100
    // Debt B: $1,000 at 6% APR (0.5% / mo = $5 initial), min $50
    // Monthly Surplus: $400 -> total monthly budget = $100 + $50 + $400 = $550
    const debts: PayoffDebtInput[] = [
      {
        id: "d-card",
        name: "High APR Card",
        balanceCents: 300_000,
        aprBps: 2400,
        minimumPaymentCents: 10_000,
      },
      {
        id: "d-loan",
        name: "Small Auto Loan",
        balanceCents: 100_000,
        aprBps: 600,
        minimumPaymentCents: 5_000,
      },
    ];

    const baseline = calculatePayoffPlan({
      debts,
      month: "2026-12",
      monthlySurplusCents: 40_000,
      windfallCents: 0,
    });

    expect(baseline.strategy).toBe("avalanche");
    // Avalanche pays High APR Card first, Snowball pays Small Auto Loan first
    expect(baseline.comparison.avalanche.payoffOrder.map((d) => d.debtId)).toEqual([
      "d-card",
      "d-loan",
    ]);
    expect(baseline.comparison.snowball.payoffOrder.map((d) => d.debtId)).toEqual([
      "d-loan",
      "d-card",
    ]);
    // Avalanche saves interest over Snowball
    expect(baseline.comparison.avalanche.totalInterestCents).toBeLessThan(
      baseline.comparison.snowball.totalInterestCents,
    );
    expect(baseline.comparison.interestSavedByAvalancheCents).toBe(
      baseline.comparison.snowball.totalInterestCents -
        baseline.comparison.avalanche.totalInterestCents,
    );

    // After High APR Card pays off, its $100 minimum rolls into Small Auto Loan ($550/mo total)
    const cardPaidMonth = baseline.payoffOrder[0]!.monthsToPayoff;
    const nextMonth = baseline.monthlySchedule[cardPaidMonth];
    if (nextMonth && nextMonth.endingBalanceCents > 0) {
      expect(nextMonth.totalPaymentCents).toBe(55_000);
    }

    // One-time $1,500 windfall accelerates Debt-Free Date and lowers total interest
    const withWindfall = calculatePayoffPlan({
      debts,
      strategy: "avalanche",
      month: "2026-12",
      monthlySurplusCents: 40_000,
      windfallCents: 150_000,
    });
    expect(withWindfall.totalInterestCents).toBeLessThan(
      baseline.totalInterestCents,
    );
    expect(withWindfall.monthsToPayoff!).toBeLessThan(
      baseline.monthsToPayoff!,
    );
  });

  test("handles 0% APR and zero/negative Surplus cleanly", () => {
    const zeroApr = calculatePayoffPlan({
      debts: [
        {
          id: "d-0",
          name: "0% Promo",
          balanceCents: 60_000,
          aprBps: 0,
          minimumPaymentCents: 20_000,
        },
      ],
      strategy: "snowball",
      month: "2026-12",
      monthlySurplusCents: 0,
    });
    expect(zeroApr.monthsToPayoff).toBe(3);
    expect(zeroApr.debtFreeDate).toBe("2027-02");
    expect(zeroApr.totalInterestCents).toBe(0);
    expect(zeroApr.totalPaidCents).toBe(60_000);
    expect(zeroApr.warnings).toEqual([]);

    const negativeSurplus = calculatePayoffPlan({
      debts: [
        {
          id: "d-0",
          name: "0% Promo",
          balanceCents: 60_000,
          aprBps: 0,
          minimumPaymentCents: 20_000,
        },
      ],
      strategy: "avalanche",
      month: "2026-12",
      monthlySurplusCents: -10_000,
    });
    // Negative surplus applies $0 extra, still pays minimums and converges in 3 months with a warning
    expect(negativeSurplus.monthsToPayoff).toBe(3);
    expect(negativeSurplus.debtFreeDate).toBe("2027-02");
    expect(negativeSurplus.warnings.length).toBeGreaterThan(0);
  });

  test("returns debtFreeDate: null and clear warning when minimums + Surplus cannot cover monthly interest (single and multi-debt)", () => {
    const single = calculatePayoffPlan({
      debts: [
        {
          id: "d-stuck",
          name: "Growing Card",
          balanceCents: 1_000_000, // $10,000
          aprBps: 2400, // 24% => $200/mo interest
          minimumPaymentCents: 15_000, // $150/mo minimum < $200 interest
        },
      ],
      strategy: "avalanche",
      month: "2026-12",
      monthlySurplusCents: 0,
    });

    expect(single.debtFreeDate).toBeNull();
    expect(single.monthsToPayoff).toBeNull();
    expect(single.warnings.length).toBeGreaterThan(0);
    expect(single.warnings.join(" ").toLowerCase()).toContain("interest");

    // Multi-debt case: small 0% APR debt shrinks while high-APR debt compounds out of reach
    const multi = calculatePayoffPlan({
      debts: [
        {
          id: "d-small",
          name: "0% Promo",
          balanceCents: 700_000,
          aprBps: 0,
          minimumPaymentCents: 1_000,
        },
        {
          id: "d-large",
          name: "Growing Card",
          balanceCents: 1_000_000,
          aprBps: 2400,
          minimumPaymentCents: 10_000,
        },
      ],
      strategy: "avalanche",
      month: "2026-12",
      monthlySurplusCents: 0,
    });
    expect(multi.debtFreeDate).toBeNull();
    expect(multi.monthsToPayoff).toBeNull();
    expect(multi.warnings.join(" ").toLowerCase()).toContain("interest");
    expect(multi.comparison.interestSavedByAvalancheCents).toBe(0);
  });
});

describe("calculatePayoffPlan property-based tests (@anomaly/tear/pbt)", () => {
  const debtGen = gen.record({
    balanceCents: gen.int({ min: 10_000, max: 1_500_000 }), // $100 .. $15,000
    aprBps: gen.constantFrom(0, 400, 700, 1200, 1800, 2400, 2900),
    minimumPaymentCents: gen.int({ min: 1_000, max: 30_000 }), // $10 .. $300
  });

  propTest(
    "Avalanche never pays more total interest than Snowball for the same inputs",
    property(
      gen.array(debtGen, { minLength: 1, maxLength: 5 }),
      gen.int({ min: -10_000, max: 100_000 }),
      gen.int({ min: 0, max: 100_000 }),
      (rawDebts, surplusCents, windfallCents, cx) => {
        const debts: PayoffDebtInput[] = rawDebts.map((d, idx) => ({
          id: `debt-${idx + 1}`,
          name: `Debt ${idx + 1}`,
          balanceCents: d.balanceCents,
          aprBps: d.aprBps,
          minimumPaymentCents: d.minimumPaymentCents,
        }));

        const plan = calculatePayoffPlan({
          debts,
          strategy: "avalanche",
          month: "2026-12",
          monthlySurplusCents: surplusCents,
          windfallCents,
        });

        const { avalanche, snowball } = plan.comparison;
        if (avalanche.debtFreeDate !== null && snowball.debtFreeDate !== null) {
          cx.collect("both-converged");
          expect(avalanche.totalInterestCents).toBeLessThanOrEqual(
            snowball.totalInterestCents,
          );
        } else {
          cx.collect("non-convergent");
        }
      },
    ),
  );

  propTest(
    "positive-progress schedules terminate at $0 on Debt-Free Date, roll freed minimums forward, and conserve integer cents",
    property(
      gen.array(debtGen, { minLength: 1, maxLength: 5 }),
      gen.int({ min: -10_000, max: 80_000 }),
      gen.int({ min: 0, max: 80_000 }),
      gen.constantFrom("avalanche" as const, "snowball" as const),
      (rawDebts, surplusCents, windfallCents, strategy, cx) => {
        const debts: PayoffDebtInput[] = rawDebts.map((d, idx) => ({
          id: `debt-${idx + 1}`,
          name: `Debt ${idx + 1}`,
          balanceCents: d.balanceCents,
          aprBps: d.aprBps,
          minimumPaymentCents: d.minimumPaymentCents,
        }));

        const plan = calculatePayoffPlan({
          debts,
          strategy,
          month: "2026-12",
          monthlySurplusCents: surplusCents,
          windfallCents,
        });

        const totalStart = debts.reduce((s, d) => s + d.balanceCents, 0);
        const totalMins = debts.reduce((s, d) => s + d.minimumPaymentCents, 0);
        const extraSurplus = Math.max(0, surplusCents);
        const finalEnd =
          plan.monthlySchedule.at(-1)?.endingBalanceCents ?? totalStart;

        // Integer-cent conservation: start + interest === paid + end
        expect(totalStart + plan.totalInterestCents).toBe(
          plan.totalPaidCents + finalEnd,
        );

        // Per-month integer-cent conservation and freed-minimum roll-forward
        let prevEnd = totalStart;
        for (let i = 0; i < plan.monthlySchedule.length; i++) {
          const entry = plan.monthlySchedule[i]!;
          expect(entry.startingBalanceCents).toBe(prevEnd);
          expect(entry.startingBalanceCents + entry.interestCents).toBe(
            entry.totalPaymentCents + entry.endingBalanceCents,
          );
          expect(entry.totalPaymentCents).toBe(
            entry.minimumPaymentsCents + entry.extraPaymentCents,
          );

          // In every non-final month after month 1 (no windfall), total payment equals full committed pool
          if (i > 0 && entry.endingBalanceCents > 0) {
            expect(entry.totalPaymentCents).toBe(totalMins + extraSurplus);
          }
          // In month 1 if not paid off, total payment equals full committed pool + windfall
          if (i === 0 && entry.endingBalanceCents > 0) {
            expect(entry.totalPaymentCents).toBe(
              totalMins + extraSurplus + windfallCents,
            );
          }
          prevEnd = entry.endingBalanceCents;
        }

        if (plan.debtFreeDate !== null) {
          cx.collect("converged");
          expect(plan.monthsToPayoff).toBe(plan.monthlySchedule.length);
          const last = plan.monthlySchedule.at(-1)!;
          expect(last.endingBalanceCents).toBe(0);
          expect(last.month).toBe(plan.debtFreeDate);
          expect(plan.totalPaidCents).toBe(totalStart + plan.totalInterestCents);
          expect(plan.payoffOrder.length).toBe(debts.length);
        } else {
          cx.collect("stalled");
          expect(plan.monthsToPayoff).toBeNull();
          expect(plan.warnings.length).toBeGreaterThan(0);
        }
      },
    ),
  );
});
