import { useState, useEffect, useMemo, useCallback } from "react";
import { toast } from "sonner";
import {
  BarChart,
  Bar,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  ResponsiveContainer,
} from "recharts";
import { Download, Loader2, Trash2 } from "lucide-react";
import { emitFinancialDataUpdate, subscribeFinancialDataUpdate } from "@/lib/realtime";
import { buildInvoiceInsights, InvoiceRecord } from "@/lib/financialInsights";
import { exportEntityReport, exportEntityReportCSV } from "@/services/entityReportExporter";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { useAuth } from "@/hooks/useAuth";
import { invoicesAPI } from "@/integrations/mongodb/api";

const BUSINESS_UNITS = ["Global", "Retail", "Enterprise", "D2C"];
const PRIORITIES = ["low", "medium", "high"];
const STATUS_OPTIONS: InvoiceRecord["status"][] = ["pending", "paid", "overdue"];

const formatINR = (value: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(value);

const Invoices = () => {
  const { user } = useAuth();
  const [invoices, setInvoices] = useState<InvoiceRecord[]>([]);
  const [isReportGenerating, setIsReportGenerating] = useState(false);
  const [formData, setFormData] = useState({
    invoice_number: "",
    client_name: "",
    date: new Date().toISOString().split("T")[0],
    due_date: "",
    amount: "",
    status: "pending" as InvoiceRecord["status"],
    business_unit: BUSINESS_UNITS[0],
    project_code: "",
    priority: PRIORITIES[1] as "low" | "medium" | "high",
    collection_probability: "0.85",
  });
  const [filters, setFilters] = useState({
    search: "",
    status: "all",
    businessUnit: "all",
    priority: "all",
  });

  const fetchInvoices = useCallback(async () => {
    if (!user) return;
    try {
      const data = await invoicesAPI.getAll();
      setInvoices(data as InvoiceRecord[]);
    } catch (error) {
      console.error("Failed to fetch invoices:", error);
      toast.error("Failed to fetch invoices");
    }
  }, [user]);

  useEffect(() => {
    if (!user) return;
    fetchInvoices();
    const interval = setInterval(fetchInvoices, 5000);
    const unsubscribe = subscribeFinancialDataUpdate((payload) => {
      if (payload.entity === "invoice") {
        fetchInvoices();
      }
    });
    return () => {
      clearInterval(interval);
      unsubscribe();
    };
  }, [user, fetchInvoices]);

  const insights = useMemo(() => buildInvoiceInsights(invoices), [invoices]);

  const filteredInvoices = useMemo(() => {
    return invoices.filter((invoice) => {
      const matchesStatus =
        filters.status === "all" ? true : invoice.status === filters.status;
      const matchesBU =
        filters.businessUnit === "all"
          ? true
          : (invoice.business_unit || BUSINESS_UNITS[0]) === filters.businessUnit;
      const matchesPriority =
        filters.priority === "all"
          ? true
          : (invoice.priority || "medium") === filters.priority;
      const matchesSearch =
        filters.search.length === 0
          ? true
          : invoice.client_name.toLowerCase().includes(filters.search.toLowerCase()) ||
            invoice.invoice_number.toLowerCase().includes(filters.search.toLowerCase());
      return matchesStatus && matchesBU && matchesPriority && matchesSearch;
    });
  }, [invoices, filters]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    try {
      await invoicesAPI.create({
        invoice_number: formData.invoice_number,
        client_name: formData.client_name,
        date: formData.date,
        due_date: formData.due_date,
        amount: parseFloat(formData.amount),
        status: formData.status,
        business_unit: formData.business_unit,
        project_code: formData.project_code,
        priority: formData.priority,
        collection_probability: parseFloat(formData.collection_probability),
      });
      toast.success("Invoice added successfully");
      emitFinancialDataUpdate({ entity: "invoice", action: "create" });
      await fetchInvoices();
      setFormData({
        invoice_number: "",
        client_name: "",
        date: new Date().toISOString().split("T")[0],
        due_date: "",
        amount: "",
        status: "pending",
        business_unit: BUSINESS_UNITS[0],
        project_code: "",
        priority: PRIORITIES[1] as "low" | "medium" | "high",
        collection_probability: "0.85",
      });
    } catch (error: any) {
      toast.error(error.message || "Failed to add invoice");
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await invoicesAPI.delete(id);
      toast.success("Invoice deleted");
      emitFinancialDataUpdate({ entity: "invoice", action: "delete" });
      await fetchInvoices();
    } catch (error: any) {
      toast.error(error.message || "Failed to delete invoice");
    }
  };

  const handleReport = async () => {
    if (invoices.length === 0) {
      toast.warning("Add invoices to generate a report");
      return;
    }
    setIsReportGenerating(true);
    try {
      const kpis = [
        { label: "Pending", value: formatINR(insights.totals.pending) },
        { label: "Overdue", value: formatINR(insights.totals.overdue) },
        { label: "Collection rate", value: `${insights.collectionRate.toFixed(1)}%` },
        { label: "DSO", value: `${insights.dso.toFixed(1)} days` },
      ];

      // Export CSV with KPI columns
      exportEntityReportCSV({
        title: "Receivables Health Report",
        entity: "Invoices",
        kpis,
      });

      // Export PDF report
      await exportEntityReport({
        title: "Receivables Health Report",
        entity: "Invoices",
        subtitle: "Cash conversion and client level signals",
        meta: {
          "Open receivables": formatINR(insights.totals.pending + insights.totals.overdue),
          "Clients in pipeline": `${new Set(invoices.map((inv) => inv.client_name)).size}`,
        },
        kpis,
        table: {
          title: "Invoice ledger (preview)",
          headers: ["Invoice", "Client", "Status", "Due", "Amount"],
          rows: filteredInvoices.map((invoice) => [
            invoice.invoice_number,
            invoice.client_name,
            invoice.status,
            new Date(invoice.due_date).toLocaleDateString(),
            formatINR(invoice.amount),
          ]),
          maxPreviewRows: 15,
        },
        insights: insights.insights,
      });
      toast.success("Invoice report exported (PDF and CSV)");
    } catch (error) {
      toast.error("Failed to export report");
    } finally {
      setIsReportGenerating(false);
    }
  };

  const getStatusBadge = (status: InvoiceRecord["status"]) => {
    const variants: Record<InvoiceRecord["status"], "default" | "secondary" | "destructive"> = {
      pending: "secondary",
      paid: "default",
      overdue: "destructive",
    };
    return <Badge variant={variants[status]}>{status}</Badge>;
  };

  const summaryCards = [
    { label: "Pending", value: formatINR(insights.totals.pending) },
    { label: "Overdue", value: formatINR(insights.totals.overdue) },
    { label: "Paid", value: formatINR(insights.totals.paid) },
    { label: "DSO", value: `${insights.dso.toFixed(1)} days` },
  ];

  return (
    <div className="container mx-auto px-4 py-8 space-y-6" id="invoices-report-root">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="text-3xl font-bold">
            <span className="gradient-text">Invoice Command Center</span>
          </h1>
          <p className="text-muted-foreground">
            Enterprise-grade receivable analytics plugged into MongoDB.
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
              <CardTitle className="text-sm text-muted-foreground">{card.label}</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-2xl font-semibold">{card.value}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Filters</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-4">
          <div>
            <Label>Search</Label>
            <Input
              placeholder="Client / invoice"
              value={filters.search}
              onChange={(e) => setFilters({ ...filters, search: e.target.value })}
            />
          </div>
          <div>
            <Label>Status</Label>
            <Select
              value={filters.status}
              onValueChange={(value) => setFilters({ ...filters, status: value })}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All</SelectItem>
                {STATUS_OPTIONS.map((status) => (
                  <SelectItem key={status} value={status}>
                    {status}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label>Business Unit</Label>
            <Select
              value={filters.businessUnit}
              onValueChange={(value) =>
                setFilters({ ...filters, businessUnit: value })
              }
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All</SelectItem>
                {BUSINESS_UNITS.map((unit) => (
                  <SelectItem key={unit} value={unit}>
                    {unit}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label>Priority</Label>
            <Select
              value={filters.priority}
              onValueChange={(value) => setFilters({ ...filters, priority: value })}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All</SelectItem>
                {PRIORITIES.map((priority) => (
                  <SelectItem key={priority} value={priority}>
                    {priority}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <Card data-chart-card>
          <CardHeader>
            <CardTitle>Aging buckets</CardTitle>
          </CardHeader>
          <CardContent className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={insights.agingBuckets}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="bucket" />
                <YAxis />
                <Tooltip formatter={(value: number) => formatINR(value)} />
                <Bar dataKey="value" fill="#f97316" radius={[8, 8, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        <Card data-chart-card>
          <CardHeader>
            <CardTitle>Collection pipeline</CardTitle>
          </CardHeader>
          <CardContent className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={insights.pipeline}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="month" />
                <YAxis />
                <Tooltip formatter={(value: number) => formatINR(value)} />
                <Line type="monotone" dataKey="value" stroke="#10b981" strokeWidth={2} />
              </LineChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Client spotlight</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-3">
          {Array.from(
            filteredInvoices.reduce((acc, invoice) => {
              const total = acc.get(invoice.client_name) || 0;
              acc.set(invoice.client_name, total + invoice.amount);
              return acc;
            }, new Map<string, number>()),
          )
            .slice(0, 3)
            .map(([client, amount]) => (
              <div key={client} className="rounded-lg border p-4">
                <p className="text-sm text-muted-foreground">{client}</p>
                <p className="text-xl font-semibold">{formatINR(amount)}</p>
                <p className="text-xs text-muted-foreground">Open receivables</p>
              </div>
            ))}
          {filteredInvoices.length === 0 && (
            <p className="text-sm text-muted-foreground">
              Add invoices to see client-level intelligence.
            </p>
          )}
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Add new invoice</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="grid gap-4 md:grid-cols-2">
                <div>
                  <Label>Invoice Number</Label>
                  <Input
                    value={formData.invoice_number}
                    onChange={(e) =>
                      setFormData({ ...formData, invoice_number: e.target.value })
                    }
                    required
                  />
                </div>
                <div>
                  <Label>Client Name</Label>
                  <Input
                    value={formData.client_name}
                    onChange={(e) =>
                      setFormData({ ...formData, client_name: e.target.value })
                    }
                    required
                  />
                </div>
              </div>
              <div className="grid gap-4 md:grid-cols-2">
                <div>
                  <Label>Issue Date</Label>
                  <Input
                    type="date"
                    value={formData.date}
                    onChange={(e) =>
                      setFormData({ ...formData, date: e.target.value })
                    }
                    required
                  />
                </div>
                <div>
                  <Label>Due Date</Label>
                  <Input
                    type="date"
                    value={formData.due_date}
                    onChange={(e) =>
                      setFormData({ ...formData, due_date: e.target.value })
                    }
                    required
                  />
                </div>
              </div>
              <div className="grid gap-4 md:grid-cols-2">
                <div>
                  <Label>Amount</Label>
                  <Input
                    type="number"
                    value={formData.amount}
                    onChange={(e) =>
                      setFormData({ ...formData, amount: e.target.value })
                    }
                    required
                  />
                </div>
                <div>
                  <Label>Status</Label>
                  <Select
                    value={formData.status}
                    onValueChange={(value: InvoiceRecord["status"]) =>
                      setFormData({ ...formData, status: value })
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {STATUS_OPTIONS.map((status) => (
                        <SelectItem key={status} value={status}>
                          {status}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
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
                  <Label>Project / PO</Label>
                  <Input
                    value={formData.project_code}
                    onChange={(e) =>
                      setFormData({ ...formData, project_code: e.target.value })
                    }
                    placeholder="Project ref."
                  />
                </div>
              </div>
              <div className="grid gap-4 md:grid-cols-2">
                <div>
                  <Label>Priority</Label>
                  <Select
                    value={formData.priority}
                    onValueChange={(value: "low" | "medium" | "high") =>
                      setFormData({ ...formData, priority: value })
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {PRIORITIES.map((priority) => (
                        <SelectItem key={priority} value={priority}>
                          {priority}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label>Collection Probability</Label>
                  <Input
                    type="number"
                    step="0.01"
                    min="0"
                    max="1"
                    value={formData.collection_probability}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        collection_probability: e.target.value,
                      })
                    }
                  />
                </div>
              </div>
              <Button type="submit" className="w-full">
                Add Invoice
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Receivables list</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-3 max-h-[520px] overflow-y-auto pr-1 text-sm">
              {filteredInvoices.map((invoice) => (
                <div key={invoice.id} className="rounded-lg border p-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="font-medium">{invoice.invoice_number}</p>
                      <p className="text-xs text-muted-foreground">
                        {invoice.client_name} • {invoice.business_unit || "Global"}
                      </p>
                    </div>
                    {getStatusBadge(invoice.status)}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Due {new Date(invoice.due_date).toLocaleDateString()} •{" "}
                    {invoice.priority?.toUpperCase()} priority
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {invoice.project_code || "General"} • {formatINR(invoice.amount)}
                  </p>
                  <div className="mt-2 flex items-center justify-between">
                    <p className="text-xs text-muted-foreground">
                      Probability {(invoice.collection_probability ?? 0.85) * 100}%
                    </p>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => handleDelete(invoice.id)}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              ))}
              {filteredInvoices.length === 0 && (
                <p className="py-8 text-center text-muted-foreground">
                  No invoices match the current filters.
                </p>
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
};

export default Invoices;

