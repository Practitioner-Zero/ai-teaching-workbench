CREATE TABLE IF NOT EXISTS agent_run (
    workspace_id UUID NOT NULL REFERENCES teacher_workspace (id),
    request_id UUID NOT NULL,
    conversation_id UUID NOT NULL,
    fingerprint VARCHAR(64) NOT NULL,
    input_json TEXT NOT NULL,
    owner_token UUID NOT NULL,
    state VARCHAR(16) NOT NULL CHECK (state IN ('RUNNING', 'COMPLETED', 'FAILED')),
    result_json TEXT,
    lease_until TIMESTAMP WITH TIME ZONE NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (workspace_id, request_id)
);
CREATE INDEX IF NOT EXISTS idx_agent_run_conversation ON agent_run (workspace_id, conversation_id, created_at);
ALTER TABLE agent_conversation_turn ALTER COLUMN content VARCHAR(32000);
