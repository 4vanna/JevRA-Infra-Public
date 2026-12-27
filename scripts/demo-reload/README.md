# 가상 프로필 재적재 (demo-reload)

운영 네임스페이스의 가상 프로필 V001~V200을 지우고 JevRA-AI `data/template/`의 500명(V001~V500)으로 다시 적재합니다.
V201~V500을 쓰던 실제 계정은 사번에 300을 더한 번호(V201 → V501)로 옮겨 계정·구성원 데이터를 그대로 둡니다.

| 파일 | 하는 일 |
| --- | --- |
| `.github/workflows/demo-reload.yml` | 수동 실행 워크플로. RDS·Neo4j·S3 정리 |
| `reset.sql` | RDS 한 트랜잭션: 실제 계정 이동 → V201~V500 예약 → V001~V200 경력 파일·판정·확정 경력 삭제 |
| `neo4j-apply.cypher` | 실제 계정 노드 이동 → V001~V200 노드 삭제 → 고아 프로젝트·고객사·기술 정리 |
| `neo4j-check.cypher` | 읽기 전용 집계 (dry-run, 적용 뒤 확인) |
| `run-job.sh` | 일회용 Job 실행·대기·로그 저장 |
| `names.sql` · `names.cypher` | V201~V500 가짜 이름 300개를 RDS·Neo4j에 채움 (이름이 사번 그대로인 것만) |
| `seed_demo.py` | 캠퍼스망에서 HR 계정으로 업로드 → AI 정규화 대기 → 정답지로 검토 확정 → 반영 확인 |

## 준비

- JevRA-AI `main`에 경력 기반 500명 데이터와 전처리·정규화 수정(JevRA-AI #172, #174)이 배포돼 있어야 합니다.
- `seed_demo.py`는 운영 API에 접근할 수 있는 캠퍼스망에서 실행합니다. HR 역할 계정이 필요합니다.
- JevRA-AI 저장소를 옆에 둡니다 (`../JevRA-AI/data/template/profiles`, `gold_normalize.jsonl`).

## 순서

1. **dry-run**: Actions → Demo profile reload → Branch `main`, mode `dry-run`.
   RDS는 같은 SQL을 실행한 뒤 ROLLBACK 하고, Neo4j는 집계만, S3는 지울 키 수만 셉니다. Summary에서 다음을 확인합니다.
   - `1. 옮길 실제 계정`: 옮길 사번 목록이 실제 계정과 맞는지
   - `3. 지울 가상 프로필`: employees 200, files는 운영 가상 프로필 파일 수
   - `4. 적용 후`: `V201-V500 예약` 300, `V501+ 옮긴 실제 계정` 수
   - Neo4j `real_to_move`가 RDS의 옮길 목록 중 그래프에 있는 사번과 같고, `v501_to_v800`이 비어 있는지
2. **apply**: mode `apply`, confirm `RELOAD-V001-V500`. RDS COMMIT → Neo4j 정리 → S3 원본 삭제 순서입니다.
   이 시점부터 회원가입 자동 발급은 V501 다음 빈 번호부터 씁니다.
3. **적재**: 캠퍼스망에서 실행합니다. 500명 기준 2시간 이상 걸립니다. 중간에 끊겨도 같은 명령을 다시 실행하면 이어서 처리합니다.

   ```bash
   HR_PASSWORD=... python3 scripts/demo-reload/seed_demo.py \
     --base https://api.example.com --hr-email <HR 계정>@sk.com \
     --profiles ../JevRA-AI/data/template/profiles \
     --gold ../JevRA-AI/data/template/gold_normalize.jsonl \
     --from 1 --to 500
   ```

4. **확인**: `seed_demo.py --phase verify`로 500명이 모두 `COMPLETED`·`SYNCED`인지 보고, `dry-run`을 다시 실행해 Neo4j `employees_total`과 `v501_to_v800`을 확인합니다.
   RDS 단계는 이미 적용됐다며 멈추는 것이 정상입니다.
5. **이름**: mode `names`, confirm `RELOAD-V001-V500`. V201~V500 표시명과 Neo4j 이름을 가짜 이름으로 채웁니다. 다시 실행해도 결과가 같습니다.
   이름을 채운 뒤에는 `dry-run`·`apply`가 RDS 안전장치(옮길 사번 V501~ 사용 중)에서 멈춥니다. 다시 재적재하려면 새 스크립트가 필요합니다.

## 실패했을 때

- **RDS 단계 실패**: 트랜잭션이 ROLLBACK 되어 아무것도 바뀌지 않습니다. 원인을 고친 뒤 다시 `apply` 합니다.
- **이미 적용됨**: `reset.sql`은 V201~V500 예약 행(표시명 = 사번, 계정 없음)이 있으면 스스로 멈춥니다. 두 번 실행해도 가상 프로필을 실제 계정으로 옮기지 않습니다.
- **Neo4j 단계 실패**: RDS는 이미 COMMIT 됐습니다. `neo4j-apply.cypher`만 다시 실행해야 하며, V001~V200 노드를 지우므로 3. 적재 전에만 합니다.
- **S3 단계 실패**: DB와 그래프는 이미 맞춰져 있고, 남은 원본은 쓰이지 않습니다. 실행 결과의 `demo-reload-s3-keys` artifact(7일 보관)로 나중에 지울 수 있습니다.

## 참고

- AWS OIDC 배포 역할에 Job·ConfigMap 삭제 권한이 없을 경우 Job은 `ttlSecondsAfterFinished`로 지워지고, `demo-reload-<run_id>-*` ConfigMap은 남습니다.
- 표준 마스터·SEED 별칭·팀은 건드리지 않습니다. 가상 프로필 구성원 행과 계정(V001~V200)은 남기고 경력만 지웁니다.
- 새 가상 프로필 V201~V500은 로그인 계정이 없습니다. 이름은 5. 이름 단계에서 채웁니다.
