-- IMORA Partners, Categories, Synonyms, Listings Moderation & Notifications Migration
-- Backward-compatible with existing users, listings, orders, projects, and builder_profiles tables.

CREATE TABLE IF NOT EXISTS public.partner_profiles (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id bigint NOT NULL UNIQUE REFERENCES public.users(id) ON DELETE CASCADE,
  partner_type text NOT NULL CHECK (partner_type IN ('master', 'business')),
  master_kind text CHECK (master_kind IN ('solo', 'brigade')),
  display_name text NOT NULL DEFAULT '',
  contact_person text NOT NULL DEFAULT '',
  phone text NOT NULL DEFAULT '',
  region text NOT NULL DEFAULT 'Toshkent shahri',
  city text NOT NULL DEFAULT 'Toshkent',
  address text NOT NULL DEFAULT '',
  work_areas jsonb NOT NULL DEFAULT '[]'::jsonb,
  experience_years integer NOT NULL DEFAULT 1 CHECK (experience_years >= 0),
  brigade_name text NOT NULL DEFAULT '',
  team_size integer NOT NULL DEFAULT 1 CHECK (team_size >= 1),
  team_members jsonb NOT NULL DEFAULT '[]'::jsonb,
  avatar_url text NOT NULL DEFAULT '',
  bio text NOT NULL DEFAULT '',
  portfolio_photos jsonb NOT NULL DEFAULT '[]'::jsonb,
  delivery_available boolean NOT NULL DEFAULT false,
  delivery_terms text NOT NULL DEFAULT '',
  business_activities jsonb NOT NULL DEFAULT '[]'::jsonb,
  identity_verified boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'pending', 'suspended')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_partner_profiles_type_city
  ON public.partner_profiles (partner_type, city);

CREATE TABLE IF NOT EXISTS public.marketplace_categories (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  slug text NOT NULL UNIQUE,
  domain text NOT NULL CHECK (domain IN ('master', 'material', 'rental')),
  name text NOT NULL,
  icon text NOT NULL DEFAULT '',
  sort_order integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_marketplace_categories_domain_active
  ON public.marketplace_categories (domain, is_active, sort_order);

CREATE TABLE IF NOT EXISTS public.marketplace_items (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  category_id bigint NOT NULL REFERENCES public.marketplace_categories(id) ON DELETE CASCADE,
  slug text NOT NULL UNIQUE,
  name text NOT NULL,
  default_unit text NOT NULL DEFAULT 'dona',
  allowed_units jsonb NOT NULL DEFAULT '[]'::jsonb,
  catalog_key text,
  sort_order integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_marketplace_items_category
  ON public.marketplace_items (category_id, is_active, sort_order);

CREATE TABLE IF NOT EXISTS public.partner_services (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  partner_id bigint NOT NULL REFERENCES public.partner_profiles(id) ON DELETE CASCADE,
  category_id bigint NOT NULL REFERENCES public.marketplace_categories(id) ON DELETE CASCADE,
  item_id bigint NOT NULL REFERENCES public.marketplace_items(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (partner_id, item_id)
);

CREATE INDEX IF NOT EXISTS idx_partner_services_partner_id
  ON public.partner_services (partner_id);

CREATE TABLE IF NOT EXISTS public.search_synonyms (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  canonical_term text NOT NULL,
  domain text NOT NULL DEFAULT 'all' CHECK (domain IN ('all', 'master', 'material', 'rental')),
  item_id bigint REFERENCES public.marketplace_items(id) ON DELETE SET NULL,
  synonyms jsonb NOT NULL DEFAULT '[]'::jsonb,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.listings
  ADD COLUMN IF NOT EXISTS partner_id bigint REFERENCES public.partner_profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS listing_kind text,
  ADD COLUMN IF NOT EXISTS category_id bigint REFERENCES public.marketplace_categories(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS item_id bigint REFERENCES public.marketplace_items(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS region text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS work_areas jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS delivery_available boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS delivery_terms text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS brand_model text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS with_operator boolean,
  ADD COLUMN IF NOT EXISTS min_rental_period text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS availability_status text NOT NULL DEFAULT 'available',
  ADD COLUMN IF NOT EXISTS photos jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS hashtags jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS moderation_status text NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS rejection_reason text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS published_snapshot jsonb,
  ADD COLUMN IF NOT EXISTS views_count integer NOT NULL DEFAULT 0;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'listings_listing_kind_check'
  ) THEN
    ALTER TABLE public.listings
      ADD CONSTRAINT listings_listing_kind_check
      CHECK (listing_kind IS NULL OR listing_kind IN ('service', 'product', 'rental'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'listings_moderation_status_check'
  ) THEN
    ALTER TABLE public.listings
      ADD CONSTRAINT listings_moderation_status_check
      CHECK (moderation_status IN ('draft', 'pending', 'approved', 'rejected', 'paused'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_listings_public_approved
  ON public.listings (moderation_status, listing_kind, city)
  WHERE moderation_status = 'approved';

CREATE INDEX IF NOT EXISTS idx_listings_partner_id
  ON public.listings (partner_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.moderation_logs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  listing_id bigint NOT NULL REFERENCES public.listings(id) ON DELETE CASCADE,
  moderator_user_id bigint REFERENCES public.users(id) ON DELETE SET NULL,
  from_status text NOT NULL DEFAULT '',
  to_status text NOT NULL,
  reason text NOT NULL DEFAULT '',
  snapshot_json jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_moderation_logs_listing_id
  ON public.moderation_logs (listing_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.listing_view_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  listing_id bigint NOT NULL REFERENCES public.listings(id) ON DELETE CASCADE,
  viewer_key text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_listing_view_events_listing_recent
  ON public.listing_view_events (listing_id, viewer_key, created_at DESC);

CREATE TABLE IF NOT EXISTS public.telegram_notifications (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id bigint REFERENCES public.users(id) ON DELETE SET NULL,
  telegram_id bigint,
  listing_id bigint REFERENCES public.listings(id) ON DELETE SET NULL,
  event_type text NOT NULL,
  dedupe_key text UNIQUE,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'failed')),
  error_message text NOT NULL DEFAULT '',
  attempts integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz
);

ALTER TABLE public.telegram_auth_sessions
  ADD COLUMN IF NOT EXISTS partner_type text NOT NULL DEFAULT '';

-- Enable RLS on all new tables (service_role key used by backend bypasses RLS cleanly while blocking anonymous PostgREST access)
ALTER TABLE public.partner_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketplace_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketplace_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.partner_services ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.search_synonyms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.moderation_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.listing_view_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.telegram_notifications ENABLE ROW LEVEL SECURITY;

-- Backfill existing listings rows safely without data loss
UPDATE public.listings
SET
  listing_kind = COALESCE(
    listing_kind,
    CASE type
      WHEN 'service' THEN 'service'
      WHEN 'equipment' THEN 'rental'
      ELSE 'product'
    END
  ),
  moderation_status = CASE status
    WHEN 'Published' THEN 'approved'
    WHEN 'Rejected' THEN 'rejected'
    ELSE 'pending'
  END
WHERE listing_kind IS NULL;
