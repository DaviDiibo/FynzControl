import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { Ionicons } from '@expo/vector-icons';
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES } from '../constants/categories';
import {
  useDebtsStore,
  type ThirdPartyCardCharge,
  type ThirdPartyChargeAllocation,
} from './debts-store';
import { useCardsStore, type Bank, type CreditCard } from './cards-store';
import { safeStorage } from './safe-storage';
import { toDeterministicUuid } from '../lib/sync-adapters';

export type TransactionSyncHandlers = {
  onTransactionAdded?: () => void;
  onTransactionDeleted?: (id: string) => void;
};

let syncHandlers: TransactionSyncHandlers = {};

export const setTransactionSyncHandlers = (handlers: TransactionSyncHandlers): void => {
  syncHandlers = handlers;
};

const safeToDeterministicUuid = (id: string): string => {
  try {
    return toDeterministicUuid(id).toLowerCase();
  } catch {
    return id.trim().toLowerCase();
  }
};

const isSameId = (a?: string | null, b?: string | null): boolean => {
  if (!a || !b) return false;
  if (a === b) return true;
  return safeToDeterministicUuid(a) === safeToDeterministicUuid(b);
};

const isSameBankId = isSameId;

const normalizeBankKey = (bankId: string): string => {
  return safeToDeterministicUuid(bankId);
};

export type TransactionType = 'income' | 'expense' | 'reimbursement' | 'card_payment';

export interface Transaction {
  id: string;
  title: string;
  amount: number;
  type: TransactionType;
  category: string;
  icon: keyof typeof Ionicons.glyphMap;
  date: string; // ISO string
  createdAt?: string; // ISO string
  dateFormatted: string; // ej: "Hoy, 14:30" o "10 Oct 2026"
  dateGroup: string; // ej: "Hoy, 10 de Octubre"
  personName?: string; // Para reembolsos
  cardName?: string; // Para reembolsos o compras con tarjeta
  notes?: string;
  relatedLoanId?: string;
  relatedDebtId?: string;
  relatedChargeId?: string;
  relatedPersonId?: string;
  relatedPersonName?: string;
  paymentMethod?: 'cash_debit' | 'credit_card';
  cardId?: string;
  bankId?: string;
  installmentsCount?: number;
  debtPaymentMode?: 'next' | 'last';
  nominalDebtAmount?: number;
  debtInstallmentsPaid?: number;
  debtDiscountSaved?: number;
  paymentTarget?: 'statement' | 'partial' | 'total';
  thirdPartyAllocations?: ThirdPartyChargeAllocation[];
}

export interface CreateTransactionDTO {
  title: string;
  amount: number;
  type: TransactionType;
  category: string;
  date?: string;
  personName?: string;
  cardName?: string;
  notes?: string;
  relatedLoanId?: string;
  relatedDebtId?: string;
  relatedChargeId?: string;
  relatedPersonId?: string;
  relatedPersonName?: string;
  paymentMethod?: 'cash_debit' | 'credit_card';
  cardId?: string;
  bankId?: string;
  installmentsCount?: number;
  debtPaymentMode?: 'next' | 'last';
  nominalDebtAmount?: number;
  debtInstallmentsPaid?: number;
  debtDiscountSaved?: number;
  paymentTarget?: 'statement' | 'partial' | 'total';
  thirdPartyAllocations?: ThirdPartyChargeAllocation[];
}

export interface TransactionsState {
  transactions: Transaction[];
  addTransaction: (data: CreateTransactionDTO) => void;
  deleteTransaction: (id: string) => void;
  removeInitialLoanTransactions: (params: { debtId?: string; loanId?: string }) => void;
  clearAllTransactions: () => void;
  getTotalIncome: () => number;
  getTotalExpense: () => number;
  getNetBalance: () => number;
  getCurrentMonthIncome: () => number;
  getCurrentMonthExpense: () => number;
  getCurrentMonthNetBalance: () => number;
  getBankComputedBalance: (bankId: string, baseBalance?: number) => number;
  getBankCustodyAmount: (bankId: string, unpaidCardIds?: string[]) => number;
}

const INITIAL_TRANSACTIONS: Transaction[] = [];

const SPANISH_MONTHS: readonly string[] = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
];

const normalizeCategoryIdentifier = (identifier: string): string => {
  const norm = (identifier || '').trim().toLowerCase();
  if (norm === 'alimentacion' || norm === 'alimentación') {
    return 'mercado';
  }
  return identifier;
};

export const resolveCategoryIcon = (
  type: TransactionType,
  categoryIdentifier: string
): keyof typeof Ionicons.glyphMap => {
  if (type === 'card_payment') {
    return 'card-outline';
  }
  if (type === 'reimbursement') {
    return 'people-circle-outline';
  }
  if (categoryIdentifier === 'Desembolso Préstamo') {
    return 'cash-outline';
  }
  if (categoryIdentifier === 'Préstamo Otorgado') {
    return 'paper-plane-outline';
  }
  if (categoryIdentifier === 'Cobro Préstamo') {
    return 'trending-up-outline';
  }

  const normalizedIdentifier = normalizeCategoryIdentifier(categoryIdentifier);

  const prioritizedCategories =
    type === 'income'
      ? [...INCOME_CATEGORIES, ...EXPENSE_CATEGORIES]
      : [...EXPENSE_CATEGORIES, ...INCOME_CATEGORIES];

  const found = prioritizedCategories.find(
    (c) =>
      c.id.toLowerCase() === normalizedIdentifier.toLowerCase() ||
      c.name.toLowerCase() === normalizedIdentifier.toLowerCase()
  );

  if (found) {
    return found.icon;
  }

  return type === 'income' ? 'arrow-down-circle-outline' : 'arrow-up-circle-outline';
};

export const resolveIcon = resolveCategoryIcon;

export const resolveCategoryName = (
  type: TransactionType,
  categoryIdentifier: string
): string => {
  if (type === 'card_payment') {
    return categoryIdentifier && categoryIdentifier !== 'card_payment'
      ? categoryIdentifier
      : 'Pago Tarjeta';
  }
  if (type === 'reimbursement') {
    return categoryIdentifier && categoryIdentifier !== 'reimbursement'
      ? categoryIdentifier
      : 'Reembolso';
  }

  const normalizedIdentifier = normalizeCategoryIdentifier(categoryIdentifier);

  const prioritizedCategories =
    type === 'income'
      ? [...INCOME_CATEGORIES, ...EXPENSE_CATEGORIES]
      : [...EXPENSE_CATEGORIES, ...INCOME_CATEGORIES];

  const found = prioritizedCategories.find(
    (c) =>
      c.id.toLowerCase() === normalizedIdentifier.toLowerCase() ||
      c.name.toLowerCase() === normalizedIdentifier.toLowerCase()
  );

  return found ? found.name : categoryIdentifier;
};

export const useTransactionsStore = create<TransactionsState>()(
  persist(
    (set, get) => ({
      transactions: INITIAL_TRANSACTIONS,

      addTransaction: (data: CreateTransactionDTO): void => {
        const now = data.date ? new Date(data.date) : new Date();
        const nowIso = now.toISOString();
        const hours = now.getHours().toString().padStart(2, '0');
        const minutes = now.getMinutes().toString().padStart(2, '0');
        const day = now.getDate().toString().padStart(2, '0');
        const monthName = SPANISH_MONTHS[now.getMonth()];

        const dateFormatted = `Hoy, ${hours}:${minutes}`;
        const dateGroup = `Hoy, ${day} de ${monthName}`;
        const icon = resolveIcon(data.type, data.category);
        const category = resolveCategoryName(data.type, data.category);
        let resolvedPersonName = data.relatedPersonName || data.personName;
        let resolvedPersonId = data.relatedPersonId;

        if (data.type === 'reimbursement') {
          const people = useDebtsStore.getState().people;
          if (!resolvedPersonName && resolvedPersonId) {
            const matchedById = people.find((p) => isSameId(p.id, resolvedPersonId));
            if (matchedById) {
              resolvedPersonName = matchedById.name;
            }
          } else if (resolvedPersonName && !resolvedPersonId) {
            const targetNorm = resolvedPersonName.trim().toLowerCase();
            const matchedByName = people.find(
              (p) => p.name.trim().toLowerCase() === targetNorm
            );
            if (matchedByName) {
              resolvedPersonId = matchedByName.id;
            }
          }
        }

        const newTransaction: Transaction = {
          id: `${Date.now()}-${Math.random().toString(36).substring(2, 9)}`,
          title: data.title,
          amount: data.amount,
          type: data.type,
          category,
          icon,
          date: nowIso,
          createdAt: nowIso,
          dateFormatted,
          dateGroup,
          personName: resolvedPersonName,
          cardName: data.cardName,
          notes: data.notes,
          relatedLoanId: data.relatedLoanId,
          relatedDebtId: data.relatedDebtId,
          relatedChargeId: data.relatedChargeId,
          relatedPersonId: resolvedPersonId,
          relatedPersonName: resolvedPersonName,
          paymentMethod: data.paymentMethod,
          cardId: data.cardId,
          bankId: data.bankId,
          installmentsCount: data.installmentsCount,
          debtPaymentMode: data.debtPaymentMode,
          nominalDebtAmount: data.nominalDebtAmount,
          debtInstallmentsPaid: data.debtInstallmentsPaid,
          debtDiscountSaved: data.debtDiscountSaved,
          paymentTarget: data.paymentTarget,
          thirdPartyAllocations: data.thirdPartyAllocations,
        };

        set((state) => ({
          transactions: [newTransaction, ...state.transactions],
        }));
        syncHandlers.onTransactionAdded?.();
      },

      deleteTransaction: (id: string): void => {
        const allTransactions = get().transactions;
        const tx = allTransactions.find((t) => t.id === id);
        if (tx) {
          const remainingTransactions = allTransactions.filter((t) => t.id !== id);
          const debtsStore = useDebtsStore.getState();

          const resolveTargetPerson = (): string | undefined => {
            let targetPerson = tx.relatedPersonName || tx.personName;
            if (!targetPerson && tx.relatedPersonId) {
              targetPerson = debtsStore.people.find((p) => isSameId(p.id, tx.relatedPersonId))?.name;
            }
            if (!targetPerson && (tx.title || tx.notes)) {
              const titleLower = (tx.title ?? '').toLowerCase();
              const notesLower = (tx.notes ?? '').toLowerCase();
              const sortedPeople = [...debtsStore.people].sort(
                (a, b) => (b.name ?? '').trim().length - (a.name ?? '').trim().length
              );
              const peopleMatch = sortedPeople.find((p) => {
                const nameLower = (p.name ?? '').toLowerCase().trim();
                return Boolean(nameLower) && (titleLower.includes(nameLower) || notesLower.includes(nameLower));
              });
              if (peopleMatch) {
                targetPerson = peopleMatch.name;
              } else {
                const sortedCharges = [...debtsStore.thirdPartyCharges].sort(
                  (a, b) => (b.personName ?? '').trim().length - (a.personName ?? '').trim().length
                );
                const chargeMatch = sortedCharges.find((c) => {
                  const nameLower = (c.personName ?? '').toLowerCase().trim();
                  return Boolean(nameLower) && (titleLower.includes(nameLower) || notesLower.includes(nameLower));
                });
                if (chargeMatch) {
                  targetPerson = chargeMatch.personName;
                }
              }
            }
            return targetPerson;
          };

          const isThirdPartyReimbursement =
            tx.type === 'reimbursement' ||
            tx.category === 'Cobro Tarjeta Compartida' ||
            tx.category === 'Reembolso' ||
            (tx.type === 'income' &&
              !tx.relatedLoanId &&
              !tx.relatedDebtId &&
              tx.category !== 'Cobro Préstamo' &&
              tx.category !== 'Desembolso Préstamo' &&
              Boolean(tx.relatedPersonName || tx.personName || tx.relatedPersonId));

          const revertByPersonFallback = (): void => {
            const targetPerson = resolveTargetPerson();
            if (targetPerson) {
              debtsStore.revertThirdPartyPersonAbono(
                targetPerson,
                tx.amount,
                remainingTransactions,
                tx.date
              );
            } else if (tx.relatedPersonId) {
              debtsStore.revertThirdPartyPersonAbono(
                tx.relatedPersonId,
                tx.amount,
                remainingTransactions,
                tx.date
              );
            }
          };

          if (tx.thirdPartyAllocations && tx.thirdPartyAllocations.length > 0) {
            const didRevert = debtsStore.revertThirdPartyAllocations(
              tx.thirdPartyAllocations,
              remainingTransactions,
              tx.date
            );
            if (!didRevert) {
              if (
                tx.relatedChargeId &&
                debtsStore.thirdPartyCharges.some((c) => isSameId(c.id, tx.relatedChargeId))
              ) {
                debtsStore.revertThirdPartyChargeAbono(
                  tx.relatedChargeId,
                  tx.amount,
                  remainingTransactions,
                  tx.date
                );
              } else {
                revertByPersonFallback();
              }
            }
          } else if (tx.relatedChargeId && tx.type !== 'expense' && tx.type !== 'card_payment') {
            if (typeof debtsStore.revertThirdPartyChargeAbono === 'function') {
              debtsStore.revertThirdPartyChargeAbono(
                tx.relatedChargeId,
                tx.amount,
                remainingTransactions,
                tx.date
              );
            } else {
              debtsStore.revertThirdPartyChargeCollection(
                tx.relatedChargeId,
                tx.amount,
                remainingTransactions,
                tx.date
              );
            }
          } else if (isThirdPartyReimbursement) {
            revertByPersonFallback();
          }

          if (tx.relatedLoanId && tx.type === 'income') {
            useDebtsStore.getState().revertFriendLoanCollection(tx.relatedLoanId, tx.amount);
          } else if (tx.type === 'income' && tx.category === 'Cobro Préstamo') {
            const loans = useDebtsStore.getState().friendLoans;
            const match =
              loans.find(
                (l) =>
                  (Boolean(tx.personName) && (l.friendName ?? '').toLowerCase().trim() === (tx.personName ?? '').toLowerCase().trim()) ||
                  (Boolean(l.friendName) && (tx.title ?? '').toLowerCase().includes((l.friendName ?? '').toLowerCase().trim()))
              ) || (loans.length === 1 ? loans[0] : undefined);
            if (match) {
              useDebtsStore.getState().revertFriendLoanCollection(match.id, tx.amount);
            }
          }

          const revertOptions = {
            mode: tx.debtPaymentMode,
            installmentsCount: tx.debtInstallmentsPaid,
            nominalAmountExtinguished: tx.nominalDebtAmount,
            discountSaved: tx.debtDiscountSaved,
          };

          if (tx.relatedDebtId && tx.type === 'expense') {
            useDebtsStore.getState().revertPersonalDebtPayment(tx.relatedDebtId, tx.amount, revertOptions);
          } else if (tx.type === 'expense' && tx.category === 'Pago Deudas') {
            const debts = useDebtsStore.getState().personalDebts;
            const match =
              debts.find(
                (d) =>
                  (Boolean(d.title) && (tx.title ?? '').toLowerCase().includes((d.title ?? '').toLowerCase().trim())) ||
                  (Boolean(tx.title) && (d.title ?? '').toLowerCase().includes((tx.title ?? '').toLowerCase().trim()))
              ) || (debts.length === 1 ? debts[0] : undefined);
            if (match) {
              useDebtsStore.getState().revertPersonalDebtPayment(match.id, tx.amount, revertOptions);
            }
          }
        }

        set((state) => ({
          transactions: state.transactions.filter((t) => t.id !== id),
        }));
        syncHandlers.onTransactionDeleted?.(id);
      },

      removeInitialLoanTransactions: ({ debtId, loanId }): void => {
        const toRemove = get().transactions.filter(
          (t) =>
            (debtId && t.relatedDebtId === debtId && t.type === 'income' && t.category === 'Desembolso Préstamo') ||
            (loanId && t.relatedLoanId === loanId && t.type === 'expense' && t.category === 'Préstamo Otorgado')
        );
        toRemove.forEach((t) => {
          syncHandlers.onTransactionDeleted?.(t.id);
        });

        set((state) => ({
          transactions: state.transactions.filter((t) => {
            if (debtId && t.relatedDebtId === debtId && t.type === 'income' && t.category === 'Desembolso Préstamo') {
              return false;
            }
            if (loanId && t.relatedLoanId === loanId && t.type === 'expense' && t.category === 'Préstamo Otorgado') {
              return false;
            }
            return true;
          }),
        }));
      },

      getTotalIncome: (): number => {
        return get()
          .transactions.filter((t) => t.type === 'income' || t.type === 'reimbursement')
          .reduce((sum, t) => sum + t.amount, 0);
      },

      getTotalExpense: (): number => {
        return get()
          .transactions.filter((t) => t.type === 'expense')
          .reduce((sum, t) => sum + t.amount, 0);
      },

      getNetBalance: (): number => {
        return get().getTotalIncome() - get().getTotalExpense();
      },

      getCurrentMonthIncome: (): number => {
        const now = new Date();
        const currentMonth = now.getMonth();
        const currentYear = now.getFullYear();

        return get()
          .transactions.filter((t) => {
            if (t.type !== 'income' && t.type !== 'reimbursement') {
              return false;
            }
            const txDate = new Date(t.date);
            return (
              txDate.getMonth() === currentMonth &&
              txDate.getFullYear() === currentYear
            );
          })
          .reduce((sum, t) => sum + t.amount, 0);
      },

      getCurrentMonthExpense: (): number => {
        const now = new Date();
        const currentMonth = now.getMonth();
        const currentYear = now.getFullYear();
        const cards = useCardsStore.getState().cards;

        const total = get().transactions.reduce((sum, t): number => {
          if (t.type !== 'expense') {
            return sum;
          }
          const txDate = new Date(t.date);
          if (isNaN(txDate.getTime())) {
            return sum;
          }

          if (t.paymentMethod === 'credit_card') {
            const card = cards.find(
              (c) =>
                c.id === t.cardId ||
                (Boolean(t.cardName) && (c.name ?? '').toLowerCase().trim() === (t.cardName ?? '').toLowerCase().trim())
            );
            const closingDay = card?.closingDay ?? card?.cutOffDay ?? 20;
            const d = txDate.getDate();
            const m = txDate.getMonth();
            const y = txDate.getFullYear();

            const maxDaysInMonth = new Date(y, m + 1, 0).getDate();
            const effectiveClosingDay = Math.min(Math.max(1, closingDay), maxDaysInMonth);

            let firstBillMonth = m;
            let firstBillYear = y;
            if (d >= effectiveClosingDay) {
              firstBillMonth = m + 1;
              if (firstBillMonth > 11) {
                firstBillMonth = 0;
                firstBillYear = y + 1;
              }
            }

            const monthsDiff = (currentYear - firstBillYear) * 12 + (currentMonth - firstBillMonth);

            if (t.installmentsCount && t.installmentsCount > 1) {
              if (monthsDiff >= 0 && monthsDiff < t.installmentsCount) {
                const monthlyQuota = Math.round(((t.amount ?? 0) / t.installmentsCount) * 100) / 100;
                return sum + monthlyQuota;
              }
              return sum;
            }

            if (monthsDiff === 0) {
              return sum + (t.amount ?? 0);
            }

            return sum;
          }

          if (
            txDate.getMonth() === currentMonth &&
            txDate.getFullYear() === currentYear
          ) {
            return sum + (t.amount ?? 0);
          }

          return sum;
        }, 0);

        return Math.round(total * 100) / 100;
      },

      getCurrentMonthNetBalance: (): number => {
        return get().getCurrentMonthIncome() - get().getCurrentMonthExpense();
      },

      getBankComputedBalance: (bankId: string, baseBalance?: number): number => {
        return getBankComputedBalance(get().transactions, bankId, baseBalance);
      },

      getBankCustodyAmount: (bankId: string, unpaidCardIds?: string[]): number => {
        return getBankCustodyAmount(get().transactions, bankId, unpaidCardIds);
      },

      clearAllTransactions: (): void => {
        set({ transactions: [] });
      },
    }),
    {
      name: 'controlfynz-transactions-storage-v2',
      storage: createJSONStorage(() => safeStorage),
    }
  )
);

export const getBankComputedBalance = (
  transactions: Transaction[],
  bankId: string,
  baseBalance?: number
): number => {
  const base = baseBalance ?? 0;
  return transactions.reduce((acc, tx) => {
    if (!isSameBankId(tx.bankId, bankId)) {
      return acc;
    }
    if (tx.type === 'income' || tx.type === 'reimbursement') {
      return acc + tx.amount;
    }
    if (tx.type === 'expense' || tx.type === 'card_payment') {
      return acc - tx.amount;
    }
    return acc;
  }, base);
};

interface ResolvedCardMeta {
  cardId?: string;
  cardName?: string;
}

interface ResolvedCustodyPortion {
  cardKey: string;
  cardId?: string;
  cardName?: string;
  amount: number;
}

type CustodyEvent =
  | {
      kind: 'reimbursement';
      timestamp: number;
      orderIndex: number;
      cardKey: string;
      bankKey: string;
      amount: number;
    }
  | {
      kind: 'card_payment';
      timestamp: number;
      orderIndex: number;
      cardKey: string;
      payerBankKey?: string;
      amount: number;
    };

const normalizeCardText = (value?: string | null): string => (value ?? '').trim().toLowerCase();

const findBankNameById = (bankId: string | undefined, banks: Bank[]): string | undefined => {
  if (!bankId) return undefined;
  return banks.find((b) => isSameId(b.id, bankId))?.name;
};

const matchCreditCard = (
  cards: CreditCard[],
  banks: Bank[],
  params: { cardId?: string; cardName?: string; bankId?: string }
): CreditCard | undefined => {
  // a) Match por cardId usando isSameId
  if (params.cardId) {
    const byId = cards.find((c) => isSameId(c.id, params.cardId));
    if (byId) return byId;
  }

  const targetName = normalizeCardText(params.cardName);
  if (!targetName) return undefined;

  // b) Match por "${c.name} (${c.bankName})" antes de comparar c.name solo
  const byNameAndBank = cards.find(
    (c) => normalizeCardText(`${c.name} (${c.bankName})`) === targetName
  );
  if (byNameAndBank) return byNameAndBank;

  // c) Match por c.name exacto, desempatando por bankName coincidente con tx.bankId
  const exactNameMatches = cards.filter((c) => normalizeCardText(c.name) === targetName);
  if (exactNameMatches.length === 1) {
    return exactNameMatches[0];
  }
  if (exactNameMatches.length > 1) {
    const txBankNameNorm = normalizeCardText(findBankNameById(params.bankId, banks));
    if (txBankNameNorm) {
      const byBank = exactNameMatches.find(
        (c) => normalizeCardText(c.bankName) === txBankNameNorm
      );
      if (byBank) return byBank;
    }
    return exactNameMatches[0];
  }

  return undefined;
};

const matchCreditCardFromCardName = (
  cards: CreditCard[],
  banks: Bank[],
  cardName?: string,
  bankId?: string
): CreditCard | undefined => {
  const trimmed = (cardName ?? '').trim();
  if (!trimmed) return undefined;

  const fullMatch = matchCreditCard(cards, banks, { cardName: trimmed, bankId });
  if (fullMatch) return fullMatch;

  if (trimmed.includes(' / ')) {
    const segments = trimmed
      .split(' / ')
      .map((s) => s.trim())
      .filter(Boolean);

    const matchedCards: CreditCard[] = [];
    for (const segment of segments) {
      const card = matchCreditCard(cards, banks, { cardName: segment, bankId });
      if (card && !matchedCards.some((m) => isSameId(m.id, card.id))) {
        matchedCards.push(card);
      }
    }

    if (matchedCards.length === 1) {
      return matchedCards[0];
    }
    if (matchedCards.length > 1) {
      const txBankNameNorm = normalizeCardText(findBankNameById(bankId, banks));
      if (txBankNameNorm) {
        const bankMatched = matchedCards.find(
          (c) => normalizeCardText(c.bankName) === txBankNameNorm
        );
        if (bankMatched) return bankMatched;
      }
      return matchedCards[0];
    }
  }

  return undefined;
};

const reconcilePortionsTotal = (
  portions: ResolvedCustodyPortion[],
  targetTotal: number,
  preferredCardKey?: string
): ResolvedCustodyPortion[] => {
  if (portions.length === 0) return [];
  const currentSum = portions.reduce((acc, p) => acc + p.amount, 0);
  const diff = Number((targetTotal - currentSum).toFixed(2));
  if (Math.abs(diff) < 0.01) {
    return portions;
  }

  const adjusted = portions.map((p) => ({ ...p }));
  if (diff > 0) {
    const preferredIdx = preferredCardKey
      ? adjusted.findIndex((p) => p.cardKey === preferredCardKey)
      : -1;
    const targetIdx = preferredIdx >= 0 ? preferredIdx : 0;
    adjusted[targetIdx].amount = Number((adjusted[targetIdx].amount + diff).toFixed(2));
    return adjusted;
  }

  let excess = Math.abs(diff);
  const indicesByAmountDesc = adjusted
    .map((_, idx) => idx)
    .sort((a, b) => adjusted[b].amount - adjusted[a].amount);

  for (const idx of indicesByAmountDesc) {
    if (excess <= 0.0001) break;
    const deduct = Math.min(adjusted[idx].amount, excess);
    adjusted[idx].amount = Number((adjusted[idx].amount - deduct).toFixed(2));
    excess = Number((excess - deduct).toFixed(2));
  }

  return adjusted.filter((p) => p.amount > 0);
};

const resolveReimbursementPortions = (
  tx: Transaction,
  cards: CreditCard[],
  banks: Bank[],
  thirdPartyCharges: ThirdPartyCardCharge[]
): ResolvedCustodyPortion[] => {
  if (!tx.amount || tx.amount <= 0 || isNaN(tx.amount)) {
    return [];
  }

  const txCard = tx.cardId
    ? matchCreditCard(cards, banks, { cardId: tx.cardId, bankId: tx.bankId })
    : undefined;

  const txBankNameNorm = normalizeCardText(findBankNameById(tx.bankId, banks));

  // Evaluar allocations cuando existan
  if (tx.thirdPartyAllocations && tx.thirdPartyAllocations.length > 0) {
    const resolvedAllocs: { card: CreditCard; amount: number }[] = [];
    const orphanAllocs: { amount: number; fallbackCardId?: string; fallbackCardName?: string }[] = [];

    for (const alloc of tx.thirdPartyAllocations) {
      const appliedAmount =
        typeof alloc?.appliedAmount === 'number' && !isNaN(alloc.appliedAmount) && alloc.appliedAmount > 0
          ? alloc.appliedAmount
          : 0;
      if (appliedAmount <= 0) continue;

      let matchedCard: CreditCard | undefined;

      // 1) Via alloc.cardId
      if (alloc.cardId) {
        matchedCard = matchCreditCard(cards, banks, {
          cardId: alloc.cardId,
          cardName: alloc.cardName,
          bankId: tx.bankId,
        });
      }

      // 2) Via búsqueda de alloc.chargeId en thirdPartyCharges
      let matchedCharge: ThirdPartyCardCharge | undefined;
      if (!matchedCard && alloc.chargeId) {
        matchedCharge = thirdPartyCharges.find((c) => isSameId(c.id, alloc.chargeId));
        if (matchedCharge) {
          matchedCard =
            matchCreditCard(cards, banks, {
              cardId: matchedCharge.cardId,
              cardName: matchedCharge.cardName,
              bankId: tx.bankId,
            }) ??
            matchCreditCardFromCardName(cards, banks, matchedCharge.cardName, tx.bankId);
        }
      }

      // 3) Via alloc.cardName
      if (!matchedCard && alloc.cardName) {
        matchedCard = matchCreditCardFromCardName(cards, banks, alloc.cardName, tx.bankId);
      }

      if (matchedCard) {
        resolvedAllocs.push({ card: matchedCard, amount: appliedAmount });
      } else {
        orphanAllocs.push({
          amount: appliedAmount,
          fallbackCardId: alloc.cardId ?? matchedCharge?.cardId,
          fallbackCardName: alloc.cardName ?? matchedCharge?.cardName,
        });
      }
    }

    const distinctResolvedCards = new Map<string, CreditCard>();
    for (const item of resolvedAllocs) {
      if (!distinctResolvedCards.has(item.card.id)) {
        distinctResolvedCards.set(item.card.id, item.card);
      }
    }

    // Si tx.cardId es válido y NO hay allocations apuntando a múltiples tarjetas distintas (ni a otra tarjeta distinta)
    if (txCard) {
      const pointsOnlyToTxCard =
        distinctResolvedCards.size === 0 ||
        (distinctResolvedCards.size === 1 && distinctResolvedCards.has(txCard.id));
      if (pointsOnlyToTxCard) {
        return [
          {
            cardKey: txCard.id,
            cardId: txCard.id,
            cardName: txCard.name,
            amount: tx.amount,
          },
        ];
      }
    }

    // Si al menos una allocation resolvió tarjeta en creditCards
    if (resolvedAllocs.length > 0) {
      const grouped = new Map<string, ResolvedCustodyPortion>();
      for (const item of resolvedAllocs) {
        const existing = grouped.get(item.card.id);
        if (existing) {
          existing.amount = Number((existing.amount + item.amount).toFixed(2));
        } else {
          grouped.set(item.card.id, {
            cardKey: item.card.id,
            cardId: item.card.id,
            cardName: item.card.name,
            amount: item.amount,
          });
        }
      }

      // Asignar allocations huérfanas (cargos históricos eliminados)
      const orphanTotal = orphanAllocs.reduce((acc, o) => acc + o.amount, 0);
      if (orphanTotal > 0) {
        const resolvedList = Array.from(distinctResolvedCards.values());
        let orphanTargetCard: CreditCard | undefined;

        if (resolvedList.length === 1) {
          orphanTargetCard = resolvedList[0];
        } else {
          const disambiguatedFromCardName = matchCreditCardFromCardName(
            cards,
            banks,
            tx.cardName,
            tx.bankId
          );
          if (disambiguatedFromCardName) {
            orphanTargetCard = disambiguatedFromCardName;
          } else if (txBankNameNorm) {
            orphanTargetCard =
              resolvedList.find((c) => normalizeCardText(c.bankName) === txBankNameNorm) ??
              resolvedList[0];
          } else {
            orphanTargetCard = resolvedList[0];
          }
        }

        if (orphanTargetCard) {
          const existing = grouped.get(orphanTargetCard.id);
          if (existing) {
            existing.amount = Number((existing.amount + orphanTotal).toFixed(2));
          } else {
            grouped.set(orphanTargetCard.id, {
              cardKey: orphanTargetCard.id,
              cardId: orphanTargetCard.id,
              cardName: orphanTargetCard.name,
              amount: orphanTotal,
            });
          }
        }
      }

      const preferredCard =
        (txBankNameNorm
          ? Array.from(distinctResolvedCards.values()).find(
              (c) => normalizeCardText(c.bankName) === txBankNameNorm
            )
          : undefined) ?? resolvedAllocs[0].card;

      return reconcilePortionsTotal(
        Array.from(grouped.values()),
        tx.amount,
        preferredCard.id
      );
    }

    // Ninguna allocation resolvió en creditCards: intentar txCard, luego tx.cardName, luego fallbacks de allocations
    if (txCard) {
      return [
        {
          cardKey: txCard.id,
          cardId: txCard.id,
          cardName: txCard.name,
          amount: tx.amount,
        },
      ];
    }

    const fromCardName = matchCreditCardFromCardName(cards, banks, tx.cardName, tx.bankId);
    if (fromCardName) {
      return [
        {
          cardKey: fromCardName.id,
          cardId: fromCardName.id,
          cardName: fromCardName.name,
          amount: tx.amount,
        },
      ];
    }

    const fallbackGrouped = new Map<string, ResolvedCustodyPortion>();
    for (const orphan of orphanAllocs) {
      const fKey = orphan.fallbackCardId
        ? safeToDeterministicUuid(orphan.fallbackCardId)
        : normalizeCardText(orphan.fallbackCardName);
      if (!fKey) continue;
      const existing = fallbackGrouped.get(fKey);
      if (existing) {
        existing.amount = Number((existing.amount + orphan.amount).toFixed(2));
      } else {
        fallbackGrouped.set(fKey, {
          cardKey: fKey,
          cardId: orphan.fallbackCardId,
          cardName: orphan.fallbackCardName?.trim() || undefined,
          amount: orphan.amount,
        });
      }
    }
    if (fallbackGrouped.size > 0) {
      return reconcilePortionsTotal(Array.from(fallbackGrouped.values()), tx.amount);
    }
  }

  // Sin allocations (o vacías): prioridad tx.cardId -> tx.cardName -> fallback tarjeta eliminada
  if (txCard) {
    return [
      {
        cardKey: txCard.id,
        cardId: txCard.id,
        cardName: txCard.name,
        amount: tx.amount,
      },
    ];
  }

  const fromCardName = matchCreditCardFromCardName(cards, banks, tx.cardName, tx.bankId);
  if (fromCardName) {
    return [
      {
        cardKey: fromCardName.id,
        cardId: fromCardName.id,
        cardName: fromCardName.name,
        amount: tx.amount,
      },
    ];
  }

  if (tx.cardId) {
    return [
      {
        cardKey: safeToDeterministicUuid(tx.cardId),
        cardId: tx.cardId,
        cardName: tx.cardName?.trim() || undefined,
        amount: tx.amount,
      },
    ];
  }

  const fallbackNameKey = normalizeCardText(tx.cardName);
  if (fallbackNameKey) {
    return [
      {
        cardKey: fallbackNameKey,
        cardName: tx.cardName?.trim(),
        amount: tx.amount,
      },
    ];
  }

  return [];
};

const resolveCardPaymentTarget = (
  tx: Transaction,
  cards: CreditCard[],
  banks: Bank[]
): { cardKey: string; cardId?: string; cardName?: string } | null => {
  const matchedCard =
    matchCreditCard(cards, banks, {
      cardId: tx.cardId,
      cardName: tx.cardName,
      bankId: tx.bankId,
    }) ?? matchCreditCardFromCardName(cards, banks, tx.cardName, tx.bankId);

  if (matchedCard) {
    return {
      cardKey: matchedCard.id,
      cardId: matchedCard.id,
      cardName: matchedCard.name,
    };
  }

  if (tx.cardId) {
    return {
      cardKey: safeToDeterministicUuid(tx.cardId),
      cardId: tx.cardId,
      cardName: tx.cardName?.trim() || undefined,
    };
  }

  const fallbackNameKey = normalizeCardText(tx.cardName);
  if (fallbackNameKey) {
    return {
      cardKey: fallbackNameKey,
      cardName: tx.cardName?.trim(),
    };
  }

  return null;
};

const getEventTimestamp = (tx: Transaction): number => {
  const raw = tx.date || tx.createdAt || '';
  const ts = new Date(raw).getTime();
  return isNaN(ts) ? 0 : ts;
};

export const getBankCustodyAmount = (
  transactions: Transaction[],
  bankId: string,
  unpaidCardIds?: string[]
): number => {
  if (!bankId) {
    return 0;
  }
  if (unpaidCardIds && unpaidCardIds.length === 0) {
    return 0;
  }

  const { cards, banks } = useCardsStore.getState();
  const { thirdPartyCharges } = useDebtsStore.getState();

  const cardMetaMap = new Map<string, ResolvedCardMeta>();
  const registerCardMeta = (cardKey: string, cardId?: string, cardName?: string): void => {
    const existing = cardMetaMap.get(cardKey);
    if (!existing) {
      cardMetaMap.set(cardKey, { cardId, cardName });
      return;
    }
    if (cardId && !existing.cardId) existing.cardId = cardId;
    if (cardName && !existing.cardName) existing.cardName = cardName;
  };

  // Bloque 2: Recolectar eventos relevantes a través de todos los bancos
  const events: CustodyEvent[] = [];
  let orderCounter = 0;

  for (const tx of transactions) {
    if (!tx || typeof tx.amount !== 'number' || isNaN(tx.amount) || tx.amount <= 0) {
      continue;
    }

    if (tx.type === 'reimbursement') {
      if (!tx.bankId) {
        continue;
      }
      const portions = resolveReimbursementPortions(tx, cards, banks, thirdPartyCharges);
      if (portions.length === 0) {
        continue;
      }
      const timestamp = getEventTimestamp(tx);
      const bankKey = normalizeBankKey(tx.bankId);
      for (const portion of portions) {
        if (portion.amount <= 0) continue;
        registerCardMeta(portion.cardKey, portion.cardId, portion.cardName);
        events.push({
          kind: 'reimbursement',
          timestamp,
          orderIndex: orderCounter++,
          cardKey: portion.cardKey,
          bankKey,
          amount: portion.amount,
        });
      }
    } else if (tx.type === 'card_payment') {
      if (!tx.cardId && !tx.cardName) {
        continue;
      }
      const target = resolveCardPaymentTarget(tx, cards, banks);
      if (!target) {
        continue;
      }
      registerCardMeta(target.cardKey, target.cardId, target.cardName);
      events.push({
        kind: 'card_payment',
        timestamp: getEventTimestamp(tx),
        orderIndex: orderCounter++,
        cardKey: target.cardKey,
        payerBankKey: tx.bankId ? normalizeBankKey(tx.bankId) : undefined,
        amount: tx.amount,
      });
    }
  }

  // Ordenar cronológicamente ascendente (empate de timestamp exacto: reimbursement ANTES de card_payment)
  events.sort((a, b) => {
    if (a.timestamp !== b.timestamp) {
      return a.timestamp - b.timestamp;
    }
    if (a.kind !== b.kind) {
      return a.kind === 'reimbursement' ? -1 : 1;
    }
    return a.orderIndex - b.orderIndex;
  });

  // Simular custodia por tarjeta y banco con orden de inserción FIFO
  const custodyByCard = new Map<string, Map<string, number>>();

  for (const event of events) {
    if (event.kind === 'reimbursement') {
      let bankMap = custodyByCard.get(event.cardKey);
      if (!bankMap) {
        bankMap = new Map<string, number>();
        custodyByCard.set(event.cardKey, bankMap);
      }
      const prev = bankMap.get(event.bankKey) ?? 0;
      bankMap.set(event.bankKey, prev + event.amount);
    } else {
      const bankMap = custodyByCard.get(event.cardKey);
      if (!bankMap || bankMap.size === 0) {
        continue;
      }

      let remaining = event.amount;

      // 1) Descontar primero del banco pagador (con piso 0)
      if (event.payerBankKey && remaining > 0.000001) {
        const payerCustody = bankMap.get(event.payerBankKey) ?? 0;
        if (payerCustody > 0) {
          const deducted = Math.min(payerCustody, remaining);
          const nextPayerCustody = payerCustody - deducted;
          if (nextPayerCustody <= 0.000001) {
            bankMap.delete(event.payerBankKey);
          } else {
            bankMap.set(event.payerBankKey, nextPayerCustody);
          }
          remaining -= deducted;
        }
      }

      // 2) Si sobra remaining > 0, descontar en orden FIFO de los demás bancos con custodia positiva
      if (remaining > 0.000001) {
        for (const [bKey, currentCustody] of Array.from(bankMap.entries())) {
          if (remaining <= 0.000001) break;
          if (currentCustody <= 0) {
            bankMap.delete(bKey);
            continue;
          }
          const deducted = Math.min(currentCustody, remaining);
          const nextCustody = currentCustody - deducted;
          if (nextCustody <= 0.000001) {
            bankMap.delete(bKey);
          } else {
            bankMap.set(bKey, nextCustody);
          }
          remaining -= deducted;
        }
      }
    }
  }

  const targetBankKey = normalizeBankKey(bankId);
  let totalCustody = 0;

  for (const [cardKey, bankMap] of custodyByCard.entries()) {
    if (unpaidCardIds) {
      const meta = cardMetaMap.get(cardKey);
      const isUnpaid = unpaidCardIds.some((uid) => {
        if (!uid) return false;
        if (isSameId(cardKey, uid)) return true;
        if (meta?.cardId && isSameId(meta.cardId, uid)) return true;
        if (meta?.cardName && normalizeCardText(meta.cardName) === normalizeCardText(uid)) {
          return true;
        }
        return false;
      });
      if (!isUnpaid) {
        continue;
      }
    }

    const bankRemaining = bankMap.get(targetBankKey) ?? 0;
    if (bankRemaining > 0) {
      totalCustody += bankRemaining;
    }
  }

  const rounded = Math.round(totalCustody * 100) / 100;
  return rounded < 0.01 ? 0 : rounded;
};
