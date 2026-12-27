# EKS 공용 리소스

EKS 클러스터의 대상 네임스페이스에 배포하는 공용 리소스입니다.

| 파일 | 리소스 |
|---|---|
| `ingress.yaml` | 백엔드 Ingress (`jevra.example.com`의 `/api`, `/health`, 앱 딥링크 중계 `/auth/slack/callback`·`/open` → `backend:8080`) |
| `swagger-ingress.yaml` | Swagger 전용 Ingress (`/swagger-ui.html`, `/swagger-ui`, `/v3/api-docs` → `backend:8080`, 인증은 BE `SWAGGER_AUTH_ENABLED=true`로 처리) |
| `landing-ingress.yaml` | 랜딩 페이지 Ingress (`jevra.example.com`의 `/` → `landing:80`, 현재 `LANDING_AUTH_ENABLED=false` 공개 상태) |
| `neo4j.yaml` | Neo4j StatefulSet 및 Service (`neo4j`, `neo4j-headless`) |

## 배포 방식

`.github/workflows/deploy.yml`이 `base/`의 매니페스트를 `kubectl apply`로 적용합니다. (공개 아카이브 저장소에서는 `workflow_dispatch` 수동 실행으로 전환되어 있습니다.)

BE·AI·Landing의 Deployment와 Service는 여기서 관리하지 않습니다.
각 서비스의 매니페스트와 배포 워크플로우가 이미지 빌드부터 적용까지 담당합니다.

| 서비스 | 매니페스트 | 배포 워크플로우 |
|---|---|---|
| BE | `JevRA-Server/k8s/backend.yaml` | `JevRA-Server/.github/workflows/deploy.yml` |
| AI | `JevRA-AI/k8s/ai.yaml` | `JevRA-AI/.github/workflows/deploy.yml` |
| Landing | `JevRA-Infra-Public/landing/k8s/landing.yaml` | `JevRA-Infra-Public/.github/workflows/deploy-landing.yml` |

같은 리소스를 이 폴더에 다시 정의하지 않습니다.
Infra 배포가 앱의 이미지와 환경변수를 덮어쓰게 됩니다.

## 참고

- Ingress는 판교 캠퍼스 네트워크 IP에서만 접근을 허용합니다.
- 공용 Secret(`db-secret`, `team-tls` 등)은 포털에서 발급받거나 권한이 있는 `kubectl`로 직접 생성하며 Git에 커밋하지 않습니다.
- `swagger-ingress.yaml`은 별도 K8s Secret 없이 BE의 Spring Security HTTP Basic Auth(`SWAGGER_AUTH_ENABLED=true`, 기존 JevRA 계정 로그인)로 보호합니다. 반드시 BE에 `SWAGGER_AUTH_ENABLED=true`가 배포된 상태에서 노출하세요. 비활성화 시 이 파일을 제거하고 BE의 `SWAGGER_ENABLED`를 끕니다.
- `landing`은 현재 `LANDING_AUTH_ENABLED=false`로 공개 상태입니다(캠퍼스 IP 화이트리스트 유지). 다시 보호할 때는 `landing/k8s/landing.yaml`의 `LANDING_AUTH_ENABLED`를 `"true"`로 바꾸면 NGINX `auth_request`로 `backend:8080/swagger-ui/index.html`에 Basic Auth 검증을 위임합니다(기존 JevRA 계정 로그인, 성공만 60초 메모리 캐시, BE Swagger가 꺼지면 fail-closed).

## 설정 확인

```bash
kubectl apply --dry-run=client -f base/
```
