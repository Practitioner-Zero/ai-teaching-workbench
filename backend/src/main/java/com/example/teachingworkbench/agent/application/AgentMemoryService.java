package com.example.teachingworkbench.agent.application;

import com.example.teachingworkbench.agent.api.AgentApiModels.AgentPreferenceView;
import com.example.teachingworkbench.agent.api.AgentApiModels.ConversationMemoryView;
import com.example.teachingworkbench.agent.api.AgentApiModels.ConversationTurn;
import com.example.teachingworkbench.agent.api.AgentApiModels.SaveConversationMemoryRequest;
import com.example.teachingworkbench.agent.persistence.AgentMemoryMapper;
import com.example.teachingworkbench.workspace.application.WorkbenchService;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

@Service
public class AgentMemoryService {
    private final AgentMemoryMapper mapper;
    private final WorkbenchService workbenchService;

    public AgentMemoryService(AgentMemoryMapper mapper, WorkbenchService workbenchService) {
        this.mapper = mapper;
        this.workbenchService = workbenchService;
    }

    @Transactional(readOnly = true)
    public ConversationMemoryView getConversation(UUID workspaceId, UUID conversationId) {
        requireWorkspace(workspaceId);
        AgentMemoryMapper.ConversationMemoryRow row = mapper.findConversation(workspaceId, conversationId);
        List<AgentPreferenceView> preferences = preferences(workspaceId);
        if (row == null) {
            return new ConversationMemoryView(conversationId, "", List.of(), preferences, null);
        }
        return new ConversationMemoryView(row.conversationId(), row.summary(), turns(workspaceId, conversationId), preferences, row.updatedAt());
    }

    @Transactional
    public ConversationMemoryView saveConversation(UUID workspaceId, UUID conversationId, SaveConversationMemoryRequest request) {
        requireWorkspace(workspaceId);
        mapper.upsertConversation(new AgentMemoryMapper.ConversationMemoryInsert(workspaceId, conversationId, request.summary()));
        mapper.deleteTurns(workspaceId, conversationId);
        for (int index = 0; index < request.recentTurns().size(); index++) {
            ConversationTurn turn = request.recentTurns().get(index);
            mapper.insertTurn(new AgentMemoryMapper.ConversationTurnInsert(workspaceId, conversationId, index, turn.role(), turn.content()));
        }
        return getConversation(workspaceId, conversationId);
    }

    @Transactional
    public AgentPreferenceView saveResponseStyle(UUID workspaceId, String value) {
        requireWorkspace(workspaceId);
        mapper.upsertResponseStyle(workspaceId, value);
        return preferences(workspaceId).stream()
                .filter(item -> "RESPONSE_STYLE".equals(item.key()))
                .findFirst()
                .orElseThrow();
    }

    @Transactional
    public void clearResponseStyle(UUID workspaceId) {
        requireWorkspace(workspaceId);
        mapper.deleteResponseStyle(workspaceId);
    }

    private List<ConversationTurn> turns(UUID workspaceId, UUID conversationId) {
        return mapper.findTurns(workspaceId, conversationId).stream()
                .map(row -> new ConversationTurn(row.role(), row.content()))
                .toList();
    }

    private List<AgentPreferenceView> preferences(UUID workspaceId) {
        return mapper.findPreferences(workspaceId).stream()
                .map(row -> new AgentPreferenceView(row.preferenceKey(), row.preferenceValue(), row.updatedAt()))
                .toList();
    }

    private void requireWorkspace(UUID workspaceId) {
        workbenchService.getBootstrap(workspaceId);
    }
}
