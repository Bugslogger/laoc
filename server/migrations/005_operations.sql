ALTER TABLE outbox ADD COLUMN created_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE webhook_subscriptions ADD COLUMN secret_key_id text NOT NULL DEFAULT 'legacy';
CREATE INDEX calls_retention_idx ON calls(ended_at,tenant_id,id) WHERE ended_at IS NOT NULL;
CREATE INDEX sessions_expiry_idx ON calling_sessions(expires_at);
CREATE INDEX admin_sessions_expiry_idx ON customer_admin_sessions(expires_at);
CREATE INDEX idempotency_expiry_idx ON idempotency_keys(expires_at);
