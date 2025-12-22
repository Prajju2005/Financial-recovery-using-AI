import { useState, useEffect, useMemo, useCallback } from "react";
import { toast } from "sonner";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Trash2, Loader2, Download } from "lucide-react";
import { emitFinancialDataUpdate, subscribeFinancialDataUpdate } from "@/lib/realtime";
import { buildTransactionInsights, TransactionRecord } from "@/lib/financialInsights";
import { exportEntityReport, exportEntityReportCSV } from "@/services/entityReportExporter";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/hooks/useAuth";
import { transactionsAPI } from "@/integrations/mongodb/api";

const BUSINESS_UNITS = [
  "General Operations",
  "Retail & Marketplace",
  "D2C / Website",
  "International",
  "Corporate Strategy",
];

const PAYMENT_CHANNELS = ["Bank Transfer", "UPI", "Card", "Cash", "Wallet"];

const IMPACT_AREAS = ["Operations", "Supply Chain", "Marketing", "Debt Service", "Technology"];

const formatINR = (value: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(value);

const Transactions = () => {
  const { user } = useAuth();
  const [transactions, setTransactions] = useState<TransactionRecord[]>([]);
  const [isReportGenerating, setIsReportGenerating] = useState(false);
  const [formData, setFormData] = useState({
    date: new Date().toISOString().split("T")[0],
    description: "",
    category: "",
    amount: "",
    type: "expense" as "income" | "expense",
    business_unit: BUSINESS_UNITS[0],
    counterparty: "",
    payment_channel: PAYMENT_CHANNELS[0],
    impact_area: IMPACT_AREAS[0],
    notes: "",
  });
  const [filters, setFilters] = useState({
    search: "",
    type: "all",
    businessUnit: "all",
    startDate: "",
    endDate: "",
  });

  const fetchTransactions = useCallback(async () => {
    if (!user) return;
    try {
      const data = await transactionsAPI.getAll();
      setTransactions(data as TransactionRecord[]);
    } catch (error) {
      console.error("Failed to fetch transactions:", error);
      toast.error("Failed to fetch transactions");
    }
  }, [user]);

  useEffect(() => {
    if (!user) return;
    fetchTransactions();
    const interval = setInterval(fetchTransactions, 5000);
    const unsubscribe = subscribeFinancialDataUpdate((payload) => {
      if (payload.entity === "transaction") {
        fetchTransactions();
      }
    });
    return () => {
      clearInterval(interval);
      unsubscribe();
    };
  }, [user, fetchTransactions]);

  const insights = useMemo(
    () => buildTransactionInsights(transactions),
    [transactions],
  );

  const filteredTransactions = useMemo(() => {
    return transactions.filter((txn) => {
      const matchesType =
        filters.type === "all" ? true : txn.type === filters.type;
      const matchesBU =
        filters.businessUnit === "all"
          ? true
          : (txn.business_unit || BUSINESS_UNITS[0]) === filters.businessUnit;
      const matchesSearch =
        filters.search.length === 0
          ? true
          : txn.description.toLowerCase().includes(filters.search.toLowerCase()) ||
            txn.category.toLowerCase().includes(filters.search.toLowerCase()) ||
            (txn.business_unit || "").toLowerCase().includes(filters.search.toLowerCase());
      const matchesStart = filters.startDate
        ? new Date(txn.date) >= new Date(filters.startDate)
        : true;
      const matchesEnd = filters.endDate
        ? new Date(txn.date) <= new Date(filters.endDate)
        : true;
      return matchesType && matchesBU && matchesSearch && matchesStart && matchesEnd;
    });
  }, [transactions, filters]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;

    try {
      await transactionsAPI.create({
        date: formData.date,
        description: formData.description,
        category: formData.category,
        amount: parseFloat(formData.amount),
        type: formData.type,
        business_unit: formData.business_unit,
        counterparty: formData.counterparty,
        payment_channel: formData.payment_channel,
        impact_area: formData.impact_area,
        notes: formData.notes,
      });

      toast.success("Transaction added successfully");
      emitFinancialDataUpdate({ entity: "transaction", action: "create" });
      await fetchTransactions();
      setFormData({
        date: new Date().toISOString().split("T")[0],
        description: "",
        category: "",
        amount: "",
        type: "expense",
        business_unit: BUSINESS_UNITS[0],
        counterparty: "",
        payment_channel: PAYMENT_CHANNELS[0],
        impact_area: IMPACT_AREAS[0],
        notes: "",
      });
    } catch (error: any) {
      toast.error(error.message || "Failed to add transaction");
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await transactionsAPI.delete(id);
      toast.success("Transaction deleted");
      emitFinancialDataUpdate({ entity: "transaction", action: "delete" });
      await fetchTransactions();
    } catch (error: any) {
      toast.error(error.message || "Failed to delete transaction");
    }
  };

  const handleReportExport = async () => {
    if (transactions.length === 0) {
      toast.warning("Add transactions to generate a report");
      return;
    }
    setIsReportGenerating(true);
    try {
      const kpis = [
        {
          label: "Total Inflows",
          value: formatINR(insights.totals.income),
          helperText: "Gross credits during the selected period",
        },
        {
          label: "Total Outflows",
          value: formatINR(insights.totals.expense),
        },
        {
          label: "Net Cash",
          value: formatINR(insights.totals.net),
          helperText: "Inflow minus outflow",
        },
        {
          label: "Runway",
          value: Number.isFinite(insights.runwayDays)
            ? `${insights.runwayDays.toFixed(1)} days`
            : "Sustained",
        },
      ];

      // Export CSV with KPI columns
      exportEntityReportCSV({
        title: "Enterprise Cashflow Report",
        entity: "Transactions",
        kpis,
      });

      // Export PDF report
      await exportEntityReport({
        title: "Enterprise Cashflow Report",
        entity: "Transactions",
        subtitle: "Real-time liquidity posture across business units",
        meta: {
          "Records analysed": `${transactions.length}`,
          "Business units":
            insights.businessUnits.length > 0
              ? insights.businessUnits.map((b) => b.businessUnit).join(", ")
              : "n/a",
        },
        kpis,
        table: {
          title: "Transaction sample (chronological)",
          headers: [
            "Date",
            "Type",
            "Category",
            "Business Unit",
            "Counterparty",
            "Amount",
          ],
          rows: filteredTransactions.map((txn) => [
            txn.date,
            txn.type,
            txn.category,
            txn.business_unit || "General Operations",
            txn.counterparty || "Internal",
            formatINR(txn.amount),
          ]),
          maxPreviewRows: 14,
        },
        insights: insights.insights,
      });
      toast.success("Transaction report exported (PDF and CSV)");
    } catch (error) {
      console.error(error);
      toast.error("Failed to generate report");
    } finally {
      setIsReportGenerating(false);
    }
  };

  const summaryCards = [
    {
      label: "Total Inflows",
      value: formatINR(insights.totals.income),
      subtext: "Revenue, capital injections & recoveries",
      accent: "text-emerald-600",
    },
    {
      label: "Total Outflows",
      value: formatINR(insights.totals.expense),
      subtext: "Operating, marketing, debt service",
      accent: "text-rose-600",
    },
    {
      label: "Net Position",
      value: formatINR(insights.totals.net),
      subtext: Number.isFinite(insights.runwayDays)
        ? `Runway ${insights.runwayDays.toFixed(1)} days`
        : "Positive carry",
      accent: insights.totals.net >= 0 ? "text-emerald-600" : "text-rose-600",
    },
    {
      label: "Active Business Units",
      value: `${insights.businessUnits.length}`,
      subtext: "Segment level coverage",
      accent: "text-sky-600",
    },
  ];

  return (
    <div className="container mx-auto px-4 py-8 space-y-6" id="transactions-report-root">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="text-3xl font-bold">
            <span className="gradient-text">Enterprise Transactions</span>
          </h1>
          <p className="text-muted-foreground">
            Monitor inflows, burn-rate and business unit level cash stories powered by MongoDB.
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          <Button onClick={handleReportExport} disabled={isReportGenerating}>
            {isReportGenerating ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <Download className="mr-2 h-4 w-4" />
            )}
            Real-time Report
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        {summaryCards.map((card, index) => (
          <Card key={card.label} className="card-hover animate-fade-in" style={{ animationDelay: `${index * 0.1}s` }}>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm text-muted-foreground">
                {card.label}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className={`text-2xl font-semibold ${card.accent}`}>{card.value}</p>
              <p className="text-xs text-muted-foreground">{card.subtext}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Filters & Enterprise Context</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-3 lg:grid-cols-4">
          <div className="space-y-2">
            <Label>Search</Label>
            <Input
              placeholder="Description, category, BU"
              value={filters.search}
              onChange={(e) => setFilters({ ...filters, search: e.target.value })}
            />
          </div>
          <div className="space-y-2">
            <Label>Type</Label>
            <Select
              value={filters.type}
              onValueChange={(value) => setFilters({ ...filters, type: value })}
            >
              <SelectTrigger>
                <SelectValue placeholder="All" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All</SelectItem>
                <SelectItem value="income">Income</SelectItem>
                <SelectItem value="expense">Expense</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label>Business Unit</Label>
            <Select
              value={filters.businessUnit}
              onValueChange={(value) =>
                setFilters({ ...filters, businessUnit: value })
              }
            >
              <SelectTrigger>
                <SelectValue placeholder="All" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Units</SelectItem>
                {BUSINESS_UNITS.map((unit) => (
                  <SelectItem key={unit} value={unit}>
                    {unit}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label>Start Date</Label>
            <Input
              type="date"
              value={filters.startDate}
              onChange={(e) => setFilters({ ...filters, startDate: e.target.value })}
            />
          </div>
          <div className="space-y-2">
            <Label>End Date</Label>
            <Input
              type="date"
              value={filters.endDate}
              onChange={(e) => setFilters({ ...filters, endDate: e.target.value })}
            />
          </div>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2" data-chart-card>
          <CardHeader>
            <CardTitle>Net Cash Story</CardTitle>
          </CardHeader>
          <CardContent className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={insights.timeline}>
                <defs>
                  <linearGradient id="colorNet" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#10b981" stopOpacity={0.5} />
                    <stop offset="95%" stopColor="#10b981" stopOpacity={0.05} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="date" />
                <YAxis />
                <Tooltip />
                <Area
                  type="monotone"
                  dataKey="netCash"
                  stroke="#059669"
                  fillOpacity={1}
                  fill="url(#colorNet)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        <Card data-chart-card>
          <CardHeader>
            <CardTitle>Category Distribution</CardTitle>
          </CardHeader>
          <CardContent className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={insights.categoryMix}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="category" />
                <YAxis />
                <Tooltip />
                <Bar dataKey="value" fill="#6366f1" radius={[8, 8, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Business Use-cases Spotlight</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 lg:grid-cols-3">
          {insights.businessUnits.slice(0, 3).map((unit) => (
            <div key={unit.businessUnit} className="rounded-lg border p-4">
              <p className="text-sm text-muted-foreground">{unit.businessUnit}</p>
              <p className="text-xl font-semibold">
                {formatINR(unit.net)}{" "}
                <span
                  className={`text-xs ${
                    unit.net >= 0 ? "text-emerald-600" : "text-rose-600"
                  }`}
                >
                  {unit.net >= 0 ? "surplus" : "burn"}
                </span>
              </p>
              <p className="text-xs text-muted-foreground">
                {unit.impactAreaCount} impact areas • {formatINR(unit.inflow)} inflow
              </p>
            </div>
          ))}
          {insights.businessUnits.length === 0 && (
            <p className="text-sm text-muted-foreground">
              Add transactions to view enterprise grade insights.
            </p>
          )}
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Add New Transaction</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="grid gap-4 md:grid-cols-2">
                <div>
                  <Label htmlFor="date">Date</Label>
                  <Input
                    id="date"
                    type="date"
                    value={formData.date}
                    onChange={(e) =>
                      setFormData({ ...formData, date: e.target.value })
                    }
                    required
                  />
                </div>
                <div>
                  <Label htmlFor="type">Type</Label>
                  <Select
                    value={formData.type}
                    onValueChange={(value: "income" | "expense") =>
                      setFormData({ ...formData, type: value })
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="income">Income</SelectItem>
                      <SelectItem value="expense">Expense</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div>
                <Label htmlFor="description">Description</Label>
                <Input
                  id="description"
                  value={formData.description}
                  onChange={(e) =>
                    setFormData({ ...formData, description: e.target.value })
                  }
                  required
                />
              </div>
              <div className="grid gap-4 md:grid-cols-2">
                <div>
                  <Label htmlFor="category">Category</Label>
                  <Input
                    id="category"
                    value={formData.category}
                    onChange={(e) =>
                      setFormData({ ...formData, category: e.target.value })
                    }
                    required
                  />
                </div>
                <div>
                  <Label htmlFor="amount">Amount</Label>
                  <Input
                    id="amount"
                    type="number"
                    step="0.01"
                    value={formData.amount}
                    onChange={(e) =>
                      setFormData({ ...formData, amount: e.target.value })
                    }
                    required
                  />
                </div>
              </div>
              <div className="grid gap-4 md:grid-cols-2">
                <div>
                  <Label>Business Unit</Label>
                  <Select
                    value={formData.business_unit}
                    onValueChange={(value) =>
                      setFormData({ ...formData, business_unit: value })
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {BUSINESS_UNITS.map((unit) => (
                        <SelectItem key={unit} value={unit}>
                          {unit}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label>Payment Channel</Label>
                  <Select
                    value={formData.payment_channel}
                    onValueChange={(value) =>
                      setFormData({ ...formData, payment_channel: value })
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {PAYMENT_CHANNELS.map((channel) => (
                        <SelectItem key={channel} value={channel}>
                          {channel}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="grid gap-4 md:grid-cols-2">
                <div>
                  <Label>Counterparty</Label>
                  <Input
                    value={formData.counterparty}
                    onChange={(e) =>
                      setFormData({ ...formData, counterparty: e.target.value })
                    }
                    placeholder="Vendor / Bank"
                  />
                </div>
                <div>
                  <Label>Impact Area</Label>
                  <Select
                    value={formData.impact_area}
                    onValueChange={(value) =>
                      setFormData({ ...formData, impact_area: value })
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {IMPACT_AREAS.map((area) => (
                        <SelectItem key={area} value={area}>
                          {area}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div>
                <Label htmlFor="notes">Notes / Use-case context</Label>
                <Textarea
                  id="notes"
                  rows={3}
                  value={formData.notes}
                  onChange={(e) =>
                    setFormData({ ...formData, notes: e.target.value })
                  }
                  placeholder="Describe business impact, mitigation plans, etc."
                />
              </div>
              <Button type="submit" className="w-full">
                Add Transaction
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Recent Transactions</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-2 max-h-[520px] overflow-y-auto pr-1">
              {filteredTransactions.map((transaction) => (
                <div
                  key={transaction.id}
                  className="rounded-lg border p-3 text-sm"
                >
                  <div className="flex items-center justify-between">
                    <p className="font-medium">{transaction.description}</p>
                    <span
                      className={`font-semibold ${
                        transaction.type === "income"
                          ? "text-emerald-600"
                          : "text-rose-600"
                      }`}
                    >
                      {transaction.type === "income" ? "+" : "-"}
                      {formatINR(transaction.amount)}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {transaction.category} •{" "}
                    {new Date(transaction.date).toLocaleDateString()} •{" "}
                    {transaction.business_unit || "General"}
                  </p>
                  {transaction.counterparty && (
                    <p className="text-xs text-muted-foreground">
                      Counterparty: {transaction.counterparty}
                    </p>
                  )}
                  <div className="mt-2 flex items-center justify-between">
                    <p className="text-xs text-muted-foreground">
                      {transaction.impact_area} • {transaction.payment_channel}
                    </p>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => handleDelete(transaction.id)}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              ))}
              {filteredTransactions.length === 0 && (
                <p className="py-8 text-center text-muted-foreground">
                  No transactions match the selected filters.
                </p>
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
};

export default Transactions;
