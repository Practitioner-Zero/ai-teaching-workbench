CREATE TABLE IF NOT EXISTS lesson_group (
    id UUID PRIMARY KEY,
    workspace_id UUID NOT NULL REFERENCES teacher_workspace (id),
    name VARCHAR(100) NOT NULL,
    name_normalized VARCHAR(100) GENERATED ALWAYS AS (LOWER(name)),
    status VARCHAR(20) NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS lesson_group_member (
    lesson_group_id UUID NOT NULL REFERENCES lesson_group (id),
    student_id UUID NOT NULL REFERENCES student (id),
    PRIMARY KEY (lesson_group_id, student_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS uk_lesson_group_workspace_name
    ON lesson_group (workspace_id, name_normalized);

CREATE INDEX IF NOT EXISTS idx_lesson_group_member_student
    ON lesson_group_member (student_id);
