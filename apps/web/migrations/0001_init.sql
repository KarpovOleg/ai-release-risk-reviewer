PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS repositories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner TEXT NOT NULL,
  name TEXT NOT NULL,
  full_name TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS pull_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  repository_id INTEGER NOT NULL,
  github_pr_id INTEGER NOT NULL,
  pr_number INTEGER NOT NULL,
  title TEXT NOT NULL,
  body TEXT,
  state TEXT NOT NULL,
  is_draft INTEGER NOT NULL DEFAULT 0,
  author_login TEXT,
  created_at_github TEXT NOT NULL,
  updated_at_github TEXT NOT NULL,
  merged_at_github TEXT,
  additions INTEGER NOT NULL DEFAULT 0,
  deletions INTEGER NOT NULL DEFAULT 0,
  changed_files_count INTEGER NOT NULL DEFAULT 0,
  html_url TEXT NOT NULL,
  FOREIGN KEY (repository_id) REFERENCES repositories(id),
  UNIQUE (repository_id, pr_number)
);

CREATE TABLE IF NOT EXISTS pull_request_files (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  pull_request_id INTEGER NOT NULL,
  filename TEXT NOT NULL,
  status TEXT NOT NULL,
  additions INTEGER NOT NULL DEFAULT 0,
  deletions INTEGER NOT NULL DEFAULT 0,
  changes INTEGER NOT NULL DEFAULT 0,
  patch TEXT,
  FOREIGN KEY (pull_request_id) REFERENCES pull_requests(id)
);

CREATE TABLE IF NOT EXISTS pull_request_reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  pull_request_id INTEGER NOT NULL,
  github_review_id INTEGER NOT NULL,
  reviewer_login TEXT,
  state TEXT NOT NULL,
  submitted_at TEXT,
  body TEXT,
  FOREIGN KEY (pull_request_id) REFERENCES pull_requests(id),
  UNIQUE (pull_request_id, github_review_id)
);

CREATE TABLE IF NOT EXISTS pull_request_comments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  pull_request_id INTEGER NOT NULL,
  github_comment_id INTEGER NOT NULL,
  author_login TEXT,
  body TEXT NOT NULL,
  created_at_github TEXT NOT NULL,
  updated_at_github TEXT NOT NULL,
  FOREIGN KEY (pull_request_id) REFERENCES pull_requests(id),
  UNIQUE (pull_request_id, github_comment_id)
);

CREATE TABLE IF NOT EXISTS pull_request_checks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  pull_request_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  status TEXT NOT NULL,
  conclusion TEXT,
  details_url TEXT,
  started_at TEXT,
  completed_at TEXT,
  FOREIGN KEY (pull_request_id) REFERENCES pull_requests(id)
);

CREATE TABLE IF NOT EXISTS risk_signals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  pull_request_id INTEGER NOT NULL,
  signal_key TEXT NOT NULL,
  severity TEXT NOT NULL,
  score_delta REAL NOT NULL DEFAULT 0,
  evidence_json TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (pull_request_id) REFERENCES pull_requests(id)
);

CREATE TABLE IF NOT EXISTS repo_memories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  repository_id INTEGER NOT NULL,
  memory_type TEXT NOT NULL,
  subject_key TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (repository_id) REFERENCES repositories(id)
);

CREATE TABLE IF NOT EXISTS risk_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  pull_request_id INTEGER NOT NULL,
  report_version TEXT NOT NULL,
  risk_band TEXT NOT NULL,
  confidence REAL NOT NULL,
  score REAL NOT NULL,
  summary TEXT NOT NULL,
  report_json TEXT NOT NULL,
  analyzed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (pull_request_id) REFERENCES pull_requests(id)
);

CREATE INDEX IF NOT EXISTS idx_pull_requests_repository_number ON pull_requests(repository_id, pr_number);
CREATE INDEX IF NOT EXISTS idx_pull_request_files_pr ON pull_request_files(pull_request_id);
CREATE INDEX IF NOT EXISTS idx_pull_request_reviews_pr ON pull_request_reviews(pull_request_id);
CREATE INDEX IF NOT EXISTS idx_pull_request_comments_pr ON pull_request_comments(pull_request_id);
CREATE INDEX IF NOT EXISTS idx_pull_request_checks_pr ON pull_request_checks(pull_request_id);
CREATE INDEX IF NOT EXISTS idx_risk_signals_pr ON risk_signals(pull_request_id);
CREATE INDEX IF NOT EXISTS idx_risk_reports_pr ON risk_reports(pull_request_id);
