BEGIN;
CREATE TABLE IF NOT EXISTS dangung_party_settings (
 id integer PRIMARY KEY CHECK(id=1), version integer NOT NULL DEFAULT 1, config jsonb
);
INSERT INTO dangung_party_settings(id) VALUES(1) ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS dangung_party_reservations (
 id uuid PRIMARY KEY, request_id uuid NOT NULL, owner_hash text NOT NULL,
 status text NOT NULL CHECK (status IN ('requested','confirmed','declined','cancelled','blocked','expired','confirming','cancelling')),
 payment_key text UNIQUE, receipt_url text, refund_amount integer, cancel_reason text, paid_at timestamptz,
 day date NOT NULL, offer_id text NOT NULL, start_minute integer NOT NULL, end_minute integer NOT NULL,
 guests integer NOT NULL CHECK(guests BETWEEN 1 AND 80),
 buyer_name text NOT NULL, buyer_phone text NOT NULL, memo text NOT NULL DEFAULT '',
 quote jsonb NOT NULL, request_until timestamptz, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK (start_minute<end_minute AND end_minute-start_minute<=2880),
 UNIQUE(owner_hash,request_id),
 EXCLUDE USING gist (int4range(start_minute,end_minute,'[)') WITH &&)
 WHERE (status IN ('requested','confirming','confirmed','cancelling','blocked'))
);
CREATE INDEX IF NOT EXISTS dangung_party_active_start ON dangung_party_reservations (start_minute)
 WHERE status IN ('requested','confirming','confirmed','cancelling','blocked');
-- One customer team per KST start date, regardless of which time offer was chosen.
-- Operational time blocks keep their own range semantics.
UPDATE dangung_party_reservations SET status='expired',updated_at=now()
 WHERE status='requested' AND request_until<=now();
CREATE UNIQUE INDEX IF NOT EXISTS dangung_party_one_team_per_day
 ON dangung_party_reservations (day)
 WHERE status IN ('requested','confirming','confirmed','cancelling') OR (status='blocked' AND offer_id='team-block');
COMMIT;
