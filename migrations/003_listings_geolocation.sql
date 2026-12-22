-- IMORA 003: Geolocation (lat, lng, address) for 2GIS Map + Bill of Quantities Proximity

ALTER TABLE public.listings
  ADD COLUMN IF NOT EXISTS lat double precision,
  ADD COLUMN IF NOT EXISTS lng double precision,
  ADD COLUMN IF NOT EXISTS address text NOT NULL DEFAULT '';

ALTER TABLE public.partner_profiles
  ADD COLUMN IF NOT EXISTS lat double precision,
  ADD COLUMN IF NOT EXISTS lng double precision;

-- Backfill existing Farg'ona Avtokran listing cleanly so 2GIS map renders it immediately
UPDATE public.listings
SET
  lat = COALESCE(lat, 40.3864),
  lng = COALESCE(lng, 71.7864),
  address = CASE WHEN COALESCE(address, '') = '' THEN 'Farg‘ona shahri' ELSE address END
WHERE id = 2;
