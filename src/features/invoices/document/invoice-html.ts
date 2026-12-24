import { locale } from "@/core/locale"
import type { BusinessBrand } from "@/core/types/auth-types"
import type { Invoice } from "@/core/types/invoice-types"
import type { CompanyDetails } from "@/core/types/setting-types"
import { currencyCode, customerPersonName, formatMoney } from "@/core/utils/format"
import { amountInWords, formatInvoiceDate, formatNumber, lineVat, round2 } from "@/core/utils/invoice-calc"
import { invoiceHasVat } from "@/core/utils/invoice-vat"

// The invoice document: one HTML page used for the preview, the PDF and printing. It follows the company's tax invoice
// template: a boxed header (seller and dates, buyer and number), a fully ruled item table with the totals and the amount
// in words under it, then the notes and bank details. Black on white only, so it prints the same on any printer, unless
// CloudHouse has given the business a brand in the Super Admin console: then a letterhead arranged as set there (logo,
// short name, subtitle) heads the page, the title, column headings and total are in its colours, and its font and text
// size are used.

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
	/** The business's logo as a data: URI (PNG, JPEG or WEBP checked by the server), printed above the seller. */
	logo?: string
	/** The business's brand from the session (see the top of this file); none keeps the black-on-white invoice. */
	brand?: BusinessBrand | null
}

const HEX = /^#[0-9a-fA-F]{6}$/

/** The fonts a brand can choose (the same keys as the console's Typography and the server's list). */
const BRAND_FONTS: Record<string, string> = {
	arimo: "Arimo,Arial,Helvetica,sans-serif",
	system: 'system-ui,-apple-system,"Segoe UI",Roboto,sans-serif',
	serif: 'Georgia,"Times New Roman",serif',
}
const FONT_SCALES: Record<string, number> = { compact: 0.92, default: 1, comfortable: 1.08 }

type HeaderItem = "logo" | "title" | "sub"
type HeaderNode = { dir: "row" | "col"; children: (HeaderItem | HeaderNode)[] }
interface HeaderLayout {
	tree: HeaderNode
	align: "start" | "center" | "spread"
	pad: "compact" | "normal" | "roomy"
	logoShape: "square" | "wide"
	logoWidth: number
	titleSize: number
	subSize: number
}

/** The console's classic header: the logo beside the name, the subtitle under the name. */
const CLASSIC: HeaderLayout = { tree: { dir: "row", children: ["logo", { dir: "col", children: ["title", "sub"] }] }, align: "start", pad: "normal", logoShape: "square", logoWidth: 48, titleSize: 0, subSize: 0 }

/** The stored header arrangement (the console's kit headerLayout, checked by the server); anything unexpected is the classic one. */
export function parseLetterhead(raw: string | undefined): HeaderLayout {
	if (!raw) return CLASSIC
	try {
		const o = JSON.parse(raw) as Record<string, unknown>
		const node = (v: unknown, depth: number): HeaderItem | HeaderNode | null => {
			if (v === "logo" || v === "title" || v === "sub") return v
			const n = v as { dir?: unknown; children?: unknown }
			if (depth > 6 || !n || (n.dir !== "row" && n.dir !== "col") || !Array.isArray(n.children)) return null
			const children = n.children.map((c) => node(c, depth + 1))
			return children.every((c) => c !== null) ? { dir: n.dir, children: children as (HeaderItem | HeaderNode)[] } : null
		}
		const tree = node(o.tree, 0)
		const num = (v: unknown, min: number, max: number, fallback: number) => (typeof v === "number" && v >= min && v <= max ? v : fallback)
		const pick = <T extends string>(v: unknown, set: T[], fallback: T): T => (set.includes(v as T) ? (v as T) : fallback)
		if (!tree || typeof tree === "string") return CLASSIC
		return {
			tree,
			align: pick(o.align, ["start", "center", "spread"], "start"),
			pad: pick(o.pad, ["compact", "normal", "roomy"], "normal"),
			logoShape: pick(o.logoShape, ["square", "wide"], "square"),
			logoWidth: num(o.logoWidth, 24, 212, 48),
			titleSize: num(o.titleSize, 10, 40, 0),
			subSize: num(o.subSize, 6, 16, 0),
		}
	} catch {
		return CLASSIC
	}
}

/** The brand's colours when it has a complete set (an older server, or no colour chosen, keeps black on white). */
function brandColours(brand: BusinessBrand | null | undefined) {
	const r = brand?.color ? brand.resolved : undefined
	return r && [r.brand, r.nav, r.nav_fg, r.on_brand].every((c) => HEX.test(c)) ? r : null
}

/** Whether the business's brand changes the invoice at all. */
function branded(brand: BusinessBrand | null | undefined): brand is BusinessBrand {
	return !!brand && (!!brandColours(brand) || !!brand.header_layout || !!brand.short_name || !!brand.tagline)
}

/** The tax wording printed on the invoice: the business's own, or the locale's. */
function taxWords(company: CompanyDetails): { tax: string; taxId: string } {
	return { tax: company.tax_label?.trim() || locale().taxLabel, taxId: company.tax_id_label?.trim() || locale().taxIdLabel }
}

/** Only an image data URI the server could have sent is put in the page; anything else is left out. */
export function safeLogo(logo: string | undefined): string {
	return logo && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(logo) ? logo : ""
}

const COLUMNS = 9
/** The height of an A4 page inside the 8 mm print margins (1062.5px), less room for rounding, so a one-page invoice never spills onto a blank second page. */
const PAGE_HEIGHT = 1040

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
const line = (value: string | undefined, before = "", className = "") => (value ? `<div${className ? ` class="${className}"` : ""}>${before}${e(value)}</div>` : "")

function companyPhone(value: string): string {
	const numbers = value
		.split(/[,;\n]+/)
		.map((item) => item.trim())
		.filter(Boolean)
	return numbers.length > 0 ? `<div>Phone: ${numbers.map((number) => `<span class="phone">${e(number)}</span>`).join(", ")}</div>` : ""
}

/** A due date on the invoice date is printed as "On receipt", as on the template. */
function dueDate(invoice: Invoice): string {
	const due = formatInvoiceDate(invoice.due_date)
	return !due || due === formatInvoiceDate(invoice.issue_date) ? "On receipt" : due
}

/** The letterhead: the logo, the short name (or the company name) and the subtitle, arranged as in the console's Header section. */
function letterhead(company: CompanyDetails, logo: string, brand: BusinessBrand): string {
	const layout = parseLetterhead(brand.header_layout)
	const title = brand.short_name?.trim() || company.company_name || ""
	const sub = (brand.tagline ?? "").trim()
	const shown = (item: HeaderItem) => (item === "logo" ? !!logo : item === "sub" ? !!sub : !!title)
	const backing = brand.logo_display === "light-pad" || brand.logo_display === "dark-pad" ? ` ${brand.logo_display}` : ""
	const render = (child: HeaderItem | HeaderNode): string => {
		if (typeof child === "string") {
			if (!shown(child)) return ""
			if (child === "logo") return `<img class="lh-logo ${layout.logoShape}${backing}" src="${logo}" alt="">`
			return child === "title" ? `<div class="lh-title">${e(title)}</div>` : `<div class="lh-sub">${e(sub)}</div>`
		}
		const inner = child.children.map(render).join("")
		return inner ? `<div class="lh-${child.dir}">${inner}</div>` : ""
	}
	return `<div class="lh" data-align="${layout.align}" data-pad="${layout.pad}">${render(layout.tree)}</div>`
}

function header(invoice: Invoice, company: CompanyDetails, logo: string): string {
	const { customer } = invoice
	const { taxId } = taxWords(company)
	const period = invoice.period_from && invoice.period_to ? `${formatInvoiceDate(invoice.period_from)} to ${formatInvoiceDate(invoice.period_to)}` : ""
	const fact = (name: string, value: string, className = "") => (value ? `<dt>${name}</dt><dd${className ? ` class="${className}"` : ""}>${value}</dd>` : "")
	const contact =
		invoice.attention || invoice.project_name
			? `<div class="row"><div class="cell">${invoice.attention ? `Attn: <b>${e(invoice.attention)}</b>` : ""}</div><div class="cell">${invoice.project_name ? `Project name: <b>${e(invoice.project_name)}</b>` : ""}</div></div>`
			: ""
	return `<div class="box">
<div class="row"><div class="cell">${logo ? `<img class="logo" src="${logo}" alt="">` : ""}<div class="name">${e(company.company_name)}</div>${line(company.company_address)}${companyPhone(company.company_phone ?? "")}${line(company.company_email, "Email ")}${line(company.company_trn, `${e(taxId)} : `, "strong")}</div>
<div class="cell"><dl>${fact("Invoice Date :", formatInvoiceDate(invoice.issue_date))}${fact("Invoice Due date :", dueDate(invoice))}${fact("Invoice period :", period)}</dl></div></div>
<div class="row"><div class="cell"><div class="name">${e(customer.company || customer.name)}</div>${line(customerPersonName(customer))}${line(customer.address)}${line(customer.phone, "Phone: ")}${line(customer.tax_id, `${e(taxId)} : `)}</div>
<div class="cell"><dl>${fact("Invoice No:", e(invoice.invoice_number), "strong")}${fact("Ref Number :", e(invoice.ref_number))}</dl></div></div>
${contact}</div>`
}

/** Deductions are often typed as "Less: advance"; the word is printed once, not twice. */
const withoutLess = (text: string) => text.replace(/^\s*less\s*:\s*/i, "")

function table(invoice: Invoice, company: CompanyDetails): string {
	const tax = e(taxWords(company).tax)
	const code = e(currencyCode(invoice.currency))
	const items = invoice.items ?? []
	const deductions = invoice.deductions ?? []
	// when the invoice charges VAT on some lines, a 0% line is shown as "Not included"
	const hasVat = invoiceHasVat(items)
	const rows = items
		.map((item, index) => {
			const vat = lineVat(item.amount, item.tax_percent)
			return `<tr><td class="c">${index + 1}</td><td class="pre">${e(item.description)}</td><td class="c">${formatNumber(item.quantity)}</td><td class="c">${formatNumber(item.unit_price)}</td><td class="c">${formatNumber(item.discount_percent)}%</td><td class="c">${formatNumber(item.tax_percent)}%</td><td class="r">${formatMoney(item.amount)}</td><td class="r">${hasVat && Number(item.tax_percent) === 0 ? "Not included" : formatMoney(vat)}</td><td class="r">${formatMoney(round2(item.amount + vat))}</td></tr>`
		})
		.join("")
	// The empty row under the items takes the room left on the page, as on the template; none when the items fill it.
	const fillRow = `<tr class="fill">${"<td></td>".repeat(COLUMNS)}</tr>`
	const total = (name: string, amount: string, className = "") => `<tr${className ? ` class="${className}"` : ""}><td></td><td class="r pre" colspan="7">${name}</td><td class="r">${amount}</td></tr>`
	const less =
		deductions.length > 0
			? total(`Total Including ${tax} (before deductions)`, formatMoney(round2(invoice.subtotal + invoice.tax_total))) + deductions.map((item) => total(`Less: ${e(withoutLess(item.description))}`, `-${formatMoney(item.amount)}`)).join("")
			: ""
	const columns = `<colgroup><col class="w-sl"><col><col class="w-qty"><col class="w-unit"><col class="w-disc"><col class="w-vat"><col class="w-tax"><col class="w-amt"><col class="w-amt"></colgroup>`
	// Two tables with the same columns: the item table grows to fill the page, the totals table under it keeps its size.
	return `<table class="items">${columns}
<thead><tr><th>SL. No</th><th>Description</th><th>Quantity (Nos)</th><th>Unit Price (${code})</th><th>Discount</th><th>${tax} Rate</th><th>Taxable value (${code})</th><th>${tax} Amount (${code})</th><th>Gross Amount (${code})</th></tr></thead>
<tbody>${rows}${fillRow}</tbody>
</table>
<table class="totals">${columns}<tbody>${total("Taxable Amount", formatMoney(invoice.subtotal))}${total(`Total ${tax}`, formatMoney(invoice.tax_total))}${less}${total(deductions.length > 0 ? "Net Payable Amount" : `Total Including ${tax}`, formatMoney(invoice.total), "strong grand")}<tr class="strong"><td class="r" colspan="2">In Words</td><td class="c" colspan="7">${e(amountInWords(invoice.total))}</td></tr></tbody>
</table>`
}

function footer(invoice: Invoice, company: CompanyDetails): string {
	const text = (name: string, value: string, className = "") => (value ? `<div class="line ${className}"><span>${name}</span><div>${e(value)}</div></div>` : "")
	const hasBank = [company.bank_name, company.bank_account_name, company.bank_account_no, company.bank_iban, company.bank_branch, company.bank_swift].some(Boolean)
	const payee = e((company.bank_account_name || company.company_name || "").toUpperCase())
	const bank = hasBank
		? `<div>BANK DETAILS:</div><div>${payee}</div>${line(company.bank_account_no, "Account No. ")}${line(company.bank_iban, "IBAN : ")}${line(company.bank_name)}${line(company.bank_branch, "Branch: ")}${line(company.bank_swift, "SWIFT CODE: ")}`
		: `<div>${e((company.company_name || "").toUpperCase())}</div>`
	const note = company.invoice_footer_note?.trim() ? `<p class="note">${e(company.invoice_footer_note.trim())}</p>` : ""
	return `<div class="after">${text("Payment terms:", invoice.payment_terms, "terms")}${text("Notes:", invoice.notes)}<p>Please make all cheques payable to:</p><div class="bank">${bank}</div>${note}<p class="generated">This is an electronically generated invoice which does not require a signature or company stamp</p></div>`
}

/** The letterhead and colour rules of a branded invoice (see the top of this file). */
function brandStyles(brand: BusinessBrand, u: (px: number) => string): string {
	const c = brandColours(brand)
	const layout = parseLetterhead(brand.header_layout)
	const font = BRAND_FONTS[brand.font_family] ?? BRAND_FONTS.arimo
	const k = FONT_SCALES[brand.font_scale] ?? 1
	const pad = { compact: [10, 14], normal: [16, 18], roomy: [24, 22] }[layout.pad]
	const gap = { compact: 8, normal: 12, roomy: 16 }[layout.pad]
	const justify = { start: "flex-start", center: "center", spread: "space-between" }[layout.align]
	const logoHeight = layout.logoShape === "wide" ? layout.logoWidth / 2.4 : layout.logoWidth
	return `body{font-family:${font};font-size:${u(11 * k)}}
h1{font-size:${u(20 * k)}${c ? `;color:${c.brand}` : ""}}
.lh{display:flex;justify-content:${justify};align-items:center;margin-bottom:${u(12)};padding:${u(pad[0])} ${u(pad[1])};border-radius:${u(8)};${c ? `background:${c.nav};color:${c.nav_fg}` : `border:${u(1)} solid #222;color:#111`};break-inside:avoid;page-break-inside:avoid}
.lh-row{display:flex;flex-direction:row;align-items:center;gap:${u(gap)};${layout.align === "spread" ? "flex:1;justify-content:space-between" : ""}}
.lh-col{display:flex;flex-direction:column;gap:${u(2)};${layout.align === "center" ? "align-items:center;text-align:center" : ""}}
.lh-title{font-weight:700;letter-spacing:.04em;line-height:1.2;font-size:${u(layout.titleSize || 20 * k)}}
.lh-sub{text-transform:uppercase;letter-spacing:.1em;white-space:pre-line;line-height:1.35;opacity:.7;font-size:${u(layout.subSize || 9.5 * k)}}
.lh-logo{display:block;width:${u(layout.logoWidth)};max-height:${u(logoHeight)};object-fit:contain;border-radius:${u(6)}}
.lh-logo.light-pad,.lh-logo.dark-pad{padding:${u(layout.logoWidth * 0.08)};box-sizing:content-box}
.lh-logo.light-pad{background:#fff}
.lh-logo.dark-pad{background:rgba(0,0,0,.72)}
${c ? `th{background:${c.brand};color:${c.on_brand}}\n.totals tr.grand td{background:${c.brand};color:${c.on_brand}}` : ""}`
}

function styles({ fonts, target, scale = 1, brand }: DocumentOptions): string {
	const u = (px: number) => `${Math.round(px * scale * 1000) / 1000}px`
	const face = (data: string, weight: number, style: string) => `@font-face{font-family:Arimo;font-weight:${weight};font-style:${style};src:url(data:font/ttf;base64,${data}) format("truetype")}`
	const screen = target === "screen"
	const border = `${u(1)} solid #222`
	return `${fonts ? face(fonts.regular, 400, "normal") + face(fonts.bold, 700, "normal") + face(fonts.italic, 400, "italic") + face(fonts.boldItalic, 700, "italic") : ""}
@page{size:A4;margin:8mm}
*{box-sizing:border-box}
html,body{margin:0;padding:0;background:#fff;-webkit-text-size-adjust:100%;text-size-adjust:100%;-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{font-family:Arimo,Arial,Helvetica,sans-serif;font-size:${u(11)};line-height:1.5;color:#111}
.sheet{position:relative;display:flex;flex-direction:column;${screen ? "width:794px;min-height:1123px;padding:30px" : `min-height:${u(PAGE_HEIGHT)}`}}
h1{margin:0 0 ${u(12)};text-align:center;font-size:${u(20)};line-height:1.3;font-weight:700}
p{margin:0}
b,.strong,.strong td{font-weight:700}
.box{border:${border};break-inside:avoid;page-break-inside:avoid}
.row{display:flex}
.row+.row{border-top:${border}}
.cell{flex:1 1 0;min-width:0;padding:${u(8)} ${u(10)};overflow-wrap:anywhere}
.row .cell:first-child{flex-grow:1.23;border-right:${border}}
.name{font-weight:700}
.phone{white-space:nowrap}
dl{display:grid;grid-template-columns:auto 1fr;gap:${u(3)} ${u(12)};margin:0}
dt{font-weight:700;white-space:nowrap}
dd{margin:0;text-align:right;overflow-wrap:anywhere}
table{width:100%;margin-top:-${u(1)};border-collapse:collapse;table-layout:fixed}
th,td{border:${border};padding:${u(4)} ${u(4)};vertical-align:top}
th{font-size:${u(9.5)};line-height:1.35;font-weight:700;text-align:center;vertical-align:middle}
.items{flex:1 0 auto}
.items td{border-top:0;border-bottom:0;overflow-wrap:anywhere}
.items tr:last-child td{border-bottom:${border}}
thead tr,.items tr{height:1px}
.items tr.fill{height:auto}
.items tr.fill td{padding:0}
.totals{break-inside:avoid;page-break-inside:avoid}
.totals tr{height:${u(26)}}
.totals td{vertical-align:middle}
thead{display:table-header-group}
tr{break-inside:avoid;page-break-inside:avoid}
.c{text-align:center}
.r{text-align:right}
.pre{white-space:pre-wrap}
.w-sl{width:${u(44)}}.w-qty{width:${u(50)}}.w-unit{width:${u(62)}}.w-disc{width:${u(52)}}.w-vat{width:${u(52)}}.w-tax{width:${u(102)}}.w-amt{width:${u(100)}}
.after{margin-top:${u(14)};break-inside:avoid;page-break-inside:avoid}
.line{display:flex;gap:${u(6)};margin-bottom:${u(6)}}
.line span{white-space:nowrap}
.line div{white-space:pre-wrap;overflow-wrap:anywhere;min-width:0}
.terms{font-style:italic}
.bank{margin:${u(8)} 0 ${u(20)};font-weight:700;line-height:1.6}
.generated{font-weight:700;font-style:italic}
.note{margin-bottom:${u(10)};white-space:pre-wrap;overflow-wrap:anywhere}
.logo{display:block;max-width:${u(180)};max-height:${u(60)};margin-bottom:${u(6)};object-fit:contain}
.cancelled{position:absolute;top:38%;left:50%;transform:translate(-50%,-50%) rotate(-18deg);padding:0 ${u(24)};border:${u(6)} solid rgba(0,0,0,.14);color:rgba(0,0,0,.14);font-size:${u(72)};line-height:1.3;font-weight:700;letter-spacing:${u(4)};white-space:nowrap}
${branded(brand) ? brandStyles(brand, u) : ""}`
}

export function buildInvoiceHtml(invoice: Invoice, company: CompanyDetails, options: DocumentOptions): string {
	return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="${options.target === "screen" ? "width=794" : "width=device-width, initial-scale=1"}"><title>${e(invoice.invoice_number)}</title><style>${styles(options)}</style></head><body><div class="sheet">
${invoice.status === "cancelled" ? '<div class="cancelled">CANCELLED</div>' : ""}${branded(options.brand) ? letterhead(company, safeLogo(options.logo), options.brand) : ""}<h1>TAX INVOICE</h1>
${header(invoice, company, branded(options.brand) ? "" : safeLogo(options.logo))}
${table(invoice, company)}
${footer(invoice, company)}
</div></body></html>`
}
