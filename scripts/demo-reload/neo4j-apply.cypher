// 운영 가상 프로필 재적재: Neo4j 정리 (demo-reload apply, reset.sql COMMIT 뒤에 실행)
// 각 문장은 대상이 0건이어도 한 줄을 남긴다 (WITH count로 집계한 뒤 RETURN)
// 1) 실제 계정 V201~V500 → 사번 +300 (reset.sql과 같은 규칙). 새 가상 프로필은 이름이 사번이라 옮기지 않는다
MATCH (e:Employee) WHERE e.employeeId =~ 'V[0-9]{3}' AND toInteger(substring(e.employeeId, 1)) >= 201
  AND toInteger(substring(e.employeeId, 1)) <= 500 AND coalesce(e.name, '') <> e.employeeId
SET e.employeeId = 'V' + toString(toInteger(substring(e.employeeId, 1)) + 300)
WITH count(e) AS v RETURN 'moved' AS k, v;

// 2) 가상 프로필 V001~V200 노드와 관계 삭제 (새 파일이 반영될 때 다시 만들어진다)
MATCH (e:Employee) WHERE e.employeeId =~ 'V[0-9]{3}' AND toInteger(substring(e.employeeId, 1)) <= 200
DETACH DELETE e
WITH count(*) AS v RETURN 'deleted_employees' AS k, v;

// 3) 참여한 구성원이 없는 프로젝트, 연결이 없는 고객사·기술 정리 (적재 때 MERGE로 다시 만들어진다)
MATCH (p:Project) WHERE NOT (p)<-[:PARTICIPATED_IN]-()
DETACH DELETE p
WITH count(*) AS v RETURN 'deleted_projects' AS k, v;
MATCH (c:Client) WHERE NOT (c)--()
DELETE c
WITH count(*) AS v RETURN 'deleted_clients' AS k, v;
MATCH (s:Skill) WHERE NOT (s)--()
DELETE s
WITH count(*) AS v RETURN 'deleted_skills' AS k, v;

MATCH (e:Employee) WITH count(e) AS v RETURN 'employees_after' AS k, v;
