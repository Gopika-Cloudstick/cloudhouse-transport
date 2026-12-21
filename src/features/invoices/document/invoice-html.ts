import type { Invoice } from "@/core/types/invoice-types"
import type { CompanyDetails } from "@/core/types/setting-types"
import { customerPersonName, formatAmount, formatMoney } from "@/core/utils/format"
import { amountInWords, formatInvoiceDate, formatNumber, lineVat, round2 } from "@/core/utils/invoice-calc"
import { invoiceHasVat } from "@/core/utils/invoice-vat"

// The invoice document: one HTML page used for the preview, the PDF and printing.
// Black on white only (greys for secondary text and hairlines), so it prints the same on any printer. It shows every
// detail a UAE tax invoice needs: seller and buyer with their TRN, number, dates, per-line VAT and the totals in AED.

/** Arimo has the same letter widths as Arial, which phones do not have, so lines break the same on every phone. */
export interface DocumentFonts {
	regular: string
	bold: string
	italic: string
	boldItalic: string
}

export interface DocumentOptions {
	fonts?: DocumentFonts
	/** "screen" adds the page margins around the sheet; "print" leaves them to the printer settings. */
	target: "screen" | "print"
	/** iOS prints one CSS pixel as one point (1/72 inch) where browsers use 1/96 inch, so sizes shrink to match. */
	scale?: number
}

export function escapeHtml(value: unknown): string {
	return String(value ?? "")
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;")
		.replace(/'/g, "&#39;")
}

const e = escapeHtml
/** A line of text that may be empty: nothing is printed for an empty value. */
const line = (value: string | undefined, before = "") => (value ? `<div>${before}${e(value)}</div>` : "")
/** A small grey label in front of a value. */
const label = (text: string) => `<span class="k">${text}</span> `
/** A label and value pair in a two-column list; left out when the value is empty. */
const pair = (name: string, value: string, className = "") => (value ? `<dt>${name}</dt><dd${className ? ` class="${className}"` : ""}>${value}</dd>` : "")

function phones(value: string): string {
	const numbers = value
		.split(/[,;\n]+/)
		.map((item) => item.trim())
		.filter(Boolean)
	return numbers.length > 0 ? `<div>${label("Tel")}${numbers.map((number) => `<span class="nowrap">${e(number)}</span>`).join(", ")}</div>` : ""
}

function seller(company: CompanyDetails): string {
	return `<div class="seller"><div class="brand">${e(company.company_name)}</div><div>${line(company.company_address)}${phones(company.company_phone ?? "")}${line(company.company_email)}${company.company_trn ? `<div>${label("TRN")}${e(company.company_trn)}</div>` : ""}</div></div>`
}

function header(company: CompanyDetails): string {
	return `<header class="top">${seller(company)}<div class="title"><h1>TAX INVOICE</h1></div></header>`
}

function parties(invoice: Invoice): string {
	const { customer } = invoice
	const period = invoice.period_from && invoice.period_to ? `${formatInvoiceDate(invoice.period_from)} to ${formatInvoiceDate(invoice.period_to)}` : ""
	const billTo = `<div class="billto"><div class="caption">Bill to</div><div class="party">${e(customer.company || customer.name)}</div>${line(customerPersonName(customer))}${line(customer.address)}${line(customer.phone, label("Tel"))}${line(customer.tax_id, label("TRN"))}${line(invoice.attention, label("Attn"))}</div>`
	const facts = `<dl class="facts">${pair("Invoice no.", e(invoice.invoice_number), "strong")}${pair("Invoice date", formatInvoiceDate(invoice.issue_date))}${pair("Due date", formatInvoiceDate(invoice.due_date))}${pair("Invoice period", period)}${pair("Reference", e(invoice.ref_number))}${pair("Project", e(invoice.project_name))}</dl>`
	return `<section class="parties">${billTo}${facts}</section>`
}

function items(invoice: Invoice): string {
	const list = invoice.items ?? []
	// when the invoice charges VAT on some lines, a 0% line is shown as "Not included"
	const hasVat = invoiceHasVat(list)
	const rows = list
		.map((item, index) => {
			const vat = lineVat(item.amount, item.tax_percent)
			const discount = Number(item.discount_percent) ? `${formatNumber(item.discount_percent)}%` : "–"
			return `<tr><td class="c muted">${index + 1}</td><td class="pre">${e(item.description)}</td><td class="r">${formatNumber(item.quantity)}</td><td class="r">${formatAmount(item.unit_price)}</td><td class="r">${discount}</td><td class="r">${formatNumber(item.tax_percent)}%</td><td class="r">${formatAmount(item.amount)}</td><td class="r">${hasVat && Number(item.tax_percent) === 0 ? '<span class="muted excluded">Not included</span>' : formatAmount(vat)}</td><td class="r strong">${formatAmount(round2(item.amount + vat))}</td></tr>`
		})
		.join("")
	return `<table class="items">
<colgroup><col class="w-sl"><col><col class="w-qty"><col class="w-unit"><col class="w-disc"><col class="w-rate"><col class="w-amt"><col class="w-vat"><col class="w-amt"></colgroup>
<thead><tr><th class="c">#</th><th>Description</th><th class="r">Qty</th><th class="r">Unit price</th><th class="r">Discount</th><th class="r">VAT</th><th class="r">Taxable value</th><th class="r">VAT amount</th><th class="r">Amount</th></tr></thead>
<tbody>${rows}</tbody>
</table>
<div class="currency">All amounts in AED</div>`
}

/** Deductions are often typed as "Less: advance"; the word is printed once, not twice. */
const withoutLess = (text: string) => text.replace(/^\s*less\s*:\s*/i, "")

function summary(invoice: Invoice): string {
	const deductions = invoice.deductions ?? []
	const row = (name: string, amount: string, className = "") => `<tr${className ? ` class="${className}"` : ""}><td>${name}</td><td class="r">${amount}</td></tr>`
	const less =
		deductions.length > 0
			? row("Total including VAT (before deductions)", formatMoney(round2(invoice.subtotal + invoice.tax_total))) + deductions.map((item) => row(`Less: ${e(withoutLess(item.description))}`, `-${formatMoney(item.amount)}`)).join("")
			: ""
	const totals = `<table class="totals">${row("Taxable amount", formatMoney(invoice.subtotal))}${row("Total VAT", formatMoney(invoice.tax_total))}${less}${row(deductions.length > 0 ? "Net payable amount" : "Total including VAT", formatMoney(invoice.total), "grand")}</table>`
	const note = (name: string, value: string, className = "") => (value ? `<div class="note ${className}"><div class="caption">${name}</div><div class="pre">${e(value)}</div></div>` : "")
	const words = `<div class="note"><div class="caption">Amount in words</div><div class="words">${e(amountInWords(invoice.total))}</div></div>`
	return `<section class="summary"><div class="notes">${words}${note("Payment terms", invoice.payment_terms)}${note("Notes", invoice.notes)}</div>${totals}</section>`
}

function footer(company: CompanyDetails): string {
	const hasBank = [company.bank_name, company.bank_account_name, company.bank_account_no, company.bank_iban, company.bank_branch, company.bank_swift].some(Boolean)
	const payee = e(company.bank_account_name || company.company_name || "")
	const payment = hasBank
		? `<div class="caption">Bank details</div><div class="bank"><dl>${pair("Account name", payee, "strong")}${pair("Bank", e(company.bank_name))}${pair("Branch", e(company.bank_branch))}</dl><dl>${pair("Account no.", e(company.bank_account_no))}${pair("IBAN", e(company.bank_iban))}${pair("SWIFT code", e(company.bank_swift))}</dl></div>`
		: `<div class="caption">Payment</div><div>Please make all cheques payable to <b>${e(company.company_name)}</b>.</div>`
	return `<footer class="foot"><div class="payment">${payment}</div><div class="thanks">Thank you for your business.</div><p class="generated">This is an electronically generated invoice and does not require a signature or company stamp.</p></footer>`
}

function styles({ fonts, target, scale = 1 }: DocumentOptions): string {
	const u = (px: number) => `${Math.round(px * scale * 1000) / 1000}px`
	const face = (data: string, weight: number, style: string) => `@font-face{font-family:Arimo;font-weight:${weight};font-style:${style};src:url(data:font/ttf;base64,${data}) format("truetype")}`
	const screen = target === "screen"
	const ink = "#111"
	const grey = "#666"
	const hairline = `${u(0.75)} solid #d4d4d4`
	const rule = `${u(1.5)} solid ${ink}`
	return `${fonts ? face(fonts.regular, 400, "normal") + face(fonts.bold, 700, "normal") + face(fonts.italic, 400, "italic") + face(fonts.boldItalic, 700, "italic") : ""}
@page{size:A4;margin:8mm}
*{box-sizing:border-box}
html,body{margin:0;padding:0;background:#fff;-webkit-text-size-adjust:100%;text-size-adjust:100%;-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{font-family:Arimo,Arial,Helvetica,sans-serif;font-size:${u(11)};line-height:1.5;color:${ink}}
.sheet{position:relative;display:flex;flex-direction:column;${screen ? "width:794px;min-height:1123px;padding:48px 44px 36px" : `min-height:${u(1058)};padding:${u(16)} ${u(12)} 0`}}
p{margin:0}
b,.strong{font-weight:700}
.muted{color:${grey}}
.k{color:${grey}}
.nowrap{white-space:nowrap}
.pre{white-space:pre-wrap;overflow-wrap:anywhere}
.c{text-align:center}
.r{text-align:right}
.caption{margin-bottom:${u(5)};color:${grey};font-size:${u(9)};font-weight:700;letter-spacing:${u(1.2)};text-transform:uppercase}
.top{display:flex;justify-content:space-between;align-items:flex-start;gap:${u(32)};padding-bottom:${u(18)};border-bottom:${rule}}
.seller{flex:1 1 auto;min-width:0;overflow-wrap:anywhere}
.brand{margin-bottom:${u(6)};font-size:${u(17)};line-height:1.25;font-weight:700;letter-spacing:${u(1.5)};text-transform:uppercase}
.title{flex:0 0 auto;text-align:right}
h1{margin:0;font-size:${u(24)};line-height:1.2;font-weight:400;letter-spacing:${u(5)}}
.parties{display:flex;justify-content:space-between;gap:${u(32)};padding:${u(20)} 0 ${u(22)}}
.billto{flex:1 1 0;min-width:0;overflow-wrap:anywhere}
.party{font-size:${u(12.5)};font-weight:700}
dl{display:grid;grid-template-columns:auto auto;margin:0}
dt{color:${grey};white-space:nowrap}
dd{margin:0;text-align:right;overflow-wrap:anywhere}
.facts{flex:0 1 auto;align-self:flex-start;gap:${u(4)} ${u(24)};min-width:${u(230)};max-width:48%}
table{width:100%;border-collapse:collapse}
.items{table-layout:fixed}
.items th{padding:${u(7)} ${u(5)};border-top:${rule};border-bottom:${rule};font-size:${u(9)};font-weight:700;letter-spacing:${u(0.6)};text-transform:uppercase;text-align:left;vertical-align:bottom}
.items td{padding:${u(8)} ${u(5)};border-bottom:${hairline};vertical-align:top;overflow-wrap:anywhere}
.items tbody tr:last-child td{border-bottom:${rule}}
.items .c{text-align:center}
.items .r{text-align:right}
thead{display:table-header-group}
tr{break-inside:avoid;page-break-inside:avoid}
.w-sl{width:${u(26)}}.w-qty{width:${u(38)}}.w-unit{width:${u(80)}}.w-disc{width:${u(56)}}.w-rate{width:${u(38)}}.w-vat{width:${u(74)}}.w-amt{width:${u(80)}}
.excluded{font-size:${u(10)};white-space:nowrap}
.currency{margin-top:${u(5)};color:${grey};font-size:${u(9)};text-align:right}
.summary{display:flex;justify-content:space-between;align-items:flex-start;gap:${u(36)};margin-top:${u(16)};break-inside:avoid;page-break-inside:avoid}
.notes{flex:1 1 auto;min-width:0}
.note+.note{margin-top:${u(12)}}
.words{font-style:italic}
.totals{flex:0 0 ${u(300)};width:${u(300)}}
.totals td{padding:${u(4)} 0}
.totals td+td{padding-left:${u(16)};white-space:nowrap}
.totals .grand td{padding-top:${u(9)};border-top:${rule};font-size:${u(13)};font-weight:700}
.foot{margin-top:auto;padding-top:${u(28)};break-inside:avoid;page-break-inside:avoid}
.payment{padding-top:${u(14)};border-top:${hairline}}
.bank{display:grid;grid-template-columns:1fr 1fr;gap:${u(32)}}
.bank dd{overflow-wrap:anywhere}
.bank dl{grid-template-columns:auto auto;gap:${u(3)} ${u(16)};align-content:start}
.bank dd{text-align:left}
.thanks{margin-top:${u(22)};font-size:${u(12)};font-style:italic;text-align:center}
.generated{margin-top:${u(6)};color:${grey};font-size:${u(9)};text-align:center}
.cancelled{position:absolute;top:40%;left:50%;transform:translate(-50%,-50%) rotate(-18deg);padding:0 ${u(24)};border:${u(5)} solid rgba(0,0,0,.14);color:rgba(0,0,0,.14);font-size:${u(72)};line-height:1.3;font-weight:700;letter-spacing:${u(8)};white-space:nowrap}`
}

export function buildInvoiceHtml(invoice: Invoice, company: CompanyDetails, options: DocumentOptions): string {
	return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="${options.target === "screen" ? "width=794" : "width=device-width, initial-scale=1"}"><title>${e(invoice.invoice_number)}</title><style>${styles(options)}</style></head><body><div class="sheet">
${invoice.status === "cancelled" ? '<div class="cancelled">CANCELLED</div>' : ""}${header(company)}
${parties(invoice)}
${items(invoice)}
${summary(invoice)}
${footer(company)}
</div></body></html>`
}
