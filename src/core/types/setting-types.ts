export interface CompanyDetails {
	company_name: string
	company_address: string
	company_phone: string
	company_email: string
	company_trn: string
	bank_name: string
	bank_account_name: string
	bank_account_no: string
	bank_iban: string
	bank_branch: string
	bank_swift: string
	/** The business's tax wording, e.g. "VAT" and "TRN" (set in the console). Older servers do not send them. */
	tax_label?: string
	tax_id_label?: string
	/** Printed at the foot of every invoice. */
	invoice_footer_note?: string
	/** Filled into the payment terms of a new invoice. */
	default_payment_terms?: string
}

export interface Setting extends CompanyDetails {
	invoice_prefix: string
	invoice_include_year: boolean
	invoice_padding: number
	next_invoice_number: number
	invoice_number_preview: string
	updated_at: string
}

export type SettingPayload = Partial<Pick<Setting, "invoice_prefix" | "invoice_include_year" | "invoice_padding" | "next_invoice_number">> & Partial<CompanyDetails>
