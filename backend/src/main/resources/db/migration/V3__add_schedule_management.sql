ALTER TABLE lesson_session
    ADD COLUMN cancellation_reason VARCHAR(500);

ALTER TABLE recurring_schedule
    ADD COLUMN idempotency_key VARCHAR(120);

CREATE TABLE recurring_schedule_participant (
    recurring_schedule_id UUID NOT NULL REFERENCES recurring_schedule (id),
    student_id UUID NOT NULL REFERENCES student (id),
    PRIMARY KEY (recurring_schedule_id, student_id)
);

CREATE UNIQUE INDEX uk_recurring_schedule_workspace_idempotency
    ON recurring_schedule (workspace_id, idempotency_key);

CREATE INDEX idx_recurring_schedule_participant_student
    ON recurring_schedule_participant (student_id);
