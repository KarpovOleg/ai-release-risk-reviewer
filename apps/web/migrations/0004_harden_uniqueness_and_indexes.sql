DELETE FROM pull_request_files
WHERE id NOT IN (
  SELECT MAX(id)
  FROM pull_request_files
  GROUP BY pull_request_id, filename
);

DELETE FROM pull_request_reviews
WHERE id NOT IN (
  SELECT MAX(id)
  FROM pull_request_reviews
  GROUP BY github_review_id
);

DELETE FROM pull_request_review_comments
WHERE id NOT IN (
  SELECT MAX(id)
  FROM pull_request_review_comments
  GROUP BY github_comment_id
);

DELETE FROM pull_request_labels
WHERE id NOT IN (
  SELECT MAX(id)
  FROM pull_request_labels
  GROUP BY pull_request_id, label_name
);

DELETE FROM pull_request_commits
WHERE id NOT IN (
  SELECT MAX(id)
  FROM pull_request_commits
  GROUP BY pull_request_id, github_commit_sha
);

DELETE FROM repo_memories
WHERE id NOT IN (
  SELECT MAX(id)
  FROM repo_memories
  GROUP BY repository_id, memory_type, subject_key
);

DELETE FROM risk_reports
WHERE id NOT IN (
  SELECT MAX(id)
  FROM risk_reports
  GROUP BY pull_request_id, report_version
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_pull_requests_github_pr_id ON pull_requests(github_pr_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_pull_request_files_pr_filename ON pull_request_files(pull_request_id, filename);
CREATE UNIQUE INDEX IF NOT EXISTS uq_pull_request_reviews_github_review_id ON pull_request_reviews(github_review_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_pull_request_review_comments_github_comment_id ON pull_request_review_comments(github_comment_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_repo_memories_repository_memory_subject ON repo_memories(repository_id, memory_type, subject_key);
CREATE UNIQUE INDEX IF NOT EXISTS uq_risk_reports_pr_version ON risk_reports(pull_request_id, report_version);

CREATE INDEX IF NOT EXISTS idx_pull_requests_updated_at_github ON pull_requests(updated_at_github);
CREATE INDEX IF NOT EXISTS idx_pull_requests_merged_at_github ON pull_requests(merged_at_github);
CREATE INDEX IF NOT EXISTS idx_pull_requests_author_login ON pull_requests(author_login);
CREATE INDEX IF NOT EXISTS idx_pull_requests_repository_updated_at ON pull_requests(repository_id, updated_at_github DESC);
CREATE INDEX IF NOT EXISTS idx_pull_request_labels_label_name ON pull_request_labels(label_name);
CREATE INDEX IF NOT EXISTS idx_pull_request_review_comments_path ON pull_request_review_comments(path);
CREATE INDEX IF NOT EXISTS idx_repo_memories_repository_type ON repo_memories(repository_id, memory_type);
CREATE INDEX IF NOT EXISTS idx_risk_reports_analyzed_at ON risk_reports(analyzed_at DESC);
