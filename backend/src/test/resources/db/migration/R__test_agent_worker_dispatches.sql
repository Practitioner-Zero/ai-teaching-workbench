CREATE TABLE IF NOT EXISTS agent_worker_dispatch (
    dispatch_id UUID PRIMARY KEY,
    workspace_id UUID NOT NULL REFERENCES teacher_workspace(id),
    request_id UUID NOT NULL,
    conversation_id UUID NOT NULL,
    user_id UUID NOT NULL REFERENCES app_user(id),
    session_id UUID NOT NULL,
    session_token_hash VARCHAR(64) NOT NULL,
    input_json TEXT NOT NULL,
    status VARCHAR(16) NOT NULL CHECK (status IN ('QUEUED', 'RUNNING', 'COMPLETED', 'FAILED', 'CANCELLED', 'EXPIRED')),
    lease_token UUID,
    lease_until TIMESTAMP WITH TIME ZONE,
    grant_hash VARCHAR(64),
    grant_expires_at TIMESTAMP WITH TIME ZONE,
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (workspace_id, request_id)
);
CREATE INDEX IF NOT EXISTS idx_agent_worker_dispatch_claim ON agent_worker_dispatch(status, lease_until, created_at);
