CREATE TABLE api_user_rate_limits (
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    scope varchar(80) NOT NULL CHECK (scope ~ '^/api/[a-z0-9][a-z0-9/-]{0,72}$'),
    window_started_at timestamptz NOT NULL,
    request_count integer NOT NULL CHECK (request_count >= 0),
    reset_at timestamptz NOT NULL,
    PRIMARY KEY (user_id, scope),
    CHECK (reset_at >= window_started_at)
);
