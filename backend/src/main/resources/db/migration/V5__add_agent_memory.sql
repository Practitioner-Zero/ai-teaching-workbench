CREATE TABLE agent_conversation_memory (
    workspace_id UUID NOT NULL REFERENCES teacher_workspace (id),
    conversation_id UUID NOT NULL,
    summary VARCHAR(2000) NOT NULL DEFAULT '',
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (workspace_id, conversation_id)
);

CREATE TABLE agent_conversation_turn (
    workspace_id UUID NOT NULL,
    conversation_id UUID NOT NULL,
    turn_index SMALLINT NOT NULL CHECK (turn_index >= 0 AND turn_index < 6),
    role VARCHAR(16) NOT NULL CHECK (role IN ('user', 'assistant')),
    content VARCHAR(1000) NOT NULL,
    PRIMARY KEY (workspace_id, conversation_id, turn_index),
    CONSTRAINT fk_agent_conversation_turn_memory
        FOREIGN KEY (workspace_id, conversation_id)
        REFERENCES agent_conversation_memory (workspace_id, conversation_id)
        ON DELETE CASCADE
);

CREATE TABLE agent_preference_memory (
    workspace_id UUID NOT NULL REFERENCES teacher_workspace (id),
    preference_key VARCHAR(40) NOT NULL CHECK (preference_key IN ('RESPONSE_STYLE')),
    preference_value VARCHAR(40) NOT NULL CHECK (preference_value IN ('CONCISE', 'DETAILED')),
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (workspace_id, preference_key)
);
