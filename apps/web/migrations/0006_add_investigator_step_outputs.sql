CREATE TABLE IF NOT EXISTS investigator_step_outputs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  pull_request_id INTEGER NOT NULL,
  step_key TEXT NOT NULL,
  step_version TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'completed',
  provider_name TEXT,
  model_name TEXT,
  output_json TEXT NOT NULL,
  raw_output_text TEXT,
  raw_response_json TEXT,
  analyzed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (pull_request_id) REFERENCES pull_requests(id)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_investigator_step_outputs_pr_step_version
  ON investigator_step_outputs(pull_request_id, step_key, step_version);

CREATE INDEX IF NOT EXISTS idx_investigator_step_outputs_pr_step
  ON investigator_step_outputs(pull_request_id, step_key);

CREATE INDEX IF NOT EXISTS idx_investigator_step_outputs_analyzed_at
  ON investigator_step_outputs(analyzed_at DESC);
