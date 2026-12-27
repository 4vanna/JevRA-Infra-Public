// JevRA Neo4j Public Demo Queries
// Neo4j Browser(http://localhost:7474) 또는 cypher-shell에서 하나씩 실행해 그래프를 탐색하세요.

// 1. 노드 · 관계 전체 현황 요약
MATCH (n)
RETURN labels(n) AS label, count(*) AS count
ORDER BY count DESC;

MATCH ()-[r]->()
RETURN type(r) AS relationship, count(*) AS count
ORDER BY count DESC;

// 2. 프로젝트 협업 네트워크 (동일 프로젝트 30일 이상 공동 수행)
MATCH (a:Employee)-[r:WORKED_WITH]-(b:Employee)
RETURN a, r, b
LIMIT 50;

// 3. 특정 기술(Docker) 보유자 및 관련 프로젝트 · 고객사 서브그래프
MATCH (e:Employee)-[hs:HAS_SKILL]->(s:Skill)
WHERE toLower(s.name) CONTAINS 'docker'
OPTIONAL MATCH (e)-[p:PARTICIPATED_IN]->(proj:Project)-[:FOR_CLIENT]->(c:Client)
RETURN e, hs, s, p, proj, c
LIMIT 50;

// 4. 협업 횟수가 가장 많은 핵심 인력 TOP 10
MATCH (e:Employee)-[w:WORKED_WITH]-(peer:Employee)
RETURN e.employeeId AS employeeId,
       e.name AS name,
       count(DISTINCT peer) AS collaboratorCount,
       max(w.maxOverlapDays) AS longestOverlapDays
ORDER BY collaboratorCount DESC, employeeId ASC
LIMIT 10;

// 5. k-익명성(>= 5명) 기준을 충족하는 스킬셋별 보유 인원 분포
MATCH (e:Employee)
UNWIND e.levelSkillsetIds AS skillsetId
WITH skillsetId, count(DISTINCT e) AS holders
WHERE holders >= 5
RETURN skillsetId, holders
ORDER BY holders DESC, skillsetId ASC;

// 6. 진행 중인 프로젝트 참여 인력 확인 (가용성 분석 기반)
MATCH (e:Employee)-[p:PARTICIPATED_IN]->(proj:Project)
WHERE p.ongoing = true
OPTIONAL MATCH (proj)-[:FOR_CLIENT]->(c:Client)
RETURN e.employeeId AS employeeId,
       e.name AS name,
       proj.projectId AS projectId,
       proj.name AS projectName,
       c.name AS clientName,
       p.startDate AS startDate
ORDER BY e.employeeId ASC
LIMIT 30;
