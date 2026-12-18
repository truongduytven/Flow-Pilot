-- Chạy sau Migrate FlowPilot bằng role sở hữu các bảng. Có thể chạy lại.
DO $flowpilot$
BEGIN
  IF current_database() <> 'FlowPilot' THEN
    RAISE EXCEPTION 'Cần chọn database FlowPilot, hiện tại đang ở %', current_database();
  END IF;
  IF to_regclass('public.flowpilot_migrations') IS NULL
     OR to_regclass('public.assertion_results') IS NULL THEN
    RAISE EXCEPTION 'Chưa có schema FlowPilot. Chạy Migrate FlowPilot trên main rồi kiểm tra pending = 0.';
  END IF;
  IF NOT EXISTS (SELECT FROM public.flowpilot_migrations WHERE id = 1797569994380) THEN
    RAISE EXCEPTION 'Thiếu lịch sử migration đầu tiên. Kiểm tra đúng branch Neon và kết quả Migrate FlowPilot.';
  END IF;
  IF to_regrole('flowpilot_runtime') IS NULL THEN
    RAISE EXCEPTION 'Cần tạo role flowpilot_runtime trước khi cấp quyền.';
  END IF;
  IF has_schema_privilege('flowpilot_runtime', 'public', 'CREATE')
     OR has_table_privilege('flowpilot_runtime', 'public.flowpilot_migrations', 'INSERT,UPDATE,DELETE,TRUNCATE') THEN
    RAISE EXCEPTION 'Role flowpilot_runtime đã có quyền quản trị. Kiểm tra role trước khi tiếp tục.';
  END IF;

  GRANT SELECT, INSERT ON
    public.assertion_results, public.dataset_rows, public.datasets,
    public.execution_events, public.execution_steps, public.workflow_versions,
    public.workspaces
  TO flowpilot_runtime;

  GRANT SELECT, INSERT, UPDATE ON
    public.environments, public.execution_cases, public.executions,
    public.integrations, public.projects, public.runner_jobs, public.schedules,
    public.usage_counters, public.workflows, public.workspace_sessions
  TO flowpilot_runtime;

  GRANT DELETE ON public.integrations TO flowpilot_runtime;
  GRANT SELECT, INSERT, DELETE ON public.request_templates TO flowpilot_runtime;
  GRANT SELECT ON public.webhook_triggers TO flowpilot_runtime;
END
$flowpilot$;
