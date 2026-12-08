CREATE TABLE IF NOT EXISTS guest_cart_imports (
 site text NOT NULL, user_id uuid NOT NULL, entry_id uuid NOT NULL,
 product_id uuid NOT NULL, option_id uuid, quantity integer NOT NULL CHECK(quantity>0),
 created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(site,user_id,entry_id)
);

ALTER TABLE guest_cart_imports ADD COLUMN IF NOT EXISTS ship_date date;
ALTER TABLE cart ADD COLUMN IF NOT EXISTS ship_date date;
ALTER TABLE products_shop ADD COLUMN IF NOT EXISTS ship_dates_enabled boolean NOT NULL DEFAULT false;
ALTER TABLE products_shop ADD COLUMN IF NOT EXISTS ship_dates_revision integer NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS product_ship_slots (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 product_id uuid NOT NULL REFERENCES products_shop(id) ON DELETE CASCADE,
 option_id uuid, ship_date date NOT NULL, cutoff timestamptz NOT NULL,
 capacity integer NOT NULL CHECK(capacity >= 0),
 allocated integer NOT NULL DEFAULT 0 CHECK(allocated BETWEEN 0 AND capacity),
 state text NOT NULL CHECK(state IN ('selling','closed','soldout')),
 listed boolean NOT NULL DEFAULT true
);
-- Retiring and re-adding a date retains all existing reservations.
CREATE UNIQUE INDEX IF NOT EXISTS product_ship_slot_key ON product_ship_slots
 (product_id, ship_date, COALESCE(option_id::text,''));
ALTER TABLE order_items ADD COLUMN IF NOT EXISTS ship_date date;
ALTER TABLE order_items ADD COLUMN IF NOT EXISTS ship_slot_id uuid;
CREATE INDEX IF NOT EXISTS order_items_ship_day ON order_items(ship_date,order_id) WHERE ship_date IS NOT NULL;

-- Optional buyer-facing facts; no backfill or rewrite of existing product rows.
ALTER TABLE products_shop ADD COLUMN IF NOT EXISTS product_facts jsonb;
