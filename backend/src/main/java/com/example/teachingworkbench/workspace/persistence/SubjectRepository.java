package com.example.teachingworkbench.workspace.persistence;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

import java.util.UUID;

@Mapper
public interface SubjectRepository extends BaseMapper<SubjectEntity> {
    @Select("SELECT * FROM subject WHERE id = #{id} AND workspace_id = #{workspaceId}")
    SubjectEntity findByIdAndWorkspaceId(@Param("id") UUID id, @Param("workspaceId") UUID workspaceId);

    @Select("SELECT * FROM subject WHERE id = #{id} AND workspace_id = #{workspaceId} AND status = #{status}")
    SubjectEntity findByIdAndWorkspaceIdAndStatus(
            @Param("id") UUID id,
            @Param("workspaceId") UUID workspaceId,
            @Param("status") String status);

    @Select("""
            SELECT COUNT(*) FROM subject
            WHERE workspace_id = #{workspaceId} AND LOWER(name) = LOWER(#{name})
            """)
    long countByWorkspaceAndName(
            @Param("workspaceId") UUID workspaceId,
            @Param("name") String name);

    @Select("""
            SELECT COUNT(*) FROM subject
            WHERE workspace_id = #{workspaceId} AND LOWER(name) = LOWER(#{name})
              AND id <> #{excludedId}
            """)
    long countByWorkspaceAndNameExcludingId(
            @Param("workspaceId") UUID workspaceId,
            @Param("name") String name,
            @Param("excludedId") UUID excludedId);
}
