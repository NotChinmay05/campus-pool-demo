-- Enable PostGIS. The demo database image ships the extension; this keeps a
-- plain PostgreSQL instance working too when the extension is available.
CREATE EXTENSION IF NOT EXISTS postgis;

-- AlterTable
ALTER TABLE "PickupPoint" ADD COLUMN     "location" geography(Point, 4326);

-- AlterTable
ALTER TABLE "RideOffer" ADD COLUMN     "destPoint" geography(Point, 4326),
ADD COLUMN     "startPoint" geography(Point, 4326);

-- AlterTable
ALTER TABLE "RideRequest" ADD COLUMN     "dropPoint" geography(Point, 4326),
ADD COLUMN     "pickupPoint" geography(Point, 4326);

-- AlterTable
ALTER TABLE "TripLocation" ADD COLUMN     "point" geography(Point, 4326);

-- Keep the geography columns in sync with the raw lat/lng values that Prisma
-- writes. Prisma does not manage Unsupported columns, so triggers are the
-- simplest way to guarantee both representations stay consistent.
CREATE OR REPLACE FUNCTION campus_pool_set_pickup_point() RETURNS trigger AS $$
BEGIN
  NEW."location" := ST_SetSRID(ST_MakePoint(NEW."lng", NEW."lat"), 4326)::geography;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER pickup_point_location
BEFORE INSERT OR UPDATE OF "lat", "lng" ON "PickupPoint"
FOR EACH ROW EXECUTE FUNCTION campus_pool_set_pickup_point();

CREATE OR REPLACE FUNCTION campus_pool_set_offer_points() RETURNS trigger AS $$
BEGIN
  NEW."startPoint" := ST_SetSRID(ST_MakePoint(NEW."startLng", NEW."startLat"), 4326)::geography;
  NEW."destPoint" := ST_SetSRID(ST_MakePoint(NEW."destLng", NEW."destLat"), 4326)::geography;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER ride_offer_points
BEFORE INSERT OR UPDATE OF "startLat", "startLng", "destLat", "destLng" ON "RideOffer"
FOR EACH ROW EXECUTE FUNCTION campus_pool_set_offer_points();

CREATE OR REPLACE FUNCTION campus_pool_set_request_points() RETURNS trigger AS $$
BEGIN
  NEW."pickupPoint" := ST_SetSRID(ST_MakePoint(NEW."pickupLng", NEW."pickupLat"), 4326)::geography;
  NEW."dropPoint" := ST_SetSRID(ST_MakePoint(NEW."dropLng", NEW."dropLat"), 4326)::geography;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER ride_request_points
BEFORE INSERT OR UPDATE OF "pickupLat", "pickupLng", "dropLat", "dropLng" ON "RideRequest"
FOR EACH ROW EXECUTE FUNCTION campus_pool_set_request_points();

CREATE OR REPLACE FUNCTION campus_pool_set_trip_point() RETURNS trigger AS $$
BEGIN
  NEW."point" := ST_SetSRID(ST_MakePoint(NEW."lng", NEW."lat"), 4326)::geography;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trip_location_point
BEFORE INSERT OR UPDATE OF "lat", "lng" ON "TripLocation"
FOR EACH ROW EXECUTE FUNCTION campus_pool_set_trip_point();

-- Backfill any rows created before the triggers existed.
UPDATE "PickupPoint" SET "location" = ST_SetSRID(ST_MakePoint("lng", "lat"), 4326)::geography;
UPDATE "RideOffer" SET
  "startPoint" = ST_SetSRID(ST_MakePoint("startLng", "startLat"), 4326)::geography,
  "destPoint" = ST_SetSRID(ST_MakePoint("destLng", "destLat"), 4326)::geography;
UPDATE "RideRequest" SET
  "pickupPoint" = ST_SetSRID(ST_MakePoint("pickupLng", "pickupLat"), 4326)::geography,
  "dropPoint" = ST_SetSRID(ST_MakePoint("dropLng", "dropLat"), 4326)::geography;
UPDATE "TripLocation" SET "point" = ST_SetSRID(ST_MakePoint("lng", "lat"), 4326)::geography;

CREATE INDEX "PickupPoint_location_gist" ON "PickupPoint" USING GIST ("location");
CREATE INDEX "RideOffer_startPoint_gist" ON "RideOffer" USING GIST ("startPoint");
CREATE INDEX "RideOffer_destPoint_gist" ON "RideOffer" USING GIST ("destPoint");
CREATE INDEX "RideRequest_pickupPoint_gist" ON "RideRequest" USING GIST ("pickupPoint");
CREATE INDEX "RideRequest_dropPoint_gist" ON "RideRequest" USING GIST ("dropPoint");
CREATE INDEX "TripLocation_point_gist" ON "TripLocation" USING GIST ("point");
