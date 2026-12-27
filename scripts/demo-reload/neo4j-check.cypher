// 운영 가상 프로필 재적재 점검 (읽기 전용, demo-reload dry-run)
// reset.sql과 같은 규칙: V001~V200 = 지울 가상 프로필, V201~V500 = 사번 +300으로 옮길 실제 계정(이름 ≠ 사번)
// v501_to_v800: 적용 전에는 비어 있어야 하고(옮길 자리), 적용 후에는 옮겨진 실제 계정이 나온다
MATCH (e:Employee) WITH count(e) AS v RETURN 'employees_total' AS k, v;
OPTIONAL MATCH (e:Employee) WHERE e.employeeId =~ 'V[0-9]{3}' AND toInteger(substring(e.employeeId, 1)) <= 200
WITH count(e) AS v RETURN 'demo_to_delete' AS k, v;
OPTIONAL MATCH (e:Employee) WHERE e.employeeId =~ 'V[0-9]{3}' AND toInteger(substring(e.employeeId, 1)) >= 201
  AND toInteger(substring(e.employeeId, 1)) <= 500 AND coalesce(e.name, '') <> e.employeeId
WITH collect(e.employeeId) AS v RETURN 'real_to_move' AS k, v;
OPTIONAL MATCH (e:Employee) WHERE e.employeeId =~ 'V[0-9]{3}' AND toInteger(substring(e.employeeId, 1)) >= 501
  AND toInteger(substring(e.employeeId, 1)) <= 800
WITH collect(e.employeeId) AS v RETURN 'v501_to_v800' AS k, v;
OPTIONAL MATCH (:Employee)-[r]->() WHERE startNode(r).employeeId =~ 'V[0-9]{3}'
  AND toInteger(substring(startNode(r).employeeId, 1)) <= 200
WITH count(r) AS v RETURN 'demo_relationships' AS k, v;
MATCH (p:Project) WITH count(p) AS v RETURN 'projects' AS k, v;
