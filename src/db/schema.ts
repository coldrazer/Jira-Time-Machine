import { migrationRunner } from '@forge/sql';

// One append-only event log is the source of truth; every other table is derived and can be rebuilt.
const MIGRATIONS: Array<[string, string]> = [
  [
    'v001_tm_job',
    `CREATE TABLE IF NOT EXISTS tm_job (
      project_key VARCHAR(64) NOT NULL PRIMARY KEY,
      job_id VARCHAR(64) NOT NULL,
      phase VARCHAR(32) NOT NULL,
      discovery_done TINYINT NOT NULL DEFAULT 0,
      fields_json TEXT NULL,
      started_at BIGINT NOT NULL,
      updated_at BIGINT NOT NULL,
      error TEXT NULL
    )`,
  ],
  [
    'v002_tm_issue',
    `CREATE TABLE IF NOT EXISTS tm_issue (
      issue_key VARCHAR(64) NOT NULL PRIMARY KEY,
      project_key VARCHAR(64) NOT NULL,
      issue_id VARCHAR(32) NOT NULL,
      created_at BIGINT NOT NULL,
      issue_type VARCHAR(128) NULL,
      summary VARCHAR(512) NULL,
      cur_json TEXT NOT NULL,
      log_done TINYINT NOT NULL DEFAULT 0,
      INDEX idx_issue_project (project_key)
    )`,
  ],
  [
    'v003_tm_event',
    `CREATE TABLE IF NOT EXISTS tm_event (
      id VARCHAR(64) NOT NULL PRIMARY KEY,
      project_key VARCHAR(64) NOT NULL,
      issue_key VARCHAR(64) NOT NULL,
      at BIGINT NOT NULL,
      history_id BIGINT NOT NULL,
      item_idx INT NOT NULL,
      field VARCHAR(128) NOT NULL,
      field_id VARCHAR(128) NULL,
      from_val VARCHAR(512) NULL,
      from_str VARCHAR(512) NULL,
      to_val VARCHAR(512) NULL,
      to_str VARCHAR(512) NULL,
      author VARCHAR(255) NULL,
      INDEX idx_event_project_at (project_key, at)
    )`,
  ],
  [
    'v004_tm_sprint',
    `CREATE TABLE IF NOT EXISTS tm_sprint (
      sprint_id BIGINT NOT NULL PRIMARY KEY,
      project_key VARCHAR(64) NOT NULL,
      board_id BIGINT NOT NULL,
      name VARCHAR(255) NOT NULL,
      state VARCHAR(32) NOT NULL,
      start_at BIGINT NULL,
      end_at BIGINT NULL,
      complete_at BIGINT NULL,
      INDEX idx_sprint_project (project_key)
    )`,
  ],
  [
    'v005_tm_snapshot',
    `CREATE TABLE IF NOT EXISTS tm_snapshot (
      project_key VARCHAR(64) NOT NULL,
      day CHAR(10) NOT NULL,
      part INT NOT NULL DEFAULT 0,
      state_json MEDIUMTEXT NOT NULL,
      event_seq BIGINT NOT NULL,
      PRIMARY KEY (project_key, day, part)
    )`,
  ],
  [
    'v006_tm_scenario',
    `CREATE TABLE IF NOT EXISTS tm_scenario (
      scenario_id VARCHAR(64) NOT NULL PRIMARY KEY,
      project_key VARCHAR(64) NOT NULL,
      edits_json TEXT NOT NULL,
      result_json MEDIUMTEXT NULL,
      created_at BIGINT NOT NULL,
      INDEX idx_scenario_project (project_key)
    )`,
  ],
  [
    'v007_tm_job_source',
    `ALTER TABLE tm_job ADD COLUMN source VARCHAR(16) NOT NULL DEFAULT 'jira'`,
  ],
  ['v008_published', 'ALTER TABLE tm_job ADD COLUMN published_id VARCHAR(64) NULL'],
  ['v009_published_fields', 'ALTER TABLE tm_job ADD COLUMN published_fields TEXT NULL'],
  ['v010_build_issue',
    `CREATE TABLE IF NOT EXISTS tm_build_issue (
      issue_key VARCHAR(64) NOT NULL,
      build_id VARCHAR(64) NOT NULL,
      project_key VARCHAR(64) NOT NULL,
      PRIMARY KEY (project_key, build_id, issue_key),
      issue_id VARCHAR(32) NOT NULL,
      created_at BIGINT NOT NULL,
      issue_type VARCHAR(128) NULL,
      summary VARCHAR(512) NULL,
      cur_json TEXT NOT NULL,
      log_done TINYINT NOT NULL DEFAULT 0,
      INDEX idx_issue_pending (project_key, build_id, log_done),
      INDEX idx_issue_project (project_key, build_id, created_at, issue_key)
    )`],
  ['v011_build_event',
    `CREATE TABLE IF NOT EXISTS tm_build_event (
      id VARCHAR(64) NOT NULL,
      build_id VARCHAR(64) NOT NULL,
      project_key VARCHAR(64) NOT NULL,
      PRIMARY KEY (project_key, build_id, id),
      issue_key VARCHAR(64) NOT NULL,
      at BIGINT NOT NULL,
      history_id BIGINT NOT NULL,
      item_idx INT NOT NULL,
      field VARCHAR(128) NOT NULL,
      field_id VARCHAR(128) NULL,
      from_val VARCHAR(512) NULL,
      from_str VARCHAR(512) NULL,
      to_val VARCHAR(512) NULL,
      to_str VARCHAR(512) NULL,
      author VARCHAR(255) NULL,
      INDEX idx_event_project_at (project_key, build_id, at)
    )`],
  ['v012_build_sprint',
    `CREATE TABLE IF NOT EXISTS tm_build_sprint (
      sprint_id BIGINT NOT NULL,
      build_id VARCHAR(64) NOT NULL,
      project_key VARCHAR(64) NOT NULL,
      PRIMARY KEY (project_key, build_id, sprint_id),
      board_id BIGINT NOT NULL,
      name VARCHAR(255) NOT NULL,
      state VARCHAR(32) NOT NULL,
      start_at BIGINT NULL,
      end_at BIGINT NULL,
      complete_at BIGINT NULL,
      INDEX idx_sprint_project (project_key)
    )`],
];

// The runner is a module-level singleton, so enqueue exactly once per runtime.
for (const [name, ddl] of MIGRATIONS) migrationRunner.enqueue(name, ddl);

let ready: Promise<string[]> | null = null;

/** Applies any migrations this installation hasn't run yet. Safe to call on every invocation. */
export function ensureSchema(): Promise<string[]> {
  if (!ready) {
    ready = migrationRunner.run().catch((err) => {
      ready = null; // let the next call retry
      throw err;
    });
  }
  return ready;
}
