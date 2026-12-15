import type { Invoice } from "@/core/types/invoice-types"
import type { CompanyDetails } from "@/core/types/setting-types"
import { customerPersonName, formatMoney } from "@/core/utils/format"
import { amountInWords, formatInvoiceDate, formatNumber, lineVat, round2 } from "@/core/utils/invoice-calc"
import { invoiceHasVat } from "@/core/utils/invoice-vat"

// The invoice document: one HTML page used for the preview, the PDF and printing. Content, order and sizes follow the
// web's print layout (frontend/src/modules/invoices/components/InvoiceSheet.tsx and the .tpl styles).

/** Arimo has the same letter widths as Arial, which phones do not have, so lines break where they do on the web. */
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

const FILL_ROWS = 11
const FILL_ROW_HEIGHT = 24
const COLUMNS = 9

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
const line = (value: string, before = "", className = "") => (value ? `<div${className ? ` class="${className}"` : ""}>${before}${e(value)}</div>` : "")

/** Room left under the items, so that a short invoice still fills the page. 0 when the items fill it themselves. */
export function fillHeight(descriptions: string[]): number {
	const used = descriptions.reduce((sum, text) => sum + Math.max(1, text.split("\n").length) * 16.5 + 8, 0)
	return Math.max(0, Math.round(FILL_ROWS * FILL_ROW_HEIGHT - used))
}

function companyPhone(value: string): string {
	const numbers = value
		.split(/[,;\n]+/)
		.map((item) => item.trim())
		.filter(Boolean)
	return numbers.length > 0 ? `<div>Phone: ${numbers.map((number) => `<span class="phone">${e(number)}</span>`).join(", ")}</div>` : ""
}

function bankDetails(company: CompanyDetails): string {
	const hasBank = [company.bank_name, company.bank_account_name, company.bank_account_no, company.bank_iban, company.bank_branch, company.bank_swift].some(Boolean)
	const name = e((company.bank_account_name || company.company_name || "").toUpperCase())
	const rows = hasBank
		? `<div>BANK DETAILS:</div><div>${name}</div>${line(company.bank_account_no, "Account No. ")}${line(company.bank_iban, "IBAN : ")}${line(company.bank_name)}${line(company.bank_branch, "Branch: ")}${line(company.bank_swift, "SWIFT CODE: ")}`
		: `<div>${e((company.company_name || "").toUpperCase())}</div>`
	return `<p>Please make all cheques payable to:</p><div class="bank">${rows}</div>`
}

function header(invoice: Invoice, company: CompanyDetails): string {
	const { customer } = invoice
	const period = invoice.period_from && invoice.period_to ? `${formatInvoiceDate(invoice.period_from)} to ${formatInvoiceDate(invoice.period_to)}` : ""
	const contact =
		invoice.attention || invoice.project_name
			? `<div class="row"><div class="cell">${invoice.attention ? `Attn: <b>${e(invoice.attention)}</b>` : ""}</div><div class="cell">${invoice.project_name ? `Project name :- <b>${e(invoice.project_name)}</b>` : ""}</div></div>`
			: ""
	return `<div class="box">
<div class="row"><div class="cell"><div class="name">${e(company.company_name)}</div>${line(company.company_address)}${companyPhone(company.company_phone ?? "")}${line(company.company_email, "Email ")}${line(company.company_trn, "TRN : ", "strong")}</div>
<div class="cell"><dl><dt>Invoice Date :</dt><dd>${formatInvoiceDate(invoice.issue_date)}</dd><dt>Invoice Due date :</dt><dd>${formatInvoiceDate(invoice.due_date)}</dd>${period ? `<dt>Invoice period :</dt><dd>${period}</dd>` : ""}</dl></div></div>
<div class="row"><div class="cell"><div class="name">${e(customer.company || customer.name)}</div>${line(customerPersonName(customer))}${line(customer.address)}${line(customer.phone, "Phone: ")}${line(customer.tax_id, "TRN : ")}</div>
<div class="cell"><dl><dt>Invoice No:</dt><dd class="strong">${e(invoice.invoice_number)}</dd>${invoice.ref_number ? `<dt>Ref Number :</dt><dd>${e(invoice.ref_number)}</dd>` : ""}</dl></div></div>
${contact}</div>`
}

function table(invoice: Invoice): string {
	const items = invoice.items ?? []
	const deductions = invoice.deductions ?? []
	// when the invoice charges VAT on some lines, a 0% line is shown as "Not included"
	const hasVat = invoiceHasVat(items)
	const rows = items
		.map((item, index) => {
			const vat = lineVat(item.amount, item.tax_percent)
			return `<tr><td class="c">${index + 1}</td><td class="pre">${e(item.description)}</td><td class="c">${formatNumber(item.quantity)}</td><td class="r">${formatNumber(item.unit_price)}</td><td class="c">${formatNumber(item.discount_percent)}%</td><td class="c">${formatNumber(item.tax_percent)}%</td><td class="r">${formatMoney(item.amount)}</td><td class="r">${hasVat && Number(item.tax_percent) === 0 ? "Not included" : formatMoney(vat)}</td><td class="r">${formatMoney(round2(item.amount + vat))}</td></tr>`
		})
		.join("")
	const fill = fillHeight(items.map((item) => item.description)) > 0 ? `<tr class="fill">${"<td></td>".repeat(COLUMNS)}</tr>` : ""
	const total = (label: string, amount: string, className = "") => `<tr${className ? ` class="${className}"` : ""}><td></td><td class="r pre" colspan="7">${label}</td><td class="r">${amount}</td></tr>`
	const less = deductions.length > 0 ? total("Total Including VAT (before deductions)", formatMoney(round2(invoice.subtotal + invoice.tax_total))) + deductions.map((item) => total(`Less: ${e(item.description)}`, `-${formatMoney(item.amount)}`)).join("") : ""
	return `<table>
<colgroup><col class="w-sl"><col><col class="w-qty"><col class="w-unit"><col class="w-disc"><col class="w-vat"><col class="w-amt"><col class="w-amt"><col class="w-amt"></colgroup>
<thead><tr><th>SL. No</th><th>Description</th><th>Quantity (Nos)</th><th>Unit Price (AED)</th><th>Discount</th><th>VAT Rate</th><th>Taxable value (AED)</th><th>VAT Amount (AED)</th><th>Gross Amount (AED)</th></tr></thead>
<tbody>${rows}${fill}</tbody>
<tfoot>${total("Taxable Amount", formatMoney(invoice.subtotal))}${total("Total VAT", formatMoney(invoice.tax_total))}${less}${total(deductions.length > 0 ? "Net Payable Amount" : "Total Including VAT", formatMoney(invoice.total), "strong")}<tr class="strong"><td class="r" colspan="2">In Words</td><td class="c" colspan="7">${e(amountInWords(invoice.total))}</td></tr></tfoot>
</table>`
}

function styles({ fonts, target, scale = 1 }: DocumentOptions): string {
	const u = (px: number) => `${Math.round(px * scale * 1000) / 1000}px`
	const face = (data: string, weight: number, style: string) => `@font-face{font-family:Arimo;font-weight:${weight};font-style:${style};src:url(data:font/ttf;base64,${data}) format("truetype")}`
	const screen = target === "screen"
	return `${fonts ? face(fonts.regular, 400, "normal") + face(fonts.bold, 700, "normal") + face(fonts.italic, 400, "italic") + face(fonts.boldItalic, 700, "italic") : ""}
@page{size:A4;margin:8mm}
*{box-sizing:border-box}
html,body{margin:0;padding:0;background:#fff;-webkit-text-size-adjust:100%;text-size-adjust:100%;-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{font-family:Arimo,Arial,Helvetica,sans-serif;font-size:${u(11)};line-height:1.5;color:#111}
.sheet{position:relative;display:flex;flex-direction:column;${screen ? "width:794px;min-height:1123px;padding:30px" : `min-height:${u(1058)}`}}
h1{margin:0 0 ${u(10)};text-align:center;font-size:${u(20)};line-height:1.3;font-weight:700}
p{margin:0}
.box{border:${u(1)} solid #222;break-inside:avoid;page-break-inside:avoid}
.row{display:flex}
.row+.row{border-top:${u(1)} solid #222}
.cell{flex:1 1 0;min-width:0;padding:${u(8)} ${u(10)};overflow-wrap:anywhere}
.row .cell:first-child{flex-grow:1.2;border-right:${u(1)} solid #222}
.name{font-size:${u(12)};font-weight:700}
.strong,.strong td,b{font-weight:700}
.phone{white-space:nowrap}
dl{display:grid;grid-template-columns:auto 1fr;gap:${u(3)} ${u(12)};margin:0}
dt{white-space:nowrap}
dd{margin:0;text-align:right;overflow-wrap:anywhere}
table{flex:1 0 auto;width:100%;margin-top:-${u(1)};border-collapse:collapse;table-layout:fixed}
th,td{border:${u(1)} solid #222;padding:${u(4)} ${u(5)};vertical-align:top}
th{font-size:${u(10)};font-weight:700;text-align:center;vertical-align:middle}
tbody td{border-top:0;border-bottom:0;overflow-wrap:anywhere}
tbody tr{height:1px}
tbody tr.fill{height:auto}
tfoot tr{height:${u(26)}}
tfoot td{vertical-align:middle}
thead{display:table-header-group}
tfoot{display:table-row-group}
tr{break-inside:avoid;page-break-inside:avoid}
.c{text-align:center}
.r{text-align:right}
.pre{white-space:pre-wrap}
.w-sl{width:${u(42)}}.w-qty{width:${u(64)}}.w-unit{width:${u(84)}}.w-disc{width:${u(60)}}.w-vat{width:${u(46)}}.w-amt{width:${u(104)}}
.after{margin-top:${u(10)};break-inside:avoid;page-break-inside:avoid}
.line{display:flex;gap:${u(6)};margin-bottom:${u(4)}}
.line span{white-space:nowrap}
.line div{white-space:pre-wrap;overflow-wrap:anywhere;min-width:0}
.terms{font-style:italic}
.bank{margin:${u(6)} 0 ${u(18)};font-weight:700;line-height:1.6}
.generated{margin-top:${u(12)};font-weight:700;font-style:italic}
.cancelled{position:absolute;top:38%;left:50%;transform:translate(-50%,-50%) rotate(-18deg);padding:0 ${u(24)};border:${u(6)} solid rgba(180,0,0,.18);color:rgba(180,0,0,.18);font-size:${u(72)};line-height:1.3;font-weight:700;letter-spacing:${u(4)};white-space:nowrap}`
}

export function buildInvoiceHtml(invoice: Invoice, company: CompanyDetails, options: DocumentOptions): string {
	const text = (label: string, value: string, className = "") => (value ? `<div class="line ${className}"><span>${label}</span><div>${e(value)}</div></div>` : "")
	return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="${options.target === "screen" ? "width=794" : "width=device-width, initial-scale=1"}"><title>${e(invoice.invoice_number)}</title><style>${styles(options)}</style></head><body><div class="sheet">
${invoice.status === "cancelled" ? '<div class="cancelled">CANCELLED</div>' : ""}<h1>TAX INVOICE</h1>
${header(invoice, company)}
${table(invoice)}
<div class="after">${text("Payment terms:", invoice.payment_terms, "terms")}${text("Notes:", invoice.notes)}${bankDetails(company)}<p class="generated">This is an electronically generated invoice which does not require a signature or company stamp</p></div>
</div></body></html>`
}
