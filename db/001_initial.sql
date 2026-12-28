CREATE TABLE members (
    id integer PRIMARY KEY CHECK (id = 1),
    email text NOT NULL UNIQUE,
    name text NOT NULL,
    password_hash text NOT NULL,
    timezone text NOT NULL DEFAULT 'America/Sao_Paulo',
    daily_limit smallint NOT NULL DEFAULT 20 CHECK (daily_limit BETWEEN 0 AND 200),
    retention smallint NOT NULL DEFAULT 90 CHECK (retention BETWEEN 70 AND 97),
    study_language text NOT NULL DEFAULT 'pt-BR',
    enrolled boolean NOT NULL DEFAULT false,
    provider_key text,
    voice text NOT NULL DEFAULT 'browser',
    sync_days smallint NOT NULL DEFAULT 0 CHECK (sync_days IN (0, 1, 7, 14)),
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE sessions (
    digest text PRIMARY KEY,
    member integer NOT NULL REFERENCES members ON DELETE CASCADE,
    expires_at timestamptz NOT NULL
);
CREATE TABLE login_limits (
    bucket text PRIMARY KEY,
    tries integer NOT NULL,
    started_at timestamptz NOT NULL
);
CREATE TABLE decks (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    member integer NOT NULL REFERENCES members ON DELETE CASCADE,
    title text NOT NULL,
    color text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE(member, title)
);
CREATE TABLE connections (
    member integer PRIMARY KEY REFERENCES members ON DELETE CASCADE,
    workspace text NOT NULL,
    credentials text NOT NULL,
    kind text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE oauth_states (
    digest text PRIMARY KEY,
    member integer NOT NULL REFERENCES members ON DELETE CASCADE,
    verifier text,
    expires_at timestamptz NOT NULL
);
CREATE TABLE sources (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    member integer NOT NULL REFERENCES members ON DELETE CASCADE,
    deck_id integer NOT NULL REFERENCES decks,
    title text NOT NULL,
    provider text NOT NULL,
    external_id text,
    url text,
    revision text,
    passages jsonb NOT NULL DEFAULT '[]',
    status text NOT NULL DEFAULT 'pending',
    changed boolean NOT NULL DEFAULT false,
    checked_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE(member, provider, external_id)
);
CREATE TABLE cards (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    member integer NOT NULL REFERENCES members ON DELETE CASCADE,
    deck_id integer NOT NULL REFERENCES decks,
    question text NOT NULL,
    answer text NOT NULL,
    criteria text[] NOT NULL DEFAULT '{}',
    source_id integer REFERENCES sources ON DELETE SET NULL,
    excerpt text,
    source_ref text,
    source_url text,
    status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused','conflict','removed','replaced')),
    memory jsonb,
    due_at timestamptz,
    version integer NOT NULL DEFAULT 1,
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK ((memory IS NULL) = (due_at IS NULL))
);
CREATE INDEX cards_eligible ON cards(member, due_at, id) WHERE status = 'active';
CREATE INDEX cards_per_deck ON cards(deck_id);
CREATE INDEX cards_per_source ON cards(source_id);
CREATE UNIQUE INDEX cards_unique ON cards(member,deck_id,md5(lower(btrim(question)))) WHERE status IN ('active','paused','conflict');
CREATE TABLE proposals (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    member integer NOT NULL REFERENCES members ON DELETE CASCADE,
    source_id integer NOT NULL REFERENCES sources ON DELETE CASCADE,
    revision text NOT NULL,
    action text NOT NULL CHECK (action IN ('create','revise','replace','flag')),
    target integer REFERENCES cards,
    target_version integer,
    question text NOT NULL,
    answer text NOT NULL,
    criteria text[] NOT NULL,
    excerpt text NOT NULL,
    source_ref text NOT NULL,
    reason text NOT NULL,
    status text NOT NULL DEFAULT 'pending',
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX proposals_pending ON proposals(member, source_id) WHERE status='pending';
CREATE TABLE attempts (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    member integer NOT NULL REFERENCES members ON DELETE CASCADE,
    card_id integer NOT NULL REFERENCES cards,
    version integer NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    revealed_at timestamptz
);
CREATE INDEX attempts_created ON attempts(created_at);
CREATE TABLE reviews (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    member integer NOT NULL REFERENCES members ON DELETE CASCADE,
    card_id integer NOT NULL REFERENCES cards,
    attempt_id uuid UNIQUE NOT NULL,
    rating smallint NOT NULL CHECK (rating BETWEEN 1 AND 4),
    prior jsonb,
    result jsonb NOT NULL,
    version integer NOT NULL,
    reviewed_at timestamptz NOT NULL,
    undone_at timestamptz
);
CREATE INDEX reviews_active ON reviews(member, reviewed_at DESC) WHERE undone_at IS NULL;
CREATE INDEX reviews_card ON reviews(card_id);
