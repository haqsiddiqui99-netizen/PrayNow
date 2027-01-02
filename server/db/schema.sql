-- PrayNow database schema (PostgreSQL)
-- Run: psql $DATABASE_URL -f server/db/schema.sql

CREATE SCHEMA IF NOT EXISTS praynow;

SET search_path TO praynow, public;

CREATE TYPE user_role AS ENUM ('admin', 'mosque_manager', 'app_user');

CREATE TABLE IF NOT EXISTS users (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email         VARCHAR(255) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  full_name     VARCHAR(255) NOT NULL,
  mobile        VARCHAR(32) UNIQUE,
  role          user_role NOT NULL DEFAULT 'mosque_manager',
  is_active     BOOLEAN NOT NULL DEFAULT TRUE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS mosques (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  legacy_id        VARCHAR(32),
  name             VARCHAR(255) NOT NULL,
  name_hi          VARCHAR(255) NOT NULL DEFAULT '',
  name_ur          VARCHAR(255) NOT NULL DEFAULT '',
  name_ar          VARCHAR(255) NOT NULL DEFAULT '',
  address          TEXT NOT NULL,
  address_hi       TEXT NOT NULL DEFAULT '',
  address_ur       TEXT NOT NULL DEFAULT '',
  address_ar       TEXT NOT NULL DEFAULT '',
  area             VARCHAR(255) NOT NULL,
  city             VARCHAR(128) NOT NULL DEFAULT 'Delhi',
  phone            VARCHAR(64),
  lat              DOUBLE PRECISION NOT NULL,
  lng              DOUBLE PRECISION NOT NULL,
  sect             VARCHAR(64),
  imam             VARCHAR(255),
  imam_mobile      VARCHAR(32),
  imam_photo       TEXT,
  moazzin_name     VARCHAR(255),
  moazzin_mobile   VARCHAR(32),
  moazzin_photo    TEXT,
  imams            JSONB NOT NULL DEFAULT '[]',
  moazzins         JSONB NOT NULL DEFAULT '[]',
  juma_khutba      VARCHAR(16),
  juma_namaz       VARCHAR(16),
  juma_sessions    TEXT,
  sermon_language  VARCHAR(128),
  facilities       TEXT[] NOT NULL DEFAULT '{}',
  facility_options TEXT[] NOT NULL DEFAULT '{}',
  events           TEXT[] NOT NULL DEFAULT '{}',
  photos           TEXT[] NOT NULL DEFAULT '{}',
  capacity         INTEGER NOT NULL DEFAULT 500,
  taraweeh_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  taraweeh_start   VARCHAR(16) NOT NULL DEFAULT '8:45 PM',
  taraweeh_nights  INTEGER NOT NULL DEFAULT 27,
  taraweeh_rakahs  INTEGER NOT NULL DEFAULT 20,
  taraweeh_night   INTEGER NOT NULL DEFAULT 1,
  maghrib_offset_minutes INTEGER,
  is_active        BOOLEAN NOT NULL DEFAULT TRUE,
  mic_enabled      BOOLEAN NOT NULL DEFAULT TRUE,
  stream_url       VARCHAR(512),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS mosque_timings (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  mosque_id   UUID NOT NULL REFERENCES mosques(id) ON DELETE CASCADE,
  prayer_name   VARCHAR(16) NOT NULL CHECK (prayer_name IN ('Fajr','Dhuhr','Asr','Maghrib','Isha')),
  prayer_start  VARCHAR(16) NOT NULL DEFAULT '',
  azan          VARCHAR(16) NOT NULL,
  jamat         VARCHAR(16) NOT NULL,
  prayer_end    VARCHAR(16) NOT NULL DEFAULT '',
  UNIQUE (mosque_id, prayer_name)
);

CREATE TABLE IF NOT EXISTS mosque_night_timings (
  mosque_id       UUID PRIMARY KEY REFERENCES mosques(id) ON DELETE CASCADE,
  tahajjud_start  VARCHAR(16) NOT NULL,
  tahajjud_end    VARCHAR(16) NOT NULL,
  sehri_start     VARCHAR(16) NOT NULL,
  sehri_end       VARCHAR(16) NOT NULL,
  iftar_time      VARCHAR(16) NOT NULL DEFAULT ''
);

-- Links mosque_manager users to mosques they can edit
CREATE TABLE IF NOT EXISTS mosque_assignments (
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  mosque_id  UUID NOT NULL REFERENCES mosques(id) ON DELETE CASCADE,
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, mosque_id)
);

-- What this admin is at the mosque: one or more of imam, moazzin, secretary… separated by commas.
-- It only suggests permissions; '' until the owner picks one.
ALTER TABLE mosque_assignments ADD COLUMN IF NOT EXISTS role_at_mosque VARCHAR(255) NOT NULL DEFAULT '';
-- It was 32 letters long, enough for one role.
ALTER TABLE mosque_assignments ALTER COLUMN role_at_mosque TYPE VARCHAR(255);
-- What they may do: azan, messages, times, board, donations, separated by commas. NULL is everything (admins from before permissions).
ALTER TABLE mosque_assignments ADD COLUMN IF NOT EXISTS permissions VARCHAR(80);
-- The one person who manages this mosque's team. Only the app owner chooses them.
ALTER TABLE mosque_assignments ADD COLUMN IF NOT EXISTS is_main BOOLEAN NOT NULL DEFAULT FALSE;
-- Set while the main admin waits for the app owner to give this person donations.
ALTER TABLE mosque_assignments ADD COLUMN IF NOT EXISTS donations_asked_at TIMESTAMPTZ;

-- Live azan broadcast sessions. A row with status='live' means the mosque is
-- currently broadcasting its azan (started by a mosque_manager/admin from the app).
CREATE TABLE IF NOT EXISTS mosque_live_azan_sessions (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  mosque_id     UUID NOT NULL REFERENCES mosques(id) ON DELETE CASCADE,
  prayer_name   VARCHAR(16),
  channel       VARCHAR(128) NOT NULL,
  started_by    UUID REFERENCES users(id) ON DELETE SET NULL,
  status        VARCHAR(16) NOT NULL DEFAULT 'live' CHECK (status IN ('live','ended')),
  listeners     INTEGER NOT NULL DEFAULT 0,
  recording_url VARCHAR(512),
  started_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ended_at      TIMESTAMPTZ
);

-- Last "still broadcasting" from the admin's app. NULL for older apps, which don't send it.
ALTER TABLE mosque_live_azan_sessions ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMPTZ;
-- 'lost' when the app went silent. Such an azan resumes if the app comes back.
ALTER TABLE mosque_live_azan_sessions ADD COLUMN IF NOT EXISTS end_reason VARCHAR(16);
-- 'azan', or 'announcement' for a mosque's one-minute live message.
ALTER TABLE mosque_live_azan_sessions ADD COLUMN IF NOT EXISTS kind VARCHAR(16) NOT NULL DEFAULT 'azan';

CREATE INDEX IF NOT EXISTS idx_azan_sessions_mosque ON mosque_live_azan_sessions(mosque_id);
CREATE INDEX IF NOT EXISTS idx_azan_sessions_status ON mosque_live_azan_sessions(status);

-- "Azan starts soon" alerts, so a second admin does not send the same one again.
CREATE TABLE IF NOT EXISTS mosque_azan_alerts (
  id          UUID PRIMARY KEY,
  mosque_id   UUID NOT NULL REFERENCES mosques(id) ON DELETE CASCADE,
  prayer_name VARCHAR(16) NOT NULL,
  sent_by     UUID REFERENCES users(id) ON DELETE SET NULL,
  sent_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_azan_alerts_mosque ON mosque_azan_alerts(mosque_id, sent_at);

-- One row per person listening to a live azan. Minutes here (plus the broadcast
-- minutes of the sessions) are what the owner needs to plan Agora usage.
CREATE TABLE IF NOT EXISTS azan_listens (
  id         UUID PRIMARY KEY,
  session_id UUID REFERENCES mosque_live_azan_sessions(id) ON DELETE SET NULL,
  mosque_id  UUID NOT NULL REFERENCES mosques(id) ON DELETE CASCADE,
  user_id    UUID REFERENCES users(id) ON DELETE SET NULL,
  visitor    VARCHAR(64) NOT NULL,
  joined_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  left_at    TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_azan_listens_mosque ON azan_listens(mosque_id, joined_at);
CREATE INDEX IF NOT EXISTS idx_azan_listens_user ON azan_listens(user_id, joined_at);

-- City-wide prayer schedule (home page)
CREATE TABLE IF NOT EXISTS city_settings (
  id              SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  city            VARCHAR(128) NOT NULL DEFAULT 'Delhi',
  country         VARCHAR(128) NOT NULL DEFAULT 'India',
  lat             DOUBLE PRECISION NOT NULL DEFAULT 28.6139,
  lng             DOUBLE PRECISION NOT NULL DEFAULT 77.2090,
  zawal_start     VARCHAR(16) NOT NULL DEFAULT '11:20 AM',
  zawal_end       VARCHAR(16) NOT NULL DEFAULT '11:55 AM',
  sunrise         VARCHAR(16) NOT NULL DEFAULT '5:45 AM',
  fajr_namaz_end  VARCHAR(16) NOT NULL DEFAULT '5:40 AM',
  tahajjud_start  VARCHAR(16) NOT NULL DEFAULT '12:30 AM',
  tahajjud_end    VARCHAR(16) NOT NULL DEFAULT '4:40 AM',
  sehri_start     VARCHAR(16) NOT NULL DEFAULT '3:10 AM',
  sehri_end       VARCHAR(16) NOT NULL DEFAULT '4:50 AM',
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS city_prayer_schedule (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  prayer_name VARCHAR(16) NOT NULL UNIQUE CHECK (prayer_name IN ('Fajr','Dhuhr','Asr','Maghrib','Isha')),
  start_time  VARCHAR(16) NOT NULL,
  end_time    VARCHAR(16) NOT NULL
);

-- Per-day city prayer windows (365 rows per city/year). Used for home Now/Next.
CREATE TABLE IF NOT EXISTS city_prayer_days (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  city            VARCHAR(128) NOT NULL DEFAULT 'Delhi',
  prayer_date     DATE NOT NULL,
  fajr_start      VARCHAR(16) NOT NULL,
  fajr_end        VARCHAR(16) NOT NULL,
  dhuhr_start     VARCHAR(16) NOT NULL,
  dhuhr_end       VARCHAR(16) NOT NULL,
  asr_start       VARCHAR(16) NOT NULL,
  asr_end         VARCHAR(16) NOT NULL,
  maghrib_start   VARCHAR(16) NOT NULL,
  maghrib_end     VARCHAR(16) NOT NULL,
  isha_start      VARCHAR(16) NOT NULL,
  isha_end        VARCHAR(16) NOT NULL,
  sunrise         VARCHAR(16) NOT NULL,
  fajr_namaz_end  VARCHAR(16) NOT NULL,
  zawal_start     VARCHAR(16) NOT NULL,
  zawal_end       VARCHAR(16) NOT NULL,
  tahajjud_start  VARCHAR(16) NOT NULL,
  tahajjud_end    VARCHAR(16) NOT NULL,
  sehri_start     VARCHAR(16) NOT NULL,
  sehri_end       VARCHAR(16) NOT NULL,
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (city, prayer_date)
);

CREATE INDEX IF NOT EXISTS idx_city_prayer_days_city_date ON city_prayer_days(city, prayer_date);
-- Saved or imported by the app owner. The automatic calendar never replaces these.
ALTER TABLE city_prayer_days ADD COLUMN IF NOT EXISTS is_manual BOOLEAN NOT NULL DEFAULT FALSE;

-- Upgrade path for existing Postgres installs (no-op on fresh schema / memory)
ALTER TABLE city_settings ADD COLUMN IF NOT EXISTS tahajjud_start VARCHAR(16) NOT NULL DEFAULT '12:30 AM';
ALTER TABLE city_settings ADD COLUMN IF NOT EXISTS tahajjud_end VARCHAR(16) NOT NULL DEFAULT '4:40 AM';
ALTER TABLE city_settings ADD COLUMN IF NOT EXISTS sehri_start VARCHAR(16) NOT NULL DEFAULT '3:10 AM';
ALTER TABLE city_settings ADD COLUMN IF NOT EXISTS sehri_end VARCHAR(16) NOT NULL DEFAULT '4:50 AM';

CREATE INDEX IF NOT EXISTS idx_mosques_active ON mosques(is_active);
CREATE INDEX IF NOT EXISTS idx_mosque_timings_mosque ON mosque_timings(mosque_id);
CREATE INDEX IF NOT EXISTS idx_mosque_assignments_user ON mosque_assignments(user_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_mosques_legacy_id ON mosques(legacy_id) WHERE legacy_id IS NOT NULL;

-- User follows a mosque for timings/announcement alerts
CREATE TABLE IF NOT EXISTS mosque_subscriptions (
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  mosque_id   UUID NOT NULL REFERENCES mosques(id) ON DELETE CASCADE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, mosque_id)
);

CREATE INDEX IF NOT EXISTS idx_mosque_subscriptions_mosque ON mosque_subscriptions(mosque_id);

-- Per-mosque reminder preferences (scheduled locally on the device)
ALTER TABLE mosque_subscriptions ADD COLUMN IF NOT EXISTS remind_jamaat BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE mosque_subscriptions ADD COLUMN IF NOT EXISTS jamaat_lead INTEGER NOT NULL DEFAULT 10;
ALTER TABLE mosque_subscriptions ADD COLUMN IF NOT EXISTS remind_azan BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE mosque_subscriptions ADD COLUMN IF NOT EXISTS remind_prayers TEXT NOT NULL DEFAULT 'Fajr,Dhuhr,Asr,Maghrib,Isha';
ALTER TABLE mosque_subscriptions ADD COLUMN IF NOT EXISTS remind_leave BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE mosque_subscriptions ADD COLUMN IF NOT EXISTS travel_minutes INTEGER NOT NULL DEFAULT 0;
ALTER TABLE mosque_subscriptions ADD COLUMN IF NOT EXISTS remind_taraweeh BOOLEAN NOT NULL DEFAULT FALSE;

-- Classes, talks and iftars a mosque announces; `weekly` repeats from starts_at.
CREATE TABLE IF NOT EXISTS mosque_events (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  mosque_id   UUID NOT NULL REFERENCES mosques(id) ON DELETE CASCADE,
  title       VARCHAR(160) NOT NULL,
  details     TEXT NOT NULL DEFAULT '',
  starts_at   TIMESTAMPTZ NOT NULL,
  weekly      BOOLEAN NOT NULL DEFAULT FALSE,
  created_by  UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_mosque_events_mosque ON mosque_events(mosque_id);
-- 'none', 'week', 'month' or 'year'. `weekly` stays in step for older app builds.
ALTER TABLE mosque_events ADD COLUMN IF NOT EXISTS repeats VARCHAR(8) NOT NULL DEFAULT 'none';
UPDATE mosque_events SET repeats = 'week' WHERE weekly = TRUE AND repeats = 'none';

-- Expo push tokens per user (a user may have multiple devices)
CREATE TABLE IF NOT EXISTS user_push_tokens (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token       VARCHAR(512) NOT NULL,
  platform    VARCHAR(32) NOT NULL DEFAULT 'unknown',
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, token)
);

CREATE INDEX IF NOT EXISTS idx_user_push_tokens_user ON user_push_tokens(user_id);

-- In-app notification inbox (WhatsApp-style)
CREATE TABLE IF NOT EXISTS notifications (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  mosque_id   UUID REFERENCES mosques(id) ON DELETE SET NULL,
  type        VARCHAR(32) NOT NULL CHECK (type IN ('timings', 'announcement', 'azan_alert', 'facilities', 'correction', 'janaza', 'request', 'donation', 'receipt', 'pay_details', 'need', 'live_announcement', 'password_reset', 'itikaf', 'itikaf_request', 'times_check', 'app_problem', 'class_place', 'class_request', 'nikah', 'nikah_request', 'azan_thanks', 'mosque_week', 'certificate', 'iftar', 'iftar_request', 'imam_answer', 'imam_request')),
  title       VARCHAR(255) NOT NULL,
  body        TEXT NOT NULL DEFAULT '',
  voice_note_id UUID,
  read_at     TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notifications_user_created ON notifications(user_id, created_at DESC);

-- Voice notes a mosque admin attaches to a message for subscribers.
CREATE TABLE IF NOT EXISTS mosque_voice_notes (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  mosque_id   UUID NOT NULL REFERENCES mosques(id) ON DELETE CASCADE,
  mime        VARCHAR(64) NOT NULL DEFAULT 'audio/mp4',
  audio       TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_notifications_user_unread ON notifications(user_id) WHERE read_at IS NULL;

-- User activity and plan (owner dashboard; plan is groundwork for paid tiers)
ALTER TABLE users ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS login_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS platform VARCHAR(32) NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS app_version VARCHAR(32) NOT NULL DEFAULT '';
ALTER TABLE users ADD COLUMN IF NOT EXISTS plan VARCHAR(16) NOT NULL DEFAULT 'free';
ALTER TABLE users ADD COLUMN IF NOT EXISTS plan_expires_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS admin_note TEXT NOT NULL DEFAULT '';

-- Accounts are removed for good when a user deletes them; this keeps only a count-safe trace.
CREATE TABLE IF NOT EXISTS user_deletions (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  role        VARCHAR(32) NOT NULL DEFAULT '',
  plan        VARCHAR(16) NOT NULL DEFAULT 'free',
  signed_up_at TIMESTAMPTZ,
  last_seen_at TIMESTAMPTZ,
  deleted_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Multi imam / mo'azzin (idempotent for existing databases)
ALTER TABLE mosques ADD COLUMN IF NOT EXISTS imams JSONB NOT NULL DEFAULT '[]';
ALTER TABLE mosques ADD COLUMN IF NOT EXISTS moazzins JSONB NOT NULL DEFAULT '[]';
-- Committee members: [{ role, name, mobile, photo }]
ALTER TABLE mosques ADD COLUMN IF NOT EXISTS committee JSONB NOT NULL DEFAULT '[]';
ALTER TABLE mosques ADD COLUMN IF NOT EXISTS facility_options TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE mosques ADD COLUMN IF NOT EXISTS taraweeh_enabled BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE mosques ADD COLUMN IF NOT EXISTS taraweeh_start VARCHAR(16) NOT NULL DEFAULT '8:45 PM';
ALTER TABLE mosques ADD COLUMN IF NOT EXISTS taraweeh_nights INTEGER NOT NULL DEFAULT 27;
ALTER TABLE mosques ADD COLUMN IF NOT EXISTS taraweeh_rakahs INTEGER NOT NULL DEFAULT 20;
ALTER TABLE mosques ADD COLUMN IF NOT EXISTS taraweeh_night INTEGER NOT NULL DEFAULT 1;
ALTER TABLE mosques ADD COLUMN IF NOT EXISTS venue_type VARCHAR(16) NOT NULL DEFAULT 'mosque';
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS voice_note_id UUID;

-- A live announcement: its inbox entry goes away at expires_at, later when the user saved it (kept).
-- The recording is found through the session, because it arrives after the entries are made.
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS session_id UUID;
-- The janaza, need or event it is about, for its details in the app. No foreign key: the notice outlives it.
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS ref_id UUID;
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ;
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS kept BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE mosque_voice_notes ADD COLUMN IF NOT EXISTS session_id UUID;
CREATE INDEX IF NOT EXISTS idx_notifications_session ON notifications(session_id);
CREATE INDEX IF NOT EXISTS idx_voice_notes_session ON mosque_voice_notes(session_id);

-- A signed-in user asks for a mosque to be added; an app admin approves or rejects.
-- Approving copies the request into mosques and records the new id here.
CREATE TABLE IF NOT EXISTS mosque_requests (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  submitted_by      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name              VARCHAR(255) NOT NULL,
  address           TEXT NOT NULL,
  area              VARCHAR(255) NOT NULL DEFAULT '',
  city              VARCHAR(128) NOT NULL DEFAULT '',
  lat               DOUBLE PRECISION,
  lng               DOUBLE PRECISION,
  owner_name        VARCHAR(255) NOT NULL,
  owner_mobile      VARCHAR(32) NOT NULL,
  owner_email       VARCHAR(255) NOT NULL DEFAULT '',
  notes             TEXT NOT NULL DEFAULT '',
  facilities        TEXT[] NOT NULL DEFAULT '{}',
  timings           TEXT NOT NULL DEFAULT '',
  night_timings     TEXT NOT NULL DEFAULT '',
  maghrib_offset_minutes INTEGER,
  status            VARCHAR(16) NOT NULL DEFAULT 'pending'
                      CHECK (status IN ('pending','needs_info','approved','rejected')),
  review_note       TEXT NOT NULL DEFAULT '',
  reviewed_by       UUID REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at       TIMESTAMPTZ,
  created_mosque_id UUID REFERENCES mosques(id) ON DELETE SET NULL,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Photos sit in their own table so listing requests never drags image bytes along.
CREATE TABLE IF NOT EXISTS mosque_request_photos (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id   UUID NOT NULL REFERENCES mosque_requests(id) ON DELETE CASCADE,
  content_type VARCHAR(64) NOT NULL DEFAULT 'image/jpeg',
  byte_size    INTEGER NOT NULL DEFAULT 0,
  sort_order   SMALLINT NOT NULL DEFAULT 0,
  data         BYTEA NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Followers report a wrong time or detail; the mosque admin (or app owner) marks it fixed or dismissed.
CREATE TABLE IF NOT EXISTS mosque_corrections (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  mosque_id    UUID NOT NULL REFERENCES mosques(id) ON DELETE CASCADE,
  user_id      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  topic        VARCHAR(24) NOT NULL
                 CHECK (topic IN ('jamaat','juma','address','phone','facilities','maslak','other')),
  prayer       VARCHAR(16),
  suggestion   VARCHAR(500) NOT NULL DEFAULT '',
  note         TEXT NOT NULL DEFAULT '',
  status       VARCHAR(16) NOT NULL DEFAULT 'pending'
                 CHECK (status IN ('pending','fixed','dismissed')),
  resolved_by  UUID REFERENCES users(id) ON DELETE SET NULL,
  resolved_at  TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Databases made before the school or group could be suggested still have the shorter list.
ALTER TABLE mosque_corrections DROP CONSTRAINT IF EXISTS mosque_corrections_topic_check;
ALTER TABLE mosque_corrections ADD CONSTRAINT mosque_corrections_topic_check
  CHECK (topic IN ('jamaat','juma','address','phone','facilities','maslak','other'));

CREATE INDEX IF NOT EXISTS idx_mosque_corrections_mosque ON mosque_corrections(mosque_id, status, created_at DESC);

-- "I manage a mosque" requests. The owner verifies the person (e.g. calls the mosque's listed number) before approving.
CREATE TABLE IF NOT EXISTS mosque_admin_requests (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  mosque_id     UUID NOT NULL REFERENCES mosques(id) ON DELETE CASCADE,
  role_at_mosque VARCHAR(32) NOT NULL DEFAULT 'other',
  note          TEXT NOT NULL DEFAULT '',
  status        VARCHAR(16) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  review_note   TEXT NOT NULL DEFAULT '',
  reviewed_by   UUID REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at   TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE mosque_admin_requests ADD COLUMN IF NOT EXISTS contact_name VARCHAR(120) NOT NULL DEFAULT '';
ALTER TABLE mosque_admin_requests ADD COLUMN IF NOT EXISTS contact_mobile VARCHAR(32) NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_mosque_admin_requests_status ON mosque_admin_requests(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_mosque_admin_requests_user ON mosque_admin_requests(user_id, created_at DESC);

-- A mosque admin asks to step down from a mosque, or to move the account to a new mobile number.
CREATE TABLE IF NOT EXISTS mosque_admin_changes (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind          VARCHAR(16) NOT NULL CHECK (kind IN ('step_down', 'change_mobile')),
  mosque_id     UUID REFERENCES mosques(id) ON DELETE CASCADE,
  old_mobile    VARCHAR(32) NOT NULL DEFAULT '',
  new_mobile    VARCHAR(32) NOT NULL DEFAULT '',
  note          TEXT NOT NULL DEFAULT '',
  status        VARCHAR(16) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  review_note   TEXT NOT NULL DEFAULT '',
  reviewed_by   UUID REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at   TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_mosque_admin_changes_status ON mosque_admin_changes(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_mosque_admin_changes_user ON mosque_admin_changes(user_id, created_at DESC);

-- Name, address, phone or location edits by a mosque admin wait here until the app owner approves them.
CREATE TABLE IF NOT EXISTS mosque_detail_changes (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  mosque_id     UUID NOT NULL REFERENCES mosques(id) ON DELETE CASCADE,
  requested_by  UUID REFERENCES users(id) ON DELETE SET NULL,
  changes       JSONB NOT NULL,
  status        VARCHAR(16) NOT NULL DEFAULT 'pending'
                  CHECK (status IN ('pending','approved','rejected')),
  reviewed_by   UUID REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at   TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_mosque_detail_changes_status ON mosque_detail_changes(status, created_at DESC);

-- Funeral prayers a mosque announces at short notice; they drop off a few hours after the prayer.
CREATE TABLE IF NOT EXISTS mosque_janaza (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  mosque_id      UUID NOT NULL REFERENCES mosques(id) ON DELETE CASCADE,
  deceased_name  VARCHAR(160) NOT NULL DEFAULT '',
  after_prayer   VARCHAR(16),
  prayer_at      TIMESTAMPTZ NOT NULL,
  burial         VARCHAR(255) NOT NULL DEFAULT '',
  note           TEXT NOT NULL DEFAULT '',
  created_by     UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- "Before Asr" is kept apart from after_prayer, so older apps show only the time and never a wrong "After Asr".
ALTER TABLE mosque_janaza ADD COLUMN IF NOT EXISTS before_prayer VARCHAR(16);
-- Where the janaza namaz is held; '' means at the mosque itself.
ALTER TABLE mosque_janaza ADD COLUMN IF NOT EXISTS prayer_place VARCHAR(255) NOT NULL DEFAULT '';
-- The family or community of the deceased, so people know who it is.
ALTER TABLE mosque_janaza ADD COLUMN IF NOT EXISTS community VARCHAR(160) NOT NULL DEFAULT '';
-- When the mosque admin last sent followers a reminder.
ALTER TABLE mosque_janaza ADD COLUMN IF NOT EXISTS reminded_at TIMESTAMPTZ;
ALTER TABLE mosque_janaza ADD COLUMN IF NOT EXISTS reminder_count INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_mosque_janaza_time ON mosque_janaza(prayer_at);

-- What a mosque is asking the community for: volunteers, funds (external link only) or items.
CREATE TABLE IF NOT EXISTS mosque_needs (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  mosque_id   UUID NOT NULL REFERENCES mosques(id) ON DELETE CASCADE,
  kind        VARCHAR(16) NOT NULL CHECK (kind IN ('volunteers','fundraising','items','other')),
  title       VARCHAR(160) NOT NULL,
  details     TEXT NOT NULL DEFAULT '',
  link        VARCHAR(500) NOT NULL DEFAULT '',
  status      VARCHAR(16) NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed')),
  created_by  UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_mosque_needs_mosque ON mosque_needs(mosque_id, status);

-- Existing installs: widen the notification types for correction, janaza and mosque request alerts.
ALTER TABLE notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_type_check
  CHECK (type IN ('timings', 'announcement', 'azan_alert', 'facilities', 'correction', 'janaza', 'request', 'donation', 'receipt', 'pay_details', 'need', 'live_announcement', 'password_reset', 'itikaf', 'itikaf_request', 'times_check', 'app_problem', 'class_place', 'class_request', 'nikah', 'nikah_request', 'azan_thanks', 'mosque_week', 'certificate', 'iftar', 'iftar_request', 'imam_answer', 'imam_request'));

ALTER TABLE mosque_requests ADD COLUMN IF NOT EXISTS facilities TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE mosque_requests ADD COLUMN IF NOT EXISTS timings TEXT NOT NULL DEFAULT '';
ALTER TABLE mosque_requests ADD COLUMN IF NOT EXISTS night_timings TEXT NOT NULL DEFAULT '';
ALTER TABLE mosque_requests ADD COLUMN IF NOT EXISTS maghrib_offset_minutes INTEGER;
ALTER TABLE mosque_requests ADD COLUMN IF NOT EXISTS pin_code VARCHAR(6) NOT NULL DEFAULT '';
ALTER TABLE mosque_requests ADD COLUMN IF NOT EXISTS imams JSONB NOT NULL DEFAULT '[]';
ALTER TABLE mosque_requests ADD COLUMN IF NOT EXISTS moazzins JSONB NOT NULL DEFAULT '[]';
-- Committee members: [{ role, name, mobile }]
ALTER TABLE mosque_requests ADD COLUMN IF NOT EXISTS committee JSONB NOT NULL DEFAULT '[]';
-- Who owner_name and owner_mobile belong to: a role at the mosque, 'self' for the sender, '' in older requests.
ALTER TABLE mosque_requests ADD COLUMN IF NOT EXISTS contact_role VARCHAR(40) NOT NULL DEFAULT '';
-- The app admin can send a request back to the sender for more details: what was asked, the message and when.
ALTER TABLE mosque_requests ADD COLUMN IF NOT EXISTS info_request JSONB NOT NULL DEFAULT '{}';
-- Photos of rejected requests are never shown, so they are removed.
DELETE FROM mosque_request_photos WHERE request_id IN (SELECT id FROM mosque_requests WHERE status = 'rejected');
-- Juma times the sender gave, one entry per Juma: [{ azan, khutba, namaz }].
ALTER TABLE mosque_requests ADD COLUMN IF NOT EXISTS juma_sessions JSONB NOT NULL DEFAULT '[]';
ALTER TABLE mosque_requests DROP CONSTRAINT IF EXISTS mosque_requests_status_check;
ALTER TABLE mosque_requests ADD CONSTRAINT mosque_requests_status_check
  CHECK (status IN ('pending','needs_info','approved','rejected'));
ALTER TABLE mosques ADD COLUMN IF NOT EXISTS maghrib_offset_minutes INTEGER;
ALTER TABLE mosques ADD COLUMN IF NOT EXISTS name_hi VARCHAR(255) NOT NULL DEFAULT '';
ALTER TABLE mosques ADD COLUMN IF NOT EXISTS name_ur VARCHAR(255) NOT NULL DEFAULT '';
ALTER TABLE mosques ADD COLUMN IF NOT EXISTS name_ar VARCHAR(255) NOT NULL DEFAULT '';
ALTER TABLE mosques ADD COLUMN IF NOT EXISTS address_hi TEXT NOT NULL DEFAULT '';
ALTER TABLE mosques ADD COLUMN IF NOT EXISTS address_ur TEXT NOT NULL DEFAULT '';
ALTER TABLE mosques ADD COLUMN IF NOT EXISTS address_ar TEXT NOT NULL DEFAULT '';
ALTER TABLE mosque_night_timings ADD COLUMN IF NOT EXISTS iftar_time VARCHAR(16) NOT NULL DEFAULT '';

-- One saved azan per mosque. A new broadcast replaces the previous file.
CREATE TABLE IF NOT EXISTS mosque_azan_recordings (
  mosque_id   UUID PRIMARY KEY REFERENCES mosques(id) ON DELETE CASCADE,
  prayer_name VARCHAR(16),
  mime        VARCHAR(64) NOT NULL DEFAULT 'audio/aac',
  audio       TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Halal directory: restaurants, meat shops, attar and more. Featured rows are paid placements.
-- Dates are kept as 'YYYY-MM-DD' text so they never shift with the server time zone.
CREATE TABLE IF NOT EXISTS halal_listings (
  id               UUID PRIMARY KEY,
  category         VARCHAR(24) NOT NULL,
  name             VARCHAR(160) NOT NULL,
  tagline          VARCHAR(200) NOT NULL DEFAULT '',
  description      TEXT NOT NULL DEFAULT '',
  area             VARCHAR(120) NOT NULL DEFAULT '',
  address          VARCHAR(300) NOT NULL DEFAULT '',
  city             VARCHAR(80) NOT NULL DEFAULT '',
  lat              DOUBLE PRECISION,
  lng              DOUBLE PRECISION,
  phone            VARCHAR(20) NOT NULL DEFAULT '',
  whatsapp         VARCHAR(20) NOT NULL DEFAULT '',
  website          VARCHAR(500) NOT NULL DEFAULT '',
  photo_url        VARCHAR(500) NOT NULL DEFAULT '',
  tags             VARCHAR(400) NOT NULL DEFAULT '',
  price_level      SMALLINT NOT NULL DEFAULT 0,
  delivers         BOOLEAN NOT NULL DEFAULT FALSE,
  cert_body        VARCHAR(160) NOT NULL DEFAULT '',
  cert_number      VARCHAR(80) NOT NULL DEFAULT '',
  cert_valid_until VARCHAR(10) NOT NULL DEFAULT '',
  verified         BOOLEAN NOT NULL DEFAULT FALSE,
  featured         BOOLEAN NOT NULL DEFAULT FALSE,
  featured_until   VARCHAR(10) NOT NULL DEFAULT '',
  sort_boost       INTEGER NOT NULL DEFAULT 0,
  is_active        BOOLEAN NOT NULL DEFAULT TRUE,
  views            INTEGER NOT NULL DEFAULT 0,
  contacts         INTEGER NOT NULL DEFAULT 0,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_halal_listings_category ON halal_listings(category, is_active);

-- A business asking to be listed (or featured). The owner follows up by phone.
CREATE TABLE IF NOT EXISTS halal_listing_requests (
  id             UUID PRIMARY KEY,
  business_name  VARCHAR(160) NOT NULL,
  category       VARCHAR(24) NOT NULL,
  city           VARCHAR(80) NOT NULL DEFAULT '',
  area           VARCHAR(120) NOT NULL DEFAULT '',
  contact_name   VARCHAR(120) NOT NULL DEFAULT '',
  phone          VARCHAR(20) NOT NULL,
  note           TEXT NOT NULL DEFAULT '',
  wants_featured BOOLEAN NOT NULL DEFAULT FALSE,
  status         VARCHAR(16) NOT NULL DEFAULT 'new',
  submitted_by   UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_halal_requests_status ON halal_listing_requests(status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_mosque_requests_status ON mosque_requests(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_mosque_requests_user ON mosque_requests(submitted_by, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_mosque_request_photos_request
  ON mosque_request_photos(request_id, sort_order);

-- Halal / Hajj & Umrah lead tracking. One row per visitor, action and day, so the numbers
-- shown to a business are people, not repeated taps.
CREATE TABLE IF NOT EXISTS halal_events (
  id          UUID PRIMARY KEY,
  listing_id  UUID NOT NULL REFERENCES halal_listings(id) ON DELETE CASCADE,
  kind        VARCHAR(16) NOT NULL,
  visitor     VARCHAR(64) NOT NULL DEFAULT '',
  user_id     UUID REFERENCES users(id) ON DELETE SET NULL,
  day         VARCHAR(10) NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_halal_events_daily ON halal_events(listing_id, kind, visitor, day);
CREATE INDEX IF NOT EXISTS idx_halal_events_listing ON halal_events(listing_id, day);

-- A user asking a business for a quote through the app. The owner passes it on and tracks the outcome.
CREATE TABLE IF NOT EXISTS halal_enquiries (
  id          UUID PRIMARY KEY,
  listing_id  UUID NOT NULL REFERENCES halal_listings(id) ON DELETE CASCADE,
  user_id     UUID REFERENCES users(id) ON DELETE SET NULL,
  name        VARCHAR(120) NOT NULL,
  mobile      VARCHAR(20) NOT NULL,
  message     TEXT NOT NULL DEFAULT '',
  group_size  SMALLINT NOT NULL DEFAULT 0,
  travel_when VARCHAR(60) NOT NULL DEFAULT '',
  status      VARCHAR(12) NOT NULL DEFAULT 'new',
  note        TEXT NOT NULL DEFAULT '',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_halal_enquiries_listing ON halal_enquiries(listing_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_halal_enquiries_status ON halal_enquiries(status, created_at DESC);

-- Messages sent from Help and feedback. Guests can write too, so user_id may be empty.
-- They go with the account when it is deleted, because they can hold a contact and personal details.
CREATE TABLE IF NOT EXISTS app_feedback (
  id          UUID PRIMARY KEY,
  user_id     UUID REFERENCES users(id) ON DELETE CASCADE,
  topic       VARCHAR(12) NOT NULL DEFAULT 'other',
  message     TEXT NOT NULL,
  contact     VARCHAR(120) NOT NULL DEFAULT '',
  city        VARCHAR(80) NOT NULL DEFAULT '',
  app_version VARCHAR(40) NOT NULL DEFAULT '',
  status      VARCHAR(12) NOT NULL DEFAULT 'new',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_app_feedback_status ON app_feedback(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_app_feedback_user ON app_feedback(user_id, created_at DESC);

-- Excel uploads of the mosque list. "changes" holds the old and new values, so an upload can be undone.
CREATE TABLE IF NOT EXISTS mosque_sheet_uploads (
  id            UUID PRIMARY KEY,
  user_id       UUID REFERENCES users(id) ON DELETE SET NULL,
  changed_count INTEGER NOT NULL DEFAULT 0,
  new_count     INTEGER NOT NULL DEFAULT 0,
  closed_count  INTEGER NOT NULL DEFAULT 0,
  changes       TEXT NOT NULL DEFAULT '[]',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  undone_at     TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_mosque_sheet_uploads_created ON mosque_sheet_uploads(created_at DESC);

-- Where donors send money for a mosque. The app owner approves every version before donors see it.
-- The QR photo is kept as base64 text.
CREATE TABLE IF NOT EXISTS mosque_donation_details (
  id            UUID PRIMARY KEY,
  mosque_id     UUID NOT NULL REFERENCES mosques(id) ON DELETE CASCADE,
  payee_name    VARCHAR(120) NOT NULL,
  phone         VARCHAR(16) NOT NULL DEFAULT '',
  upi_id        VARCHAR(120) NOT NULL DEFAULT '',
  qr_type       VARCHAR(32) NOT NULL DEFAULT '',
  qr_data       TEXT NOT NULL DEFAULT '',
  status        VARCHAR(16) NOT NULL DEFAULT 'pending',
  submitted_by  UUID REFERENCES users(id) ON DELETE SET NULL,
  reviewed_by   UUID REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at   TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_mosque_donation_details_mosque ON mosque_donation_details(mosque_id, status);

-- Checks before donors see an account. The bank proof is only for the app owner, and is removed 30 days
-- after the decision. checked_at is empty for accounts approved before these checks existed.
ALTER TABLE mosque_donation_details ADD COLUMN IF NOT EXISTS proof_type VARCHAR(32) NOT NULL DEFAULT '';
ALTER TABLE mosque_donation_details ADD COLUMN IF NOT EXISTS proof_data TEXT NOT NULL DEFAULT '';
ALTER TABLE mosque_donation_details ADD COLUMN IF NOT EXISTS confirmer_id UUID REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE mosque_donation_details ADD COLUMN IF NOT EXISTS confirmed_by UUID REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE mosque_donation_details ADD COLUMN IF NOT EXISTS confirmed_name VARCHAR(160) NOT NULL DEFAULT '';
ALTER TABLE mosque_donation_details ADD COLUMN IF NOT EXISTS confirmed_at TIMESTAMPTZ;
ALTER TABLE mosque_donation_details ADD COLUMN IF NOT EXISTS call_note VARCHAR(200) NOT NULL DEFAULT '';
ALTER TABLE mosque_donation_details ADD COLUMN IF NOT EXISTS bank_name VARCHAR(160) NOT NULL DEFAULT '';
ALTER TABLE mosque_donation_details ADD COLUMN IF NOT EXISTS checked_at TIMESTAMPTZ;
ALTER TABLE mosque_donation_details ADD COLUMN IF NOT EXISTS paused_at TIMESTAMPTZ;

-- Donors who say an account looks wrong. One each per account; clearing them removes the rows.
CREATE TABLE IF NOT EXISTS mosque_donation_account_reports (
  id          UUID PRIMARY KEY,
  details_id  UUID NOT NULL REFERENCES mosque_donation_details(id) ON DELETE CASCADE,
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (details_id, user_id)
);

ALTER TABLE mosque_needs ADD COLUMN IF NOT EXISTS target_amount INTEGER;
-- People stop seeing the need at this time. Empty: it stays until the mosque closes it.
ALTER TABLE mosque_needs ADD COLUMN IF NOT EXISTS ends_at TIMESTAMPTZ;
-- People start seeing the need at this time. Empty: at once.
ALTER TABLE mosque_needs ADD COLUMN IF NOT EXISTS starts_at TIMESTAMPTZ;
-- True while followers still have to be told about it, when it starts.
ALTER TABLE mosque_needs ADD COLUMN IF NOT EXISTS notify_pending BOOLEAN NOT NULL DEFAULT FALSE;

-- Payments donors say they made. The money never passes through PrayNow; the mosque confirms each one.
-- Amounts are whole rupees. The screenshot is base64 text, removed 30 days after the mosque decides.
CREATE TABLE IF NOT EXISTS mosque_donations (
  id              UUID PRIMARY KEY,
  mosque_id       UUID NOT NULL REFERENCES mosques(id) ON DELETE CASCADE,
  need_id         UUID REFERENCES mosque_needs(id) ON DELETE SET NULL,
  need_title      VARCHAR(160) NOT NULL DEFAULT '',
  user_id         UUID REFERENCES users(id) ON DELETE SET NULL,
  donor_name      VARCHAR(160) NOT NULL DEFAULT '',
  anonymous       BOOLEAN NOT NULL DEFAULT FALSE,
  amount          INTEGER NOT NULL,
  reference       VARCHAR(16) NOT NULL,
  shot_type       VARCHAR(32) NOT NULL DEFAULT '',
  shot_data       TEXT NOT NULL DEFAULT '',
  status          VARCHAR(16) NOT NULL DEFAULT 'pending',
  receipt_seq     INTEGER,
  receipt_no      VARCHAR(32) NOT NULL DEFAULT '',
  receipt_sent_at TIMESTAMPTZ,
  decided_by      UUID REFERENCES users(id) ON DELETE SET NULL,
  decided_at      TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_mosque_donations_mosque ON mosque_donations(mosque_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_mosque_donations_user ON mosque_donations(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_mosque_donations_need ON mosque_donations(need_id, status);
CREATE UNIQUE INDEX IF NOT EXISTS idx_mosque_donations_reference ON mosque_donations(mosque_id, reference) WHERE status <> 'not_found';
CREATE UNIQUE INDEX IF NOT EXISTS idx_mosque_donations_receipt ON mosque_donations(mosque_id, receipt_seq) WHERE receipt_seq IS NOT NULL;

-- People who forgot their password. One row each. The app owner sends the code to their registered number;
-- only its hash is kept.
CREATE TABLE IF NOT EXISTS password_resets (
  user_id       UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  status        VARCHAR(16) NOT NULL DEFAULT 'waiting',
  code_hash     TEXT NOT NULL DEFAULT '',
  attempts      INTEGER NOT NULL DEFAULT 0,
  expires_at    TIMESTAMPTZ,
  requested_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  sent_at       TIMESTAMPTZ,
  sent_by       UUID REFERENCES users(id) ON DELETE SET NULL
);

-- The day of each Eid, and the first day of Ramadan, once the app owner confirms it, e.g. ('1448-fitr', '2027-03-10')
-- or ('1448-ramadan', '2027-02-09'). Until then the app shows the expected day.
CREATE TABLE IF NOT EXISTS eid_dates (
  eid_key       VARCHAR(16) PRIMARY KEY,
  day           VARCHAR(10) NOT NULL,
  confirmed_by  UUID REFERENCES users(id) ON DELETE SET NULL,
  confirmed_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Eid namaz at each mosque. `jamats` is a list such as "7:00 AM,8:00 AM". An empty place means at the mosque.
CREATE TABLE IF NOT EXISTS mosque_eid_times (
  mosque_id     UUID NOT NULL REFERENCES mosques(id) ON DELETE CASCADE,
  eid_key       VARCHAR(16) NOT NULL,
  jamats        VARCHAR(120) NOT NULL,
  place         VARCHAR(160) NOT NULL DEFAULT '',
  note          VARCHAR(300) NOT NULL DEFAULT '',
  updated_by    UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (mosque_id, eid_key)
);

-- What a mosque offers in Ramadan. 0, 'none' and '' mean not shown. `iftar_days` is weekdays such as '05' (Sunday and Friday).
CREATE TABLE IF NOT EXISTS mosque_ramadan (
  mosque_id     UUID NOT NULL REFERENCES mosques(id) ON DELETE CASCADE,
  ramadan_key   VARCHAR(16) NOT NULL,
  fitrah        INTEGER NOT NULL DEFAULT 0,
  khatam_night  INTEGER NOT NULL DEFAULT 0,
  iftar         VARCHAR(8) NOT NULL DEFAULT 'none',
  iftar_days    VARCHAR(7) NOT NULL DEFAULT '',
  iftar_for     VARCHAR(12) NOT NULL DEFAULT 'all',
  iftar_note    VARCHAR(200) NOT NULL DEFAULT '',
  itikaf        VARCHAR(8) NOT NULL DEFAULT 'none',
  itikaf_places INTEGER NOT NULL DEFAULT 0,
  itikaf_note   VARCHAR(200) NOT NULL DEFAULT '',
  updated_by    UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (mosque_id, ramadan_key)
);

-- Families can give the iftar on a day. `iftar_closed` are the days of Ramadan the mosque marked as taken, such as '1,2,15'.
ALTER TABLE mosque_ramadan ADD COLUMN IF NOT EXISTS iftar_give BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE mosque_ramadan ADD COLUMN IF NOT EXISTS iftar_people INTEGER NOT NULL DEFAULT 0;
ALTER TABLE mosque_ramadan ADD COLUMN IF NOT EXISTS iftar_closed VARCHAR(100) NOT NULL DEFAULT '';

-- A family's offer to give the iftar, whole or a part, on a day of Ramadan (1 to 30). Deleted after Eid.
CREATE TABLE IF NOT EXISTS iftar_offers (
  id            UUID PRIMARY KEY,
  mosque_id     UUID NOT NULL REFERENCES mosques(id) ON DELETE CASCADE,
  ramadan_key   VARCHAR(16) NOT NULL,
  user_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day           INTEGER NOT NULL,
  what          VARCHAR(8) NOT NULL,
  note          VARCHAR(200) NOT NULL DEFAULT '',
  show_name     BOOLEAN NOT NULL DEFAULT FALSE,
  status        VARCHAR(12) NOT NULL DEFAULT 'waiting',
  reminded_at   TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_iftar_offers_mosque ON iftar_offers(mosque_id, status);
CREATE UNIQUE INDEX IF NOT EXISTS idx_iftar_offers_once ON iftar_offers(user_id, mosque_id, ramadan_key, day);

-- People asking a mosque for an itikaf place. One open request each. Deleted after Eid.
CREATE TABLE IF NOT EXISTS itikaf_requests (
  id            UUID PRIMARY KEY,
  mosque_id     UUID NOT NULL REFERENCES mosques(id) ON DELETE CASCADE,
  ramadan_key   VARCHAR(16) NOT NULL,
  user_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  stay          VARCHAR(8) NOT NULL,
  note          VARCHAR(200) NOT NULL DEFAULT '',
  status        VARCHAR(12) NOT NULL DEFAULT 'waiting',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_itikaf_requests_mosque ON itikaf_requests(mosque_id, status);
CREATE UNIQUE INDEX IF NOT EXISTS idx_itikaf_requests_open ON itikaf_requests(user_id) WHERE status <> 'declined';

-- When someone last confirmed or changed a mosque's namaz times. `times_watched_from` is when the app began to ask,
-- so mosques that were here before are not called old on the first day.
ALTER TABLE mosques ADD COLUMN IF NOT EXISTS times_checked_at TIMESTAMPTZ;
-- For the checklist of missing details: this place has no Juma prayer, and when the app owner last wrote to its admin.
ALTER TABLE mosques ADD COLUMN IF NOT EXISTS no_juma BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE mosques ADD COLUMN IF NOT EXISTS setup_asked_at TIMESTAMPTZ;
ALTER TABLE mosques ADD COLUMN IF NOT EXISTS times_watched_from TIMESTAMPTZ NOT NULL DEFAULT NOW();
ALTER TABLE mosques ADD COLUMN IF NOT EXISTS times_reminded_at TIMESTAMPTZ;

-- Followers answering "Was Asr at 4:30 PM?". The latest answer for each prayer; only totals are shown.
CREATE TABLE IF NOT EXISTS mosque_time_answers (
  id            UUID PRIMARY KEY,
  mosque_id     UUID NOT NULL REFERENCES mosques(id) ON DELETE CASCADE,
  user_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  prayer        VARCHAR(16) NOT NULL,
  jamat         VARCHAR(16) NOT NULL,
  is_right      BOOLEAN NOT NULL,
  answered_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (mosque_id, user_id, prayer)
);

-- OpenStreetMap roads, one map square each (gzip, base64). Fetched again by itself when missing or old.
CREATE TABLE IF NOT EXISTS road_tiles (
  tile        VARCHAR(24) PRIMARY KEY,
  data        TEXT NOT NULL,
  fetched_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- "I'm at the gate": where someone stood when they said a mosque's map pin is wrong. A row goes once the owner decides.
CREATE TABLE IF NOT EXISTS mosque_pin_reports (
  id          UUID PRIMARY KEY,
  mosque_id   UUID NOT NULL REFERENCES mosques(id) ON DELETE CASCADE,
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  lat         DOUBLE PRECISION NOT NULL,
  lng         DOUBLE PRECISION NOT NULL,
  accuracy_m  INTEGER NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (mosque_id, user_id)
);

-- Jamaat times a visitor read from a mosque's board, waiting for its admin or the app owner. `times` is JSON, one entry
-- for each namaz they could see. A row goes once somebody decides.
CREATE TABLE IF NOT EXISTS mosque_time_reports (
  id          UUID PRIMARY KEY,
  mosque_id   UUID NOT NULL REFERENCES mosques(id) ON DELETE CASCADE,
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  times       TEXT NOT NULL,
  away_m      INTEGER NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (mosque_id, user_id)
);
-- The times shown came from a visitor and nobody at the mosque has confirmed them yet.
ALTER TABLE mosques ADD COLUMN IF NOT EXISTS times_from_visitor BOOLEAN NOT NULL DEFAULT FALSE;

-- Pages that broke on people's phones, each problem once. Nothing in here says who had it.
CREATE TABLE IF NOT EXISTS app_problems (
  id            UUID PRIMARY KEY,
  fingerprint   VARCHAR(64) NOT NULL UNIQUE,
  page          VARCHAR(80) NOT NULL,
  message       TEXT NOT NULL,
  stack         TEXT NOT NULL DEFAULT '',
  is_fixed      BOOLEAN NOT NULL DEFAULT FALSE,
  fixed_at      TIMESTAMPTZ,
  came_back     BOOLEAN NOT NULL DEFAULT FALSE,
  newest_build  TIMESTAMPTZ,
  alerted_at    TIMESTAMPTZ,
  first_seen    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- One row for each phone that had it. `phone` is a random number the app made up, not tied to an account.
CREATE TABLE IF NOT EXISTS app_problem_phones (
  problem_id    UUID NOT NULL REFERENCES app_problems(id) ON DELETE CASCADE,
  phone         VARCHAR(64) NOT NULL,
  model         VARCHAR(80) NOT NULL DEFAULT '',
  os            VARCHAR(40) NOT NULL DEFAULT '',
  version       VARCHAR(60) NOT NULL DEFAULT '',
  note          VARCHAR(300) NOT NULL DEFAULT '',
  seen_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (problem_id, phone)
);

-- Quran and maktab classes at a mosque. Hidden when nobody said in 7 months that they still run.
CREATE TABLE IF NOT EXISTS mosque_classes (
  id            UUID PRIMARY KEY,
  mosque_id     UUID NOT NULL REFERENCES mosques(id) ON DELETE CASCADE,
  kind          VARCHAR(12) NOT NULL,
  audience      VARCHAR(12) NOT NULL,
  age_from      INTEGER NOT NULL DEFAULT 0,
  age_to        INTEGER NOT NULL DEFAULT 0,
  days          VARCHAR(7) NOT NULL,
  after_prayer  VARCHAR(10) NOT NULL DEFAULT '',
  start_time    VARCHAR(10) NOT NULL DEFAULT '',
  fee           INTEGER NOT NULL DEFAULT 0,
  note          VARCHAR(200) NOT NULL DEFAULT '',
  is_full       BOOLEAN NOT NULL DEFAULT FALSE,
  updated_by    UUID REFERENCES users(id) ON DELETE SET NULL,
  confirmed_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reminded_at   TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_mosque_classes_mosque ON mosque_classes(mosque_id);

-- People asking for a place in a class. `age` is the child's, 0 when they ask for themselves; never a child's name.
CREATE TABLE IF NOT EXISTS class_requests (
  id            UUID PRIMARY KEY,
  class_id      UUID NOT NULL REFERENCES mosque_classes(id) ON DELETE CASCADE,
  user_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  age           INTEGER NOT NULL DEFAULT 0,
  note          VARCHAR(200) NOT NULL DEFAULT '',
  status        VARCHAR(12) NOT NULL DEFAULT 'waiting',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  answered_at   TIMESTAMPTZ,
  UNIQUE (class_id, user_id, age)
);
CREATE INDEX IF NOT EXISTS idx_class_requests_user ON class_requests(user_id);

-- Mosques where families can ask for a Nikah day. Days are 'YYYY-MM-DD' in India time.
CREATE TABLE IF NOT EXISTS mosque_nikah (
  mosque_id     UUID PRIMARY KEY REFERENCES mosques(id) ON DELETE CASCADE,
  is_on         BOOLEAN NOT NULL DEFAULT FALSE,
  has_imam      BOOLEAN NOT NULL DEFAULT TRUE,
  per_day       INTEGER NOT NULL DEFAULT 1,
  fee           INTEGER NOT NULL DEFAULT 0,
  needs         VARCHAR(500) NOT NULL DEFAULT '',
  closed_days   TEXT NOT NULL DEFAULT '',
  updated_by    UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Status: waiting, offered (the mosque suggested another time), confirmed or declined.
CREATE TABLE IF NOT EXISTS nikah_requests (
  id            UUID PRIMARY KEY,
  mosque_id     UUID NOT NULL REFERENCES mosques(id) ON DELETE CASCADE,
  user_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day           VARCHAR(10) NOT NULL,
  after_prayer  VARCHAR(10) NOT NULL DEFAULT '',
  start_time    VARCHAR(10) NOT NULL DEFAULT '',
  needs_imam    BOOLEAN NOT NULL DEFAULT TRUE,
  guests        INTEGER NOT NULL DEFAULT 0,
  note          VARCHAR(200) NOT NULL DEFAULT '',
  status        VARCHAR(12) NOT NULL DEFAULT 'waiting',
  offer_day     VARCHAR(10) NOT NULL DEFAULT '',
  offer_prayer  VARCHAR(10) NOT NULL DEFAULT '',
  offer_time    VARCHAR(10) NOT NULL DEFAULT '',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  answered_at   TIMESTAMPTZ,
  reminded_at   TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_nikah_requests_mosque ON nikah_requests(mosque_id, status);
CREATE UNIQUE INDEX IF NOT EXISTS idx_nikah_requests_open ON nikah_requests(mosque_id, user_id) WHERE status <> 'declined';

-- A listener said JazakAllah for the azan. The mosque sees only how many did.
ALTER TABLE azan_listens ADD COLUMN IF NOT EXISTS thanked_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_azan_listens_session ON azan_listens(session_id);
-- When the person who gave this azan was told how many heard it.
ALTER TABLE mosque_live_azan_sessions ADD COLUMN IF NOT EXISTS reach_told_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_azan_sessions_started ON mosque_live_azan_sessions(started_at);
-- This admin does not want those counts, after an azan or on Friday.
ALTER TABLE mosque_assignments ADD COLUMN IF NOT EXISTS reach_quiet BOOLEAN NOT NULL DEFAULT FALSE;
-- The last Friday summary for a mosque admin.
ALTER TABLE users ADD COLUMN IF NOT EXISTS week_told_at TIMESTAMPTZ;

-- Each time an admin looked at the namaz times, or changed them. Counted towards their thank-you certificate.
CREATE TABLE IF NOT EXISTS mosque_time_checks (
  id          UUID PRIMARY KEY,
  mosque_id   UUID NOT NULL REFERENCES mosques(id) ON DELETE CASCADE,
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  checked_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_time_checks_person ON mosque_time_checks(user_id, mosque_id, checked_at);

-- 'waiting' for the app owner's yes, then 'given'. The names are kept as they were on that day.
CREATE TABLE IF NOT EXISTS mosque_certificates (
  id           UUID PRIMARY KEY,
  user_id      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  mosque_id    UUID NOT NULL REFERENCES mosques(id) ON DELETE CASCADE,
  status       VARCHAR(10) NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'given')),
  token        VARCHAR(40) UNIQUE,
  person_name  VARCHAR(80) NOT NULL DEFAULT '',
  person_role  VARCHAR(60) NOT NULL DEFAULT '',
  mosque_name  VARCHAR(255) NOT NULL DEFAULT '',
  mosque_city  VARCHAR(128) NOT NULL DEFAULT '',
  ready_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  later_until  TIMESTAMPTZ,
  given_at     TIMESTAMPTZ,
  given_by     UUID REFERENCES users(id) ON DELETE SET NULL,
  UNIQUE (user_id, mosque_id)
);

-- What the app owner decided about each "Five for today" card. The cards themselves are in server/src/data/dailyCards.js.
-- text and answer are empty unless the owner corrected them. last_shown is a day such as 2027-01-31.
CREATE TABLE IF NOT EXISTS daily_card_reviews (
  card_id      VARCHAR(24) PRIMARY KEY,
  status       VARCHAR(10) NOT NULL CHECK (status IN ('approved', 'hidden')),
  text         VARCHAR(600) NOT NULL DEFAULT '',
  answer       VARCHAR(300) NOT NULL DEFAULT '',
  last_shown   VARCHAR(10),
  reviewed_by  UUID REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- A user's own worship records (prayer tracker, qaza, fasts, Quran, tasbih), saved only when they turn the backup on.
-- Nobody else is shown these: no admin route may read this table.
CREATE TABLE IF NOT EXISTS user_records (
  user_id     UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  version     VARCHAR(36) NOT NULL,
  records     TEXT NOT NULL,
  saved_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Questions to a mosque's imam. Only the person who asked and the people who are imam there are shown them,
-- unless the person agreed to share and the imam put the answer on the mosque's page.
CREATE TABLE IF NOT EXISTS mosque_ask (
  mosque_id     UUID PRIMARY KEY REFERENCES mosques(id) ON DELETE CASCADE,
  is_on         BOOLEAN NOT NULL DEFAULT FALSE,
  per_week      INTEGER NOT NULL DEFAULT 10,
  note          VARCHAR(200) NOT NULL DEFAULT '',
  updated_by    UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS imam_questions (
  id              UUID PRIMARY KEY,
  mosque_id       UUID NOT NULL REFERENCES mosques(id) ON DELETE CASCADE,
  user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  question        VARCHAR(600) NOT NULL,
  show_name       BOOLEAN NOT NULL DEFAULT FALSE,
  may_share       BOOLEAN NOT NULL DEFAULT FALSE,
  status          VARCHAR(12) NOT NULL DEFAULT 'waiting',
  answer          VARCHAR(1500) NOT NULL DEFAULT '',
  audio_key       UUID,
  audio_mime      VARCHAR(64) NOT NULL DEFAULT '',
  audio           TEXT,
  see_me          BOOLEAN NOT NULL DEFAULT FALSE,
  is_public       BOOLEAN NOT NULL DEFAULT FALSE,
  public_question VARCHAR(600) NOT NULL DEFAULT '',
  answered_by     UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  answered_at     TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_imam_questions_mosque ON imam_questions(mosque_id, status);
CREATE INDEX IF NOT EXISTS idx_imam_questions_user ON imam_questions(user_id);
CREATE INDEX IF NOT EXISTS idx_imam_questions_audio ON imam_questions(audio_key);
CREATE UNIQUE INDEX IF NOT EXISTS idx_imam_questions_one ON imam_questions(user_id, mosque_id) WHERE status = 'waiting';
