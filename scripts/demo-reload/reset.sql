-- 운영 가상 프로필 재적재 준비 (demo-reload 워크플로가 실행, 한 트랜잭션)
--   1) V201~V500을 쓰는 실제 계정·구성원을 사번 +300(V201 → V501)으로 옮긴다
--   2) V201~V500을 가상 프로필용으로 예약한다 (회원가입 자동 발급이 V201부터 빈 번호를 쓰므로 같은 트랜잭션에서)
--   3) 가상 프로필 V001~V200의 경력 파일과 거기서 나온 원문·판정·확정 경력·HR 확정 별칭/공식 관계를 지운다
--      구성원 행과 계정(V001~V200)은 남긴다. 표준 마스터·SEED 별칭·팀은 건드리지 않는다
-- psql -v apply=1 이면 COMMIT, 아니면 ROLLBACK (점검만)

\set ON_ERROR_STOP on
\if :{?apply}
\else
\set apply 0
\endif

BEGIN;
SET LOCAL lock_timeout = '10s';
SET LOCAL statement_timeout = '600s';

\echo '=== 0. 적용 전 ==='
SELECT 'employee' AS t, count(*) FROM employee
UNION ALL SELECT 'users', count(*) FROM users
UNION ALL SELECT 'profile_file', count(*) FROM profile_file
UNION ALL SELECT 'source_row', count(*) FROM source_row
UNION ALL SELECT 'decision_log', count(*) FROM decision_log
UNION ALL SELECT 'participation', count(*) FROM participation
UNION ALL SELECT 'entity_alias', count(*) FROM entity_alias
UNION ALL SELECT 'review_cluster', count(*) FROM review_cluster;

-- ---------------------------------------------------------------------------
-- 1. 실제 계정·구성원 V201~V500 → V501~V800
-- ---------------------------------------------------------------------------
CREATE TEMP TABLE _move ON COMMIT DROP AS
SELECT old_id, 'V' || (substring(old_id FROM 2)::int + 300) AS new_id
FROM (
    SELECT id AS old_id FROM employee
    WHERE id ~ '^V[0-9]{3}$' AND substring(id FROM 2)::int BETWEEN 201 AND 500
    UNION
    SELECT employee_id FROM users
    WHERE employee_id ~ '^V[0-9]{3}$' AND substring(employee_id FROM 2)::int BETWEEN 201 AND 500
) s;

DO $$
BEGIN
    -- 예약 행(표시명 = 사번, 계정 없음)이 있으면 이미 적용한 것: 다시 돌리면 가상 프로필을 옮기게 되므로 멈춘다
    IF EXISTS (SELECT 1 FROM employee e
               WHERE e.id ~ '^V[0-9]{3}$' AND substring(e.id FROM 2)::int BETWEEN 201 AND 500
                 AND e.display_name = e.id
                 AND NOT EXISTS (SELECT 1 FROM users u WHERE u.employee_id = e.id)) THEN
        RAISE EXCEPTION '가상 프로필용으로 예약된 사번(V201~V500)이 이미 있습니다. 이미 적용된 것으로 보고 멈춥니다.';
    END IF;
    IF EXISTS (SELECT 1 FROM _move m
               WHERE EXISTS (SELECT 1 FROM employee WHERE id = m.new_id)
                  OR EXISTS (SELECT 1 FROM users WHERE employee_id = m.new_id)) THEN
        RAISE EXCEPTION '옮길 사번(V501~)이 이미 쓰이고 있습니다.';
    END IF;
END $$;

\echo '=== 1. 옮길 실제 계정 (사번 +300) ==='
SELECT m.old_id, m.new_id, u.role, u.is_active, e.id IS NOT NULL AS has_employee
FROM _move m
LEFT JOIN users u ON u.employee_id = m.old_id
LEFT JOIN employee e ON e.id = m.old_id
ORDER BY m.old_id;

INSERT INTO employee (id, display_name, current_team_id, current_job_id, position)
SELECT m.new_id, e.display_name, e.current_team_id, e.current_job_id, e.position
FROM _move m JOIN employee e ON e.id = m.old_id;

UPDATE award t                  SET employee_id = m.new_id FROM _move m WHERE t.employee_id = m.old_id;
UPDATE core_competency t        SET employee_id = m.new_id FROM _move m WHERE t.employee_id = m.old_id;
UPDATE employee_certification t SET employee_id = m.new_id FROM _move m WHERE t.employee_id = m.old_id;
UPDATE employee_job_skillset t  SET employee_id = m.new_id FROM _move m WHERE t.employee_id = m.old_id;
UPDATE employee_skill t         SET employee_id = m.new_id FROM _move m WHERE t.employee_id = m.old_id;
UPDATE expert_activity t        SET employee_id = m.new_id FROM _move m WHERE t.employee_id = m.old_id;
UPDATE organization_membership t SET employee_id = m.new_id FROM _move m WHERE t.employee_id = m.old_id;
UPDATE participation t          SET employee_id = m.new_id FROM _move m WHERE t.employee_id = m.old_id;
UPDATE profile_career t         SET employee_id = m.new_id FROM _move m WHERE t.employee_id = m.old_id;
UPDATE profile_file t           SET employee_id = m.new_id FROM _move m WHERE t.employee_id = m.old_id;
UPDATE profile_submission t     SET employee_id = m.new_id FROM _move m WHERE t.employee_id = m.old_id;
UPDATE source_row t             SET employee_id = m.new_id FROM _move m WHERE t.employee_id = m.old_id;
UPDATE team t                   SET leader_employee_id = m.new_id FROM _move m WHERE t.leader_employee_id = m.old_id;
UPDATE users t                  SET employee_id = m.new_id FROM _move m WHERE t.employee_id = m.old_id;
DELETE FROM employee e USING _move m WHERE e.id = m.old_id;

-- ---------------------------------------------------------------------------
-- 2. V201~V500 예약 (표시명은 사번. 업로드한 MD도 '# 구성원 V201' 형식)
-- ---------------------------------------------------------------------------
INSERT INTO employee (id, display_name)
SELECT 'V' || s, 'V' || s FROM generate_series(201, 500) s
ON CONFLICT (id) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 3. 가상 프로필 V001~V200 경력 데이터 삭제
-- ---------------------------------------------------------------------------
CREATE TEMP TABLE _demo ON COMMIT DROP AS
SELECT id FROM employee WHERE id ~ '^V[0-9]{3}$' AND substring(id FROM 2)::int BETWEEN 1 AND 200;
CREATE TEMP TABLE _files ON COMMIT DROP AS
SELECT id FROM profile_file WHERE employee_id IN (SELECT id FROM _demo);
CREATE TEMP TABLE _rows ON COMMIT DROP AS
SELECT id FROM source_row WHERE file_id IN (SELECT id FROM _files) OR employee_id IN (SELECT id FROM _demo);
CREATE TEMP TABLE _decs ON COMMIT DROP AS
SELECT id FROM decision_log WHERE source_row_id IN (SELECT id FROM _rows);
CREATE TEMP TABLE _subs ON COMMIT DROP AS
SELECT id FROM profile_submission
WHERE employee_id IN (SELECT id FROM _demo) OR profile_file_id IN (SELECT id FROM _files);

-- 워크플로가 이 줄들을 모아 S3 원본을 지운다 (COMMIT 된 경우만)
\pset format unaligned
\pset tuples_only on
SELECT 'S3_KEY ' || storage_path FROM profile_file WHERE id IN (SELECT id FROM _files) ORDER BY 1;
\pset tuples_only off
\pset format aligned

\echo '=== 3. 지울 가상 프로필 ==='
SELECT (SELECT count(*) FROM _demo) AS employees, (SELECT count(*) FROM _files) AS files,
       (SELECT count(*) FROM _rows) AS source_rows, (SELECT count(*) FROM _decs) AS decisions,
       (SELECT count(*) FROM _subs) AS submissions;

-- HR 확정에서 나온 별칭·공식 프로젝트 관계 (decision_log를 참조. SEED는 decision_id가 없어 남는다)
DELETE FROM entity_alias   WHERE decision_id IN (SELECT id FROM _decs);
DELETE FROM project_client WHERE decision_id IN (SELECT id FROM _decs) OR source_file_id IN (SELECT id FROM _files);
DELETE FROM project_domain WHERE decision_id IN (SELECT id FROM _decs) OR source_file_id IN (SELECT id FROM _files);
DELETE FROM project_skill  WHERE decision_id IN (SELECT id FROM _decs) OR source_file_id IN (SELECT id FROM _files);

-- 확정 경력 (participation_role·participation_skill·employee_assignment_item은 부모 삭제 때 CASCADE)
DELETE FROM employee_assignment_item
WHERE source_file_id IN (SELECT id FROM _files) OR source_row_id IN (SELECT id FROM _rows);
DELETE FROM participation_role  WHERE decision_id IN (SELECT id FROM _decs);
DELETE FROM participation_skill WHERE decision_id IN (SELECT id FROM _decs);
DELETE FROM participation
WHERE employee_id IN (SELECT id FROM _demo) OR source_file_id IN (SELECT id FROM _files)
   OR source_row_id IN (SELECT id FROM _rows) OR decision_id IN (SELECT id FROM _decs);
DELETE FROM organization_membership
WHERE employee_id IN (SELECT id FROM _demo) OR source_file_id IN (SELECT id FROM _files)
   OR decision_id IN (SELECT id FROM _decs);
DELETE FROM employee_skill
WHERE employee_id IN (SELECT id FROM _demo) OR source_file_id IN (SELECT id FROM _files)
   OR decision_id IN (SELECT id FROM _decs);
DELETE FROM employee_job_skillset
WHERE employee_id IN (SELECT id FROM _demo) OR source_file_id IN (SELECT id FROM _files)
   OR source_row_id IN (SELECT id FROM _rows) OR decision_id IN (SELECT id FROM _decs);
DELETE FROM employee_certification
WHERE employee_id IN (SELECT id FROM _demo) OR source_file_id IN (SELECT id FROM _files)
   OR decision_id IN (SELECT id FROM _decs);
DELETE FROM profile_career
WHERE employee_id IN (SELECT id FROM _demo) OR source_file_id IN (SELECT id FROM _files)
   OR source_row_id IN (SELECT id FROM _rows);
DELETE FROM award
WHERE employee_id IN (SELECT id FROM _demo) OR source_file_id IN (SELECT id FROM _files)
   OR source_row_id IN (SELECT id FROM _rows);
DELETE FROM expert_activity
WHERE employee_id IN (SELECT id FROM _demo) OR source_file_id IN (SELECT id FROM _files)
   OR source_row_id IN (SELECT id FROM _rows);
DELETE FROM core_competency
WHERE employee_id IN (SELECT id FROM _demo) OR source_file_id IN (SELECT id FROM _files)
   OR source_row_id IN (SELECT id FROM _rows);

-- 제출 ↔ 파일 순환 참조를 끊고 삭제
UPDATE profile_file SET submission_id = NULL WHERE submission_id IN (SELECT id FROM _subs);
UPDATE profile_submission SET previous_submission_id = NULL WHERE previous_submission_id IN (SELECT id FROM _subs);
DELETE FROM profile_submission WHERE id IN (SELECT id FROM _subs);

-- 판정 → 파일 (processing_job·source_row는 profile_file 삭제 때 CASCADE)
UPDATE decision_log SET previous_decision_id = NULL WHERE previous_decision_id IN (SELECT id FROM _decs);
DELETE FROM decision_log WHERE id IN (SELECT id FROM _decs);
DELETE FROM profile_file WHERE id IN (SELECT id FROM _files);

-- 남은 판정·별칭이 없는 검토 묶음
DELETE FROM review_cluster rc
WHERE NOT EXISTS (SELECT 1 FROM decision_log d WHERE d.review_cluster_id = rc.id)
  AND NOT EXISTS (SELECT 1 FROM entity_alias a WHERE a.cluster_id = rc.id);

-- 가상 구성원의 현재 소속·직무는 새 파일 반영 때 다시 채워진다
UPDATE employee SET current_team_id = NULL, current_job_id = NULL, position = NULL
WHERE id IN (SELECT id FROM _demo);

\echo '=== 4. 적용 후 ==='
SELECT 'employee' AS t, count(*) FROM employee
UNION ALL SELECT 'users', count(*) FROM users
UNION ALL SELECT 'profile_file', count(*) FROM profile_file
UNION ALL SELECT 'source_row', count(*) FROM source_row
UNION ALL SELECT 'decision_log', count(*) FROM decision_log
UNION ALL SELECT 'participation', count(*) FROM participation
UNION ALL SELECT 'entity_alias', count(*) FROM entity_alias
UNION ALL SELECT 'review_cluster', count(*) FROM review_cluster;
SELECT CASE WHEN substring(id FROM 2)::int <= 200 THEN 'V001-V200 가상(경력 비움)'
            WHEN substring(id FROM 2)::int <= 500 THEN 'V201-V500 예약'
            ELSE 'V501+ 옮긴 실제 계정' END AS grp,
       count(*), min(id), max(id)
FROM employee WHERE id ~ '^V[0-9]+$' GROUP BY 1 ORDER BY 1;

\if :apply
COMMIT;
\echo '적용 완료 (COMMIT)'
\else
ROLLBACK;
\echo '점검만 했습니다 (ROLLBACK)'
\endif
