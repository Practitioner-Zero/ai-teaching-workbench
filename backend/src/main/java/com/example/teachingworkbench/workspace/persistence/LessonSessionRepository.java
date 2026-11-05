package com.example.teachingworkbench.workspace.persistence;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

import java.util.UUID;

@Mapper
public interface LessonSessionRepository extends BaseMapper<LessonSessionEntity> {
    @Select("SELECT * FROM lesson_session WHERE workspace_id = #{workspaceId} AND idempotency_key = #{key}")
    LessonSessionEntity findByWorkspaceIdAndIdempotencyKey(
            @Param("workspaceId") UUID workspaceId,
            @Param("key") String key);
}
