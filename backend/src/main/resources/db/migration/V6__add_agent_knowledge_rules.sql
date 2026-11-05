CREATE TABLE agent_knowledge_rule (
    id UUID PRIMARY KEY,
    workspace_id UUID NOT NULL REFERENCES teacher_workspace (id),
    title VARCHAR(120) NOT NULL,
    content VARCHAR(2000) NOT NULL,
    source VARCHAR(20) NOT NULL CHECK (source IN ('MANUAL', 'AGENT')),
    status VARCHAR(20) NOT NULL CHECK (status IN ('ACTIVE', 'INACTIVE')),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_agent_knowledge_rule_workspace_status_updated
    ON agent_knowledge_rule (workspace_id, status, updated_at DESC);
