package com.example.teachingworkbench.workspace.persistence;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

import java.util.UUID;

@Mapper
public interface LessonGroupRepository extends BaseMapper<LessonGroupEntity> {
    @Select("SELECT * FROM lesson_group WHERE id = #{id} AND workspace_id = #{workspaceId}")
    LessonGroupEntity findByIdAndWorkspaceId(@Param("id") UUID id, @Param("workspaceId") UUID workspaceId);

    @Select("SELECT COUNT(*) FROM lesson_group WHERE workspace_id = #{workspaceId} AND LOWER(name) = LOWER(#{name})")
    long countByWorkspaceAndName(@Param("workspaceId") UUID workspaceId, @Param("name") String name);

    @Select("""
            SELECT COUNT(*) FROM lesson_group
            WHERE workspace_id = #{workspaceId} AND LOWER(name) = LOWER(#{name}) AND id <> #{excludedId}
            """)
    long countByWorkspaceAndNameExcludingId(
            @Param("workspaceId") UUID workspaceId,
            @Param("name") String name,
            @Param("excludedId") UUID excludedId);
}
