package com.example.teachingworkbench.shared.config;

import org.springframework.context.annotation.Configuration;
import org.springframework.web.servlet.config.annotation.CorsRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

@Configuration
public class WebConfiguration implements WebMvcConfigurer {
    @Override
    public void addCorsMappings(CorsRegistry registry) {
        registry.addMapping("/api/**")
                .allowedOriginPatterns(
                        "http://127.0.0.1:5173",
                        "http://localhost:5173",
                        // Capacitor Android WebView 默认使用 localhost 作为应用来源。
                        "http://localhost",
                        "capacitor://localhost",
                        "ionic://localhost",
                        "http://192.168.*.*:5173",
                        // 外部朋友试用使用 Cloudflare Quick Tunnel；仅允许 HTTPS 隧道域名，不开放任意来源。
                        "https://*.trycloudflare.com")
                .allowedMethods("GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS")
                .allowedHeaders("Content-Type", "Idempotency-Key", "X-Requested-With")
                .exposedHeaders("X-Trace-Id")
                .allowCredentials(true);
    }
}
