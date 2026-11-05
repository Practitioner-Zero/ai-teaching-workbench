CREATE TABLE teacher_workspace (
    id UUID PRIMARY KEY,
    teacher_external_id VARCHAR(100) NOT NULL,
    timezone VARCHAR(64) NOT NULL,
    week_starts_on SMALLINT NOT NULL CHECK (week_starts_on BETWEEN 1 AND 7),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uk_teacher_workspace_teacher UNIQUE (teacher_external_id)
);

CREATE TABLE student (
    id UUID PRIMARY KEY,
    workspace_id UUID NOT NULL REFERENCES teacher_workspace (id),
    display_name VARCHAR(100) NOT NULL,
    disambiguation_note VARCHAR(255),
    status VARCHAR(20) NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE subject (
    id UUID PRIMARY KEY,
    workspace_id UUID NOT NULL REFERENCES teacher_workspace (id),
    name VARCHAR(100) NOT NULL,
    status VARCHAR(20) NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uk_subject_workspace_name UNIQUE (workspace_id, name)
);

CREATE TABLE saved_group (
    id UUID PRIMARY KEY,
    workspace_id UUID NOT NULL REFERENCES teacher_workspace (id),
    name VARCHAR(100) NOT NULL,
    status VARCHAR(20) NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uk_saved_group_workspace_name UNIQUE (workspace_id, name)
);

CREATE TABLE saved_group_member (
    group_id UUID NOT NULL REFERENCES saved_group (id),
    student_id UUID NOT NULL REFERENCES student (id),
    PRIMARY KEY (group_id, student_id)
);

CREATE TABLE recurring_schedule (
    id UUID PRIMARY KEY,
    workspace_id UUID NOT NULL REFERENCES teacher_workspace (id),
    subject_id UUID NOT NULL REFERENCES subject (id),
    lesson_type VARCHAR(20) NOT NULL,
    recurrence_rule VARCHAR(500) NOT NULL,
    planned_start_time TIME NOT NULL,
    planned_duration_minutes INTEGER NOT NULL CHECK (planned_duration_minutes > 0),
    effective_from DATE NOT NULL,
    effective_until DATE,
    status VARCHAR(20) NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (effective_until IS NULL OR effective_until >= effective_from)
);

CREATE TABLE lesson_session (
    id UUID PRIMARY KEY,
    workspace_id UUID NOT NULL REFERENCES teacher_workspace (id),
    subject_id UUID NOT NULL REFERENCES subject (id),
    recurring_schedule_id UUID REFERENCES recurring_schedule (id),
    lesson_type VARCHAR(20) NOT NULL,
    planned_start_at TIMESTAMP WITH TIME ZONE NOT NULL,
    planned_duration_minutes INTEGER NOT NULL CHECK (planned_duration_minutes > 0),
    status VARCHAR(30) NOT NULL,
    source VARCHAR(20) NOT NULL,
    version BIGINT NOT NULL DEFAULT 0,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE lesson_participant (
    lesson_id UUID NOT NULL REFERENCES lesson_session (id),
    student_id UUID NOT NULL REFERENCES student (id),
    PRIMARY KEY (lesson_id, student_id)
);

CREATE TABLE lesson_confirmation (
    id UUID PRIMARY KEY,
    workspace_id UUID NOT NULL REFERENCES teacher_workspace (id),
    lesson_id UUID NOT NULL REFERENCES lesson_session (id),
    idempotency_key VARCHAR(120) NOT NULL,
    outcome_code VARCHAR(30) NOT NULL,
    actual_start_at TIMESTAMP WITH TIME ZONE,
    actual_duration_minutes INTEGER NOT NULL CHECK (actual_duration_minutes >= 0),
    planned_headcount INTEGER NOT NULL CHECK (planned_headcount >= 0),
    actual_attendance_headcount INTEGER NOT NULL CHECK (actual_attendance_headcount >= 0),
    teacher_confirmed_headcount INTEGER NOT NULL CHECK (teacher_confirmed_headcount >= 0),
    is_current BOOLEAN NOT NULL DEFAULT TRUE,
    current_slot SMALLINT DEFAULT 1,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uk_confirmation_workspace_idempotency UNIQUE (workspace_id, idempotency_key),
    CONSTRAINT uk_confirmation_lesson_current UNIQUE (lesson_id, current_slot),
    CONSTRAINT ck_confirmation_current_slot CHECK (
        (is_current AND current_slot = 1)
        OR (NOT is_current AND current_slot IS NULL)
    )
);

CREATE TABLE compensation_rule_version (
    id UUID PRIMARY KEY,
    workspace_id UUID NOT NULL REFERENCES teacher_workspace (id),
    version_number INTEGER NOT NULL CHECK (version_number > 0),
    effective_from DATE NOT NULL,
    effective_until DATE,
    status VARCHAR(20) NOT NULL,
    monthly_base_salary_fen BIGINT NOT NULL CHECK (monthly_base_salary_fen >= 0),
    monthly_obligation_minutes INTEGER NOT NULL CHECK (monthly_obligation_minutes >= 0),
    bottom_salary_strategy VARCHAR(40) NOT NULL,
    shortfall_deduction_per_hour_fen BIGINT CHECK (shortfall_deduction_per_hour_fen >= 0),
    duration_basis VARCHAR(20) NOT NULL,
    threshold_strategy VARCHAR(40) NOT NULL,
    headcount_basis VARCHAR(40) NOT NULL,
    one_to_one_hourly_rate_fen BIGINT NOT NULL CHECK (one_to_one_hourly_rate_fen >= 0),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uk_compensation_rule_workspace_version UNIQUE (workspace_id, version_number),
    CHECK (effective_until IS NULL OR effective_until >= effective_from)
);

CREATE TABLE outcome_policy (
    id UUID PRIMARY KEY,
    rule_version_id UUID NOT NULL REFERENCES compensation_rule_version (id),
    outcome_code VARCHAR(30) NOT NULL,
    counts_toward_obligation BOOLEAN NOT NULL,
    eligible_for_performance BOOLEAN NOT NULL,
    CONSTRAINT uk_outcome_policy_rule_outcome UNIQUE (rule_version_id, outcome_code)
);

CREATE TABLE group_rate_band (
    id UUID PRIMARY KEY,
    rule_version_id UUID NOT NULL REFERENCES compensation_rule_version (id),
    min_headcount INTEGER NOT NULL CHECK (min_headcount > 0),
    max_headcount INTEGER NOT NULL CHECK (max_headcount >= min_headcount),
    hourly_rate_fen BIGINT NOT NULL CHECK (hourly_rate_fen >= 0),
    CONSTRAINT uk_group_rate_band_exact UNIQUE (rule_version_id, min_headcount, max_headcount)
);

CREATE TABLE work_hour_record (
    id UUID PRIMARY KEY,
    workspace_id UUID NOT NULL REFERENCES teacher_workspace (id),
    lesson_id UUID NOT NULL REFERENCES lesson_session (id),
    confirmation_id UUID NOT NULL REFERENCES lesson_confirmation (id),
    rule_version_id UUID NOT NULL REFERENCES compensation_rule_version (id),
    accounting_occurred_at TIMESTAMP WITH TIME ZONE NOT NULL,
    salary_month DATE NOT NULL,
    planned_minutes INTEGER NOT NULL CHECK (planned_minutes >= 0),
    actual_minutes INTEGER NOT NULL CHECK (actual_minutes >= 0),
    counted_minutes INTEGER NOT NULL CHECK (counted_minutes >= 0),
    obligation_minutes INTEGER NOT NULL CHECK (obligation_minutes >= 0),
    performance_minutes INTEGER NOT NULL CHECK (performance_minutes >= 0),
    status VARCHAR(20) NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uk_work_hour_confirmation UNIQUE (confirmation_id)
);

CREATE TABLE performance_pay_entry (
    id UUID PRIMARY KEY,
    workspace_id UUID NOT NULL REFERENCES teacher_workspace (id),
    lesson_id UUID NOT NULL REFERENCES lesson_session (id),
    work_hour_record_id UUID NOT NULL REFERENCES work_hour_record (id),
    rule_version_id UUID NOT NULL REFERENCES compensation_rule_version (id),
    lesson_type VARCHAR(20) NOT NULL,
    billable_headcount INTEGER NOT NULL CHECK (billable_headcount >= 0),
    performance_minutes INTEGER NOT NULL CHECK (performance_minutes >= 0),
    hourly_rate_fen BIGINT CHECK (hourly_rate_fen >= 0),
    amount_fen BIGINT CHECK (amount_fen >= 0),
    calculation_status VARCHAR(30) NOT NULL,
    block_reason VARCHAR(60),
    status VARCHAR(20) NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uk_performance_pay_work_hour UNIQUE (work_hour_record_id)
);

CREATE TABLE salary_month (
    id UUID PRIMARY KEY,
    workspace_id UUID NOT NULL REFERENCES teacher_workspace (id),
    salary_month DATE NOT NULL,
    configured_base_salary_fen BIGINT NOT NULL CHECK (configured_base_salary_fen >= 0),
    base_salary_candidate_fen BIGINT CHECK (base_salary_candidate_fen >= 0),
    confirmed_base_salary_fen BIGINT CHECK (confirmed_base_salary_fen >= 0),
    obligation_target_minutes INTEGER NOT NULL CHECK (obligation_target_minutes >= 0),
    status VARCHAR(30) NOT NULL,
    version BIGINT NOT NULL DEFAULT 0,
    CONSTRAINT uk_salary_month_workspace_month UNIQUE (workspace_id, salary_month)
);

CREATE TABLE accounting_adjustment (
    id UUID PRIMARY KEY,
    workspace_id UUID NOT NULL REFERENCES teacher_workspace (id),
    lesson_id UUID REFERENCES lesson_session (id),
    target_type VARCHAR(30) NOT NULL,
    target_id UUID NOT NULL,
    reason VARCHAR(500) NOT NULL,
    minute_delta INTEGER NOT NULL DEFAULT 0,
    amount_delta_fen BIGINT NOT NULL DEFAULT 0,
    status VARCHAR(20) NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE agent_command_candidate (
    id UUID PRIMARY KEY,
    workspace_id UUID NOT NULL REFERENCES teacher_workspace (id),
    command_type VARCHAR(60) NOT NULL,
    status VARCHAR(30) NOT NULL,
    idempotency_key VARCHAR(120),
    expected_version BIGINT,
    command_payload TEXT NOT NULL,
    preview_payload TEXT,
    expires_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    executed_at TIMESTAMP WITH TIME ZONE,
    CONSTRAINT uk_agent_candidate_workspace_idempotency UNIQUE (workspace_id, idempotency_key)
);

CREATE INDEX idx_lesson_workspace_planned_start
    ON lesson_session (workspace_id, planned_start_at);

CREATE INDEX idx_work_hour_workspace_accounting
    ON work_hour_record (workspace_id, accounting_occurred_at, lesson_id);
