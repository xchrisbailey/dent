import type {
  BudgetAnomalies,
  BudgetUnusualTransaction,
  Category,
  MonthlyBudget,
  MonthlyBudgetCategory,
  Transaction,
} from "./schemas.ts";

export interface BudgetTemplateCategoryRecord {
  readonly categoryId: string;
  readonly limitCents: number;
  readonly isBuffer: boolean;
}

export interface BudgetCategoryOverrideRecord {
  readonly categoryId: string;
  readonly limitCents: number;
}

export interface CalculateMonthlyBudgetInput {
  readonly month: string;
  readonly defaultExpectedIncomeCents: number;
  readonly overrideExpectedIncomeCents: number | null;
  readonly categories: ReadonlyArray<Category>;
  readonly templateCategories: ReadonlyArray<BudgetTemplateCategoryRecord>;
  readonly categoryOverrides: ReadonlyArray<BudgetCategoryOverrideRecord>;
  readonly transactions: ReadonlyArray<Transaction>;
  readonly minimumDebtPaymentsCents?: number;
}

function normalizeZero(value: number): number {
  return value === 0 ? 0 : value;
}

/**
 * Computes a complete monthly cash-flow Budget and Surplus snapshot using
 * pure integer-cents arithmetic.
 */
export function calculateMonthlyBudget(
  input: CalculateMonthlyBudgetInput,
): MonthlyBudget {
  const {
    month,
    defaultExpectedIncomeCents,
    overrideExpectedIncomeCents,
    categories,
    templateCategories,
    categoryOverrides,
    transactions,
  } = input;
  const minimumDebtPaymentsCents = input.minimumDebtPaymentsCents ?? 0;

  const templateByCatId = new Map(
    templateCategories.map((tc) => [tc.categoryId, tc]),
  );
  const overrideByCatId = new Map(
    categoryOverrides.map((oc) => [oc.categoryId, oc.limitCents]),
  );
  const knownCategoryIds = new Set(categories.map((c) => c.id));

  let actualIncomeCents = 0;
  let uncategorizedSpendingRaw = 0;
  let uncategorizedTransactionCount = 0;
  let positiveSpendingCount = 0;
  let positiveSpendingCents = 0;
  let negativeIncomeCount = 0;
  let negativeIncomeCents = 0;
  let transferCount = 0;
  const unusualSignTransactions: BudgetUnusualTransaction[] = [];

  const spentRawByCatId = new Map<string, number>();
  const txCountByCatId = new Map<string, number>();

  for (const tx of transactions) {
    if (!tx.date.startsWith(month)) continue;

    if (tx.kind === "transfer") {
      transferCount += 1;
      continue;
    }

    if (tx.kind === "income") {
      actualIncomeCents += tx.amountCents;
      if (tx.amountCents < 0) {
        negativeIncomeCount += 1;
        negativeIncomeCents += tx.amountCents;
        unusualSignTransactions.push({
          id: tx.id,
          date: tx.date,
          merchant: tx.merchant,
          amountCents: tx.amountCents,
          kind: tx.kind,
        });
      }
      continue;
    }

    // kind === "spending"
    if (tx.amountCents > 0) {
      positiveSpendingCount += 1;
      positiveSpendingCents += tx.amountCents;
      unusualSignTransactions.push({
        id: tx.id,
        date: tx.date,
        merchant: tx.merchant,
        amountCents: tx.amountCents,
        kind: tx.kind,
      });
    }

    if (tx.categoryId === null || !knownCategoryIds.has(tx.categoryId)) {
      uncategorizedSpendingRaw += tx.amountCents;
      uncategorizedTransactionCount += 1;
      continue;
    }

    spentRawByCatId.set(
      tx.categoryId,
      (spentRawByCatId.get(tx.categoryId) ?? 0) + tx.amountCents,
    );
    txCountByCatId.set(
      tx.categoryId,
      (txCountByCatId.get(tx.categoryId) ?? 0) + 1,
    );
  }

  const uncategorizedSpendingCents = normalizeZero(-uncategorizedSpendingRaw);

  let totalCategoryBudgetsCents = 0;
  let normalCategoryActualSpentCents = 0;
  let bufferHoldbackCents = 0;

  const categoryRows: MonthlyBudgetCategory[] = [];
  for (const cat of categories) {
    const template = templateByCatId.get(cat.id);
    const defaultLimitCents = template?.limitCents ?? 0;
    const isBuffer = template?.isBuffer ?? false;
    const overrideLimitCents = overrideByCatId.get(cat.id) ?? null;
    const isOverridden = overrideLimitCents !== null;
    const effectiveLimitCents = overrideLimitCents ?? defaultLimitCents;

    const spentRaw = spentRawByCatId.get(cat.id) ?? 0;
    const actualSpentCents = normalizeZero(-spentRaw);
    const transactionCount = txCountByCatId.get(cat.id) ?? 0;

    // Exclude archived categories unless they have a template setting, override, or spending this month.
    if (
      cat.archivedAt !== null &&
      defaultLimitCents === 0 &&
      !isBuffer &&
      !isOverridden &&
      transactionCount === 0
    ) {
      continue;
    }

    const remainingCents = Math.max(0, effectiveLimitCents - actualSpentCents);
    const overspentCents = Math.max(0, actualSpentCents - effectiveLimitCents);
    const effectiveHoldbackCents = isBuffer
      ? Math.max(effectiveLimitCents, actualSpentCents)
      : 0;

    totalCategoryBudgetsCents += effectiveLimitCents;
    if (isBuffer) {
      bufferHoldbackCents += effectiveHoldbackCents;
    } else {
      normalCategoryActualSpentCents += actualSpentCents;
    }

    categoryRows.push({
      categoryId: cat.id,
      categoryName: cat.name,
      archivedAt: cat.archivedAt,
      defaultLimitCents,
      overrideLimitCents,
      effectiveLimitCents,
      isOverridden,
      isBuffer,
      actualSpentCents,
      remainingCents,
      overspentCents,
      effectiveHoldbackCents,
      transactionCount,
    });
  }

  const isExpectedIncomeOverridden = overrideExpectedIncomeCents !== null;
  const effectiveExpectedIncomeCents =
    overrideExpectedIncomeCents ?? defaultExpectedIncomeCents;

  const plannedSurplusCents = normalizeZero(
    effectiveExpectedIncomeCents -
      totalCategoryBudgetsCents -
      minimumDebtPaymentsCents,
  );
  const actualSurplusCents = normalizeZero(
    actualIncomeCents -
      normalCategoryActualSpentCents -
      uncategorizedSpendingCents -
      bufferHoldbackCents -
      minimumDebtPaymentsCents,
  );
  const surplusVarianceCents = normalizeZero(
    actualSurplusCents - plannedSurplusCents,
  );
  const incomeVarianceCents = normalizeZero(
    actualIncomeCents - effectiveExpectedIncomeCents,
  );

  const anomalies: BudgetAnomalies = {
    uncategorizedSpendingCents,
    uncategorizedTransactionCount,
    incomeVarianceCents,
    positiveSpendingCount,
    positiveSpendingCents,
    negativeIncomeCount,
    negativeIncomeCents,
    unusualSignTransactions,
  };

  return {
    month,
    defaultExpectedIncomeCents,
    overrideExpectedIncomeCents,
    effectiveExpectedIncomeCents,
    isExpectedIncomeOverridden,
    actualIncomeCents: normalizeZero(actualIncomeCents),
    totalCategoryBudgetsCents: normalizeZero(totalCategoryBudgetsCents),
    normalCategoryActualSpentCents: normalizeZero(normalCategoryActualSpentCents),
    uncategorizedSpendingCents,
    bufferHoldbackCents: normalizeZero(bufferHoldbackCents),
    minimumDebtPaymentsCents: normalizeZero(minimumDebtPaymentsCents),
    plannedSurplusCents,
    actualSurplusCents,
    surplusVarianceCents,
    transferCount,
    categories: categoryRows,
    anomalies,
  };
}
