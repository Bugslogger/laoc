ALTER TABLE applications ADD COLUMN name text NOT NULL DEFAULT 'Application';
ALTER TABLE applications ADD COLUMN created_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE applications ADD COLUMN policy jsonb;
ALTER TABLE webhook_subscriptions ADD COLUMN application_id uuid;
ALTER TABLE webhook_subscriptions ADD CONSTRAINT webhook_application FOREIGN KEY(tenant_id,application_id) REFERENCES applications(tenant_id,id);
ALTER TABLE webhook_subscriptions ADD COLUMN events jsonb NOT NULL DEFAULT '[]';
ALTER TABLE webhook_subscriptions ADD COLUMN secret_encrypted bytea;
ALTER TABLE webhook_subscriptions ADD COLUMN created_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE webhook_subscriptions ADD COLUMN secret_version integer NOT NULL DEFAULT 1;
CREATE TABLE webhook_deliveries (
  id uuid PRIMARY KEY, tenant_id uuid NOT NULL, application_id uuid NOT NULL, subscription_id uuid NOT NULL,
  event_id uuid NOT NULL, body text NOT NULL, attempts integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(), delivered_at timestamptz,
  failed_at timestamptz, last_error text, created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(tenant_id,subscription_id,event_id),
  FOREIGN KEY(tenant_id,application_id) REFERENCES applications(tenant_id,id),
  FOREIGN KEY(tenant_id,subscription_id) REFERENCES webhook_subscriptions(tenant_id,id) ON DELETE CASCADE
);
CREATE INDEX webhook_due ON webhook_deliveries(next_attempt_at) WHERE delivered_at IS NULL AND failed_at IS NULL;
CREATE TABLE customer_admins (
  id uuid PRIMARY KEY, tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  email text NOT NULL UNIQUE, password_hash text NOT NULL, role text NOT NULL CHECK(role IN ('owner','admin','viewer')),
  disabled_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE customer_admin_sessions (
  token_hash bytea PRIMARY KEY, admin_id uuid NOT NULL REFERENCES customer_admins(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
