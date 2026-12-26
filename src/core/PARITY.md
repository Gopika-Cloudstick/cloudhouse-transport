# Differences from the web app

Source: `billing-app` at commit `e09d0cb`. Everything not listed here is meant to work the same.

## Calculations
- Line amounts and VAT use exact decimals, as the server does. The web preview uses floating-point numbers and can show 0.01 less or more than the server saves.
- Prices, quantities, discounts and deductions accept at most 2 decimals. The web lets the server round them.
- Amounts that round to zero show `0.00`; the web can show `-0.00`.

## Saving
- If the server's answer to a new record or payment is lost, the form cannot be sent again until the user has checked whether it was saved.
- Switching VAT on an invoice that already has items asks for confirmation.
- An invoice needs no due date, and none is filled in. Without one it reads "Invoice on due" everywhere and is never overdue. The web requires a date and fills in 30 days.
- Settings forms close after saving. Signing out asks for confirmation.

## Screens
- Expenses are edited and deleted from their detail screen. Photos are reduced to 2400 px before upload.
- A customer's page also offers call, email, mark inactive and delete. It lists 20 invoices, then "Show all".
- Recent payments and expenses on the dashboard open their records.
- Without dashboard permission, the app opens on the first tab the user may see. The web opens Expenses.
- Payments cannot be deleted in the app.

## Invoice document
- The invoice (preview, PDF and print) follows the company's tax invoice template: the same boxes, columns, labels and order. It is black, white and greys only. On a short invoice the item table fills the rest of the A4 page; it never pushes the totals onto a second page.

## Offline
- Lists and records that were opened before can be read without a connection. They are encrypted and erased at sign-out. Nothing can be saved offline.
