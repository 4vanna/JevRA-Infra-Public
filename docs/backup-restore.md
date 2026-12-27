# 로컬 파일·DB 백업 및 복구

## 적용 범위와 실행 상태

- 대상: `compose.yaml` + `compose.apps.yaml`의 로컬 환경
- PostgreSQL: pgvector/pgvector:0.8.7-pg17-bookworm
- Neo4j: neo4j:5.26.32, 사용자 데이터베이스 `neo4j`
- 원본 파일: `original_files` 볼륨의 `/app/data/profile-files` (BE)
- 이 문서는 절차를 작성한 상태입니다. 백업 생성 및 복구 실행 검증은 아직 수행하지 않았습니다.
- `/health` 성공은 DB·파일 복구 성공의 증거가 아닙니다.

PostgreSQL은 pg_dump/pg_restore를 사용하고 Neo4j는 중지 상태에서
neo4j-admin database dump/load를 사용합니다.
DB가 실행 중인 데이터 디렉터리를 tar로 복사하지 않습니다.

## 준비

명령은 Infra 저장소 루트의 같은 터미널에서 순서대로 실행합니다.
각 단계가 실패하면 다음 단계로 진행하지 않고 오류를 해결합니다.

```bash
function jevra_compose() {
  docker compose -f compose.yaml -f compose.apps.yaml "$@"
}
jevra_compose config --quiet
jevra_compose ps
```

두 DB가 실행 중이어야 합니다. PostgreSQL이 중지된 경우 먼저
`jevra_compose up -d postgres`로 실행하고 healthy 상태를 확인합니다.

백업 폴더는 Git 저장소 밖에 생성합니다.
시간이 다른 백업을 섞지 않도록 한 폴더에 파일·두 DB의 백업을 함께 보관합니다.

```bash
umask 077
backup_stamp=$(date +%Y%m%d-%H%M%S)
backup_dir="$(dirname "$PWD")/jevra-local-backups/$backup_stamp"
mkdir -p "$backup_dir"
printf '백업 폴더: %s\n' "$backup_dir"
```

백업에는 원본 파일과 DB 데이터가 들어 있습니다. Git에 추가하지 않습니다.
이 로컬 사본은 같은 컴퓨터의 장애까지 대비하지 못하므로, 중요한 데이터의
백업은 별도의 접근 제한된 저장소에도 보관해야 합니다.

## 백업

### 1. 쓰기 중지

업로드·작업 처리가 끝난 것을 확인한 뒤 BE·AI를 중지합니다.
외부 DB 도구·다른 프로세스에서도 백업 종료까지 데이터를 변경하지 않습니다.
Neo4j는 오프라인 dump를 위해 서버도 중지합니다.

```bash
jevra_compose stop backend ai neo4j
```

### 2. 원본 파일

기존 BE 이미지의 임시 컨테이너에 같은 볼륨을 연결하여 압축합니다.
`--no-deps`로 다른 서비스를 시작하지 않으며, 앱 서버도 실행하지 않습니다.

```bash
jevra_compose run --rm --no-deps -T --entrypoint sh backend \
  -c 'mkdir -p /app/data/profile-files && tar -czpf - -C /app/data/profile-files .' \
  > "$backup_dir/originals.tar.gz.partial" &&
mv "$backup_dir/originals.tar.gz.partial" "$backup_dir/originals.tar.gz"
```

### 3. PostgreSQL

실행 중인 PostgreSQL에서 custom 형식으로 스키마·데이터를 덤프합니다.
비밀번호를 명령이나 출력에 표시하지 않고, 컨테이너의 설정을 사용합니다.

```bash
jevra_compose exec -T postgres sh -c \
  'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' \
  > "$backup_dir/postgres.dump.partial" &&
mv "$backup_dir/postgres.dump.partial" "$backup_dir/postgres.dump"
```

pg_dump는 한 데이터베이스를 대상으로 합니다. 클러스터 전체의 역할·권한
정의까지 보관하는 절차는 아닙니다. 현재 Compose의 계정은 별도로 유지합니다.

### 4. Neo4j

중지한 서비스와 동일한 이미지·데이터 볼륨으로 임시 컨테이너를 실행합니다.
dump 출력은 파일로 저장하고 TTY를 할당하지 않습니다.

```bash
jevra_compose run --rm --no-deps -T --entrypoint neo4j-admin neo4j \
  database dump neo4j --to-stdout \
  > "$backup_dir/neo4j.dump.partial" &&
mv "$backup_dir/neo4j.dump.partial" "$backup_dir/neo4j.dump"
```

이 dump의 대상은 사용자 데이터베이스 `neo4j`입니다.
`system` 데이터베이스, 인증정보, 플러그인, 설정 파일을 포함한
전체 인스턴스 백업은 아닙니다. 기존 인증 상태를 유지하는 로컬 복구를 기준으로 합니다.
새 환경 이전 시 계정·권한과 설정을 별도로 구성해야 합니다.

### 5. 백업 형식 및 파일 확인

```bash
test -s "$backup_dir/originals.tar.gz" &&
test -s "$backup_dir/postgres.dump" &&
test -s "$backup_dir/neo4j.dump"

tar -tzf "$backup_dir/originals.tar.gz"

jevra_compose exec -T postgres pg_restore --list \
  < "$backup_dir/postgres.dump"

jevra_compose run --rm --no-deps -T --entrypoint neo4j-admin neo4j \
  database load neo4j --from-stdin --info \
  < "$backup_dir/neo4j.dump"
```

모든 명령이 성공한 후 체크섬을 기록합니다.

```bash
(
  cd "$backup_dir" &&
  shasum -a 256 originals.tar.gz postgres.dump neo4j.dump > SHA256SUMS
)
```

파일 목록·덤프 정보·체크섬 확인은 복구 테스트를 대신하지 않습니다.
오류가 없으면 서비스를 다시 시작합니다.

```bash
jevra_compose up -d neo4j backend ai
jevra_compose ps
```

## 복구

**아래는 기존 PostgreSQL DB와 Neo4j 사용자 DB를 백업 시점으로 교체하는 절차입니다.**
기존 원본 파일 중 이름이 같은 파일도 덮어씁니다.
실수로 실행하지 않도록 백업 생성과 분리하여 필요할 때만 진행합니다.
먼저 현재 상태를 별도 폴더에 백업하고 복구할 백업 시각을 확인합니다.

### 1. 백업 선택 및 무결성 확인

새 터미널이면 위의 `jevra_compose` 함수부터 정의합니다.
아래 경로의 날짜 부분은 복구하려는 백업 폴더로 바꿉니다.

```bash
backup_dir="$(dirname "$PWD")/jevra-local-backups/백업폴더명"
(
  cd "$backup_dir" &&
  shasum -a 256 -c SHA256SUMS
)
```

세 파일 모두 OK일 때만 진행합니다.
백업 때와 동일한 Compose·이미지 버전 및 PostgreSQL 확장(pgvector)을 사용합니다.

### 2. 쓰기 중지

```bash
jevra_compose stop backend ai neo4j
```

PostgreSQL은 실행 중이어야 합니다.
다른 프로그램의 DB 연결과 쓰기도 중단합니다.

### 3. 원본 파일 복원

```bash
jevra_compose run --rm --no-deps -T --entrypoint sh backend \
  -c 'mkdir -p /app/data/profile-files && tar -xzpf - -C /app/data/profile-files' \
  < "$backup_dir/originals.tar.gz"
```

이 명령은 같은 이름의 파일을 복원하지만, 백업 이후 추가된 다른 파일은
삭제하지 않습니다. 파일 목록까지 백업 시점과 정확히 같아야 한다면 빈 복구용
볼륨에 먼저 풀어 검증하고 전환합니다. 기존 파일을 임의로 삭제하지 않습니다.

### 4. PostgreSQL 복원

**현재 POSTGRES_DB의 DB를 삭제하고 다시 생성합니다.**
외부 클라이언트 연결을 중단한 상태에서 진행합니다.
다른 DB의 데이터는 이 명령의 대상이 아닙니다.

```bash
jevra_compose exec -T postgres sh -c \
  'dropdb -U "$POSTGRES_USER" --if-exists --force "$POSTGRES_DB" &&
   createdb -U "$POSTGRES_USER" -T template0 "$POSTGRES_DB"'
```

성공 후 아카이브를 복원합니다.

```bash
jevra_compose exec -T postgres sh -c \
  'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --no-owner --no-privileges --exit-on-error --single-transaction' \
  < "$backup_dir/postgres.dump"
```

현재 Compose 계정으로 복원하며 별도 사용자 소유권·ACL은 복원하지 않습니다.
복원 실패 시 앱을 재개하지 않고 오류를 해결한 뒤 빈 DB부터 다시 복원합니다.

### 5. Neo4j 복원

Neo4j가 중지된 상태에서 기존 사용자 DB를 교체합니다.

```bash
jevra_compose run --rm --no-deps -T --entrypoint neo4j-admin neo4j \
  database load neo4j --from-stdin --overwrite-destination=true \
  < "$backup_dir/neo4j.dump"
```

### 6. DB 시작 및 데이터 확인

```bash
jevra_compose up -d postgres neo4j
jevra_compose ps
jevra_compose logs --tail=100 postgres neo4j
```

DB가 준비된 후 앱을 재개하기 전에 다음을 확인합니다.

| 대상 | 확인 내용 |
|---|---|
| 파일 | 테스트 파일 내용·해시 일치, 중요 파일 목록 확인 |
| PostgreSQL | psql로 테이블·주요 행 수·기준 레코드 확인, pgvector 확장 확인 |
| Neo4j | Browser 또는 cypher-shell로 로그인, 주요 노드·관계 수와 기준 데이터 확인 |

PostgreSQL 기본 조회 예시:

```bash
jevra_compose exec -T postgres sh -c \
  'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "\\dt" -c "SELECT extname, extversion FROM pg_extension;"'
```

Neo4j Browser(`http://localhost:7474`)에서 기존 계정으로 접속하여 실행합니다.

```cypher
MATCH (n) RETURN count(n) AS node_count;
MATCH ()-[r]->() RETURN count(r) AS relationship_count;
```

백업 전 같은 조회 결과를 기록해 두고 비교합니다.
빈 DB의 0건 확인만으로 서비스 데이터가 복구되었다고 판단하지 않습니다.

이상이 없으면 앱을 재개합니다.

```bash
jevra_compose up -d backend ai
curl http://localhost:8081/health
curl http://localhost:8002/health
```

파일 읽기·AI 쓰기 차단도 다시 확인합니다.
기능 API가 구현된 이후에는 업로드·조회 시나리오를 추가 검증합니다.

## 검증 기록

절차 작성과 실행 검증을 구분합니다.
실행 후 아래 표를 채우고 PR에 결과를 연결합니다.

| 항목 | 현재 상태 |
|---|---|
| 백업·복구 절차 작성 | 완료 |
| 원본 파일 압축 백업 생성·목록 확인 | 미실행 |
| PostgreSQL dump 생성·목록 확인 | 미실행 |
| Neo4j dump 생성·정보 확인 | 미실행 |
| 세 백업 파일 체크섬 확인 | 미실행 |
| 별도 테스트 환경에서 복구 후 기준 데이터 비교 | 미실행 |

실행 시각, 코드 커밋, 이미지 버전, 백업 폴더명, 명령 성공 여부,
파일 해시·테이블 행 수·노드/관계 수 비교 결과를 기록합니다.
비밀번호와 원본 파일 내용은 PR이나 로그에 붙이지 않습니다.

## 참고 자료

- [PostgreSQL 17 pg_dump](https://www.postgresql.org/docs/17/app-pgdump.html)
- [PostgreSQL 17 pg_restore](https://www.postgresql.org/docs/17/app-pgrestore.html)
- [Neo4j Docker offline dump/load](https://neo4j.com/docs/operations-manual/current/docker/dump-load/)
- [Neo4j database dump](https://neo4j.com/docs/operations-manual/current/backup-restore/offline-backup/)
- [Neo4j database load](https://neo4j.com/docs/operations-manual/current/backup-restore/restore-dump/)

Neo4j 공식 웹 문서는 최신 버전으로 연결될 수 있습니다.
실행 대상은 Compose에 고정한 5.26.32이며, 옵션 불일치가 있으면
동일 이미지의 `neo4j-admin database dump --help` 및
`neo4j-admin database load --help`로 확인한 뒤 진행합니다.
