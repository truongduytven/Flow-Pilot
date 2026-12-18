import {
  pgTable,
  uuid,
  text,
  integer,
  bigint,
  jsonb,
  boolean,
  timestamp,
  unique,
  index,
  primaryKey,
  foreignKey,
  check,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
export const workspaces = pgTable(
  "workspaces",
  {
    id: uuid().primaryKey().defaultRandom(),
    name: text().notNull(),
    created_at: timestamp({ withTimezone: true }).defaultNow().notNull(),
    updated_at: timestamp({ withTimezone: true }).defaultNow().notNull(),
    archived_at: timestamp({ withTimezone: true }),
  },
  (t) => [],
);
export const workspace_sessions = pgTable(
  "workspace_sessions",
  {
    id: uuid().primaryKey().defaultRandom(),
    workspace_id: uuid()
      .notNull()
      .references(() => workspaces.id),
    token_digest: text().notNull(),
    expires_at: timestamp({ withTimezone: true }).defaultNow().notNull(),
    last_seen_at: timestamp({ withTimezone: true }).defaultNow().notNull(),
    revoked_at: timestamp({ withTimezone: true }),
  },
  (t) => [unique().on(t.token_digest), index().on(t.expires_at)],
);
export const projects = pgTable(
  "projects",
  {
    id: uuid().primaryKey().defaultRandom(),
    workspace_id: uuid()
      .notNull()
      .references(() => workspaces.id),
    name: text().notNull(),
    slug: text().notNull(),
    created_at: timestamp({ withTimezone: true }).defaultNow().notNull(),
    updated_at: timestamp({ withTimezone: true }).defaultNow().notNull(),
    archived_at: timestamp({ withTimezone: true }),
  },
  (t) => [unique().on(t.workspace_id, t.slug)],
);
export const environments = pgTable(
  "environments",
  {
    id: uuid().primaryKey().defaultRandom(),
    project_id: uuid()
      .notNull()
      .references(() => projects.id),
    name: text().notNull(),
    slug: text().notNull(),
    base_url: text().notNull(),
    public_vars: jsonb().default({}).notNull(),
    secret_names: jsonb().default([]).notNull(),
    kind: text().notNull(),
    revision: integer().default(1).notNull(),
    archived_at: timestamp({ withTimezone: true }),
  },
  (t) => [
    check("environments_revision_ok", sql`${t.revision} > 0`),
    unique().on(t.project_id, t.slug),
    unique().on(t.project_id, t.id),
  ],
);
export const integrations = pgTable(
  "integrations",
  {
    id: uuid().primaryKey().defaultRandom(),
    project_id: uuid()
      .notNull()
      .references(() => projects.id),
    environment_id: uuid().notNull(),
    provider: text().notNull(),
    origin: text().notNull(),
    source_version: integer().notNull(),
    sanitized_metadata: jsonb().default({}).notNull(),
    source_hash: text().notNull(),
    synced_at: timestamp({ withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    foreignKey({
      columns: [t.project_id, t.environment_id],
      foreignColumns: [environments.project_id, environments.id],
    }),
    check("integrations_source_version_ok", sql`${t.source_version} > 0`),
    unique().on(t.project_id, t.provider, t.origin),
    unique().on(t.project_id, t.id),
  ],
);
export const request_templates = pgTable(
  "request_templates",
  {
    id: uuid().primaryKey().defaultRandom(),
    project_id: uuid()
      .notNull()
      .references(() => projects.id),
    integration_id: uuid(),
    source_key: text().notNull(),
    method: text().notNull(),
    path: text().notNull(),
    template: jsonb().default({}).notNull(),
    scenario_metadata: jsonb().default([]).notNull(),
    revision: integer().default(1).notNull(),
  },
  (t) => [
    foreignKey({
      columns: [t.project_id, t.integration_id],
      foreignColumns: [integrations.project_id, integrations.id],
    }),
    check(
      "request_templates_method_ok",
      sql`${t.method} in ('GET','POST','PATCH','PUT','DELETE','HEAD','OPTIONS')`,
    ),
    check("request_templates_revision_ok", sql`${t.revision} > 0`),
    unique().on(t.project_id, t.source_key),
    unique().on(t.project_id, t.id),
  ],
);
export const workflows = pgTable(
  "workflows",
  {
    id: uuid().primaryKey().defaultRandom(),
    project_id: uuid()
      .notNull()
      .references(() => projects.id),
    name: text().notNull(),
    slug: text().notNull(),
    draft_graph: jsonb().default({}).notNull(),
    draft_revision: integer().default(1).notNull(),
    created_at: timestamp({ withTimezone: true }).defaultNow().notNull(),
    updated_at: timestamp({ withTimezone: true }).defaultNow().notNull(),
    archived_at: timestamp({ withTimezone: true }),
  },
  (t) => [
    check("workflows_draft_revision_ok", sql`${t.draft_revision} > 0`),
    unique().on(t.project_id, t.slug),
    index().on(t.project_id, t.updated_at.desc()),
    unique().on(t.project_id, t.id),
  ],
);
export const workflow_versions = pgTable(
  "workflow_versions",
  {
    id: uuid().primaryKey().defaultRandom(),
    project_id: uuid()
      .notNull()
      .references(() => projects.id),
    workflow_id: uuid().notNull(),
    version_no: integer().notNull(),
    schema_version: integer().notNull(),
    graph: jsonb().default({}).notNull(),
    graph_hash: text().notNull(),
    label: text().notNull(),
    created_at: timestamp({ withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    foreignKey({
      columns: [t.project_id, t.workflow_id],
      foreignColumns: [workflows.project_id, workflows.id],
    }),
    check("workflow_versions_version_no_ok", sql`${t.version_no} > 0`),
    check("workflow_versions_schema_version_ok", sql`${t.schema_version} > 0`),
    unique().on(t.workflow_id, t.version_no),
    unique().on(t.workflow_id, t.graph_hash),
    unique().on(t.project_id, t.id),
  ],
);
export const datasets = pgTable(
  "datasets",
  {
    id: uuid().primaryKey().defaultRandom(),
    project_id: uuid()
      .notNull()
      .references(() => projects.id),
    name: text().notNull(),
    columns: jsonb().default([]).notNull(),
    revision: integer().default(1).notNull(),
    created_at: timestamp({ withTimezone: true }).defaultNow().notNull(),
    updated_at: timestamp({ withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    check("datasets_revision_ok", sql`${t.revision} > 0`),
    unique().on(t.project_id, t.id),
  ],
);
export const dataset_rows = pgTable(
  "dataset_rows",
  {
    id: uuid().primaryKey().defaultRandom(),
    dataset_id: uuid()
      .notNull()
      .references(() => datasets.id, { onDelete: "cascade" }),
    row_no: integer().notNull(),
    label: text().notNull(),
    input: jsonb().default({}).notNull(),
    expected: jsonb().default({}).notNull(),
  },
  (t) => [
    check("dataset_rows_row_no_ok", sql`${t.row_no} > 0`),
    unique().on(t.dataset_id, t.row_no),
  ],
);
export const executions = pgTable(
  "executions",
  {
    id: uuid().primaryKey().defaultRandom(),
    project_id: uuid()
      .notNull()
      .references(() => projects.id),
    workflow_version_id: uuid().notNull(),
    environment_id: uuid().notNull(),
    parent_execution_id: uuid(),
    runner_kind: text().notNull(),
    trigger_kind: text().notNull(),
    status: text().notNull(),
    snapshot: jsonb().default({}).notNull(),
    engine_version: text().notNull(),
    client_run_key: text().notNull(),
    started_at: timestamp({ withTimezone: true }).defaultNow().notNull(),
    finished_at: timestamp({ withTimezone: true }),
    heartbeat_at: timestamp({ withTimezone: true }).defaultNow().notNull(),
    summary: jsonb().default({}).notNull(),
  },
  (t) => [
    foreignKey({
      columns: [t.project_id, t.workflow_version_id],
      foreignColumns: [workflow_versions.project_id, workflow_versions.id],
    }).onDelete("no action"),
    foreignKey({
      columns: [t.project_id, t.environment_id],
      foreignColumns: [environments.project_id, environments.id],
    }).onDelete("no action"),
    foreignKey({
      columns: [t.project_id, t.parent_execution_id],
      foreignColumns: [t.project_id, t.id],
    }).onDelete("no action"),
    check(
      "executions_status_ok",
      sql`${t.status} in ('queued','running','paused','passed','failed','cancelled','timed_out','interrupted','skipped')`,
    ),
    check("executions_time", sql`${t.finished_at} >= ${t.started_at}`),
    unique().on(t.project_id, t.client_run_key),
    index().on(t.project_id, t.started_at.desc(), t.id),
    unique().on(t.project_id, t.id),
  ],
);
export const execution_cases = pgTable(
  "execution_cases",
  {
    id: uuid().primaryKey().defaultRandom(),
    execution_id: uuid()
      .notNull()
      .references(() => executions.id, { onDelete: "cascade" }),
    case_no: integer().notNull(),
    label: text().notNull(),
    redacted_input: jsonb().default({}).notNull(),
    expected: jsonb().default({}).notNull(),
    status: text().notNull(),
    started_at: timestamp({ withTimezone: true }).defaultNow().notNull(),
    finished_at: timestamp({ withTimezone: true }),
  },
  (t) => [
    check("execution_cases_case_no_ok", sql`${t.case_no} > 0`),
    check(
      "execution_cases_status_ok",
      sql`${t.status} in ('queued','running','paused','passed','failed','cancelled','timed_out','interrupted','skipped')`,
    ),
    check("execution_cases_time", sql`${t.finished_at} >= ${t.started_at}`),
    unique().on(t.execution_id, t.case_no),
  ],
);
export const execution_steps = pgTable(
  "execution_steps",
  {
    id: uuid().primaryKey().defaultRandom(),
    case_id: uuid()
      .notNull()
      .references(() => execution_cases.id, { onDelete: "cascade" }),
    node_key: text().notNull(),
    scope_path: text().notNull(),
    attempt: integer().notNull(),
    status: text().notNull(),
    http_status: integer(),
    duration_ms: integer(),
    request_summary: jsonb().default({}).notNull(),
    response_summary: jsonb().default({}).notNull(),
    error_code: text(),
    started_at: timestamp({ withTimezone: true }).defaultNow().notNull(),
    finished_at: timestamp({ withTimezone: true }),
  },
  (t) => [
    check("execution_steps_attempt_ok", sql`${t.attempt} > 0`),
    check(
      "execution_steps_status_ok",
      sql`${t.status} in ('queued','running','paused','passed','failed','cancelled','timed_out','interrupted','skipped')`,
    ),
    check(
      "execution_steps_http_status_ok",
      sql`${t.http_status} between 100 and 599`,
    ),
    check("execution_steps_duration_ms_ok", sql`${t.duration_ms} >= 0`),
    check("execution_steps_time", sql`${t.finished_at} >= ${t.started_at}`),
    unique().on(t.case_id, t.node_key, t.scope_path, t.attempt),
    index().on(t.case_id, t.started_at),
  ],
);
export const assertion_results = pgTable(
  "assertion_results",
  {
    id: uuid().primaryKey().defaultRandom(),
    step_id: uuid()
      .notNull()
      .references(() => execution_steps.id, { onDelete: "cascade" }),
    rule_key: text().notNull(),
    passed: boolean().notNull(),
    expected_safe: jsonb(),
    actual_safe: jsonb(),
    message: text().notNull(),
  },
  (t) => [unique().on(t.step_id, t.rule_key)],
);
export const execution_events = pgTable(
  "execution_events",
  {
    execution_id: uuid()
      .notNull()
      .references(() => executions.id, { onDelete: "cascade" }),
    seq: bigint({ mode: "number" }).notNull(),
    event_type: text().notNull(),
    payload_safe: jsonb().default({}).notNull(),
    created_at: timestamp({ withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    check("execution_events_seq_ok", sql`${t.seq} > 0`),
    primaryKey({ columns: [t.execution_id, t.seq] }),
  ],
);
export const schedules = pgTable(
  "schedules",
  {
    id: uuid().primaryKey().defaultRandom(),
    project_id: uuid()
      .notNull()
      .references(() => projects.id),
    workflow_version_id: uuid().notNull(),
    environment_id: uuid().notNull(),
    cron: text().notNull(),
    timezone: text().notNull(),
    enabled: boolean().notNull(),
    next_run_at: timestamp({ withTimezone: true }).defaultNow().notNull(),
    last_run_at: timestamp({ withTimezone: true }),
  },
  (t) => [
    foreignKey({
      columns: [t.project_id, t.workflow_version_id],
      foreignColumns: [workflow_versions.project_id, workflow_versions.id],
    }),
    foreignKey({
      columns: [t.project_id, t.environment_id],
      foreignColumns: [environments.project_id, environments.id],
    }),
    index().on(t.enabled, t.next_run_at),
    unique().on(t.project_id, t.id),
  ],
);
export const webhook_triggers = pgTable(
  "webhook_triggers",
  {
    id: uuid().primaryKey().defaultRandom(),
    project_id: uuid()
      .notNull()
      .references(() => projects.id),
    workflow_version_id: uuid().notNull(),
    environment_id: uuid().notNull(),
    public_id: text().notNull(),
    signing_secret_ref: text().notNull(),
    enabled: boolean().notNull(),
    created_at: timestamp({ withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    foreignKey({
      columns: [t.project_id, t.workflow_version_id],
      foreignColumns: [workflow_versions.project_id, workflow_versions.id],
    }),
    foreignKey({
      columns: [t.project_id, t.environment_id],
      foreignColumns: [environments.project_id, environments.id],
    }),
    unique().on(t.public_id),
    unique().on(t.project_id, t.id),
  ],
);
export const runner_jobs = pgTable(
  "runner_jobs",
  {
    id: uuid().primaryKey().defaultRandom(),
    project_id: uuid()
      .notNull()
      .references(() => projects.id),
    execution_id: uuid().notNull(),
    dedupe_key: text().notNull(),
    state: text().notNull(),
    available_at: timestamp({ withTimezone: true }).defaultNow().notNull(),
    lease_until: timestamp({ withTimezone: true }),
    lease_owner: text(),
    attempts: integer().notNull(),
    max_attempts: integer().notNull(),
    last_error_safe: text(),
  },
  (t) => [
    foreignKey({
      columns: [t.project_id, t.execution_id],
      foreignColumns: [executions.project_id, executions.id],
    }).onDelete("cascade"),
    check(
      "runner_jobs_state_ok",
      sql`${t.state} in ('queued','running','done','failed','interrupted')`,
    ),
    check("runner_jobs_attempts_ok", sql`${t.attempts} >= 0`),
    check("runner_jobs_max_attempts_ok", sql`${t.max_attempts} > 0`),
    unique().on(t.project_id, t.dedupe_key),
    index().on(t.state, t.available_at),
    unique().on(t.project_id, t.id),
  ],
);
export const usage_counters = pgTable(
  "usage_counters",
  {
    scope_key: text().notNull(),
    bucket_start: timestamp({ withTimezone: true }).defaultNow().notNull(),
    count: integer().notNull(),
    expires_at: timestamp({ withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    check("usage_counters_count_ok", sql`${t.count} >= 0`),
    primaryKey({ columns: [t.scope_key, t.bucket_start] }),
    index().on(t.expires_at),
  ],
);
