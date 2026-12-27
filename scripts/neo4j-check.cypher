// 운영 Neo4j 적재 점검 (읽기 전용)
// count를 WITH로 먼저 구해야 대상이 없을 때도 0이 한 줄로 나온다.
MATCH (e:Employee) WITH count(e) AS v RETURN 'employees' AS k, v;
OPTIONAL MATCH (e:Employee) WHERE e.name = e.employeeId WITH count(e) AS v RETURN 'name_is_id' AS k, v;
OPTIONAL MATCH (e:Employee) WHERE size(coalesce(e.skillsetIds, [])) > 0 WITH count(e) AS v RETURN 'has_skillsetIds' AS k, v;
OPTIONAL MATCH (e:Employee) WHERE size(coalesce(e.levelSkillsetIds, [])) > 0 WITH count(e) AS v RETURN 'has_skillsetLevels' AS k, v;
OPTIONAL MATCH (e:Employee) WHERE size(coalesce(e.jobIds, [])) > 0 WITH count(e) AS v RETURN 'has_jobIds' AS k, v;
OPTIONAL MATCH (e:Employee) WHERE e.careerYears IS NOT NULL WITH count(e) AS v RETURN 'has_careerYears' AS k, v;
OPTIONAL MATCH (e:Employee) WHERE size(coalesce(e.certificationIds, [])) > 0 WITH count(e) AS v RETURN 'has_certificationIds' AS k, v;
OPTIONAL MATCH (e:Employee) WHERE size(coalesce(e.teamIds, [])) > 0 WITH count(e) AS v RETURN 'has_teamIds' AS k, v;
OPTIONAL MATCH (:Employee)-[r:HAS_SKILL {origin: 'PROJECT'}]->() WITH count(r) AS v RETURN 'has_skill_PROJECT' AS k, v;
OPTIONAL MATCH (:Employee)-[r:HAS_SKILL {origin: 'PROFILE'}]->() WITH count(r) AS v RETURN 'has_skill_PROFILE' AS k, v;
OPTIONAL MATCH (:Employee)-[r:HAS_SKILL {origin: 'PROFILE'}]->() WHERE r.proficiency IS NOT NULL WITH count(r) AS v RETURN 'profile_skill_with_proficiency' AS k, v;
OPTIONAL MATCH (:Employee)-[r:PARTICIPATED_IN]->() WITH count(r) AS v RETURN 'participations' AS k, v;
OPTIONAL MATCH (:Employee)-[r:PARTICIPATED_IN]->() WHERE r.startDate IS NULL WITH count(r) AS v RETURN 'participation_no_start' AS k, v;
OPTIONAL MATCH (:Employee)-[r:PARTICIPATED_IN]->() WHERE r.ongoing = true WITH count(r) AS v RETURN 'participation_ongoing' AS k, v;
OPTIONAL MATCH (p:Project) WITH count(p) AS v RETURN 'projects' AS k, v;
OPTIONAL MATCH (:Project)-[r:FOR_CLIENT]->() WITH count(r) AS v RETURN 'for_client' AS k, v;
OPTIONAL MATCH ()-[r:WORKED_WITH]->() WITH count(r) AS v RETURN 'worked_with' AS k, v;
// 실제 200명 적재 전에 쓰던 데모 데이터가 남았는지
OPTIONAL MATCH (n:JevraGeneratedDemo) WITH count(n) AS v RETURN 'demo_nodes' AS k, v;
MATCH (e:Employee) RETURN 'sample' AS k, e{.*} AS v ORDER BY e.employeeId LIMIT 1;
