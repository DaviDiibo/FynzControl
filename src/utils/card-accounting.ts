import type { CreditCard } from '../store/cards-store';
import type { Transaction } from '../store/transactions-store';
import type { PersonalDebt, ThirdPartyCardCharge } from '../store/debts-store';
import { toDeterministicUuid } from '../lib/sync-adapters';
import {
  getExpenseBillingPeriod,
  getCardPaymentBillingPeriod,
  type BillingPeriod,
} from './date-helpers';

export type CardBillingStatementParams = {
  card: CreditCard;
  transactions: Transaction[];
  personalDebts: PersonalDebt[];
  thirdPartyCharges: ThirdPartyCardCharge[];
  referenceDate?: Date;
};

export type PersonalDebtEffectiveValues = {
  effectivePaidInstallments: number;
  effectiveRemainingAmount: number;
  currentPeriodQuota: number;
};

export type CardBillingStatementResult = {
  cardCurrentMonthDebt: number; // Monto a pagar este mes después de restar pagos
  rawMonthDue: number; // Monto total facturado en el mes antes de pagos
  personalMonthDue: number; // Porción propia facturada este mes
  thirdPartyMonthDue: number; // Porción de terceros facturada este mes
  cardPayments: number; // Pagos registrados a la tarjeta en este ciclo
  cardTotalDebt: number; // Deuda total consolidada diferida
  rawTotalDebt: number; // Deuda total consolidada diferida antes de pagos
  isStatementPaid: boolean; // Si la factura del mes está saldada
  cycleTransactions: Transaction[]; // Transacciones directas del ciclo
  cycleTransactionsTotal: number; // Suma monetaria de transacciones directas del ciclo
  currentCycleTransactions: number; // Alias retrocompatible con el total monetario del ciclo
  linkedPersonalDebts: PersonalDebt[]; // Deudas personales vinculadas
  linkedThirdPartyCharges: ThirdPartyCardCharge[]; // Cargos de terceros en ciclo
  activeStatementYear: number; // Año del ciclo de facturación activo
  activeStatementMonth: number; // Mes (0..11) del ciclo de facturación activo
  personalDebtEffectiveMap: Record<string, PersonalDebtEffectiveValues>; // Proyección efectiva por deuda personal
};

const safeToDeterministicUuid = (id: string): string => {
  try {
    return toDeterministicUuid(id).toLowerCase();
  } catch {
    return id.trim().toLowerCase();
  }
};

const isSameCardId = (a?: string | null, b?: string | null): boolean => {
  if (!a || !b) return false;
  if (a === b) return true;
  return safeToDeterministicUuid(a) === safeToDeterministicUuid(b);
};

const roundCurrency = (value: number): number => {
  if (!Number.isFinite(value)) return 0;
  const rounded = Math.round(value * 100) / 100;
  return Math.abs(rounded) < 0.01 ? 0 : rounded;
};

const roundNonNegativeCurrency = (value: number): number => {
  const rounded = roundCurrency(value);
  return rounded < 0.01 ? 0 : rounded;
};

const compareBillingPeriods = (a: BillingPeriod, b: BillingPeriod): number =>
  (a.year - b.year) * 12 + (a.month - b.month);

const isSameBillingPeriod = (a: BillingPeriod, b: BillingPeriod): boolean =>
  a.year === b.year && a.month === b.month;

const shiftBillingPeriod = (
  period: BillingPeriod,
  deltaMonths: number
): BillingPeriod => {
  const totalMonths = period.year * 12 + period.month + deltaMonths;
  const year = Math.floor(totalMonths / 12);
  const month = ((totalMonths % 12) + 12) % 12;
  return { year, month };
};

const isValidDateInput = (
  value?: string | Date
): value is string | Date => {
  if (!value) return false;
  if (value instanceof Date) return !isNaN(value.getTime());
  const trimmed = value.trim();
  if (!trimmed) return false;
  const dateOnlyMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (dateOnlyMatch) {
    const year = parseInt(dateOnlyMatch[1], 10);
    const month = parseInt(dateOnlyMatch[2], 10) - 1;
    const day = parseInt(dateOnlyMatch[3], 10);
    const dt = new Date(year, month, day);
    return !isNaN(dt.getTime());
  }
  return !isNaN(new Date(trimmed).getTime());
};

const computeStatementForPeriod = (
  params: CardBillingStatementParams,
  targetPeriod: BillingPeriod
): CardBillingStatementResult => {
  const { card, transactions, personalDebts, thirdPartyCharges } = params;
  const cardClosingDay = card.closingDay ?? card.cutOffDay ?? 20;
  const cardPaymentDay = card.paymentDay ?? card.cutOffDay ?? 5;
  const cardNameLower = (card.name ?? '').toLowerCase().trim();

  const isMatchingCardName = (nameToCheck?: string): boolean => {
    if (!nameToCheck || !cardNameLower) return false;
    return nameToCheck.toLowerCase().trim() === cardNameLower;
  };

  // 1. Deudas personales vinculadas a la tarjeta (proyección determinista por ciclos)
  const linkedPersonalDebts: PersonalDebt[] = [];
  const personalDebtEffectiveMap: Record<string, PersonalDebtEffectiveValues> = {};
  let personalMonthDue = 0;
  let personalTotalRemaining = 0;

  for (const d of personalDebts) {
    if (d.deletedAt) continue;

    const isMatchingCard =
      isSameCardId(d.cardId, card.id) ||
      isSameCardId(d.creditCardId, card.id) ||
      Boolean(
        cardNameLower &&
          ((d.category === 'credit_card' &&
            d.entity &&
            d.entity.toLowerCase().includes(cardNameLower)) ||
            (d.title && d.title.toLowerCase().includes(cardNameLower)))
      );

    if (!isMatchingCard || d.settled || (d.remainingAmount ?? 0) <= 0) continue;

    const totalInstallments = d.totalInstallments ?? 0;
    const monthlyPayment = d.monthlyPayment ?? 0;
    const rawRemaining = d.remainingAmount ?? 0;

    if (totalInstallments > 0 && monthlyPayment > 0) {
      const firstPeriod = isValidDateInput(d.createdAt)
        ? getExpenseBillingPeriod(d.createdAt, cardClosingDay)
        : targetPeriod;
      const diffMonths = compareBillingPeriods(targetPeriod, firstPeriod);

      if (diffMonths < 0) {
        const effectivePaid = Math.min(
          totalInstallments,
          Math.max(0, d.paidInstallments ?? 0)
        );
        const effectiveRemaining = roundNonNegativeCurrency(rawRemaining);

        if (effectiveRemaining > 0) {
          linkedPersonalDebts.push(d);
          personalTotalRemaining += effectiveRemaining;
          personalDebtEffectiveMap[d.id] = {
            effectivePaidInstallments: effectivePaid,
            effectiveRemainingAmount: effectiveRemaining,
            currentPeriodQuota: 0,
          };
        }
        continue;
      }

      const basePaid =
        d.initialPaidInstallments ??
        (d.isPreexisting ? (d.paidInstallments ?? 0) : 0);
      const effectivePaidBeforeTarget = Math.min(
        totalInstallments,
        Math.max(d.paidInstallments ?? 0, basePaid + diffMonths)
      );

      if (effectivePaidBeforeTarget >= totalInstallments) {
        personalDebtEffectiveMap[d.id] = {
          effectivePaidInstallments: totalInstallments,
          effectiveRemainingAmount: 0,
          currentPeriodQuota: 0,
        };
        continue;
      }

      const remainingInstallments = totalInstallments - effectivePaidBeforeTarget;
      const projectedRemaining = roundNonNegativeCurrency(
        remainingInstallments * monthlyPayment
      );
      const effectiveRemaining = roundNonNegativeCurrency(
        Math.min(rawRemaining, projectedRemaining)
      );

      if (effectiveRemaining <= 0) {
        personalDebtEffectiveMap[d.id] = {
          effectivePaidInstallments: totalInstallments,
          effectiveRemainingAmount: 0,
          currentPeriodQuota: 0,
        };
        continue;
      }

      const currentPeriodQuota = roundNonNegativeCurrency(
        Math.min(effectiveRemaining, monthlyPayment)
      );

      linkedPersonalDebts.push(d);
      personalMonthDue += currentPeriodQuota;
      personalTotalRemaining += effectiveRemaining;
      personalDebtEffectiveMap[d.id] = {
        effectivePaidInstallments: effectivePaidBeforeTarget,
        effectiveRemainingAmount: effectiveRemaining,
        currentPeriodQuota,
      };
    } else {
      const effectiveRemaining = roundNonNegativeCurrency(rawRemaining);
      if (effectiveRemaining <= 0) continue;

      const currentPeriodQuota =
        d.cardPaymentType === 'full_statement'
          ? effectiveRemaining
          : monthlyPayment > 0
          ? roundNonNegativeCurrency(Math.min(effectiveRemaining, monthlyPayment))
          : effectiveRemaining;

      linkedPersonalDebts.push(d);
      personalMonthDue += currentPeriodQuota;
      personalTotalRemaining += effectiveRemaining;
      personalDebtEffectiveMap[d.id] = {
        effectivePaidInstallments: Math.max(0, d.paidInstallments ?? 0),
        effectiveRemainingAmount: effectiveRemaining,
        currentPeriodQuota,
      };
    }
  }

  personalMonthDue = roundNonNegativeCurrency(personalMonthDue);
  personalTotalRemaining = roundNonNegativeCurrency(personalTotalRemaining);

  // 2. Cargos de terceros vinculados a la tarjeta
  const linkedThirdPartyCharges: ThirdPartyCardCharge[] = [];
  let thirdPartyMonthDue = 0;
  let thirdPartyTotalRemaining = 0;

  for (const c of thirdPartyCharges) {
    if (c.deletedAt) continue;

    const isMatchingCard =
      isSameCardId(c.cardId, card.id) || isMatchingCardName(c.cardName);
    if (!isMatchingCard) continue;

    const count = c.installmentsCount ?? 1;
    const isSettled = Boolean(c.settled) || (c.remainingAmount ?? 0) <= 0;

    if (isSettled) {
      const retentionRefDate =
        count <= 1 ? c.date : c.settledAt || c.lastPaymentDate || c.date;

      if (
        !isValidDateInput(retentionRefDate) ||
        !isSameBillingPeriod(
          getExpenseBillingPeriod(retentionRefDate, cardClosingDay),
          targetPeriod
        )
      ) {
        continue;
      }

      linkedThirdPartyCharges.push(c);

      const retainedQuota =
        c.currentPeriodPaidAmount && c.currentPeriodPaidAmount > 0
          ? c.currentPeriodPaidAmount
          : count <= 1
          ? (c.totalAmount || c.amount || 0)
          : (c.monthlyInstallmentAmount || c.totalAmount || c.amount || 0);

      thirdPartyMonthDue += roundNonNegativeCurrency(retainedQuota);
    } else {
      linkedThirdPartyCharges.push(c);

      const rem = roundNonNegativeCurrency(c.remainingAmount ?? 0);
      thirdPartyTotalRemaining += rem;

      const isFutureForTarget =
        isValidDateInput(c.date) &&
        compareBillingPeriods(
          getExpenseBillingPeriod(c.date, cardClosingDay),
          targetPeriod
        ) > 0;

      if (!isFutureForTarget) {
        const normalQuota =
          count <= 1
            ? (c.totalAmount || c.amount || rem)
            : c.monthlyInstallmentAmount && c.monthlyInstallmentAmount > 0
            ? c.monthlyInstallmentAmount
            : (c.totalAmount || c.amount || rem) / count;
        thirdPartyMonthDue += roundNonNegativeCurrency(normalQuota);
      }
    }
  }

  thirdPartyMonthDue = roundNonNegativeCurrency(thirdPartyMonthDue);
  thirdPartyTotalRemaining = roundNonNegativeCurrency(thirdPartyTotalRemaining);

  // 3. Compras directas de la tarjeta y cómputo de cuotas/deuda diferida
  const cycleTransactions: Transaction[] = [];
  let cycleTransactionsTotal = 0;
  let directInstallmentsRemainingTotal = 0;

  for (const t of transactions) {
    if (t.type !== 'expense') continue;
    if (t.paymentMethod !== 'credit_card') continue;
    const isMatchingCard =
      isSameCardId(t.cardId, card.id) || isMatchingCardName(t.cardName);
    if (!isMatchingCard) continue;
    if (t.relatedDebtId || t.relatedChargeId || t.relatedLoanId) continue;
    if (!isValidDateInput(t.date)) continue;

    const firstBillPeriod = getExpenseBillingPeriod(t.date, cardClosingDay);
    const monthsDiff = compareBillingPeriods(targetPeriod, firstBillPeriod);
    const amount = t.amount ?? 0;

    if (t.installmentsCount && t.installmentsCount > 1) {
      const quota = Math.round((amount / t.installmentsCount) * 100) / 100;

      // Cuota activa exigible en targetPeriod
      if (monthsDiff >= 0 && monthsDiff < t.installmentsCount) {
        cycleTransactions.push(t);
        cycleTransactionsTotal += quota;
      }

      // Deuda diferida remanente de la transacción
      if (monthsDiff < 0) {
        directInstallmentsRemainingTotal += amount;
      } else if (monthsDiff < t.installmentsCount) {
        const remaining = (t.installmentsCount - monthsDiff) * quota;
        directInstallmentsRemainingTotal += remaining;
      }
      // Si monthsDiff >= t.installmentsCount: $0 (extinguida)
    } else {
      // Sin cuotas (!t.installmentsCount || t.installmentsCount <= 1)
      if (monthsDiff === 0) {
        cycleTransactions.push(t);
        cycleTransactionsTotal += amount;
        directInstallmentsRemainingTotal += amount;
      } else if (monthsDiff < 0) {
        // Compra post-corte diferida a un ciclo posterior a targetPeriod
        directInstallmentsRemainingTotal += amount;
      }
      // Si monthsDiff > 0: $0
    }
  }

  cycleTransactionsTotal = roundNonNegativeCurrency(cycleTransactionsTotal);
  directInstallmentsRemainingTotal = roundNonNegativeCurrency(
    directInstallmentsRemainingTotal
  );

  // 4. Pagos registrados a la tarjeta filtrados estrictamente por ciclo de pago
  let cardPayments = 0;
  let futureCardPayments = 0;

  for (const t of transactions) {
    if (t.type !== 'card_payment') continue;
    const isMatchingCard =
      isSameCardId(t.cardId, card.id) || isMatchingCardName(t.cardName);
    if (!isMatchingCard) continue;
    if (!isValidDateInput(t.date)) continue;

    const paymentPeriod = getCardPaymentBillingPeriod(
      t.date,
      cardClosingDay,
      cardPaymentDay
    );
    const periodDiff = compareBillingPeriods(paymentPeriod, targetPeriod);
    const paymentAmount = t.amount ?? 0;

    if (periodDiff === 0) {
      cardPayments += paymentAmount;
    } else if (periodDiff > 0) {
      futureCardPayments += paymentAmount;
    }
  }

  cardPayments = roundNonNegativeCurrency(cardPayments);
  futureCardPayments = roundNonNegativeCurrency(futureCardPayments);

  // 5. Consolidación contable bruta y neta
  const rawMonthDue = roundNonNegativeCurrency(
    personalMonthDue + thirdPartyMonthDue + cycleTransactionsTotal
  );
  const cardCurrentMonthDebt = roundNonNegativeCurrency(
    rawMonthDue - cardPayments
  );

  const rawTotalDebt = roundNonNegativeCurrency(
    personalTotalRemaining +
      thirdPartyTotalRemaining +
      directInstallmentsRemainingTotal
  );
  const cardTotalDebt = roundNonNegativeCurrency(
    rawTotalDebt - cardPayments - futureCardPayments
  );
  const isStatementPaid = cardCurrentMonthDebt === 0;

  return {
    cardCurrentMonthDebt,
    rawMonthDue,
    personalMonthDue,
    thirdPartyMonthDue,
    cardPayments,
    cardTotalDebt,
    rawTotalDebt,
    isStatementPaid,
    cycleTransactions,
    cycleTransactionsTotal,
    currentCycleTransactions: cycleTransactionsTotal,
    linkedPersonalDebts,
    linkedThirdPartyCharges,
    activeStatementYear: targetPeriod.year,
    activeStatementMonth: targetPeriod.month,
    personalDebtEffectiveMap,
  };
};

/**
 * Función contable pura y determinista para liquidación de tarjetas de crédito.
 * Single Source of Truth para compromisos mensuales y deuda total diferida.
 */
export const computeCardBillingStatement = (
  params: CardBillingStatementParams
): CardBillingStatementResult => {
  const referenceDate = params.referenceDate ?? new Date();
  const basePeriod: BillingPeriod = {
    year: referenceDate.getFullYear(),
    month: referenceDate.getMonth(),
  };

  const cardClosingDay = params.card.closingDay ?? params.card.cutOffDay ?? 20;
  const cardPaymentDay = params.card.paymentDay ?? params.card.cutOffDay ?? 5;
  const refDay = referenceDate.getDate();
  const maxDaysInRefMonth = new Date(
    basePeriod.year,
    basePeriod.month + 1,
    0
  ).getDate();
  const effectivePaymentDay = Math.min(
    Math.max(1, cardPaymentDay),
    maxDaysInRefMonth
  );

  if (cardPaymentDay <= cardClosingDay && refDay <= effectivePaymentDay) {
    const prevPeriod = shiftBillingPeriod(basePeriod, -1);
    const prevStatement = computeStatementForPeriod(
      { ...params, referenceDate },
      prevPeriod
    );

    if (prevStatement.cardCurrentMonthDebt > 0) {
      return prevStatement;
    }
  }

  return computeStatementForPeriod({ ...params, referenceDate }, basePeriod);
};
