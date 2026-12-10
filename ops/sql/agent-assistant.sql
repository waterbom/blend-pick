-- 업무 보조 에이전트: 인스타 후보·제안서·연락 금지 목록. 반복 실행해도 기존 행을 바꾸지 않는다.
CREATE TABLE IF NOT EXISTS agent_creators (
  site text NOT NULL,
  username text NOT NULL,
  full_name text,
  biography text,
  website text,
  profile_picture_url text,
  followers integer,
  media_count integer,
  avg_engagement numeric(8,5),
  groupbuy_posts integer NOT NULL DEFAULT 0,
  recent_captions jsonb NOT NULL DEFAULT '[]'::jsonb,
  source text NOT NULL,
  status text NOT NULL DEFAULT 'candidate' CHECK (status IN ('candidate','excluded','unavailable')),
  bio_email text,
  contact_email text,
  contact_confirmed_by text,
  contact_confirmed_at timestamptz,
  checked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (site, username)
);

CREATE TABLE IF NOT EXISTS agent_matches (
  site text NOT NULL,
  product_id uuid NOT NULL,
  username text NOT NULL,
  score integer NOT NULL CHECK (score BETWEEN 0 AND 100),
  reason text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (site, product_id, username)
);

CREATE TABLE IF NOT EXISTS agent_proposals (
  id bigserial PRIMARY KEY,
  site text NOT NULL,
  product_id uuid NOT NULL,
  username text NOT NULL,
  to_email text,
  subject text NOT NULL,
  body text NOT NULL,
  dm_text text NOT NULL DEFAULT '',
  terms jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','sending','sent','failed','review','dm_copied')),
  created_by text NOT NULL,
  approved_by text,
  approved_hash text,
  approved_at timestamptz,
  sent_at timestamptz,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_agent_proposals_site_created ON agent_proposals(site, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_agent_proposals_sent ON agent_proposals(site, sent_at) WHERE status IN ('sending','sent','review');

-- 수신거부·직접 추가한 연락 금지. value 는 소문자 이메일 또는 '@인스타계정'.
CREATE TABLE IF NOT EXISTS agent_suppressions (
  site text NOT NULL,
  value text NOT NULL,
  reason text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (site, value)
);

-- 업무 보조만 쓰는 직원. 사이트 회원 계정(shop_users.id)을 관리자가 사이트별로 등록한다.
CREATE TABLE IF NOT EXISTS agent_staff (
  site text NOT NULL,
  user_id text NOT NULL,
  email text NOT NULL,
  name text,
  added_by text NOT NULL,
  added_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (site, user_id)
);

-- 누가 쓰고 누가 보냈는지 화면에 보여 줄 이름. id 는 created_by / approved_by 에 남는다.
ALTER TABLE agent_proposals ADD COLUMN IF NOT EXISTS created_by_name text;
ALTER TABLE agent_proposals ADD COLUMN IF NOT EXISTS approved_by_name text;
ALTER TABLE agent_creators ADD COLUMN IF NOT EXISTS contact_confirmed_by_name text;
