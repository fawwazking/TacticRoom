CREATE TABLE users (
 id text PRIMARY KEY, name text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 60),
 email text NOT NULL UNIQUE CHECK (email=lower(btrim(email))), password_hash text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE sessions (
 token_hash text PRIMARY KEY, user_id text REFERENCES users(id), csrf_token text NOT NULL,
 expires_at timestamptz NOT NULL, revoked_at timestamptz, created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX sessions_user ON sessions(user_id);
CREATE TABLE teams (
 id text PRIMARY KEY, name text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 60),
 owner_id text NOT NULL REFERENCES users(id), created_at timestamptz NOT NULL
);
CREATE TABLE memberships (
 id text PRIMARY KEY, team_id text NOT NULL REFERENCES teams(id), user_id text NOT NULL REFERENCES users(id),
 role text NOT NULL CHECK (role IN ('owner','player')), joined_at timestamptz NOT NULL,
 UNIQUE(team_id,user_id)
);
CREATE UNIQUE INDEX one_owner_per_team ON memberships(team_id) WHERE role='owner';
CREATE INDEX memberships_user ON memberships(user_id);
CREATE TABLE invitations (
 id text PRIMARY KEY, team_id text NOT NULL REFERENCES teams(id), token_hash text NOT NULL UNIQUE,
 created_at timestamptz NOT NULL, expires_at timestamptz NOT NULL,
 accepted_by text REFERENCES users(id), accepted_at timestamptz, revoked_at timestamptz,
 CHECK ((accepted_by IS NULL) = (accepted_at IS NULL)),
 CHECK (accepted_at IS NULL OR revoked_at IS NULL), CHECK (expires_at=created_at+interval '168 hours')
);
CREATE INDEX invitations_team_page ON invitations(team_id,created_at DESC,id DESC);
CREATE TABLE tactics (
 id text PRIMARY KEY, team_id text NOT NULL REFERENCES teams(id), title text NOT NULL CHECK (char_length(title) BETWEEN 2 AND 120),
 phase text NOT NULL CHECK (phase IN ('attacking','defending','transition','set_piece')),
 formation text NOT NULL CHECK (formation IN ('4-3-3','4-4-2')), instructions text NOT NULL CHECK (char_length(instructions)<=5000),
 status text NOT NULL CHECK (status IN ('draft','shared')), version integer NOT NULL CHECK (version>0),
 players jsonb NOT NULL CHECK (jsonb_typeof(players)='array' AND jsonb_array_length(players)=11),
 arrows jsonb NOT NULL CHECK (jsonb_typeof(arrows)='array' AND jsonb_array_length(arrows)<=20),
 created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL, updated_by text NOT NULL REFERENCES users(id),
 shared_at timestamptz, last_mutation_id uuid NOT NULL,
 CHECK ((status='draft' AND shared_at IS NULL) OR (status='shared' AND shared_at IS NOT NULL))
);
CREATE INDEX tactics_page ON tactics(team_id,updated_at DESC,id DESC);
CREATE TABLE comments (
 id text PRIMARY KEY, tactic_id text NOT NULL REFERENCES tactics(id), author_id text NOT NULL REFERENCES users(id),
 body text, body_hash text NOT NULL, client_request_id uuid NOT NULL, created_at timestamptz NOT NULL, deleted_at timestamptz,
 UNIQUE(tactic_id,author_id,client_request_id),
 CHECK ((deleted_at IS NULL AND char_length(body) BETWEEN 1 AND 1000) OR (deleted_at IS NOT NULL AND body IS NULL))
);
CREATE INDEX comments_page ON comments(tactic_id,created_at DESC,id DESC) WHERE deleted_at IS NULL;
-- Application writers acquire the same transaction advisory lock BEFORE allocating an id.
-- This makes outbox id order match commit order, avoiding the sequence-before-commit gap.
CREATE TABLE outbox (
 id bigserial PRIMARY KEY, event_id text NOT NULL UNIQUE, tactic_id text NOT NULL REFERENCES tactics(id),
 event_type text NOT NULL CHECK(event_type IN ('tactic.updated','comment.created','comment.deleted')),
 version integer NOT NULL CHECK(version>0), payload jsonb NOT NULL, created_at timestamptz NOT NULL
);
CREATE INDEX outbox_stream ON outbox(tactic_id,id);
-- Ephemeral leases shared by backend instances; not tactic history or attendance data.
CREATE TABLE socket_presence (
 id text PRIMARY KEY, tactic_id text NOT NULL REFERENCES tactics(id), session_hash text NOT NULL REFERENCES sessions(token_hash),
 user_id text NOT NULL REFERENCES users(id), expires_at timestamptz NOT NULL, editing_until timestamptz
);
CREATE INDEX presence_tactic ON socket_presence(tactic_id,expires_at);
-- Shared fixed windows prevent limits resetting merely by switching backend instance.
CREATE TABLE rate_limits (key text PRIMARY KEY, window_start timestamptz NOT NULL, hits integer NOT NULL CHECK(hits>0));
