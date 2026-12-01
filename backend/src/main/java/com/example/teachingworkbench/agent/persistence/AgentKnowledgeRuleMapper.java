package com.example.teachingworkbench.agent.persistence;

import org.apache.ibatis.annotations.Delete;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

@Mapper
public interface AgentKnowledgeRuleMapper {
    @Select("""
            SELECT id, workspace_id, title, content, source, status, created_at, updated_at
            FROM agent_knowledge_rule
            WHERE workspace_id = #{workspaceId}
            ORDER BY CASE WHEN status = 'ACTIVE' THEN 0 ELSE 1 END, updated_at DESC
            """)
    List<KnowledgeRuleRow> findAll(@Param("workspaceId") UUID workspaceId);

    @Select("""
            SELECT id, workspace_id, title, content, source, status, created_at, updated_at
            FROM agent_knowledge_rule
            WHERE workspace_id = #{workspaceId} AND id = #{id}
            """)
    KnowledgeRuleRow find(@Param("workspaceId") UUID workspaceId, @Param("id") UUID id);

    @Insert("""
            INSERT INTO agent_knowledge_rule (id, workspace_id, title, content, source, status)
            VALUES (#{id}, #{workspaceId}, #{title}, #{content}, #{source}, #{status})
            """)
    void insert(KnowledgeRuleInsert row);

    @Update("""
            UPDATE agent_knowledge_rule
            SET title = #{title}, content = #{content}, status = #{status}, updated_at = CURRENT_TIMESTAMP
            WHERE workspace_id = #{workspaceId} AND id = #{id}
            """)
    int update(KnowledgeRuleUpdate row);

    @Delete("""
            DELETE FROM agent_knowledge_rule
            WHERE workspace_id = #{workspaceId} AND id = #{id}
            """)
    int delete(@Param("workspaceId") UUID workspaceId, @Param("id") UUID id);

    record KnowledgeRuleInsert(UUID id, UUID workspaceId, String title, String content, String source, String status) {
    }

    record KnowledgeRuleUpdate(UUID id, UUID workspaceId, String title, String content, String status) {
    }

    record KnowledgeRuleRow(UUID id, UUID workspaceId, String title, String content, String source, String status,
                            OffsetDateTime createdAt, OffsetDateTime updatedAt) {
    }
}
