CREATE TABLE IF NOT EXISTS pull_request_review_comments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  pull_request_id INTEGER NOT NULL,
  github_comment_id INTEGER NOT NULL,
  review_id INTEGER,
  in_reply_to_id INTEGER,
  path TEXT,
  line INTEGER,
  original_line INTEGER,
  side TEXT,
  original_position INTEGER,
  author_login TEXT,
  body TEXT NOT NULL,
  created_at_github TEXT NOT NULL,
  updated_at_github TEXT NOT NULL,
  html_url TEXT,
  FOREIGN KEY (pull_request_id) REFERENCES pull_requests(id),
  UNIQUE (pull_request_id, github_comment_id)
);

CREATE TABLE IF NOT EXISTS pull_request_labels (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  pull_request_id INTEGER NOT NULL,
  label_name TEXT NOT NULL,
  label_description TEXT,
  label_color TEXT,
  FOREIGN KEY (pull_request_id) REFERENCES pull_requests(id),
  UNIQUE (pull_request_id, label_name)
);

CREATE TABLE IF NOT EXISTS pull_request_commits (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  pull_request_id INTEGER NOT NULL,
  github_commit_sha TEXT NOT NULL,
  author_login TEXT,
  commit_headline TEXT NOT NULL,
  commit_message_full TEXT NOT NULL,
  committed_at TEXT,
  FOREIGN KEY (pull_request_id) REFERENCES pull_requests(id),
  UNIQUE (pull_request_id, github_commit_sha)
);

CREATE INDEX IF NOT EXISTS idx_pull_request_review_comments_pr ON pull_request_review_comments(pull_request_id);
CREATE INDEX IF NOT EXISTS idx_pull_request_labels_pr ON pull_request_labels(pull_request_id);
CREATE INDEX IF NOT EXISTS idx_pull_request_commits_pr ON pull_request_commits(pull_request_id);
