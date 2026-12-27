-- 운영 RDS PostgreSQL 기본 점검 (읽기 전용 세션에서 실행)

\echo '=== 1. DB 정보 ==='
SELECT current_database() AS database,
       current_user       AS db_user,
       now()              AS checked_at,
       version()          AS pg_version;

\echo '=== 2. Flyway 마이그레이션 이력 (최근 15건) ==='
SELECT installed_rank, version, description, success, installed_on
FROM flyway_schema_history
ORDER BY installed_rank DESC
LIMIT 15;

\echo '=== 3. 전체 테이블 목록 및 추정 행 수 (public) ==='
SELECT relname    AS table_name,
       n_live_tup AS est_rows
FROM pg_stat_user_tables
WHERE schemaname = 'public'
ORDER BY relname;

\echo '=== 4. 주요 테이블 정확한 행 수 ==='
SELECT 'users'               AS table_name, count(*) AS rows FROM users
UNION ALL SELECT 'employee',           count(*) FROM employee
UNION ALL SELECT 'team',               count(*) FROM team
UNION ALL SELECT 'project',            count(*) FROM project
UNION ALL SELECT 'skill',              count(*) FROM skill
UNION ALL SELECT 'client',             count(*) FROM client
UNION ALL SELECT 'domain',             count(*) FROM domain
UNION ALL SELECT 'entity_alias',       count(*) FROM entity_alias
UNION ALL SELECT 'profile_submission', count(*) FROM profile_submission
UNION ALL SELECT 'profile_file',       count(*) FROM profile_file
UNION ALL SELECT 'processing_job',     count(*) FROM processing_job
UNION ALL SELECT 'review_cluster',     count(*) FROM review_cluster
UNION ALL SELECT 'decision_log',       count(*) FROM decision_log
UNION ALL SELECT 'participation',      count(*) FROM participation;

\echo '=== 5. 사용자 역할별 분포 ==='
SELECT role, is_active, count(*) AS users
FROM users
GROUP BY role, is_active
ORDER BY role, is_active DESC;

\echo '=== 6. 최근 가입 사용자 (최대 20명, 비밀번호 해시 제외) ==='
SELECT id, email, name, role, employee_id, is_active, created_at
FROM users
ORDER BY id DESC
LIMIT 20;

\echo '=== 7. 경력 파일 / 제출 상태별 집계 ==='
SELECT 'profile_file' AS source, status, count(*) AS cnt
FROM profile_file
GROUP BY status
UNION ALL
SELECT 'profile_submission' AS source, status, count(*) AS cnt
FROM profile_submission
GROUP BY status
ORDER BY source, status;
