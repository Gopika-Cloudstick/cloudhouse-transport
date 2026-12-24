import type { BusinessBrand } from "@/core/types/auth-types"
import { buildInvoiceHtml, parseLetterhead } from "@/features/invoices/document/invoice-html"
import { DEFAULT_ACCENT, accentFor, logoBacking, logoShape, mix } from "@/theme/brand"
import { company, makeInvoice } from "./fixtures/invoice"

// A business's brand, set by CloudHouse in the Super Admin console's Branding step, as the session carries it.
const brand = (patch: Partial<BusinessBrand> = {}): BusinessBrand => ({
	color: "#1d4ed8",
	secondary_color: "",
	nav_text_color: "",
	on_brand_text_color: "",
	logo_display: "transparent",
	logo_avatar: false,
	font_family: "arimo",
	font_scale: "default",
	header_layout: "",
	short_name: "",
	tagline: "",
	resolved: { brand: "#1d4ed8", nav: "#0e1f4d", nav2: "#18306b", nav_fg: "#ffffff", on_brand: "#ffffff", nav_ink: "#0e1f4d" },
	...patch,
})
const logo = "data:image/png;base64,iVBORw0KGgo="
const styleOf = (page: string) => /<style>([\s\S]*?)<\/style>/.exec(page)?.[1] ?? ""

describe("the business's brand in the app", () => {
	it("keeps the app's own accent without a brand colour", () => {
		expect(accentFor(null)).toBe(DEFAULT_ACCENT)
		expect(accentFor(brand({ color: "" }))).toBe(DEFAULT_ACCENT)
		// an incomplete brand (an older server) is not half-applied
		expect(accentFor(brand({ resolved: { brand: "#1d4ed8", nav: "", nav2: "", nav_fg: "", on_brand: "", nav_ink: "" } }))).toBe(DEFAULT_ACCENT)
	})
	it("draws buttons, the active tab and highlights in the brand colour", () => {
		const a = accentFor(brand({ resolved: { ...brand().resolved, on_brand: "#111111" } }))
		expect(a.branded).toBe(true)
		expect(a.accent).toBe("#1d4ed8")
		expect(a.onAccent).toBe("#111111")
		expect(a.accentSoft).toBe(mix("#1d4ed8", "#FFFFFF", 0.9))
		expect(a.flow[0]).toBe("#1d4ed8")
		expect(a.flow[1]).toBe("#18306b")
		expect(a.glow).toHaveLength(3)
	})
	it("mixes colours", () => {
		expect(mix("#000000", "#FFFFFF", 0.5)).toBe("#808080")
		expect(mix("#1D4ED8", "#1D4ED8", 0.3)).toBe("#1D4ED8")
	})
	it("reads the logo's shape and backing", () => {
		expect(logoShape(brand({ header_layout: '{"v":1,"logoShape":"wide"}' }))).toBe("wide")
		expect(logoShape(brand({ header_layout: "{broken" }))).toBe("square")
		expect(logoBacking(brand({ logo_display: "light-pad" }))).toBe("#FFFFFF")
		expect(logoBacking(brand({ logo_display: "dark-pad" }))).toMatch(/^rgba/)
		expect(logoBacking(brand())).toBeNull()
	})
})

describe("the business's brand on the invoice", () => {
	it("leaves the black-on-white invoice as it is without a brand", () => {
		const plain = buildInvoiceHtml(makeInvoice(), company, { target: "print", logo })
		expect(buildInvoiceHtml(makeInvoice(), company, { target: "print", logo, brand: null })).toBe(plain)
		expect(plain).not.toContain('class="lh"')
		expect(plain).toContain(`<img class="logo" src="${logo}"`)
	})
	it("heads a branded invoice with the letterhead, arranged as in the console", () => {
		const layout = JSON.stringify({ v: 1, tree: { dir: "col", children: ["logo", "title", "sub"] }, align: "center", pad: "roomy", logoShape: "wide", logoWidth: 190, titleSize: 0, subSize: 0 })
		const page = buildInvoiceHtml(makeInvoice(), company, { target: "print", logo, brand: brand({ header_layout: layout, short_name: "GULF HAUL", tagline: "Heavy transport\nDubai", logo_display: "light-pad" }) })
		expect(page).toContain('<div class="lh" data-align="center" data-pad="roomy"><div class="lh-col">')
		expect(page).toContain(`<img class="lh-logo wide light-pad" src="${logo}" alt="">`)
		expect(page).toContain('<div class="lh-title">GULF HAUL</div><div class="lh-sub">Heavy transport\nDubai</div>')
		// the logo is printed once, in the letterhead
		expect(page.match(/<img /g)).toHaveLength(1)
		const css = styleOf(page)
		expect(css).toContain("background:#0e1f4d;color:#ffffff")
		expect(css).toContain("th{background:#1d4ed8;color:#ffffff}")
		expect(css).toContain(".totals tr.grand td{background:#1d4ed8;color:#ffffff}")
		expect(css).toContain("h1{font-size:20px;color:#1d4ed8}")
		expect(css).toContain("align-items:center;text-align:center")
		expect(page).toContain('<tr class="strong grand">')
	})
	it("uses the brand's font and text size, and the company name when there is no short name", () => {
		const page = buildInvoiceHtml(makeInvoice(), company, { target: "print", brand: brand({ font_family: "serif", font_scale: "comfortable" }) })
		const css = styleOf(page)
		expect(css).toContain('body{font-family:Georgia,"Times New Roman",serif;font-size:11.88px}')
		expect(page).toContain(`<div class="lh-title">${company.company_name}</div>`)
		// no logo and no subtitle: neither is drawn
		expect(page).not.toContain("lh-logo wide")
		expect(page).not.toContain('class="lh-sub"')
	})
	it("draws a letterhead without colours when only the short name is set", () => {
		const page = buildInvoiceHtml(makeInvoice(), company, { target: "print", brand: brand({ color: "", short_name: "GH", resolved: { brand: "", nav: "", nav2: "", nav_fg: "", on_brand: "", nav_ink: "" } }) })
		expect(page).toContain('<div class="lh-title">GH</div>')
		expect(styleOf(page)).not.toContain("th{background")
	})
	it("escapes the brand's text and falls back to the classic arrangement for anything unexpected", () => {
		const page = buildInvoiceHtml(makeInvoice(), company, { target: "print", brand: brand({ short_name: "<b>x</b>", tagline: '"><script>' }) })
		expect(page).not.toContain("<script>")
		expect(page).toContain("&lt;b&gt;x&lt;/b&gt;")
		expect(parseLetterhead('{"tree":{"dir":"row","children":["logo","<img>"]}}').tree).toEqual({ dir: "row", children: ["logo", { dir: "col", children: ["title", "sub"] }] })
		expect(parseLetterhead("not json").align).toBe("start")
		expect(parseLetterhead('{"tree":{"dir":"col","children":["title"]},"logoWidth":9999}').logoWidth).toBe(48)
	})
})
