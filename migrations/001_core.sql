CREATE TABLE users (
    id uuid PRIMARY KEY,
    email text NOT NULL CHECK (email = lower(btrim(email))),
    full_name varchar(80) NOT NULL,
    password_hash text NOT NULL,
    role text NOT NULL DEFAULT 'farmer'
        CHECK (role IN ('farmer', 'agronomist', 'admin')),
    disabled_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX users_email_unique ON users (email);

CREATE TABLE auth_sessions (
    id uuid PRIMARY KEY,
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash varchar(64) NOT NULL UNIQUE
        CHECK (token_hash ~ '^[0-9a-f]{64}$'),
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL,
    CHECK (expires_at > created_at)
);

CREATE INDEX auth_sessions_expiry_idx ON auth_sessions (expires_at);

CREATE TABLE farms (
    id uuid PRIMARY KEY,
    name varchar(100) NOT NULL,
    region text NOT NULL CHECK (region IN ('terai', 'midhills', 'himalaya')),
    district varchar(80),
    latitude double precision CHECK (latitude BETWEEN 26 AND 31),
    longitude double precision CHECK (longitude BETWEEN 80 AND 89),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CHECK ((latitude IS NULL) = (longitude IS NULL))
);

CREATE TABLE farm_memberships (
    farm_id uuid NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    farm_role text NOT NULL CHECK (farm_role IN ('owner', 'agronomist', 'viewer')),
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (farm_id, user_id)
);

CREATE UNIQUE INDEX farm_memberships_single_owner
    ON farm_memberships (farm_id) WHERE farm_role = 'owner';
CREATE INDEX farm_memberships_user_idx ON farm_memberships (user_id, farm_id);

CREATE TABLE sensor_devices (
    id uuid PRIMARY KEY,
    farm_id uuid NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
    name varchar(100) NOT NULL,
    node_identifier varchar(100),
    token_hash varchar(64) NOT NULL UNIQUE
        CHECK (token_hash ~ '^[0-9a-f]{64}$'),
    created_by uuid NOT NULL REFERENCES users(id),
    created_at timestamptz NOT NULL DEFAULT now(),
    last_seen_at timestamptz,
    revoked_at timestamptz
);

CREATE UNIQUE INDEX sensor_devices_active_node_unique
    ON sensor_devices (farm_id, node_identifier)
    WHERE node_identifier IS NOT NULL AND revoked_at IS NULL;
CREATE INDEX sensor_devices_farm_idx ON sensor_devices (farm_id, created_at DESC);

CREATE TABLE telemetry_samples (
    id uuid PRIMARY KEY,
    device_id uuid NOT NULL REFERENCES sensor_devices(id) ON DELETE CASCADE,
    sample_id uuid NOT NULL,
    observed_at timestamptz NOT NULL,
    received_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (device_id, sample_id)
);

CREATE INDEX telemetry_samples_device_time_idx
    ON telemetry_samples (device_id, observed_at DESC);

CREATE TABLE sensor_readings (
    id uuid PRIMARY KEY,
    sample_id uuid NOT NULL REFERENCES telemetry_samples(id) ON DELETE CASCADE,
    metric text NOT NULL CHECK (metric IN (
        'soil_moisture_pct',
        'soil_ph',
        'nitrogen_mg_kg',
        'phosphorus_mg_kg',
        'potassium_mg_kg',
        'air_temperature_c',
        'air_humidity_pct',
        'rainfall_mm',
        'tank_level_pct'
    )),
    value double precision NOT NULL,
    unit varchar(16) NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (sample_id, metric),
    CHECK (
        (metric = 'soil_moisture_pct' AND value BETWEEN 0 AND 100 AND unit = '%') OR
        (metric = 'soil_ph' AND value BETWEEN 0 AND 14 AND unit = 'pH') OR
        (metric IN ('nitrogen_mg_kg', 'phosphorus_mg_kg', 'potassium_mg_kg')
            AND value BETWEEN 0 AND 20000 AND unit = 'mg/kg') OR
        (metric = 'air_temperature_c' AND value BETWEEN -40 AND 80 AND unit = 'C') OR
        (metric = 'air_humidity_pct' AND value BETWEEN 0 AND 100 AND unit = '%') OR
        (metric = 'rainfall_mm' AND value BETWEEN 0 AND 500 AND unit = 'mm') OR
        (metric = 'tank_level_pct' AND value BETWEEN 0 AND 100 AND unit = '%')
    )
);

CREATE INDEX sensor_readings_metric_idx ON sensor_readings (metric, sample_id);

CREATE TABLE audit_logs (
    id uuid PRIMARY KEY,
    actor_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    farm_id uuid REFERENCES farms(id) ON DELETE SET NULL,
    action varchar(80) NOT NULL,
    resource_type varchar(40) NOT NULL,
    resource_id uuid,
    details jsonb NOT NULL DEFAULT '{}'::jsonb
        CHECK (jsonb_typeof(details) = 'object'),
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX audit_logs_farm_time_idx ON audit_logs (farm_id, created_at DESC);
CREATE INDEX audit_logs_actor_time_idx ON audit_logs (actor_user_id, created_at DESC);
