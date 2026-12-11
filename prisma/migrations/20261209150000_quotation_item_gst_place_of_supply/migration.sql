ALTER TABLE "public"."Quotation" ADD COLUMN "placeOfSupply" TEXT;
ALTER TABLE "public"."QuotationItem" ADD COLUMN "gstPercent" DOUBLE PRECISION NOT NULL DEFAULT 18;
