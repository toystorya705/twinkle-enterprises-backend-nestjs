ALTER TABLE "public"."Invoice"
  ADD COLUMN "quotationId" TEXT,
  ADD COLUMN "quotationNumber" TEXT;

CREATE INDEX "Invoice_quotationId_idx" ON "public"."Invoice"("quotationId");

ALTER TABLE "public"."Invoice"
  ADD CONSTRAINT "Invoice_quotationId_fkey"
  FOREIGN KEY ("quotationId") REFERENCES "public"."Quotation"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
