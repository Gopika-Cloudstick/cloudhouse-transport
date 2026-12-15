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
