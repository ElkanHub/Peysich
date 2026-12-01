-- SMS-only messaging (mNotify): 5p an SMS part, no WhatsApp, no starting credit.
-- Only values still at the old defaults change; anything set by hand in the console stays.
UPDATE "price_settings" SET "price_pesewas" = 5, "effective_from" = now() WHERE "channel" = 'sms' AND "price_pesewas" = 6;--> statement-breakpoint
DELETE FROM "price_settings" WHERE "channel" = 'whatsapp';--> statement-breakpoint
UPDATE "messaging_settings" SET "value" = '0' WHERE "key" = 'starting_credit_pesewas' AND "value" = '2000';--> statement-breakpoint
DELETE FROM "messaging_settings" WHERE "key" IN ('wa_daily_cap', 'wa_number_school', 'wa_number_platform', 'wa_quality');
