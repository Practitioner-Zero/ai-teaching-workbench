package com.example.teachingworkbench.agent.persistence;

import org.apache.ibatis.annotations.Delete;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

@Mapper
public interface AgentMemoryMapper {
    @Select("""
            SELECT workspace_id, conversation_id, summary, updated_at
            FROM agent_conversation_memory
            WHERE workspace_id = #{workspaceId} AND conversation_id = #{conversationId}
            """)
    ConversationMemoryRow findConversation(@Param("workspaceId") UUID workspaceId, @Param("conversationId") UUID conversationId);

    @Select("""
            SELECT turn_index, role, content
            FROM agent_conversation_turn
            WHERE workspace_id = #{workspaceId} AND conversation_id = #{conversationId}
            ORDER BY turn_index
            """)
    List<ConversationTurnRow> findTurns(@Param("workspaceId") UUID workspaceId, @Param("conversationId") UUID conversationId);

    @Insert("""
            INSERT INTO agent_conversation_memory (workspace_id, conversation_id, summary, updated_at)
            VALUES (#{workspaceId}, #{conversationId}, #{summary}, CURRENT_TIMESTAMP)
            ON CONFLICT (workspace_id, conversation_id)
            DO UPDATE SET summary = EXCLUDED.summary, updated_at = CURRENT_TIMESTAMP
            """)
    void upsertConversation(ConversationMemoryInsert row);

    @Delete("""
            DELETE FROM agent_conversation_turn
            WHERE workspace_id = #{workspaceId} AND conversation_id = #{conversationId}
            """)
    void deleteTurns(@Param("workspaceId") UUID workspaceId, @Param("conversationId") UUID conversationId);

    @Delete("""
            DELETE FROM agent_conversation_memory
            WHERE workspace_id = #{workspaceId} AND conversation_id = #{conversationId}
            """)
    void deleteConversation(@Param("workspaceId") UUID workspaceId, @Param("conversationId") UUID conversationId);

    @Insert("""
            INSERT INTO agent_conversation_turn (workspace_id, conversation_id, turn_index, role, content)
            VALUES (#{workspaceId}, #{conversationId}, #{turnIndex}, #{role}, #{content})
            """)
    void insertTurn(ConversationTurnInsert row);

    @Select("""
            SELECT preference_key, preference_value, updated_at
            FROM agent_preference_memory
            WHERE workspace_id = #{workspaceId}
            ORDER BY preference_key
            """)
    List<PreferenceRow> findPreferences(@Param("workspaceId") UUID workspaceId);

    @Insert("""
            INSERT INTO agent_preference_memory (workspace_id, preference_key, preference_value, updated_at)
            VALUES (#{workspaceId}, 'RESPONSE_STYLE', #{value}, CURRENT_TIMESTAMP)
            ON CONFLICT (workspace_id, preference_key)
            DO UPDATE SET preference_value = EXCLUDED.preference_value, updated_at = CURRENT_TIMESTAMP
            """)
    void upsertResponseStyle(@Param("workspaceId") UUID workspaceId, @Param("value") String value);

    @Delete("""
            DELETE FROM agent_preference_memory
            WHERE workspace_id = #{workspaceId} AND preference_key = 'RESPONSE_STYLE'
            """)
    void deleteResponseStyle(@Param("workspaceId") UUID workspaceId);

    record ConversationMemoryInsert(UUID workspaceId, UUID conversationId, String summary) {
    }

    record ConversationMemoryRow(UUID workspaceId, UUID conversationId, String summary, OffsetDateTime updatedAt) {
    }

    record ConversationTurnInsert(UUID workspaceId, UUID conversationId, int turnIndex, String role, String content) {
    }

    record ConversationTurnRow(int turnIndex, String role, String content) {
    }

    record PreferenceRow(String preferenceKey, String preferenceValue, OffsetDateTime updatedAt) {
    }
}
