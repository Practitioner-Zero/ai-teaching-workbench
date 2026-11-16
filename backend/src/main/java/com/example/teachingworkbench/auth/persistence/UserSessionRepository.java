package com.example.teachingworkbench.auth.persistence;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import org.apache.ibatis.annotations.Delete;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import java.util.UUID;

@Mapper
public interface UserSessionRepository extends BaseMapper<UserSessionEntity> {
    @Select("SELECT * FROM user_session WHERE token_hash = #{tokenHash} AND expires_at > CURRENT_TIMESTAMP")
    UserSessionEntity findActive(@Param("tokenHash") String tokenHash);

    @Delete("DELETE FROM user_session WHERE token_hash = #{tokenHash}")
    int deleteByTokenHash(@Param("tokenHash") String tokenHash);
}
