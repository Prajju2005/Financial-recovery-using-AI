import { differenceInCalendarDays, parseISO } from 'date-fns';

export type TransactionRecord = {
  id: string;
  date: string;
  description: string;
  category: string;
  amount: number;
  type: 'income' | 'expense';
  business_unit?: string;
  counterparty?: string;
  payment_channel?: string;
  impact_area?: string;
};

export type LoanRecord = {
  id: string;
  loan_name: string;
  principal_amount: number;
  interest_rate: number;
  start_date: string;
  end_date: string;
  monthly_payment: number;
  status: 'active' | 'paid' | 'defaulted';
  lender?: string;
  purpose?: string;
  business_unit?: string;
  risk_rating?: string;
  collateral?: string;
};

export type InvoiceRecord = {
  id: string;
  invoice_number: string;
  client_name: string;
  date: string;
  due_date: string;
  amount: number;
  status: 'pending' | 'paid' | 'overdue';
  business_unit?: string;
  project_code?: string;
  priority?: string;
  collection_probability?: number;
};

const formatCurrency = (value: number) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(value);

const safeNumber = (value: number) => Number.isFinite(value) ? value : 0;

export const buildTransactionInsights = (transactions: TransactionRecord[]) => {
  if (!transactions || transactions.length === 0) {
    return {
      totals: { income: 0, expense: 0, net: 0 },
      categoryMix: [],
      timeline: [],
      businessUnits: [],
      insights: [],
      burnRate: 0,
      runwayDays: 0,
    };
  }

  const totals = transactions.reduce(
    (acc, txn) => {
      if (txn.type === 'income') {
        acc.income += txn.amount;
      } else {
        acc.expense += txn.amount;
      }
      return acc;
    },
    { income: 0, expense: 0 },
  );
  const net = totals.income - totals.expense;

  const sorted = [...transactions].sort(
    (a, b) => parseISO(a.date).getTime() - parseISO(b.date).getTime(),
  );

  let runningNet = 0;
  const timeline = sorted.map((txn) => {
    runningNet += txn.type === 'income' ? txn.amount : -txn.amount;
    return {
      date: txn.date,
      netCash: Number(runningNet.toFixed(2)),
    };
  });

  const daysSpan = differenceInCalendarDays(
    parseISO(sorted.at(-1)!.date),
    parseISO(sorted[0].date),
  ) + 1;
  const burnRate = totals.expense / Math.max(daysSpan, 1);
  const runwayDays = burnRate > 0 ? Math.max(net / burnRate, 0) : Infinity;

  const categoryMixMap = new Map<string, number>();
  transactions.forEach((txn) => {
    categoryMixMap.set(
      txn.category,
      (categoryMixMap.get(txn.category) || 0) + txn.amount,
    );
  });
  const categoryMix = Array.from(categoryMixMap.entries()).map(
    ([category, value]) => ({
      category,
      value,
    }),
  );

  const businessUnitsMap = new Map<
    string,
    { inflow: number; outflow: number; net: number; impactAreas: Set<string> }
  >();
  transactions.forEach((txn) => {
    const unit = txn.business_unit || 'General Operations';
    if (!businessUnitsMap.has(unit)) {
      businessUnitsMap.set(unit, {
        inflow: 0,
        outflow: 0,
        net: 0,
        impactAreas: new Set(),
      });
    }
    const current = businessUnitsMap.get(unit)!;
    if (txn.type === 'income') {
      current.inflow += txn.amount;
      current.net += txn.amount;
    } else {
      current.outflow += txn.amount;
      current.net -= txn.amount;
    }
    if (txn.impact_area) {
      current.impactAreas.add(txn.impact_area);
    }
  });
  const businessUnits = Array.from(businessUnitsMap.entries()).map(
    ([businessUnit, value]) => ({
      businessUnit,
      ...value,
      impactAreaCount: value.impactAreas.size,
    }),
  );

  const insights = [
    `Net cash position stands at ${formatCurrency(net)} across ${
      businessUnits.length
    } business units.`,
    `Average daily burn is ${formatCurrency(burnRate)} leading to ${
      Number.isFinite(runwayDays) ? `${runwayDays.toFixed(1)} days` : 'an extended'
    } runway.`,
    `Top spending category: ${
      categoryMix.sort((a, b) => b.value - a.value)[0]?.category ?? 'n/a'
    }.`,
  ];

  return {
    totals: { income: totals.income, expense: totals.expense, net },
    categoryMix,
    timeline,
    businessUnits,
    insights,
    burnRate,
    runwayDays,
  };
};

export const buildLoanInsights = (loans: LoanRecord[]) => {
  if (!loans || loans.length === 0) {
    return {
      outstanding: 0,
      schedule: [],
      statusMix: [],
      riskSurface: [],
      insights: [],
    };
  }

  const outstanding = loans
    .filter((loan) => loan.status === 'active')
    .reduce((sum, loan) => sum + loan.principal_amount, 0);

  const statusMixMap = new Map<string, number>();
  loans.forEach((loan) => {
    statusMixMap.set(
      loan.status,
      (statusMixMap.get(loan.status) || 0) + loan.principal_amount,
    );
  });
  const statusMix = Array.from(statusMixMap.entries()).map(
    ([status, value]) => ({ status, value }),
  );

  const riskSurfaceMap = new Map<
    string,
    { exposure: number; monthlyPayment: number }
  >();
  loans.forEach((loan) => {
    const unit = loan.business_unit || loan.purpose || loan.loan_name;
    if (!riskSurfaceMap.has(unit)) {
      riskSurfaceMap.set(unit, { exposure: 0, monthlyPayment: 0 });
    }
    const record = riskSurfaceMap.get(unit)!;
    record.exposure += loan.principal_amount;
    record.monthlyPayment += loan.monthly_payment;
  });
  const riskSurface = Array.from(riskSurfaceMap.entries()).map(
    ([dimension, value]) => ({
      dimension,
      ...value,
    }),
  );

  const scheduleMap = new Map<string, number>();
  loans
    .filter((loan) => loan.status === 'active')
    .forEach((loan) => {
      const monthsLeft = Math.max(
        differenceInCalendarDays(parseISO(loan.end_date), new Date()) / 30,
        1,
      );
      const normalizedMonths = Math.min(Math.ceil(monthsLeft), 12);
      const monthly = safeNumber(loan.monthly_payment);
      for (let i = 0; i < normalizedMonths; i++) {
        const label = `M${i + 1}`;
        scheduleMap.set(label, (scheduleMap.get(label) || 0) + monthly);
      }
    });
  const schedule = Array.from(scheduleMap.entries()).map(
    ([month, value]) => ({ month, value }),
  );

  const insights = [
    `Active debt exposure totals ${formatCurrency(outstanding)}.`,
    `Largest repayment concentration sits in ${
      schedule.sort((a, b) => b.value - a.value)[0]?.month ?? 'M1'
    }.`,
    `Business unit ${
      riskSurface.sort((a, b) => b.exposure - a.exposure)[0]?.dimension ?? 'n/a'
    } carries the highest leverage.`,
  ];

  return {
    outstanding,
    statusMix,
    riskSurface,
    schedule,
    insights,
  };
};

export const buildInvoiceInsights = (invoices: InvoiceRecord[]) => {
  if (!invoices || invoices.length === 0) {
    return {
      totals: { pending: 0, paid: 0, overdue: 0 },
      agingBuckets: [],
      pipeline: [],
      insights: [],
      dso: 0,
      collectionRate: 0,
    };
  }

  const totals = invoices.reduce(
    (acc, invoice) => {
      acc[invoice.status] += invoice.amount;
      return acc;
    },
    { pending: 0, paid: 0, overdue: 0 },
  );

  const dailySales =
    invoices.reduce((sum, inv) => sum + inv.amount, 0) /
    Math.max(
      differenceInCalendarDays(
        parseISO(invoices.at(-1)!.date),
        parseISO(invoices[0].date),
      ) + 1,
      1,
    );
  const dso = dailySales > 0 ? (totals.pending + totals.overdue) / dailySales : 0;
  const collectionRate =
    invoices.length > 0
      ? ((totals.paid / (totals.pending + totals.overdue + totals.paid)) *
          100) || 0
      : 0;

  const buckets = [
    { label: '0-15', from: 0, to: 15 },
    { label: '16-30', from: 16, to: 30 },
    { label: '31-60', from: 31, to: 60 },
    { label: '61+', from: 61, to: Infinity },
  ];
  const agingBuckets = buckets.map((bucket) => {
    const value = invoices
      .filter((invoice) => {
        const diff = differenceInCalendarDays(
          new Date(),
          parseISO(invoice.due_date),
        );
        return diff >= bucket.from && diff <= bucket.to;
      })
      .reduce((sum, inv) => sum + inv.amount, 0);
    return {
      bucket: bucket.label,
      value,
    };
  });

  const pipelineMap = new Map<string, number>();
  invoices.forEach((invoice) => {
    const month = new Date(invoice.due_date).toLocaleDateString('en-US', {
      month: 'short',
    });
    pipelineMap.set(month, (pipelineMap.get(month) || 0) + invoice.amount);
  });
  const pipeline = Array.from(pipelineMap.entries()).map(([month, value]) => ({
    month,
    value,
  }));

  const insights = [
    `Outstanding receivables: ${formatCurrency(totals.pending + totals.overdue)}.`,
    `Collection rate stands at ${collectionRate.toFixed(1)}%, DSO ${dso.toFixed(
      1,
    )} days.`,
    `Aging bucket ${
      agingBuckets.sort((a, b) => b.value - a.value)[0]?.bucket ?? '0-15'
    } dominates open invoices.`,
  ];

  return {
    totals,
    agingBuckets,
    pipeline,
    insights,
    dso,
    collectionRate,
  };
};

export const buildEnterpriseSnapshot = (
  transactions: TransactionRecord[],
  loans: LoanRecord[],
  invoices: InvoiceRecord[],
) => {
  const txnInsights = buildTransactionInsights(transactions);
  const loanInsights = buildLoanInsights(loans);
  const invoiceInsights = buildInvoiceInsights(invoices);

  const invoiceCoverage =
    loanInsights.outstanding > 0
      ? (invoices
          .filter((inv) => inv.status !== 'paid')
          .reduce((sum, inv) => sum + inv.amount, 0) /
          loanInsights.outstanding) *
        100
      : 0;
  const overdueRate =
    invoices.length > 0
      ? (invoices.filter((inv) => inv.status === 'overdue').length /
          invoices.length) *
        100
      : 0;

  return {
    liquidityTrend: txnInsights.timeline,
    categoryMix: txnInsights.categoryMix,
    businessUnits: txnInsights.businessUnits,
    loanStatusMix: loanInsights.statusMix,
    debtSchedule: loanInsights.schedule,
    invoiceAging: invoiceInsights.agingBuckets,
    invoicePipeline: invoiceInsights.pipeline,
    summary: {
      netCash: txnInsights.totals.net,
      burnRate: txnInsights.burnRate,
      runwayDays: txnInsights.runwayDays,
      invoiceCoverage,
      overdueRate,
      collectionRate: invoiceInsights.collectionRate,
    },
  };
};

export type EnterpriseSnapshot = ReturnType<typeof buildEnterpriseSnapshot>;


