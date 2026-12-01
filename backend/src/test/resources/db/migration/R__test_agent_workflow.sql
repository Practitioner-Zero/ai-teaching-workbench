ALTER TABLE agent_run ADD COLUMN IF NOT EXISTS checkpoint_json TEXT;
ALTER TABLE agent_run ADD COLUMN IF NOT EXISTS checkpoint_version INTEGER NOT NULL DEFAULT 0;
ALTER TABLE agent_command_candidate ADD COLUMN IF NOT EXISTS executed_entity_id UUID;
CREATE TABLE IF NOT EXISTS agent_candidate_approval (
    workspace_id UUID NOT NULL REFERENCES teacher_workspace(id),
    candidate_id UUID NOT NULL REFERENCES agent_command_candidate(id),
    approved_by UUID NOT NULL REFERENCES app_user(id),
    command_digest VARCHAR(64) NOT NULL,
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    approved_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (workspace_id, candidate_id)
);
