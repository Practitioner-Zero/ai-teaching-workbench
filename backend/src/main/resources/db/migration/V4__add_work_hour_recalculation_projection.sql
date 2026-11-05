CREATE TABLE work_hour_recalculation (
    work_hour_record_id UUID PRIMARY KEY REFERENCES work_hour_record (id),
    workspace_id UUID NOT NULL REFERENCES teacher_workspace (id),
    effective_counted_minutes INTEGER NOT NULL CHECK (effective_counted_minutes >= 0),
    effective_obligation_minutes INTEGER NOT NULL CHECK (effective_obligation_minutes >= 0),
    effective_performance_minutes INTEGER NOT NULL CHECK (effective_performance_minutes >= 0),
    recalculated_performance_pay_fen BIGINT CHECK (recalculated_performance_pay_fen >= 0),
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_work_hour_recalculation_workspace
    ON work_hour_recalculation (workspace_id, work_hour_record_id);
