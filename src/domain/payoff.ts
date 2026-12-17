import { formatCents } from "./money.ts";
import type {
  AccountType,
  Debt,
  DebtBalanceSnapshot,
  DebtDueDateItem,
  DebtDueDatePaymentSource,
  DebtMilestone,
  DebtProgress,
  DebtProgressDebtPoint,
  DebtProgressPoint,
  DebtProgressSeriesDebt,
  DueDateStatus,
  PayoffComparison,
  PayoffDebtAllocation,
  PayoffMonthEntry,
  PayoffOrderItem,
  PayoffPlan,
  PayoffStrategy,
  PayoffStrategySummary,
} from "./schemas.ts";

export const MAX_PAYOFF_MONTHS = 600;

export function isLiabilityAccountType(type: AccountType): boolean {
  return type === "credit_card" || type === "loan";
}

export function deriveOwedPrincipalCents(accountBalanceCents: number): number {
  return accountBalanceCents < 0 ? -accountBalanceCents : 0;
}

export interface PayoffDebtInput {
  readonly id: string;
  readonly name: string;
  readonly balanceCents: number;
  readonly aprBps: number;
  readonly minimumPaymentCents: number;
  readonly status?: "active" | "paid_off";
}

export interface CalculatePayoffPlanInput {
  readonly debts: ReadonlyArray<PayoffDebtInput>;
  readonly strategy?: PayoffStrategy;
  readonly month: string;
  readonly monthlySurplusCents: number;
  readonly windfallCents?: number;
}

export interface PayoffStrategyResult extends PayoffStrategySummary {
  readonly monthlySchedule: ReadonlyArray<PayoffMonthEntry>;
}

interface MutableDebtState {
  readonly id: string;
  readonly name: string;
  readonly aprBps: number;
  readonly startingBalanceCents: number;
  readonly minimumPaymentCents: number;
  balanceCents: number;
  totalInterestCents: number;
  totalPaidCents: number;
  paidOffMonthIndex: number | null;
}

interface MutableMonthAllocation {
  readonly startingBalanceCents: number;
  interestCents: number;
  minimumPaymentCents: number;
  extraPaymentCents: number;
}

/**
 * Computes one month of interest (`APR / 12`) using exact integer arithmetic
 * with half-up rounding in cents (`aprBps = 10000` means `100.00%`).
 */
export function calculateMonthlyInterestCents(
  balanceCents: number,
  aprBps: number,
): number {
  if (balanceCents <= 0 || aprBps <= 0) return 0;
  const numerator = BigInt(balanceCents) * BigInt(aprBps);
  return Number((numerator + 60_000n) / 120_000n);
}

/** Advances a `YYYY-MM` string by `offset` calendar months. */
export function addIsoMonths(startMonth: string, offset: number): string {
  const [yearStr, monthStr] = startMonth.split("-");
  const year = Number(yearStr);
  const month = Number(monthStr);
  const totalMonths = year * 12 + (month - 1) + offset;
  const nextYear = Math.floor(totalMonths / 12);
  const nextMonth = (totalMonths % 12) + 1;
  return `${String(nextYear).padStart(4, "0")}-${String(nextMonth).padStart(2, "0")}`;
}

function comparePriority(
  strategy: PayoffStrategy,
  a: MutableDebtState,
  b: MutableDebtState,
): number {
  if (strategy === "avalanche") {
    return (
      b.aprBps - a.aprBps ||
      a.balanceCents - b.balanceCents ||
      a.id.localeCompare(b.id)
    );
  }
  return (
    a.balanceCents - b.balanceCents ||
    b.aprBps - a.aprBps ||
    a.id.localeCompare(b.id)
  );
}

function recordPayoffIfZero(
  debt: MutableDebtState,
  month: string,
  monthIndex: number,
  payoffOrder: PayoffOrderItem[],
): void {
  if (debt.balanceCents === 0 && debt.paidOffMonthIndex === null) {
    debt.paidOffMonthIndex = monthIndex;
    payoffOrder.push({
      debtId: debt.id,
      debtName: debt.name,
      aprBps: debt.aprBps,
      startingBalanceCents: debt.startingBalanceCents,
      paidOffMonth: month,
      monthsToPayoff: monthIndex,
      totalInterestCents: debt.totalInterestCents,
      totalPaidCents: debt.totalPaidCents,
    });
  }
}

function simulateStrategy(
  activeDebts: ReadonlyArray<PayoffDebtInput>,
  strategy: PayoffStrategy,
  startMonth: string,
  monthlySurplusCents: number,
  windfallCents: number,
): PayoffStrategyResult {
  const warnings: string[] = [];
  if (monthlySurplusCents < 0) {
    warnings.push(
      `Monthly Surplus is negative (${formatCents(monthlySurplusCents)}); no extra Surplus is applied beyond minimum payments.`,
    );
  }

  if (activeDebts.length === 0) {
    return {
      strategy,
      debtFreeDate: startMonth,
      monthsToPayoff: 0,
      totalStartingBalanceCents: 0,
      totalInterestCents: 0,
      totalPaidCents: 0,
      payoffOrder: [],
      monthlySchedule: [],
      warnings,
    };
  }

  const states: MutableDebtState[] = activeDebts.map((d) => ({
    id: d.id,
    name: d.name,
    aprBps: d.aprBps,
    startingBalanceCents: d.balanceCents,
    minimumPaymentCents: d.minimumPaymentCents,
    balanceCents: d.balanceCents,
    totalInterestCents: 0,
    totalPaidCents: 0,
    paidOffMonthIndex: null,
  }));

  const totalStartingBalanceCents = states.reduce(
    (sum, d) => sum + d.startingBalanceCents,
    0,
  );
  const totalMinimumPoolCents = states.reduce(
    (sum, d) => sum + d.minimumPaymentCents,
    0,
  );
  const extraSurplusCents = Math.max(0, monthlySurplusCents);

  const payoffOrder: PayoffOrderItem[] = [];
  const monthlySchedule: PayoffMonthEntry[] = [];
  let totalInterestCents = 0;
  let totalPaidCents = 0;
  let debtFreeDate: string | null = null;
  let monthsToPayoff: number | null = null;

  for (let monthIndex = 1; monthIndex <= MAX_PAYOFF_MONTHS; monthIndex++) {
    const month = addIsoMonths(startMonth, monthIndex - 1);
    const activeThisMonth = states.filter((d) => d.balanceCents > 0);
    const monthStartingBalanceCents = activeThisMonth.reduce(
      (sum, d) => sum + d.balanceCents,
      0,
    );

    const monthAllocations = new Map<string, MutableMonthAllocation>();
    let monthInterestCents = 0;
    let monthMinimumPaymentsCents = 0;
    let monthExtraPaymentCents = 0;

    // 1. Accrue monthly interest (APR / 12)
    for (const debt of activeThisMonth) {
      const startingBalanceCents = debt.balanceCents;
      const interestCents = calculateMonthlyInterestCents(
        startingBalanceCents,
        debt.aprBps,
      );
      debt.balanceCents += interestCents;
      debt.totalInterestCents += interestCents;
      monthInterestCents += interestCents;
      monthAllocations.set(debt.id, {
        startingBalanceCents,
        interestCents,
        minimumPaymentCents: 0,
        extraPaymentCents: 0,
      });
    }

    // 2. Pay minimum payments first on all remaining active debts
    for (const debt of activeThisMonth) {
      const minPay = Math.min(debt.balanceCents, debt.minimumPaymentCents);
      debt.balanceCents -= minPay;
      debt.totalPaidCents += minPay;
      monthAllocations.get(debt.id)!.minimumPaymentCents = minPay;
      monthMinimumPaymentsCents += minPay;
      recordPayoffIfZero(debt, month, monthIndex, payoffOrder);
    }

    // 3. Roll freed minimums + monthly Surplus + optional Month-1 windfall to priority Debts
    const windfallThisMonth = monthIndex === 1 ? windfallCents : 0;
    let extraPool =
      totalMinimumPoolCents -
      monthMinimumPaymentsCents +
      extraSurplusCents +
      windfallThisMonth;

    if (extraPool > 0) {
      const priorityTargets = activeThisMonth
        .filter((d) => d.balanceCents > 0)
        .sort((a, b) => comparePriority(strategy, a, b));

      for (const target of priorityTargets) {
        if (extraPool <= 0) break;
        const extra = Math.min(target.balanceCents, extraPool);
        target.balanceCents -= extra;
        target.totalPaidCents += extra;
        monthAllocations.get(target.id)!.extraPaymentCents += extra;
        extraPool -= extra;
        monthExtraPaymentCents += extra;
        recordPayoffIfZero(target, month, monthIndex, payoffOrder);
      }
    }

    const monthTotalPaymentCents =
      monthMinimumPaymentsCents + monthExtraPaymentCents;
    const monthEndingBalanceCents = activeThisMonth.reduce(
      (sum, d) => sum + d.balanceCents,
      0,
    );

    totalInterestCents += monthInterestCents;
    totalPaidCents += monthTotalPaymentCents;

    const debtAllocations: PayoffDebtAllocation[] = activeThisMonth.map(
      (debt) => {
        const alloc = monthAllocations.get(debt.id)!;
        return {
          debtId: debt.id,
          debtName: debt.name,
          startingBalanceCents: alloc.startingBalanceCents,
          interestCents: alloc.interestCents,
          minimumPaymentCents: alloc.minimumPaymentCents,
          extraPaymentCents: alloc.extraPaymentCents,
          totalPaymentCents: alloc.minimumPaymentCents + alloc.extraPaymentCents,
          endingBalanceCents: debt.balanceCents,
          paidOff: debt.balanceCents === 0,
        };
      },
    );

    monthlySchedule.push({
      monthIndex,
      month,
      startingBalanceCents: monthStartingBalanceCents,
      interestCents: monthInterestCents,
      minimumPaymentsCents: monthMinimumPaymentsCents,
      extraPaymentCents: monthExtraPaymentCents,
      totalPaymentCents: monthTotalPaymentCents,
      endingBalanceCents: monthEndingBalanceCents,
      debts: debtAllocations,
    });

    if (monthEndingBalanceCents === 0) {
      debtFreeDate = month;
      monthsToPayoff = monthIndex;
      break;
    }

    const stillRemaining = states.filter((d) => d.balanceCents > 0);
    const allNonDecreasing = stillRemaining.every(
      (d) =>
        d.balanceCents >= monthAllocations.get(d.id)!.startingBalanceCents,
    );
    if ((monthIndex > 1 || windfallCents === 0) && allNonDecreasing) {
      warnings.push(
        "Minimum payments and Surplus are insufficient to cover monthly interest; Debt balance cannot reach $0.",
      );
      break;
    }

    if (monthIndex === MAX_PAYOFF_MONTHS) {
      if (monthEndingBalanceCents >= monthStartingBalanceCents) {
        warnings.push(
          "Minimum payments and Surplus are insufficient to cover monthly interest; Debt balance cannot reach $0.",
        );
      } else {
        warnings.push(
          `Payoff Plan exceeds ${MAX_PAYOFF_MONTHS} months without reaching a zero balance.`,
        );
      }
    }
  }

  return {
    strategy,
    debtFreeDate,
    monthsToPayoff,
    totalStartingBalanceCents,
    totalInterestCents,
    totalPaidCents,
    payoffOrder,
    monthlySchedule,
    warnings,
  };
}

function toSummary(result: PayoffStrategyResult): PayoffStrategySummary {
  return {
    strategy: result.strategy,
    debtFreeDate: result.debtFreeDate,
    monthsToPayoff: result.monthsToPayoff,
    totalStartingBalanceCents: result.totalStartingBalanceCents,
    totalInterestCents: result.totalInterestCents,
    totalPaidCents: result.totalPaidCents,
    payoffOrder: result.payoffOrder,
    warnings: result.warnings,
  };
}

/**
 * Simulates a full Payoff Plan for both Avalanche and Snowball strategies
 * using pure integer-cent and basis-point arithmetic.
 */
export function calculatePayoffPlan(
  input: CalculatePayoffPlanInput,
): PayoffPlan {
  const strategy: PayoffStrategy = input.strategy ?? "avalanche";
  const windfallCents = Math.max(0, input.windfallCents ?? 0);
  const activeDebts = input.debts.filter(
    (d) => (d.status ?? "active") === "active" && d.balanceCents > 0,
  );

  const avalancheResult = simulateStrategy(
    activeDebts,
    "avalanche",
    input.month,
    input.monthlySurplusCents,
    windfallCents,
  );
  const snowballResult = simulateStrategy(
    activeDebts,
    "snowball",
    input.month,
    input.monthlySurplusCents,
    windfallCents,
  );

  const selected = strategy === "avalanche" ? avalancheResult : snowballResult;
  const totalDebtBalanceCents = activeDebts.reduce(
    (sum, d) => sum + d.balanceCents,
    0,
  );
  const totalMinimumPaymentsCents = activeDebts.reduce(
    (sum, d) => sum + d.minimumPaymentCents,
    0,
  );

  const bothConverged =
    avalancheResult.debtFreeDate !== null &&
    snowballResult.debtFreeDate !== null;
  const interestSavedByAvalancheCents = bothConverged
    ? snowballResult.totalInterestCents - avalancheResult.totalInterestCents
    : 0;
  const monthsSavedByAvalanche =
    avalancheResult.monthsToPayoff !== null &&
    snowballResult.monthsToPayoff !== null
      ? snowballResult.monthsToPayoff - avalancheResult.monthsToPayoff
      : null;

  const comparison: PayoffComparison = {
    avalanche: toSummary(avalancheResult),
    snowball: toSummary(snowballResult),
    interestSavedByAvalancheCents,
    monthsSavedByAvalanche,
  };

  return {
    strategy,
    month: input.month,
    monthlySurplusCents: input.monthlySurplusCents,
    windfallCents,
    activeDebtCount: activeDebts.length,
    totalDebtBalanceCents,
    totalMinimumPaymentsCents,
    debtFreeDate: selected.debtFreeDate,
    monthsToPayoff: selected.monthsToPayoff,
    totalInterestCents: selected.totalInterestCents,
    totalPaidCents: selected.totalPaidCents,
    payoffOrder: selected.payoffOrder,
    monthlySchedule: selected.monthlySchedule,
    warnings: selected.warnings,
    comparison,
  };
}

/**
 * Aggregates historical Debt balance snapshots into a time-ordered total-debt
 * series, per-Debt histories, and paid-off milestones.
 */
export function buildDebtProgress(
  debts: ReadonlyArray<Debt>,
  snapshots: ReadonlyArray<DebtBalanceSnapshot>,
): DebtProgress {
  const orderedSnapshots = [...snapshots].sort((a, b) =>
    a.recordedAt.localeCompare(b.recordedAt),
  );
  const debtById = new Map(debts.map((d) => [d.id, d]));
  const snapshotsByDebt = new Map<string, DebtBalanceSnapshot[]>();
  for (const debt of debts) {
    snapshotsByDebt.set(debt.id, []);
  }
  for (const snap of orderedSnapshots) {
    const list = snapshotsByDebt.get(snap.debtId);
    if (list) {
      list.push(snap);
    }
  }

  const series: DebtProgressPoint[] = [];
  const latestByDebt = new Map<string, number>();

  let i = 0;
  while (i < orderedSnapshots.length) {
    const recordedAt = orderedSnapshots[i]!.recordedAt;
    while (
      i < orderedSnapshots.length &&
      orderedSnapshots[i]!.recordedAt === recordedAt
    ) {
      const snap = orderedSnapshots[i]!;
      if (debtById.has(snap.debtId)) {
        latestByDebt.set(snap.debtId, snap.balanceCents);
      }
      i += 1;
    }

    const pointDebts: DebtProgressDebtPoint[] = [];
    let totalBalanceCents = 0;
    for (const debt of debts) {
      const bal = latestByDebt.get(debt.id);
      if (bal === undefined) continue;
      totalBalanceCents += bal;
      pointDebts.push({
        debtId: debt.id,
        debtName: debt.name,
        balanceCents: bal,
      });
    }

    series.push({
      recordedAt,
      totalBalanceCents,
      debts: pointDebts,
    });
  }

  const debtSummaries: DebtProgressSeriesDebt[] = debts.map((debt) => {
    const debtSnapshots = snapshotsByDebt.get(debt.id) ?? [];
    const startingBalanceCents =
      debtSnapshots[0]?.balanceCents ?? debt.balanceCents;
    const paidDownCents = Math.max(0, startingBalanceCents - debt.balanceCents);
    return {
      debtId: debt.id,
      debtName: debt.name,
      status: debt.status,
      paidOffAt: debt.paidOffAt,
      startingBalanceCents,
      currentBalanceCents: debt.balanceCents,
      paidDownCents,
      snapshots: debtSnapshots,
    };
  });
  const startingByDebtId = new Map(
    debtSummaries.map((s) => [s.debtId, s.startingBalanceCents]),
  );

  const milestones: DebtMilestone[] = debts
    .filter(
      (d): d is Debt & { readonly paidOffAt: string } =>
        d.status === "paid_off" && d.paidOffAt !== null,
    )
    .map((d) => ({
      debtId: d.id,
      debtName: d.name,
      startingBalanceCents: startingByDebtId.get(d.id) ?? d.balanceCents,
      paidOffAt: d.paidOffAt,
      createdAt: d.createdAt,
    }))
    .sort(
      (a, b) =>
        b.paidOffAt.localeCompare(a.paidOffAt) ||
        b.createdAt.localeCompare(a.createdAt),
    );

  const currentTotalBalanceCents = debts
    .filter((d) => d.status === "active")
    .reduce((sum, d) => sum + d.balanceCents, 0);
  const peakTotalBalanceCents = series.reduce(
    (max, p) => Math.max(max, p.totalBalanceCents),
    currentTotalBalanceCents,
  );

  return {
    currentTotalBalanceCents,
    peakTotalBalanceCents,
    series,
    debts: debtSummaries,
    milestones,
  };
}

/**
 * Clamps a Debt's nominal `dueDay` (1..31) to the last calendar day of `month` (`YYYY-MM`).
 */
export function clampDueDayToMonth(dueDay: number, month: string): number {
  const [yearStr, monthStr] = month.split("-");
  const year = Number(yearStr);
  const monthNum = Number(monthStr);
  const daysInMonth = new Date(Date.UTC(year, monthNum, 0)).getUTCDate();
  return Math.min(dueDay, daysInMonth);
}

function isoDateToUtcDays(isoDate: string): number {
  const [y, m, d] = isoDate.split("-").map(Number);
  return Date.UTC(y!, m! - 1, d!) / 86_400_000;
}

/**
 * Computes due-date reminder status for an active Debt in `targetMonth` relative
 * to the current UTC date (`currentMonth` + `currentDay`), including cross-month
 * `due_soon` windows (0..5 days before due date).
 */
export function computeDueDateStatus(params: {
  readonly targetMonth: string;
  readonly currentMonth: string;
  readonly currentDay: number;
  readonly effectiveDueDay: number;
  readonly isPaid: boolean;
}): DueDateStatus {
  if (params.isPaid) return "paid";
  const dueDate = `${params.targetMonth}-${String(params.effectiveDueDay).padStart(2, "0")}`;
  const asOfDate = `${params.currentMonth}-${String(params.currentDay).padStart(2, "0")}`;
  const daysUntilDue = isoDateToUtcDays(dueDate) - isoDateToUtcDays(asOfDate);
  if (daysUntilDue < 0) return "overdue";
  if (daysUntilDue <= 5) return "due_soon";
  return "upcoming";
}

/**
 * Builds a `DebtDueDateItem` for an active Debt in `targetMonth`.
 */
export function buildDebtDueDateItem(params: {
  readonly debt: Debt;
  readonly targetMonth: string;
  readonly currentMonth: string;
  readonly currentDay: number;
  readonly transferPaidCents: number;
  readonly markedPaidAt: string | null;
}): DebtDueDateItem {
  const { debt, targetMonth, currentMonth, currentDay, transferPaidCents, markedPaidAt } =
    params;
  const effectiveDueDay = clampDueDayToMonth(debt.dueDay, targetMonth);
  const dueDate = `${targetMonth}-${String(effectiveDueDay).padStart(2, "0")}`;
  const isTransferPaid =
    debt.accountId !== null &&
    transferPaidCents > 0 &&
    transferPaidCents >= debt.minimumPaymentCents;
  const isManualPaid = markedPaidAt !== null;
  const paidSource: DebtDueDatePaymentSource | null = isTransferPaid
    ? "transfer"
    : isManualPaid
      ? "manual"
      : null;
  const status = computeDueDateStatus({
    targetMonth,
    currentMonth,
    currentDay,
    effectiveDueDay,
    isPaid: isTransferPaid || isManualPaid,
  });

  return {
    debtId: debt.id,
    debtName: debt.name,
    accountId: debt.accountId,
    balanceCents: debt.balanceCents,
    minimumPaymentCents: debt.minimumPaymentCents,
    dueDay: debt.dueDay,
    effectiveDueDay,
    dueDate,
    status,
    paidSource,
    transferPaidCents,
    markedPaidAt,
  };
}
