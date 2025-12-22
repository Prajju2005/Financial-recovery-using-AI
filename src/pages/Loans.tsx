import { useState, useEffect, useMemo, useCallback } from "react";
import { toast } from "sonner";
import {
  PieChart,
  Pie,
  Cell,
  ResponsiveContainer,
  Tooltip,
  BarChart,
  Bar,
  CartesianGrid,
  XAxis,
  YAxis,
} from "recharts";
import { Download, Loader2, Trash2 } from "lucide-react";
import { emitFinancialDataUpdate, subscribeFinancialDataUpdate } from "@/lib/realtime";
import { buildLoanInsights, LoanRecord } from "@/lib/financialInsights";
import { exportEntityReport, exportEntityReportCSV } from "@/services/entityReportExporter";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { useAuth } from "@/hooks/useAuth";
import { loansAPI } from "@/integrations/mongodb/api";

const BUSINESS_UNITS = ["Corporate", "Retail", "D2C", "International"];
const PURPOSES = ["Working Capital", "Inventory Bridge", "Marketing Push", "CAPEX Refresh"];
const RISK_RATINGS = ["Conservative", "Moderate", "Aggressive"];

const COLORS = ["#0ea5e9", "#6366f1", "#f97316", "#22c55e", "#ef4444"];

const formatINR = (value: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(value);

const Loans = () => {
  const { user } = useAuth();
  const [loans, setLoans] = useState<LoanRecord[]>([]);
  const [isReportGenerating, setIsReportGenerating] = useState(false);
  const [formData, setFormData] = useState({
    loan_name: "",
    principal_amount: "",
    interest_rate: "",
    start_date: new Date().toISOString().split("T")[0],
    end_date: "",
    monthly_payment: "",
    status: "active" as "active" | "paid" | "defaulted",
    lender: "",
    purpose: PURPOSES[0],
    business_unit: BUSINESS_UNITS[0],
    risk_rating: RISK_RATINGS[1],
    collateral: "",
  });

  const fetchLoans = useCallback(async () => {
    if (!user) return;
    try {
      const data = await loansAPI.getAll();
      setLoans(data as LoanRecord[]);
    } catch (error) {
      console.error("Failed to fetch loans:", error);
      toast.error("Failed to fetch loans");
    }
  }, [user]);

  useEffect(() => {
    if (!user) return;
    fetchLoans();
    const interval = setInterval(fetchLoans, 5000);
    const unsubscribe = subscribeFinancialDataUpdate((payload) => {
      if (payload.entity === "loan") {
        fetchLoans();
      }
    });
    return () => {
      clearInterval(interval);
      unsubscribe();
    };
  }, [user, fetchLoans]);

  const insights = useMemo(() => buildLoanInsights(loans), [loans]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;

    try {
      await loansAPI.create({
        loan_name: formData.loan_name,
        principal_amount: parseFloat(formData.principal_amount),
        interest_rate: parseFloat(formData.interest_rate),
        start_date: formData.start_date,
        end_date: formData.end_date,
        monthly_payment: parseFloat(formData.monthly_payment),
        status: formData.status,
        lender: formData.lender,
        purpose: formData.purpose,
        business_unit: formData.business_unit,
        risk_rating: formData.risk_rating,
        collateral: formData.collateral,
      });

      toast.success("Loan added successfully");
      emitFinancialDataUpdate({ entity: "loan", action: "create" });
      await fetchLoans();
      setFormData({
        loan_name: "",
        principal_amount: "",
        interest_rate: "",
        start_date: new Date().toISOString().split("T")[0],
        end_date: "",
        monthly_payment: "",
        status: "active",
        lender: "",
        purpose: PURPOSES[0],
        business_unit: BUSINESS_UNITS[0],
        risk_rating: RISK_RATINGS[1],
        collateral: "",
      });
    } catch (error: any) {
      toast.error(error.message || "Failed to add loan");
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await loansAPI.delete(id);
      toast.success("Loan deleted");
      emitFinancialDataUpdate({ entity: "loan", action: "delete" });
      await fetchLoans();
    } catch (error: any) {
      toast.error(error.message || "Failed to delete loan");
    }
  };

  const getStatusBadge = (status: string) => {
    const variants: Record<string, "default" | "secondary" | "destructive"> = {
      active: "default",
      paid: "secondary",
      defaulted: "destructive",
    };
    return <Badge variant={variants[status]}>{status}</Badge>;
  };

  const handleReport = async () => {
    if (loans.length === 0) {
      toast.warning("Add loans to generate a report");
      return;
    }
    setIsReportGenerating(true);
    try {
      const kpis = [
        { label: "Outstanding", value: formatINR(insights.outstanding) },
        {
          label: "Average coupon",
          value: `${(
            loans.reduce((sum, loan) => sum + loan.interest_rate, 0) /
            loans.length
          ).toFixed(1)}%`,
        },
        {
          label: "Average tenure",
          value: `${(
            loans.reduce(
              (sum, loan) =>
                sum + (new Date(loan.end_date).getTime() - new Date(loan.start_date).getTime()),
              0,
            ) /
            loans.length /
            (1000 * 60 * 60 * 24 * 30)
          ).toFixed(1)} months`,
        },
      ];

      // Export CSV with KPI columns
      exportEntityReportCSV({
        title: "Loan Portfolio Heatmap",
        entity: "Loans",
        kpis,
      });

      // Export PDF report
      await exportEntityReport({
        title: "Loan Portfolio Heatmap",
        entity: "Loans",
        subtitle: "Debt exposure, repayment cadence and risk per business unit",
        meta: {
          "Active exposure": formatINR(insights.outstanding),
          "Facilities tracked": `${loans.length}`,
        },
        kpis,
        table: {
          title: "Loan book snapshot",
          headers: ["Loan", "BU", "Purpose", "Status", "Principal", "Coupon"],
          rows: loans.map((loan) => [
            loan.loan_name,
            loan.business_unit || "Corporate",
            loan.purpose || "Working Capital",
            loan.status,
            formatINR(loan.principal_amount),
            `${loan.interest_rate}%`,
          ]),
        },
        insights: insights.insights,
      });
      toast.success("Loan report exported (PDF and CSV)");
    } catch (error) {
      toast.error("Failed to export report");
    } finally {
      setIsReportGenerating(false);
    }
  };

  const summaryCards = [
    {
      label: "Active Exposure",
      value: formatINR(insights.outstanding),
      subtext: "Sum of principal for active loans",
    },
    {
      label: "Facilities",
      value: `${loans.length}`,
      subtext: "Total number of credit lines",
    },
    {
      label: "Average Coupon",
      value:
        loans.length > 0
          ? `${(
              loans.reduce((sum, loan) => sum + loan.interest_rate, 0) /
              loans.length
            ).toFixed(1)}%`
          : "0%",
      subtext: "Weighted average interest rate",
    },
    {
      label: "Monthly Debt Service",
      value: formatINR(
        loans
          .filter((loan) => loan.status === "active")
          .reduce((sum, loan) => sum + loan.monthly_payment, 0),
      ),
      subtext: "Upcoming cash-out",
    },
  ];

  return (
    <div className="container mx-auto px-4 py-8 space-y-6" id="loans-report-root">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="text-3xl font-bold">
            <span className="gradient-text">Loan Intelligence</span>
          </h1>
          <p className="text-muted-foreground">
            Track leverage, lender mix and repayment runway with Mongo-backed data.
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          <Button onClick={handleReport} disabled={isReportGenerating}>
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
              <p className="text-2xl font-semibold">{card.value}</p>
              <p className="text-xs text-muted-foreground">{card.subtext}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-1" data-chart-card>
          <CardHeader>
            <CardTitle>Status mix</CardTitle>
          </CardHeader>
          <CardContent className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={insights.statusMix}
                  dataKey="value"
                  nameKey="status"
                  label={({ status, percent }) =>
                    `${status} ${(percent * 100).toFixed(0)}%`
                  }
                >
                  {insights.statusMix.map((entry, index) => (
                    <Cell key={entry.status} fill={COLORS[index % COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip formatter={(value: number) => formatINR(value)} />
              </PieChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        <Card className="xl:col-span-2" data-chart-card>
          <CardHeader>
            <CardTitle>Next 12 months debt service</CardTitle>
          </CardHeader>
          <CardContent className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={insights.schedule}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="month" />
                <YAxis />
                <Tooltip formatter={(value: number) => formatINR(value)} />
                <Bar dataKey="value" fill="#0ea5e9" radius={[8, 8, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Loan strategy canvas</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-3">
          {insights.riskSurface.slice(0, 3).map((dimension) => (
            <div key={dimension.dimension} className="rounded-lg border p-4">
              <p className="text-xs text-muted-foreground">{dimension.dimension}</p>
              <p className="text-xl font-semibold">
                {formatINR(dimension.exposure)}
              </p>
              <p className="text-xs text-muted-foreground">
                Monthly outflow {formatINR(dimension.monthlyPayment)}
              </p>
            </div>
          ))}
          {insights.riskSurface.length === 0 && (
            <p className="text-sm text-muted-foreground">
              Add loans to view business unit leverage insights.
            </p>
          )}
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Add new loan</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="grid gap-4 md:grid-cols-2">
                <div>
                  <Label htmlFor="loan_name">Loan Name</Label>
                  <Input
                    id="loan_name"
                    value={formData.loan_name}
                    onChange={(e) =>
                      setFormData({ ...formData, loan_name: e.target.value })
                    }
                    required
                  />
                </div>
                <div>
                  <Label htmlFor="lender">Lender</Label>
                  <Input
                    id="lender"
                    value={formData.lender}
                    onChange={(e) =>
                      setFormData({ ...formData, lender: e.target.value })
                    }
                    placeholder="Bank / NBFC"
                  />
                </div>
              </div>
              <div className="grid gap-4 md:grid-cols-3">
                <div>
                  <Label htmlFor="principal_amount">Principal (INR)</Label>
                  <Input
                    id="principal_amount"
                    type="number"
                    value={formData.principal_amount}
                    onChange={(e) =>
                      setFormData({ ...formData, principal_amount: e.target.value })
                    }
                    required
                  />
                </div>
                <div>
                  <Label htmlFor="interest_rate">Interest Rate (%)</Label>
                  <Input
                    id="interest_rate"
                    type="number"
                    step="0.01"
                    value={formData.interest_rate}
                    onChange={(e) =>
                      setFormData({ ...formData, interest_rate: e.target.value })
                    }
                    required
                  />
                </div>
                <div>
                  <Label htmlFor="monthly_payment">Monthly Payment</Label>
                  <Input
                    id="monthly_payment"
                    type="number"
                    value={formData.monthly_payment}
                    onChange={(e) =>
                      setFormData({ ...formData, monthly_payment: e.target.value })
                    }
                    required
                  />
                </div>
              </div>
              <div className="grid gap-4 md:grid-cols-2">
                <div>
                  <Label>Purpose</Label>
                  <Select
                    value={formData.purpose}
                    onValueChange={(value) =>
                      setFormData({ ...formData, purpose: value })
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {PURPOSES.map((item) => (
                        <SelectItem key={item} value={item}>
                          {item}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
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
              </div>
              <div className="grid gap-4 md:grid-cols-2">
                <div>
                  <Label>Risk Rating</Label>
                  <Select
                    value={formData.risk_rating}
                    onValueChange={(value) =>
                      setFormData({ ...formData, risk_rating: value })
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {RISK_RATINGS.map((rating) => (
                        <SelectItem key={rating} value={rating}>
                          {rating}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label>Collateral</Label>
                  <Input
                    value={formData.collateral}
                    onChange={(e) =>
                      setFormData({ ...formData, collateral: e.target.value })
                    }
                    placeholder="Asset pledged"
                  />
                </div>
              </div>
              <div className="grid gap-4 md:grid-cols-2">
                <div>
                  <Label htmlFor="start_date">Start Date</Label>
                  <Input
                    id="start_date"
                    type="date"
                    value={formData.start_date}
                    onChange={(e) =>
                      setFormData({ ...formData, start_date: e.target.value })
                    }
                    required
                  />
                </div>
                <div>
                  <Label htmlFor="end_date">End Date</Label>
                  <Input
                    id="end_date"
                    type="date"
                    value={formData.end_date}
                    onChange={(e) =>
                      setFormData({ ...formData, end_date: e.target.value })
                    }
                    required
                  />
                </div>
              </div>
              <div className="grid gap-4 md:grid-cols-2">
                <div>
                  <Label>Status</Label>
                  <Select
                    value={formData.status}
                    onValueChange={(value: "active" | "paid" | "defaulted") =>
                      setFormData({ ...formData, status: value })
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="active">Active</SelectItem>
                      <SelectItem value="paid">Paid</SelectItem>
                      <SelectItem value="defaulted">Defaulted</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <Button type="submit" className="w-full">
                Add Loan
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Portfolio registry</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-3 max-h-[520px] overflow-y-auto pr-1 text-sm">
              {loans.map((loan) => (
                <div key={loan.id} className="rounded-lg border p-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="font-medium">{loan.loan_name}</p>
                      <p className="text-xs text-muted-foreground">
                        {loan.lender || "Lender TBD"} • {loan.business_unit || "Corporate"}
                      </p>
                    </div>
                    {getStatusBadge(loan.status)}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Principal {formatINR(loan.principal_amount)} • Coupon {loan.interest_rate}%
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Monthly payment {formatINR(loan.monthly_payment)} • {loan.purpose}
                  </p>
                  <div className="mt-2 flex items-center justify-between">
                    <p className="text-xs text-muted-foreground">
                      {new Date(loan.start_date).toLocaleDateString()} -{" "}
                      {new Date(loan.end_date).toLocaleDateString()}
                    </p>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => handleDelete(loan.id)}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              ))}
              {loans.length === 0 && (
                <p className="py-8 text-center text-muted-foreground">
                  No loans yet
                </p>
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
};

export default Loans;
