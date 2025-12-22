import jsPDF from 'jspdf';

export type EntityKpi = {
  label: string;
  value: string;
  helperText?: string;
};

export type EntityReportTable = {
  title: string;
  headers: string[];
  rows: (string | number)[][];
  maxPreviewRows?: number;
};

export type EntityReportOptions = {
  title: string;
  entity: string;
  generatedAt?: Date;
  subtitle?: string;
  meta?: Record<string, string>;
  kpis: EntityKpi[];
  table?: EntityReportTable;
  insights?: string[];
};

const DEFAULT_PAGE_MARGIN = 15;

const drawWrappedText = (
  pdf: jsPDF,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight = 5,
) => {
  const lines = pdf.splitTextToSize(text, maxWidth);
  lines.forEach((line, index) => {
    pdf.text(line, x, y + index * lineHeight);
  });
  return y + lines.length * lineHeight;
};

export const exportEntityReport = async ({
  title,
  entity,
  subtitle,
  generatedAt = new Date(),
  meta = {},
  kpis,
  table,
  insights = [],
}: EntityReportOptions): Promise<void> => {
  const pdf = new jsPDF('p', 'mm', 'a4');
  const pageWidth = pdf.internal.pageSize.getWidth();
  const printableWidth = pageWidth - DEFAULT_PAGE_MARGIN * 2;
  let yOffset = 20;

  pdf.setFontSize(18);
  pdf.setTextColor(34, 34, 34);
  pdf.text(title, pageWidth / 2, yOffset, { align: 'center' });

  if (subtitle) {
    yOffset += 7;
    pdf.setFontSize(11);
    pdf.setTextColor(100, 100, 100);
    pdf.text(subtitle, pageWidth / 2, yOffset, { align: 'center' });
  }

  yOffset += 7;
  pdf.setFontSize(9);
  pdf.text(
    `Entity: ${entity} | Generated: ${generatedAt.toLocaleString()}`,
    pageWidth / 2,
    yOffset,
    { align: 'center' },
  );

  yOffset += 10;

  if (Object.keys(meta).length > 0) {
    pdf.setFontSize(10);
    pdf.setTextColor(0, 0, 0);
    pdf.text('Context', DEFAULT_PAGE_MARGIN, yOffset);
    yOffset += 5;
    pdf.setFontSize(9);
    Object.entries(meta).forEach(([label, value]) => {
      yOffset = drawWrappedText(
        pdf,
        `${label}: ${value}`,
        DEFAULT_PAGE_MARGIN,
        yOffset,
        printableWidth,
      ) + 2;
    });
    yOffset += 3;
  }

  pdf.setFontSize(10);
  pdf.setTextColor(0, 0, 0);
  pdf.text('Key Metrics', DEFAULT_PAGE_MARGIN, yOffset);
  yOffset += 6;

  const columnWidth = printableWidth / 2;
  pdf.setFontSize(11);
  kpis.forEach((kpi, index) => {
    const col = index % 2;
    const row = Math.floor(index / 2);
    const x = DEFAULT_PAGE_MARGIN + col * columnWidth;
    const currentY = yOffset + row * 10;
    pdf.text(kpi.label, x, currentY);
    pdf.setFontSize(12);
    pdf.setTextColor(45, 98, 234);
    pdf.text(kpi.value, x, currentY + 5);
    pdf.setTextColor(0, 0, 0);
    pdf.setFontSize(11);
    if (kpi.helperText) {
      pdf.setFontSize(8);
      pdf.setTextColor(120, 120, 120);
      pdf.text(kpi.helperText, x, currentY + 9);
      pdf.setFontSize(11);
      pdf.setTextColor(0, 0, 0);
    }
  });

  yOffset += Math.ceil(kpis.length / 2) * 12 + 10;

  if (table) {
    if (yOffset > 240) {
      pdf.addPage();
      yOffset = 20;
    }
    pdf.setFontSize(10);
    pdf.text(table.title, DEFAULT_PAGE_MARGIN, yOffset);
    yOffset += 6;
    pdf.setFontSize(8);
    const previewRows = table.rows.slice(0, table.maxPreviewRows ?? 12);

    const headerLine = table.headers.join(' | ');
    yOffset = drawWrappedText(
      pdf,
      headerLine,
      DEFAULT_PAGE_MARGIN,
      yOffset,
      printableWidth,
    );
    yOffset += 2;
    pdf.setDrawColor(200, 200, 200);
    pdf.line(
      DEFAULT_PAGE_MARGIN,
      yOffset,
      pageWidth - DEFAULT_PAGE_MARGIN,
      yOffset,
    );
    yOffset += 3;
    pdf.setFontSize(8);
    previewRows.forEach((row) => {
      const line = row.map((item) => String(item)).join(' | ');
      yOffset = drawWrappedText(
        pdf,
        line,
        DEFAULT_PAGE_MARGIN,
        yOffset,
        printableWidth,
      ) + 1;
      if (yOffset > 270) {
        pdf.addPage();
        yOffset = 20;
      }
    });

    if (table.rows.length > previewRows.length) {
      pdf.setFontSize(8);
      pdf.setTextColor(120, 120, 120);
      pdf.text(
        `Showing ${previewRows.length} of ${table.rows.length} records`,
        DEFAULT_PAGE_MARGIN,
        yOffset + 4,
      );
      pdf.setTextColor(0, 0, 0);
      yOffset += 8;
    }
  }

  if (insights.length > 0) {
    if (yOffset > 240) {
      pdf.addPage();
      yOffset = 20;
    }
    pdf.setFontSize(10);
    pdf.text('Operational Insights', DEFAULT_PAGE_MARGIN, yOffset);
    yOffset += 6;
    pdf.setFontSize(9);
    insights.forEach((insight, index) => {
      yOffset = drawWrappedText(
        pdf,
        `${index + 1}. ${insight}`,
        DEFAULT_PAGE_MARGIN,
        yOffset,
        printableWidth,
      ) + 3;
      if (yOffset > 270) {
        pdf.addPage();
        yOffset = 20;
      }
    });
  }

  const pages = pdf.getNumberOfPages();
  pdf.setFontSize(8);
  for (let i = 1; i <= pages; i++) {
    pdf.setPage(i);
    pdf.setTextColor(150, 150, 150);
    pdf.text(
      `AI CFO Suite • ${entity} report • Page ${i} of ${pages}`,
      pageWidth / 2,
      290,
      { align: 'center' },
    );
  }

  pdf.save(
    `${entity.toLowerCase().replace(/\s+/g, '-')}-report-${
      generatedAt.toISOString().split('T')[0]
    }.pdf`,
  );
};

export const exportEntityReportCSV = ({
  title,
  entity,
  generatedAt = new Date(),
  kpis,
}: {
  title: string;
  entity: string;
  generatedAt?: Date;
  kpis: EntityKpi[];
}): void => {
  // Create CSV content with only KPI columns
  const csvRows: string[] = [];
  
  // Header row
  csvRows.push('Metric,Value');
  
  // Add KPIs
  kpis.forEach((kpi) => {
    const label = kpi.label.replace(/,/g, ';'); // Replace commas in labels
    const value = kpi.value.replace(/,/g, ''); // Remove commas from values
    csvRows.push(`${label},${value}`);
  });
  
  // Add metadata
  csvRows.push('');
  csvRows.push(`Report,${title}`);
  csvRows.push(`Entity,${entity}`);
  csvRows.push(`Generated,${generatedAt.toLocaleString()}`);
  
  const csvContent = csvRows.join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const link = document.createElement('a');
  const url = URL.createObjectURL(blob);
  link.setAttribute('href', url);
  link.setAttribute(
    'download',
    `${entity.toLowerCase().replace(/\s+/g, '-')}-kpi-report-${generatedAt.toISOString().split('T')[0]}.csv`,
  );
  link.style.visibility = 'hidden';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
};


