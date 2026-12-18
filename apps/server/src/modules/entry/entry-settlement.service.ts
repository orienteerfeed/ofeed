import {
  billingDetailsSchema,
  organizerDetailsSchema,
  formatCzechBankAccount,
  type BillingDetails,
  type OrganizerDetails,
} from '@repo/shared';
import PDFDocument from 'pdfkit';
import { fileURLToPath } from 'node:url';
import type { AppPrismaClient } from '../../db/prisma-client.js';
import { Prisma } from '../../generated/prisma/client.js';
import { ConflictError, NotFoundError } from '../../exceptions/index.js';
import { hasEntryOrderAccess } from './entry-public-access.js';
import { requireEventOwnerOrAdmin, type AuthzAuthContext } from '../../utils/authz.js';

type Amount = Prisma.Decimal;
export type SettlementData = {
  eventName: string;
  eventDate: string;
  generatedAt: string;
  organizer: OrganizerDetails;
  account: string | null;
  payer: BillingDetails | { name: string };
  paymentReference: string;
  currency: string;
  lines: Array<{ label: string; amount: Amount }>;
  total: Amount;
  transfer: Amount;
  cash: Amount;
  balance: Amount;
  undocumentedPaid: boolean;
};
const zero = () => new Prisma.Decimal(0);

type SettlementEntry = Prisma.EntryGetPayload<{
  include: {
    event: true;
    items: true;
    addOnItems: { include: { service: true } };
    payments: true;
  };
}>;

export function buildSettlementData(entry: SettlementEntry, now = new Date()): SettlementData {
  if (entry.status !== 'PROCESSED' || !entry.event.settlementEnabled) {
    throw new ConflictError(
      'Settlement is available only for processed entries with settlement enabled.',
    );
  }
  const organizer = organizerDetailsSchema.parse(entry.event.organizerDetails);
  const eventDate = new Intl.DateTimeFormat('cs-CZ', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: entry.event.timezone,
  }).format(entry.event.date);
  const entryFees = entry.items.reduce((sum, item) => sum.plus(item.fee), zero());
  const rentalFees = entry.items.reduce((sum, item) => sum.plus(item.cardRentalFee ?? 0), zero());
  const lines = [{ label: `Startovné ${eventDate}`, amount: entryFees }];
  if (!rentalFees.isZero()) lines.push({ label: 'Zapůjčení čipů', amount: rentalFees });
  for (const item of entry.addOnItems)
    lines.push({
      label: `${item.service.name} (${item.quantity} × ${item.price.toFixed(2)})`,
      amount: item.price.times(item.quantity),
    });
  if (entry.promoDiscountAmount && !entry.promoDiscountAmount.isZero())
    lines.push({ label: 'Sleva – promo kód', amount: entry.promoDiscountAmount.negated() });
  if (entry.priceAdjustment && !entry.priceAdjustment.isZero())
    lines.push({ label: 'Cenová korekce', amount: entry.priceAdjustment });
  const sum = lines.reduce((total, line) => total.plus(line.amount), zero());
  if (!sum.equals(entry.totalAmount))
    throw new ConflictError('Settlement line items do not match the order total.');
  if (entry.payments.some((payment) => payment.currency !== entry.currency))
    throw new ConflictError('Payment currency does not match the order.');
  const cash = entry.payments
    .filter((p) => p.method === 'CASH')
    .reduce((sum, p) => sum.plus(p.amount), zero());
  const transfer = entry.payments
    .filter((p) => p.method === 'QR')
    .reduce((sum, p) => sum.plus(p.amount), zero());
  return {
    eventName: entry.event.name,
    eventDate,
    generatedAt: new Intl.DateTimeFormat('cs-CZ', {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: entry.event.timezone,
    }).format(now),
    organizer,
    account: entry.event.bankAccountIban
      ? formatCzechBankAccount(entry.event.bankAccountIban) ?? entry.event.bankAccountIban
      : null,
    payer:
      entry.payerDetails == null
        ? { name: `${entry.contactFirstname} ${entry.contactLastname}`.trim() }
        : billingDetailsSchema.parse(entry.payerDetails),
    paymentReference: entry.paymentReference,
    currency: entry.currency,
    lines,
    total: entry.totalAmount,
    transfer,
    cash,
    balance: entry.totalAmount.minus(transfer).minus(cash),
    undocumentedPaid: entry.paid && entry.payments.length === 0 && entry.totalAmount.greaterThan(0),
  };
}

// Settlement PDF in the OFeed "Split" style: brand header, two-column
// parties, an items table with hairlines and a summary with the balance
// highlighted. Colours are sRGB approximations of the app's theme tokens.
const PDF_COLORS = {
  ink: '#16171B',
  muted: '#5F646B',
  line: '#E4E3E0',
  surface: '#F4F3F1',
  success: '#2C7D4B',
  live: '#C8312F',
  symbolAccent: '#7F8F00',
} as const;
const PDF_MARGIN = 48;
const PDF_FOOTER_HEIGHT = 28;
// OFeed symbol (OF monogram), 24 × 24 units; the outer band is the accent.
// See apps/client/src/lib/brandSymbol.ts.
const BRAND_ACCENT = 'M12 2.4H8.024L2.4 8.024V12H4.8V9.018L9.018 4.8H12Z';
const BRAND_BODY =
  'M12 6.6H9.763L6.6 9.763V12H9V10.757L10.757 9H12ZM12 10.8H21.6V13.2H12ZM12 15H18.6V17.4H12ZM12 19.2H15.6V21.6H12Z';

const partyLines = (value: BillingDetails | { name: string }): string[] => {
  const lines = [value.name];
  if ('street' in value) {
    lines.push(`${value.street}, ${value.city}, ${value.postalCode}`);
    lines.push(
      /^[A-Z]{2}$/.test(value.country)
        ? new Intl.DisplayNames(['cs'], { type: 'region' }).of(value.country) ?? value.country
        : value.country,
    );
    if (value.companyId) lines.push(`IČO: ${value.companyId}`);
    if (value.vatId) lines.push(`DIČ: ${value.vatId}`);
  }
  return lines;
};

export function renderSettlementPdf(data: SettlementData): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margins: {
        top: PDF_MARGIN,
        left: PDF_MARGIN,
        right: PDF_MARGIN,
        bottom: PDF_MARGIN + PDF_FOOTER_HEIGHT,
      },
      bufferPages: true,
      info: { Title: 'Vyúčtování vkladů a doplňkových služeb' },
    });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.registerFont(
      'regular',
      fileURLToPath(new URL('../../views/fonts/NotoSans-Regular.ttf', import.meta.url)),
    );
    doc.registerFont(
      'bold',
      fileURLToPath(new URL('../../views/fonts/NotoSans-Bold.ttf', import.meta.url)),
    );

    const left = PDF_MARGIN;
    const width = doc.page.width - PDF_MARGIN * 2;
    const right = left + width;
    const contentBottom = () => doc.page.height - doc.page.margins.bottom;
    const ensureSpace = (height: number) => {
      if (doc.y + height > contentBottom()) {
        doc.addPage();
        doc.y = doc.page.margins.top;
      }
    };
    const money = (value: Amount) =>
      new Intl.NumberFormat('cs-CZ', { style: 'currency', currency: data.currency }).format(
        value.toNumber(),
      );
    const hairline = (y: number, color: string = PDF_COLORS.line, weight = 0.75) => {
      doc.save().moveTo(left, y).lineTo(right, y).lineWidth(weight).strokeColor(color).stroke();
      doc.restore();
    };
    const label = (value: string, x: number, y: number, columnWidth: number) => {
      doc
        .font('bold')
        .fontSize(7.5)
        .fillColor(PDF_COLORS.muted)
        .text(value.toUpperCase(), x, y, { width: columnWidth, characterSpacing: 0.8 });
    };

    // Brand header.
    const top = doc.page.margins.top;
    doc
      .save()
      // The drawn shape spans 2.4–21.6 units; fit it to a 20 pt square at (left, top).
      .translate(left - 2.4 * (20 / 19.2), top - 2.4 * (20 / 19.2))
      .scale(20 / 19.2);
    doc.path(BRAND_ACCENT).fill(PDF_COLORS.symbolAccent);
    doc.path(BRAND_BODY).fill(PDF_COLORS.ink);
    doc.restore();
    doc
      .font('bold')
      .fontSize(14)
      .fillColor(PDF_COLORS.ink)
      .text('OFEED', left + 27, top + 2, { characterSpacing: 0.4, lineBreak: false });
    doc
      .font('regular')
      .fontSize(8.5)
      .fillColor(PDF_COLORS.muted)
      .text(`Vytvořeno ${data.generatedAt}`, left, top + 6, { width, align: 'right' });
    hairline(top + 32, PDF_COLORS.ink, 1.25);

    // Title and event.
    doc
      .font('bold')
      .fontSize(20)
      .fillColor(PDF_COLORS.ink)
      .text('Vyúčtování vkladů a doplňkových služeb', left, top + 50, { width });
    doc.moveDown(0.3);
    doc.font('bold').fontSize(12).fillColor(PDF_COLORS.ink).text(data.eventName, { width });
    doc.font('regular').fontSize(10).fillColor(PDF_COLORS.muted).text(data.eventDate, { width });

    // Parties: organiser and payer side by side.
    doc.moveDown(1.4);
    const gap = 24;
    const columnWidth = (width - gap) / 2;
    const partiesTop = doc.y;
    const column = (x: number, title: string, lines: string[]) => {
      label(title, x, partiesTop, columnWidth);
      let y = partiesTop + 14;
      lines.forEach((line, index) => {
        doc
          .font(index === 0 ? 'bold' : 'regular')
          .fontSize(10)
          .fillColor(index === 0 ? PDF_COLORS.ink : PDF_COLORS.muted)
          .text(line, x, y, { width: columnWidth });
        y = doc.y + 1;
      });
      return y;
    };
    const organizerLines = partyLines(data.organizer);
    if (data.account) organizerLines.push(`ČÚ: ${data.account}`);
    const payerLines = [...partyLines(data.payer), `VS: ${data.paymentReference}`];
    const partiesBottom = Math.max(
      column(left, 'Pořadatel', organizerLines),
      column(left + columnWidth + gap, 'Plátce', payerLines),
    );
    doc.x = left;
    doc.y = partiesBottom + 22;

    // Items table.
    const amountWidth = 120;
    const labelWidth = width - amountWidth - 24;
    const tableHeader = () => {
      ensureSpace(26);
      const y = doc.y;
      doc.save().rect(left, y, width, 20).fill(PDF_COLORS.surface).restore();
      label('Položka', left + 8, y + 6.5, labelWidth);
      doc
        .font('bold')
        .fontSize(7.5)
        .fillColor(PDF_COLORS.muted)
        .text('ČÁSTKA', right - amountWidth - 8, y + 6.5, {
          width: amountWidth,
          align: 'right',
          characterSpacing: 0.8,
        });
      doc.x = left;
      doc.y = y + 20;
    };
    tableHeader();
    for (const line of data.lines) {
      doc.font('regular').fontSize(10);
      const height = doc.heightOfString(line.label, { width: labelWidth }) + 12;
      if (doc.y + height > contentBottom()) {
        doc.addPage();
        doc.y = doc.page.margins.top;
        tableHeader();
      }
      const y = doc.y;
      doc.fillColor(PDF_COLORS.ink).text(line.label, left + 8, y + 6, { width: labelWidth });
      doc.text(money(line.amount), right - amountWidth - 8, y + 6, {
        width: amountWidth,
        align: 'right',
      });
      hairline(y + height);
      doc.x = left;
      doc.y = y + height;
    }

    // Summary, right-aligned, with the balance highlighted.
    const summaryWidth = 320;
    const summaryLeft = right - summaryWidth;
    const summaryLabelWidth = summaryWidth - amountWidth - 8;
    const summaryRow = (text: string, amount: Amount, bold = false) => {
      doc.font(bold ? 'bold' : 'regular').fontSize(10);
      const height = doc.heightOfString(text, { width: summaryLabelWidth }) + 10;
      ensureSpace(height);
      const y = doc.y;
      doc
        .fillColor(bold ? PDF_COLORS.ink : PDF_COLORS.muted)
        .text(text, summaryLeft, y + 5, { width: summaryLabelWidth });
      doc
        .fillColor(PDF_COLORS.ink)
        .text(money(amount), right - amountWidth - 8, y + 5, {
          width: amountWidth,
          align: 'right',
        });
      doc.x = left;
      doc.y = y + height;
    };
    doc.y += 10;
    summaryRow('Poplatky za přihlášku celkem', data.total, true);
    summaryRow('Uhrazeno převodem / QR', data.transfer);
    summaryRow('Přijato v hotovosti', data.cash);

    ensureSpace(44);
    const balanceY = doc.y + 6;
    const balanceColor = data.balance.isZero()
      ? PDF_COLORS.success
      : data.balance.isNegative()
      ? PDF_COLORS.ink
      : PDF_COLORS.live;
    doc.save().rect(summaryLeft, balanceY, summaryWidth, 34).fill(PDF_COLORS.surface).restore();
    doc.save().rect(summaryLeft, balanceY, 3, 34).fill(balanceColor).restore();
    doc
      .font('bold')
      .fontSize(10.5)
      .fillColor(PDF_COLORS.ink)
      .text(
        data.balance.isNegative() ? 'Přeplatek k vrácení' : 'Zbývá uhradit',
        summaryLeft + 12,
        balanceY + 11,
        { width: summaryWidth - amountWidth - 20 },
      );
    doc
      .font('bold')
      .fontSize(13)
      .fillColor(balanceColor)
      .text(money(data.balance.abs()), right - amountWidth - 8, balanceY + 9, {
        width: amountWidth,
        align: 'right',
      });
    doc.x = left;
    doc.y = balanceY + 34;

    if (data.undocumentedPaid) {
      doc.moveDown(1);
      ensureSpace(30);
      doc
        .font('regular')
        .fontSize(9)
        .fillColor(PDF_COLORS.live)
        .text(
          'Přihláška je označena jako zaplacená, ale úhrada není v evidenci doložena.',
          left,
          doc.y,
          {
            width,
          },
        );
    }

    // Signature.
    ensureSpace(90);
    doc.y += 48;
    const signatureY = doc.y;
    doc
      .save()
      .moveTo(left, signatureY)
      .lineTo(left + 220, signatureY)
      .lineWidth(0.75)
      .strokeColor(PDF_COLORS.muted)
      .stroke()
      .restore();
    doc
      .font('regular')
      .fontSize(9)
      .fillColor(PDF_COLORS.muted)
      .text(`${data.eventDate} · ${data.organizer.name}`, left, signatureY + 5, { width: 220 });

    // Footer on every page (drawn into the reserved bottom margin).
    const range = doc.bufferedPageRange();
    for (let index = range.start; index < range.start + range.count; index += 1) {
      doc.switchToPage(index);
      const bottomMargin = doc.page.margins.bottom;
      doc.page.margins.bottom = 0;
      const footerY = doc.page.height - PDF_MARGIN - 10;
      hairline(footerY - 8);
      doc
        .font('regular')
        .fontSize(8)
        .fillColor(PDF_COLORS.muted)
        .text('Vytvořeno v OFeed · ofeed.live', left, footerY, { width, lineBreak: false });
      doc.text(`Strana ${index - range.start + 1} / ${range.count}`, left, footerY, {
        width,
        align: 'right',
        lineBreak: false,
      });
      doc.page.margins.bottom = bottomMargin;
    }
    doc.end();
  });
}

export async function generateEntrySettlement(
  prisma: AppPrismaClient,
  eventId: string,
  entryId: string,
) {
  const entry = await prisma.entry.findFirst({
    where: { id: entryId, eventId },
    include: {
      event: true,
      items: true,
      addOnItems: { include: { service: true } },
      payments: true,
    },
  });
  if (!entry) throw new NotFoundError('Entry order not found.');
  return {
    content: await renderSettlementPdf(buildSettlementData(entry)),
    filename: `vyuctovani-${entry.paymentReference}.pdf`,
  };
}

export async function downloadEntrySettlement(
  prisma: AppPrismaClient,
  auth: AuthzAuthContext,
  eventId: string,
  entryId: string,
  accessToken?: string,
) {
  if (!accessToken || !hasEntryOrderAccess(accessToken, entryId))
    await requireEventOwnerOrAdmin(prisma, auth, eventId);
  return generateEntrySettlement(prisma, eventId, entryId);
}
