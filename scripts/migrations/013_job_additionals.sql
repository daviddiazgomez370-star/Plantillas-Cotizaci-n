CREATE TABLE IF NOT EXISTS job_additionals (
  id VARCHAR(36) PRIMARY KEY,
  job_id VARCHAR(36) NOT NULL,
  description VARCHAR(500) NOT NULL,
  amount DECIMAL(14, 2) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'pending',
  registered_date DATE NOT NULL,
  decided_at TIMESTAMP NULL DEFAULT NULL,
  decision_note TEXT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_job_additionals_job FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE RESTRICT,
  INDEX idx_job_additionals_job_status (job_id, status),
  INDEX idx_job_additionals_job_date (job_id, registered_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
