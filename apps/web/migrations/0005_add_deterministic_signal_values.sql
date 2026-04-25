DELETE FROM risk_signals
WHERE id NOT IN (
  SELECT MAX(id)
  FROM risk_signals
  GROUP BY pull_request_id, signal_key
);

ALTER TABLE risk_signals ADD COLUMN signal_value_string TEXT;
ALTER TABLE risk_signals ADD COLUMN signal_value_number REAL;
ALTER TABLE risk_signals ADD COLUMN signal_value_boolean INTEGER;

CREATE UNIQUE INDEX IF NOT EXISTS uq_risk_signals_pr_signal_key ON risk_signals(pull_request_id, signal_key);
CREATE INDEX IF NOT EXISTS idx_risk_signals_signal_key ON risk_signals(signal_key);
