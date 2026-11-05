ALTER TABLE teacher_workspace
    ADD COLUMN bootstrap_idempotency_key VARCHAR(120);

ALTER TABLE lesson_session
    ADD COLUMN idempotency_key VARCHAR(120);

ALTER TABLE lesson_confirmation
    ADD COLUMN note VARCHAR(500);

CREATE TABLE lesson_confirmation_attendee (
    confirmation_id UUID NOT NULL REFERENCES lesson_confirmation (id),
    student_id UUID NOT NULL REFERENCES student (id),
    PRIMARY KEY (confirmation_id, student_id)
);

CREATE UNIQUE INDEX uk_workspace_bootstrap_idempotency
    ON teacher_workspace (bootstrap_idempotency_key);

CREATE UNIQUE INDEX uk_lesson_workspace_idempotency
    ON lesson_session (workspace_id, idempotency_key);

CREATE INDEX idx_confirmation_attendee_student
    ON lesson_confirmation_attendee (student_id);
