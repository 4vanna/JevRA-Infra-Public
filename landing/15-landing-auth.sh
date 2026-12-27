#!/bin/sh
set -eu

AUTH_ENABLED="${LANDING_AUTH_ENABLED:-true}"
AUTH_UPSTREAM_URL="${AUTH_UPSTREAM_URL:-http://backend:8080/swagger-ui/index.html}"

case "$AUTH_ENABLED" in
  true)
    mkdir -p /tmp/nginx-auth-cache
    chmod 700 /tmp/nginx-auth-cache
    # nginx worker runs as user "nginx" in nginx:stable-alpine
    chown nginx:nginx /tmp/nginx-auth-cache 2>/dev/null || true

    cat > /etc/nginx/conf.d/00-auth-cache.conf <<'EOF'
proxy_cache_path /tmp/nginx-auth-cache levels=1:2 keys_zone=auth_cache:1m max_size=4m inactive=60s use_temp_path=off;
EOF

    cat > /etc/nginx/landing-auth.inc <<EOF
auth_request /_auth;
error_page 401 = @auth_required;

location @auth_required {
    auth_request off;
    default_type text/plain;
    if (\$sent_http_www_authenticate = "") {
        add_header WWW-Authenticate 'Basic realm="JevRA Swagger", charset="UTF-8"' always;
        add_header Cache-Control "no-store" always;
        return 401 "Unauthorized\n";
    }
    add_header Cache-Control "no-store" always;
    return 401 "Unauthorized\n";
}

location = /_auth {
    internal;
    auth_request off;

    if (\$http_authorization !~* "^Basic ") {
        return 401;
    }

    proxy_method GET;
    proxy_pass ${AUTH_UPSTREAM_URL};
    proxy_pass_request_body off;
    proxy_pass_request_headers off;
    proxy_set_header Host \$proxy_host;
    proxy_set_header Authorization \$http_authorization;
    proxy_set_header Accept "text/html";
    proxy_connect_timeout 3s;
    proxy_read_timeout 5s;

    # 성공(200)만 60초 메모리 캐시해 정적 자산·영상 Range 요청의 중복 BCrypt 검증을 방지한다.
    proxy_cache auth_cache;
    proxy_cache_key "\$http_authorization";
    proxy_cache_valid 200 60s;
    proxy_cache_lock on;
    proxy_ignore_headers Cache-Control Expires Set-Cookie;
}
EOF
    echo "landing auth: ENABLED (upstream=${AUTH_UPSTREAM_URL})"
    ;;
  false)
    : > /etc/nginx/conf.d/00-auth-cache.conf
    : > /etc/nginx/landing-auth.inc
    echo "landing auth: DISABLED (public)"
    ;;
  *)
    echo "Invalid LANDING_AUTH_ENABLED value: '$AUTH_ENABLED' (expected 'true' or 'false')" >&2
    exit 1
    ;;
esac
