CREATE TABLE "assertion_results" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"step_id" uuid NOT NULL,
	"rule_key" text NOT NULL,
	"passed" boolean NOT NULL,
	"expected_safe" jsonb,
	"actual_safe" jsonb,
	"message" text NOT NULL,
	CONSTRAINT "assertion_results_step_id_rule_key_unique" UNIQUE("step_id","rule_key")
);
--> statement-breakpoint
CREATE TABLE "dataset_rows" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"dataset_id" uuid NOT NULL,
	"row_no" integer NOT NULL,
	"label" text NOT NULL,
	"input" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"expected" jsonb DEFAULT '{}'::jsonb NOT NULL,
	CONSTRAINT "dataset_rows_dataset_id_row_no_unique" UNIQUE("dataset_id","row_no"),
	CONSTRAINT "dataset_rows_row_no_ok" CHECK ("dataset_rows"."row_no" > 0)
);
--> statement-breakpoint
CREATE TABLE "datasets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"name" text NOT NULL,
	"columns" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "datasets_project_id_id_unique" UNIQUE("project_id","id"),
	CONSTRAINT "datasets_revision_ok" CHECK ("datasets"."revision" > 0)
);
--> statement-breakpoint
CREATE TABLE "environments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"base_url" text NOT NULL,
	"public_vars" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"secret_names" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"kind" text NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"archived_at" timestamp with time zone,
	CONSTRAINT "environments_project_id_slug_unique" UNIQUE("project_id","slug"),
	CONSTRAINT "environments_project_id_id_unique" UNIQUE("project_id","id"),
	CONSTRAINT "environments_revision_ok" CHECK ("environments"."revision" > 0)
);
--> statement-breakpoint
CREATE TABLE "execution_cases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"execution_id" uuid NOT NULL,
	"case_no" integer NOT NULL,
	"label" text NOT NULL,
	"redacted_input" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"expected" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" text NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	CONSTRAINT "execution_cases_execution_id_case_no_unique" UNIQUE("execution_id","case_no"),
	CONSTRAINT "execution_cases_case_no_ok" CHECK ("execution_cases"."case_no" > 0),
	CONSTRAINT "execution_cases_status_ok" CHECK ("execution_cases"."status" in ('queued','running','paused','passed','failed','cancelled','timed_out','interrupted','skipped')),
	CONSTRAINT "execution_cases_time" CHECK ("execution_cases"."finished_at" >= "execution_cases"."started_at")
);
--> statement-breakpoint
CREATE TABLE "execution_events" (
	"execution_id" uuid NOT NULL,
	"seq" bigint NOT NULL,
	"event_type" text NOT NULL,
	"payload_safe" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "execution_events_execution_id_seq_pk" PRIMARY KEY("execution_id","seq"),
	CONSTRAINT "execution_events_seq_ok" CHECK ("execution_events"."seq" > 0)
);
--> statement-breakpoint
CREATE TABLE "execution_steps" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"case_id" uuid NOT NULL,
	"node_key" text NOT NULL,
	"scope_path" text NOT NULL,
	"attempt" integer NOT NULL,
	"status" text NOT NULL,
	"http_status" integer,
	"duration_ms" integer,
	"request_summary" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"response_summary" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"error_code" text,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	CONSTRAINT "execution_steps_case_id_node_key_scope_path_attempt_unique" UNIQUE("case_id","node_key","scope_path","attempt"),
	CONSTRAINT "execution_steps_attempt_ok" CHECK ("execution_steps"."attempt" > 0),
	CONSTRAINT "execution_steps_status_ok" CHECK ("execution_steps"."status" in ('queued','running','paused','passed','failed','cancelled','timed_out','interrupted','skipped')),
	CONSTRAINT "execution_steps_http_status_ok" CHECK ("execution_steps"."http_status" between 100 and 599),
	CONSTRAINT "execution_steps_duration_ms_ok" CHECK ("execution_steps"."duration_ms" >= 0),
	CONSTRAINT "execution_steps_time" CHECK ("execution_steps"."finished_at" >= "execution_steps"."started_at")
);
--> statement-breakpoint
CREATE TABLE "executions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"workflow_version_id" uuid NOT NULL,
	"environment_id" uuid NOT NULL,
	"parent_execution_id" uuid,
	"runner_kind" text NOT NULL,
	"trigger_kind" text NOT NULL,
	"status" text NOT NULL,
	"snapshot" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"engine_version" text NOT NULL,
	"client_run_key" text NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"heartbeat_at" timestamp with time zone DEFAULT now() NOT NULL,
	"summary" jsonb DEFAULT '{}'::jsonb NOT NULL,
	CONSTRAINT "executions_project_id_client_run_key_unique" UNIQUE("project_id","client_run_key"),
	CONSTRAINT "executions_project_id_id_unique" UNIQUE("project_id","id"),
	CONSTRAINT "executions_status_ok" CHECK ("executions"."status" in ('queued','running','paused','passed','failed','cancelled','timed_out','interrupted','skipped')),
	CONSTRAINT "executions_time" CHECK ("executions"."finished_at" >= "executions"."started_at")
);
--> statement-breakpoint
CREATE TABLE "integrations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"environment_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"origin" text NOT NULL,
	"source_version" integer NOT NULL,
	"sanitized_metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"source_hash" text NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "integrations_project_id_provider_origin_unique" UNIQUE("project_id","provider","origin"),
	CONSTRAINT "integrations_project_id_id_unique" UNIQUE("project_id","id"),
	CONSTRAINT "integrations_source_version_ok" CHECK ("integrations"."source_version" > 0)
);
--> statement-breakpoint
CREATE TABLE "projects" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone,
	CONSTRAINT "projects_workspace_id_slug_unique" UNIQUE("workspace_id","slug")
);
--> statement-breakpoint
CREATE TABLE "request_templates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"integration_id" uuid,
	"source_key" text NOT NULL,
	"method" text NOT NULL,
	"path" text NOT NULL,
	"template" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"scenario_metadata" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "request_templates_project_id_source_key_unique" UNIQUE("project_id","source_key"),
	CONSTRAINT "request_templates_project_id_id_unique" UNIQUE("project_id","id"),
	CONSTRAINT "request_templates_method_ok" CHECK ("request_templates"."method" in ('GET','POST','PATCH','PUT','DELETE','HEAD','OPTIONS')),
	CONSTRAINT "request_templates_revision_ok" CHECK ("request_templates"."revision" > 0)
);
--> statement-breakpoint
CREATE TABLE "runner_jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"execution_id" uuid NOT NULL,
	"dedupe_key" text NOT NULL,
	"state" text NOT NULL,
	"available_at" timestamp with time zone DEFAULT now() NOT NULL,
	"lease_until" timestamp with time zone,
	"lease_owner" text,
	"attempts" integer NOT NULL,
	"max_attempts" integer NOT NULL,
	"last_error_safe" text,
	CONSTRAINT "runner_jobs_project_id_dedupe_key_unique" UNIQUE("project_id","dedupe_key"),
	CONSTRAINT "runner_jobs_project_id_id_unique" UNIQUE("project_id","id"),
	CONSTRAINT "runner_jobs_state_ok" CHECK ("runner_jobs"."state" in ('queued','running','done','failed','interrupted')),
	CONSTRAINT "runner_jobs_attempts_ok" CHECK ("runner_jobs"."attempts" >= 0),
	CONSTRAINT "runner_jobs_max_attempts_ok" CHECK ("runner_jobs"."max_attempts" > 0)
);
--> statement-breakpoint
CREATE TABLE "schedules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"workflow_version_id" uuid NOT NULL,
	"environment_id" uuid NOT NULL,
	"cron" text NOT NULL,
	"timezone" text NOT NULL,
	"enabled" boolean NOT NULL,
	"next_run_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_run_at" timestamp with time zone,
	CONSTRAINT "schedules_project_id_id_unique" UNIQUE("project_id","id")
);
--> statement-breakpoint
CREATE TABLE "usage_counters" (
	"scope_key" text NOT NULL,
	"bucket_start" timestamp with time zone DEFAULT now() NOT NULL,
	"count" integer NOT NULL,
	"expires_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "usage_counters_scope_key_bucket_start_pk" PRIMARY KEY("scope_key","bucket_start"),
	CONSTRAINT "usage_counters_count_ok" CHECK ("usage_counters"."count" >= 0)
);
--> statement-breakpoint
CREATE TABLE "webhook_triggers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"workflow_version_id" uuid NOT NULL,
	"environment_id" uuid NOT NULL,
	"public_id" text NOT NULL,
	"signing_secret_ref" text NOT NULL,
	"enabled" boolean NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "webhook_triggers_public_id_unique" UNIQUE("public_id"),
	CONSTRAINT "webhook_triggers_project_id_id_unique" UNIQUE("project_id","id")
);
--> statement-breakpoint
CREATE TABLE "workflow_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"workflow_id" uuid NOT NULL,
	"version_no" integer NOT NULL,
	"schema_version" integer NOT NULL,
	"graph" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"graph_hash" text NOT NULL,
	"label" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workflow_versions_workflow_id_version_no_unique" UNIQUE("workflow_id","version_no"),
	CONSTRAINT "workflow_versions_workflow_id_graph_hash_unique" UNIQUE("workflow_id","graph_hash"),
	CONSTRAINT "workflow_versions_project_id_id_unique" UNIQUE("project_id","id"),
	CONSTRAINT "workflow_versions_version_no_ok" CHECK ("workflow_versions"."version_no" > 0),
	CONSTRAINT "workflow_versions_schema_version_ok" CHECK ("workflow_versions"."schema_version" > 0)
);
--> statement-breakpoint
CREATE TABLE "workflows" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"draft_graph" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"draft_revision" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone,
	CONSTRAINT "workflows_project_id_slug_unique" UNIQUE("project_id","slug"),
	CONSTRAINT "workflows_project_id_id_unique" UNIQUE("project_id","id"),
	CONSTRAINT "workflows_draft_revision_ok" CHECK ("workflows"."draft_revision" > 0)
);
--> statement-breakpoint
CREATE TABLE "workspace_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"token_digest" text NOT NULL,
	"expires_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "workspace_sessions_token_digest_unique" UNIQUE("token_digest")
);
--> statement-breakpoint
CREATE TABLE "workspaces" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "assertion_results" ADD CONSTRAINT "assertion_results_step_id_execution_steps_id_fk" FOREIGN KEY ("step_id") REFERENCES "public"."execution_steps"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dataset_rows" ADD CONSTRAINT "dataset_rows_dataset_id_datasets_id_fk" FOREIGN KEY ("dataset_id") REFERENCES "public"."datasets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "datasets" ADD CONSTRAINT "datasets_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "environments" ADD CONSTRAINT "environments_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "execution_cases" ADD CONSTRAINT "execution_cases_execution_id_executions_id_fk" FOREIGN KEY ("execution_id") REFERENCES "public"."executions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "execution_events" ADD CONSTRAINT "execution_events_execution_id_executions_id_fk" FOREIGN KEY ("execution_id") REFERENCES "public"."executions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "execution_steps" ADD CONSTRAINT "execution_steps_case_id_execution_cases_id_fk" FOREIGN KEY ("case_id") REFERENCES "public"."execution_cases"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "executions" ADD CONSTRAINT "executions_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "executions" ADD CONSTRAINT "executions_project_id_workflow_version_id_workflow_versions_project_id_id_fk" FOREIGN KEY ("project_id","workflow_version_id") REFERENCES "public"."workflow_versions"("project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "executions" ADD CONSTRAINT "executions_project_id_environment_id_environments_project_id_id_fk" FOREIGN KEY ("project_id","environment_id") REFERENCES "public"."environments"("project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "executions" ADD CONSTRAINT "executions_project_id_parent_execution_id_executions_project_id_id_fk" FOREIGN KEY ("project_id","parent_execution_id") REFERENCES "public"."executions"("project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "integrations" ADD CONSTRAINT "integrations_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "integrations" ADD CONSTRAINT "integrations_project_id_environment_id_environments_project_id_id_fk" FOREIGN KEY ("project_id","environment_id") REFERENCES "public"."environments"("project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "request_templates" ADD CONSTRAINT "request_templates_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "request_templates" ADD CONSTRAINT "request_templates_project_id_integration_id_integrations_project_id_id_fk" FOREIGN KEY ("project_id","integration_id") REFERENCES "public"."integrations"("project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "runner_jobs" ADD CONSTRAINT "runner_jobs_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "runner_jobs" ADD CONSTRAINT "runner_jobs_project_id_execution_id_executions_project_id_id_fk" FOREIGN KEY ("project_id","execution_id") REFERENCES "public"."executions"("project_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "schedules" ADD CONSTRAINT "schedules_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "schedules" ADD CONSTRAINT "schedules_project_id_workflow_version_id_workflow_versions_project_id_id_fk" FOREIGN KEY ("project_id","workflow_version_id") REFERENCES "public"."workflow_versions"("project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "schedules" ADD CONSTRAINT "schedules_project_id_environment_id_environments_project_id_id_fk" FOREIGN KEY ("project_id","environment_id") REFERENCES "public"."environments"("project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "webhook_triggers" ADD CONSTRAINT "webhook_triggers_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "webhook_triggers" ADD CONSTRAINT "webhook_triggers_project_id_workflow_version_id_workflow_versions_project_id_id_fk" FOREIGN KEY ("project_id","workflow_version_id") REFERENCES "public"."workflow_versions"("project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "webhook_triggers" ADD CONSTRAINT "webhook_triggers_project_id_environment_id_environments_project_id_id_fk" FOREIGN KEY ("project_id","environment_id") REFERENCES "public"."environments"("project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workflow_versions" ADD CONSTRAINT "workflow_versions_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workflow_versions" ADD CONSTRAINT "workflow_versions_project_id_workflow_id_workflows_project_id_id_fk" FOREIGN KEY ("project_id","workflow_id") REFERENCES "public"."workflows"("project_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workflows" ADD CONSTRAINT "workflows_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_sessions" ADD CONSTRAINT "workspace_sessions_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "execution_steps_case_id_started_at_index" ON "execution_steps" USING btree ("case_id","started_at");--> statement-breakpoint
CREATE INDEX "executions_project_id_started_at_id_index" ON "executions" USING btree ("project_id","started_at" DESC NULLS LAST,"id");--> statement-breakpoint
CREATE INDEX "runner_jobs_state_available_at_index" ON "runner_jobs" USING btree ("state","available_at");--> statement-breakpoint
CREATE INDEX "schedules_enabled_next_run_at_index" ON "schedules" USING btree ("enabled","next_run_at");--> statement-breakpoint
CREATE INDEX "usage_counters_expires_at_index" ON "usage_counters" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "workflows_project_id_updated_at_index" ON "workflows" USING btree ("project_id","updated_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "workspace_sessions_expires_at_index" ON "workspace_sessions" USING btree ("expires_at");