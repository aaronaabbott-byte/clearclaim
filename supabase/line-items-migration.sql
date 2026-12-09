-- Itemized line items on claims. The packet prints these as an "Itemized
-- Purchase Summary" on page 1, so ClassWallet's reader picks up every item from
-- every receipt (it only reads the first file of a submission).
--   line_items = [{ label, date, items: [{ name, qty, price }], tax, shipping, discount }]
-- One entry per receipt/order. Saved separately from the main claim insert, so
-- the app keeps working before this runs (line items just won't be saved).
-- Idempotent — safe to run more than once.
alter table claims add column if not exists line_items jsonb;
