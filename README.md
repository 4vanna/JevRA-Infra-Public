<div align="center">

<img width="160" alt="JevRA 로고" src="landing/src/assets/logo.png" />

# JevRA Infra (Public)

`네 개의 서비스를 하나의 클러스터에서, 같은 규칙으로 배포하다`

[![Kubernetes](https://img.shields.io/badge/Kubernetes-EKS-326CE5?logo=kubernetes&logoColor=white)](https://aws.amazon.com/eks/)
[![Neo4j](https://img.shields.io/badge/Neo4j-5.26-4581C3?logo=neo4j&logoColor=white)](https://neo4j.com/)
[![NGINX](https://img.shields.io/badge/NGINX-Ingress-009639?logo=nginx&logoColor=white)](https://kubernetes.github.io/ingress-nginx/)
[![GitHub Actions](https://img.shields.io/badge/GitHub_Actions-CI%2FCD-2088FF?logo=githubactions&logoColor=white)](https://github.com/features/actions)
[![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)](https://docs.docker.com/compose/)

[⚙️ 백엔드](https://github.com/4vanna/JevRA-Server) · [🤖 AI](https://github.com/4vanna/JevRA-AI) · [📂 프론트엔드](https://github.com/4vanna/JevRA-Client) · [🕸️ Neo4j 시드](#neo4j-단독-그래프-체험-단독-cypher-시드) · [☸️ EKS 공용 리소스](base/README.md) · [💾 백업·복구](docs/backup-restore.md)

</div>

<br />

## 프로젝트 소개

JevRA의 **운영 배포(EKS), 풀스택 로컬 실행 환경(Docker Compose), 단독 Neo4j Public Cypher 시드**를 공개 아카이브 형태로 제공하는 인프라 저장소입니다.

> **공개 저장소 안내 (PIPC 기준)**
> 운영 당시 사내 식별자·팀원 정보·실행 로그가 포함된 원본 `JevRA-Infra` 저장소는 비공개로 유지하며, 민감 설정을 템플릿화하고 **100% 자체 생성 합성 데이터 기반 단독 Neo4j 시드**를 통합한 클린 공개본으로 발행했습니다. 모든 운영 배포·배치 워크플로(`deploy.yml` · `deploy-landing.yml` · `morning-slack.yml`)는 수동 실행(`workflow_dispatch`)으로 전환되어 있습니다.

| 문제 | 해결 |
| --- | --- |
| 저장소 4개가 각자 배포하면 공용 리소스(Ingress·DB)를 서로 덮어씀 | 공용 리소스는 **Infra `base/`**, 앱 Deployment는 **각 저장소**가 관리 |
| 운영 클러스터는 캠퍼스망 밖에서 접근 불가 | 캠퍼스 **self-hosted runner + GitHub OIDC**로 배포 (AWS 키 저장 없음) |
| Pod에 `kubectl exec` 권한이 없어 운영 DB 점검이 어려움 | 일회용 **Job**으로 읽기 전용 쿼리 실행 → 결과를 Actions Summary에 출력 |
| 앱 4개와 DB 2개를 로컬에서 함께 띄우기 번거로움 | `compose.yaml`(DB) + `compose.apps.yaml`(앱)로 **한 번에 실행** |

| 저장소 | 담당 |
| --- | --- |
| **JevRA Infra Public (이 저장소)** | Ingress · Neo4j · 랜딩 페이지 · 운영 점검·데이터 재적재 · 풀스택 Compose · 단독 Neo4j Cypher 시드 |
| [백엔드](https://github.com/4vanna/JevRA-Server) | API · 권한 · RDS·Neo4j 저장 (`k8s/backend.yaml`로 직접 배포) |
| [AI](https://github.com/4vanna/JevRA-AI) | 정규화 · 챗봇 (`k8s/ai.yaml`로 직접 배포, 외부 노출 없음) |
| [프론트엔드](https://github.com/4vanna/JevRA-Client) | Electron 앱 화면 |

<br />

## 운영 구성

EKS 클러스터 · 대상 네임스페이스 · 도메인 예시 `jevra.example.com`

```text
           캠퍼스망 IP만 허용 (whitelist-source-range) · TLS(team-tls)
                              │
                    public-nginx Ingress
       ┌──────────────────────┼─────────────────────────┐
       │ /                    │ /api · /health          │ /swagger-ui · /v3/api-docs
       │                      │ /auth/slack/callback    │ (BE Basic Auth)
       ▼                      │ /open                   │
   landing:80                 ▼                         ▼
   (공개 · Basic Auth OFF) backend:8080 ◀───────────────┘
                              │
                ┌─────────────┼──────────────┬──────────────┐
                ▼             ▼              ▼              ▼
            ai:8000       neo4j:7687      RDS(PostgreSQL)   S3 (경력 원본)
          (ClusterIP)   (StatefulSet)    rds-credentials
```

| 리소스 | 관리 위치 | 배포 |
| --- | --- | --- |
| Ingress 3개 (backend · swagger · landing) | [`base/`](base/) | `main` 머지 → [`deploy.yml`](.github/workflows/deploy.yml) |
| Neo4j StatefulSet · Service | [`base/neo4j.yaml`](base/neo4j.yaml) | 위와 같음 |
| 랜딩 페이지 | [`landing/`](landing/) | `main`의 `landing/**` 변경 → [`deploy-landing.yml`](.github/workflows/deploy-landing.yml) (ECR) |
| 백엔드 · AI | 각 저장소 `k8s/` | 각 저장소 워크플로 |
| Secret (`db-secret` · `rds-credentials` · `team-tls` 등) | 클러스터에만 존재 | Git에 커밋하지 않음 |

<br />

## 핵심 구성

### 1. 공용 리소스 배포 (`base/`)

`main`에 머지되면 배포 runner가 GitHub OIDC(`${{ vars.AWS_DEPLOY_ROLE_ARN }}`)로 역할을 맡아 `base/`를 `kubectl apply` 합니다.

```text
checkout → AWS OIDC → update-kubeconfig → 현재 StatefulSet·PVC 기록 → apply base/ → Neo4j rollout 대기
```

| 항목 | 내용 |
| --- | --- |
| 동시 실행 | `concurrency: deploy-infra` 로 배포 1개씩 |
| 덮어쓰기 방지 | BE·AI·Landing Deployment는 `base/`에 두지 않음 (앱 이미지·환경 변수 보호) |
| 확인 | `kubectl apply --dry-run=client -f base/` |

관련 문서: [EKS 공용 리소스](base/README.md)

### 2. Ingress · 접근 제어

| Ingress | 경로 | 대상 | 보호 |
| --- | --- | --- | --- |
| `backend` | `/api` · `/health` · `/auth/slack/callback` · `/open` | `backend:8080` | 캠퍼스 IP · TLS |
| `backend-swagger` | `/swagger-ui.html` · `/swagger-ui` · `/v3/api-docs` | `backend:8080` | + BE HTTP Basic Auth (`SWAGGER_AUTH_ENABLED=true`) |
| `landing` | `/` | `landing:80` | 캠퍼스 IP · TLS (`LANDING_AUTH_ENABLED=false`, 필요 시 Basic Auth 재활성화 가능) |

- 업로드 한도 `proxy-body-size: 2m` (경력 MD 파일 1MiB · 요청 2MB)
- 챗봇 응답 시간: 앱 90초 ≤ BE 90초 < Ingress **120초** (`proxy-read-timeout`)
- AI·Neo4j는 Ingress 경로 없음 (클러스터 내부 전용)

관련 구현: [backend](base/ingress.yaml) · [swagger](base/swagger-ingress.yaml) · [landing](base/landing-ingress.yaml)

### 3. Neo4j (StatefulSet)

| 항목 | 내용 |
| --- | --- |
| 이미지 | `neo4j:5.26.32` (로컬 Compose와 동일) |
| 저장소 | PVC `data-neo4j-0` · gp3 5Gi |
| 메모리 | heap 256m~512m · pagecache 256m · limit 1536Mi |
| 비밀번호 | `db-secret`의 `NEO4J_PASSWORD` |
| 상태 확인 | bolt 포트 TCP (startup 최대 5분) |

### 4. 랜딩 페이지 (`landing/`)

Vue 3 + Vite 정적 페이지를 NGINX 이미지로 만들어 ECR(`<ECR_REPOSITORY>:landing-<sha>`)에 올리고 배포합니다.

| 항목 | 내용 |
| --- | --- |
| 현재 상태 | `LANDING_AUTH_ENABLED=false` (캠퍼스 IP 화이트리스트 내 공개) |
| 선택 인증 | [`landing/k8s/landing.yaml`](landing/k8s/landing.yaml)의 `LANDING_AUTH_ENABLED`를 `"true"`로 켜면 JevRA 계정 Basic Auth를 `backend:8080/swagger-ui/index.html`로 검증 |
| 캐시 (인증 ON 시) | 인증 성공만 60초 · 메모리(tmpfs)에만 보관 |
| 실패 시 (인증 ON 시) | BE Swagger가 꺼지면 랜딩도 차단 (fail-closed) |

### 5. 운영 점검 · 데이터 재적재 (수동 실행)

| 워크플로 | 하는 일 |
| --- | --- |
| [RDS PostgreSQL check](.github/workflows/rds-check.yml) | 읽기 전용 SQL 실행 (기본 [`scripts/rds-check.sql`](scripts/rds-check.sql)) → Summary 출력 |
| [Neo4j load check](.github/workflows/neo4j-check.yml) | 그래프 적재 상태 집계 ([`scripts/neo4j-check.cypher`](scripts/neo4j-check.cypher)) |
| [Demo profile reload](.github/workflows/demo-reload.yml) | 가상 프로필 재적재 (dry-run → apply, 확인 문구 입력 필요) · [절차](scripts/demo-reload/README.md) |

### 6. 협업 자동화

| 워크플로 | 하는 일 |
| --- | --- |
| [Jira - Create issue](.github/workflows/jira-create-issue.yml) · [Close issue](.github/workflows/jira-close-issue.yml) | 이슈 생성 시 Jira 티켓·브랜치 생성, 닫으면 Jira 완료 |
| [Morning development briefing](.github/workflows/morning-slack.yml) | 평일 09시 담당자별 Slack DM (WBS · Jira · PR 요약) · [설정](docs/morning-slack/README.md) |

<br />

## 기술적으로 신경 쓴 부분

<details>
<summary><b>[배포 경계] 공용 리소스와 앱 리소스 분리</b></summary>
<br />

| | 내용 |
| --- | --- |
| 문제 | Infra가 앱 Deployment까지 apply하면 각 저장소가 배포한 이미지 태그·환경 변수를 덮어씀 |
| 해결 | `base/`에는 Ingress·Neo4j만 · 랜딩도 `base/` 밖 `landing/k8s/`에 두고 이미지 주소는 배포 때 치환 |
| 결과 | 저장소마다 자기 리소스만 배포 · Infra 배포가 앱 버전을 되돌리지 않음 |

</details>

<details>
<summary><b>[데이터 보존] Neo4j StatefulSet 변경 금지 필드</b></summary>
<br />

| | 내용 |
| --- | --- |
| 문제 | `volumeClaimTemplates`는 생성 후 바꿀 수 없음 · 바뀌면 apply 실패 또는 새 PVC로 데이터 유실 위험 |
| 해결 | 최초 배포와 한 글자도 다르지 않게 유지 (파일에 주석) · 배포 전 현재 템플릿·PVC를 로그에 기록 |
| 확인 | 배포 후 `rollout status statefulset/neo4j` 대기 |

</details>

<details>
<summary><b>[보안] 키 없는 배포 · 최소 노출</b></summary>
<br />

| | 내용 |
| --- | --- |
| 배포 인증 | GitHub OIDC → Repository Variable `AWS_DEPLOY_ROLE_ARN` (장기 AWS 키를 Secret에 두지 않음) |
| 외부 노출 | 캠퍼스 IP만 허용 · AI·Neo4j는 ClusterIP · RDS는 프라이빗 |
| Swagger | 별도 Secret 없이 기존 JevRA 계정 Basic Auth (랜딩은 `LANDING_AUTH_ENABLED=false` 공개, 필요 시 재활성화 가능) |
| Secret | 클러스터에서만 생성 · `.env` · `.env.k8s`는 `.gitignore` |

</details>

<details>
<summary><b>[운영 점검] exec 권한 없이 운영 DB 확인</b></summary>
<br />

| | 내용 |
| --- | --- |
| 문제 | 로컬에서 프라이빗 RDS에 붙을 수 없고, Pod에 `kubectl exec` 권한도 없음 |
| 해결 | 앱과 같은 Secret을 마운트한 **일회용 Job**에서 읽기 전용 쿼리 → 로그를 Summary로 → Job·ConfigMap 삭제 |
| 재적재 | dry-run은 같은 SQL을 실행 후 ROLLBACK · apply는 확인 문구(`RELOAD-V001-V500`)가 있어야 실행 |

</details>

<details>
<summary><b>[로컬 검증] Compose 실행 · 원본 파일 권한 · 백업 복구</b></summary>
<br />

| 검증 | 결과 |
| --- | --- |
| 통합 실행 | FE·BE·AI + PostgreSQL·Neo4j 기동 · BE·AI `/health` 정상 |
| 데이터 보존 | DB·앱 컨테이너 재생성 후 테스트 데이터·공유 파일 유지 |
| 원본 파일 권한 | BE 쓰기 가능 · AI 읽기 전용 · FE에는 연결 안 함 |
| 직접 접근 차단 | FE·BE·AI의 원본 경로 9개 URL 요청 → 파일 내용 노출 없음 |
| 백업·복구 (2026-11-13) | 원본 파일 · PostgreSQL · Neo4j를 별도 볼륨에 복구 → 내용 일치 |

| 한계 | 내용 |
| --- | --- |
| Neo4j 관계 | 테스트 데이터에 관계가 없어 관계 복구는 검증 안 함 |
| 백업 위치 | 로컬 보관 · 운영 시 별도 저장 위치 필요 |

관련 문서: [백업·복구 절차](docs/backup-restore.md)

</details>

<br />

## 기술 스택

| 구분 | 기술 |
| --- | --- |
| Platform | AWS EKS · Amazon RDS (PostgreSQL) · Amazon S3 · Amazon ECR |
| Kubernetes | Ingress (public-nginx) · StatefulSet · Job · ConfigMap · Secret |
| Database | Neo4j 5.26 · PostgreSQL 17 + pgvector (로컬) |
| Landing | Vue 3 · Vite · TypeScript · NGINX (`auth_request`) |
| CI/CD | GitHub Actions (self-hosted runner `campus-deploy`) · AWS OIDC · Docker |
| Local | Docker Compose |
| Collaboration | Jira 연동 · Slack 아침 알림 (Node.js) |

<br />

## 폴더 구조

```text
JevRA-Infra-Public/
├─ base/                    # EKS 공용 리소스 (수동 deploy.yml 적용)
│  ├─ ingress.yaml          # backend Ingress
│  ├─ swagger-ingress.yaml  # Swagger Ingress
│  ├─ landing-ingress.yaml  # 랜딩 Ingress
│  └─ neo4j.yaml            # Neo4j StatefulSet · Service
├─ landing/                 # 랜딩 페이지 (Vue + NGINX) · k8s/landing.yaml
├─ scripts/
│  ├─ generate_public_cypher.py # Public 데모용 Neo4j 단독 Cypher 시드 생성기
│  ├─ seed-public-neo4j.cypher  # Neo4j 단독 실행용 합성 그래프 시드 (50명, 정식 앱 스키마)
│  ├─ rds-check.sql             # RDS 읽기 전용 점검
│  ├─ neo4j-check.cypher        # Neo4j 적재 점검
│  ├─ demo-reload/              # 가상 프로필 재적재
│  └─ notifications/            # Slack 아침 알림 및 단위 테스트
├─ queries/
│  └─ demo-queries.cypher   # Neo4j Browser 탐색용 데모 Cypher 쿼리 모음
├─ tests/
│  └─ test_generate_public_cypher.py # Cypher 시드 생성기 경계값·무결성 단위 테스트
├─ docs/                    # 백업·복구 · 아침 알림 설정
├─ postgres/init/           # 로컬 PostgreSQL 초기화 (pgvector)
├─ jenkins/values.yaml      # Jenkins Helm 설정
├─ compose.yaml             # 로컬 DB (PostgreSQL · Neo4j)
├─ compose.apps.yaml        # 로컬 앱 (FE · BE · AI)
├─ requirements.txt         # Cypher 시드 재생성용 Python 의존성 (PyYAML)
├─ setup-cicd.sh            # runner PC 점검 · 배포 워크플로 생성
└─ .github/                 # 워크플로(수동 실행 전환) · 이슈·PR 템플릿 · Git 규칙
```

<br />

## Getting Started

### 로컬 실행 (Docker Compose)

Docker Compose가 있는 환경에서 네 저장소를 같은 상위 폴더에 둡니다. Linux에서는 아래 대소문자까지 일치해야 합니다.

```text
jevra/
├─ JevRA-Infra-Public/
├─ JevRA-Client/
├─ JevRA-Server/
└─ JevRA-AI/
```

**1. 로컬 접속 정보 설정**

```bash
cd JevRA-Infra-Public
cp -n .env.example .env
```

`.env`에 다음 값을 입력합니다. DB와 샘플은 로컬 전용 볼륨을 사용합니다.

| 변수 | 용도 |
| --- | --- |
| `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD` | PostgreSQL DB 이름, 사용자, 비밀번호 |
| `NEO4J_PASSWORD` | Neo4j 계정 `neo4j`의 비밀번호(8자 이상) |
| `JWT_SECRET` | BE 토큰 서명 키. 예를 들어 `openssl rand -hex 32`로 생성 |
| `ALLOWED_EMAIL_DOMAINS` | 가입 허용 도메인. 기본 `sk.com`, 여러 도메인은 쉼표로 구분 |
| `SAMPLE_HR_PASSWORD` | 선택. 최초 샘플 적재 때 생성할 `sample-hr@sk.com`의 비밀번호(8자 이상, UTF-8 최대 72바이트) |
| `CHATBOT_LLM_API_KEY` | 자연어 질문 해석용 OpenAI 키 |
| `TYPESAFE_API_KEY` | 새 경력 파일의 Jev 정규화 및 챗봇의 모델 판정 |
| `OPENAI_API_KEY` | Jev 호출 실패 시 대체 판정에 사용할 OpenAI 키 |
| `BE_STANDARDS_TOKEN` | 선택 사항. BE 표준·별칭을 가져올 때 AI와 BE가 공유하는 토큰. 비우면 AI 저장소의 표준 목록을 사용 |

샘플 적재와 경력 조회는 AI 키 없이 실행할 수 있습니다. 실제 자연어 질의와 새 경력의 모델 판정을 시험할 때는 해당 키를 입력하세요. `AI_NORMALIZE_MODE=mock`은 일반 업로드의 정규화 테스트에 고정 응답을 사용합니다. 이미 생성한 DB 계정의 비밀번호는 볼륨에 저장됩니다.

**2. DB 준비**

아래 명령은 Infra 폴더의 동일한 셸에서 실행합니다.

```bash
dc() { docker compose -f compose.yaml -f compose.apps.yaml "$@"; }
dc config --quiet
dc build
dc up -d --wait postgres neo4j
```

**선택 · 빈 로컬 DB에서 직원 검색을 시연할 때만 실행합니다.** 계정과 경력이 이미 있는 환경에서는 바로 3단계로 이동하세요. 배치는 로컬 PostgreSQL의 샘플 허용 설정을 먼저 확인합니다.

```bash
dc run --rm --no-deps backend --spring.profiles.active=sample-load
```

Server 저장소의 가상 직원 10명과 녹화된 정규화 결과를 사용합니다. 실제 업로드 경로로 판정·확정 경력·그래프를 만들고 종료합니다. 빈 DB에서 직원 10명, 프로젝트 참여 23건, 보유 기술 67건이 생깁니다. 같은 명령을 다시 실행하면 기존 파일 10개를 확인합니다.

**3. 앱 실행 및 확인**

```bash
dc up -d --wait
curl -fsS http://localhost:8081/health
curl -fsS http://localhost:8002/health
```

브라우저에서 `http://localhost:3001`을 열어 이 환경에 등록한 계정으로 로그인합니다. 샘플을 적재했다면 `sample-hr@sk.com`과 1단계에서 정한 비밀번호를 사용합니다. FE는 브라우저에서 `http://localhost:8081`을 호출하고, AI의 검색 도구는 컨테이너 내부의 `http://backend:8080`에서 로그인 사용자의 권한으로 직원을 조회합니다.

### 접속 주소

| 서비스 | 로컬 주소 | 컨테이너 포트 |
| --- | --- | --- |
| FE | http://localhost:3001 | 80 |
| BE | http://localhost:8081/health | 8080 |
| AI | http://localhost:8002/health | 8000 |
| PostgreSQL | localhost:5432 | 5432 |
| Neo4j Browser · Bolt | http://localhost:7474 · bolt://localhost:7687 | 7474 · 7687 |

### 종료 · 데이터

```bash
docker compose -f compose.yaml -f compose.apps.yaml logs --tail=100 backend ai   # 로그
docker compose -f compose.yaml -f compose.apps.yaml down                         # 종료 (볼륨 유지)
```

| 볼륨 | 보관 대상 |
| --- | --- |
| `postgres_data` | PostgreSQL 데이터 |
| `neo4j_data` | Neo4j 데이터 |
| `original_files` | BE가 `/app/data/profile-files`에 저장한 원본 파일 |

- `down -v`는 볼륨까지 지우므로 데이터를 남길 때는 쓰지 않음
- 백업·복구: [docs/backup-restore.md](docs/backup-restore.md)

### Neo4j 단독 그래프 체험 (단독 Cypher 시드)

PostgreSQL·Spring Boot 없이 **Neo4j만 단독으로 JevRA 인재 지식 그래프를 바로 체험**할 수 있도록, 정식 앱 스키마(`Employee` · `Project` · `Client` · `Skill`, `PARTICIPATED_IN` · `HAS_SKILL` · `FOR_CLIENT` · `WORKED_WITH`)와 100% 호환되는 합성 데이터 50명(`V001`~`V050`) 시드를 제공합니다.

- **로컬 Docker Compose Neo4j 적재**:
  ```bash
  docker compose up -d --wait neo4j
  docker compose exec -T neo4j sh -c \
    'cypher-shell -u neo4j -p "$NEO4J_PASSWORD"' \
    < scripts/seed-public-neo4j.cypher
  ```
- **Neo4j AuraDB Free / Neo4j Browser 적재**: `scripts/seed-public-neo4j.cypher` 내용을 Browser에 붙여 실행하거나 `cypher-shell -a <NEO4J_URI> -u neo4j -p <PASSWORD> -f scripts/seed-public-neo4j.cypher`로 적재합니다. (모든 구문이 `MERGE` 기반 멱등 실행)
- **시드 재생성 및 검증 테스트**:
  ```bash
  python3 -m venv .venv && source .venv/bin/activate && pip install -r requirements.txt
  python3 scripts/generate_public_cypher.py --ai-dir ../JevRA-AI --count 50 --out scripts/seed-public-neo4j.cypher
  python3 -m unittest discover -s tests -t .
  ```
- **탐색 쿼리 예시** (전체 모음: [queries/demo-queries.cypher](queries/demo-queries.cypher)):
  ```cypher
  // 1) 프로젝트 협업 네트워크 (30일 이상 공동 수행)
  MATCH (a:Employee)-[r:WORKED_WITH]-(b:Employee)
  RETURN a, r, b LIMIT 50;

  // 2) 특정 보유기술(예: Java/Docker) 숙련자 및 참여 프로젝트·고객사
  MATCH (e:Employee)-[hs:HAS_SKILL]->(s:Skill)
  WHERE toLower(s.name) CONTAINS 'docker'
  OPTIONAL MATCH (e)-[p:PARTICIPATED_IN]->(proj:Project)-[:FOR_CLIENT]->(c:Client)
  RETURN e, hs, s, p, proj, c LIMIT 50;
  ```

### 운영 확인 (클러스터 권한 필요)

```bash
kubectl apply --dry-run=client -f base/                     # 매니페스트 검사
kubectl -n <namespace> get deploy,sts,svc,ingress,pods      # 배포 상태
kubectl -n <namespace> rollout status statefulset/neo4j
```

<br />

## Team JevRA

| 담당 | 내용 |
| --- | --- |
| 인프라 | EKS 공용 리소스 · Ingress · Neo4j · 배포 워크플로 |
| 운영 | RDS·Neo4j 점검 · 가상 프로필 재적재 · 백업·복구 |
| 협업 | Jira 연동 · Slack 아침 알림 |

<!-- 팀원 이름·역할·개발 기간은 확인된 정보로 추가합니다. -->

| 문서 | 링크 |
| --- | --- |
| 배포 | [EKS 공용 리소스](base/README.md) |
| 운영 | [가상 프로필 재적재](scripts/demo-reload/README.md) · [백업·복구](docs/backup-restore.md) |
| 협업 | [Git 규칙](.github/GIT_FLOW.md) · [아침 알림](docs/morning-slack/README.md) |
