package com.example.teachingworkbench.auth.persistence;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import java.util.UUID;

@Mapper
public interface AppUserRepository extends BaseMapper<AppUserEntity> {
    @Select("SELECT * FROM app_user WHERE username = #{username}")
    AppUserEntity findByUsername(@Param("username") String username);
    @Select("SELECT * FROM app_user WHERE lower(email) = lower(#{email})")
    AppUserEntity findByEmail(@Param("email") String email);
    @Select("SELECT COUNT(*) FROM app_user")
    long countUsers();

    @Select("SELECT id FROM app_auth_registration_lock WHERE id = 1 FOR UPDATE")
    short lockRegistration();
}
