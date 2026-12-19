ALTER TABLE "properties" ADD COLUMN "latitude" double precision;--> statement-breakpoint
ALTER TABLE "properties" ADD COLUMN "longitude" double precision;--> statement-breakpoint
ALTER TABLE "properties" ADD CONSTRAINT "properties_latitude_range" CHECK ("properties"."latitude" IS NULL OR ("properties"."latitude" BETWEEN -90 AND 90));--> statement-breakpoint
ALTER TABLE "properties" ADD CONSTRAINT "properties_longitude_range" CHECK ("properties"."longitude" IS NULL OR ("properties"."longitude" BETWEEN -180 AND 180));--> statement-breakpoint
ALTER TABLE "properties" ADD CONSTRAINT "properties_lat_lng_together" CHECK (("properties"."latitude" IS NULL) = ("properties"."longitude" IS NULL));
