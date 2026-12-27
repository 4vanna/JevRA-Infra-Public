# AI 서버 이미지 빌드와 자동 배포

`develop` 반영 → Docker 이미지 빌드 → 컨테이너 `/health` 검사 → Harbor 업로드 → Infra의 AI 이미지 태그 갱신 → Argo CD 동기화 순서로 진행한다.

배포 대상은 현재 Dockerfile이 실행하는 `main.py`의 FastAPI 기본 서버다. 정규화 코드의 API 연결, DB, 외부 모델 연동과 파일 저장소 구성은 별도 작업이다.

## GitHub Actions Secrets

AI 저장소 Settings → Secrets and variables → Actions에 다음 이름이 필요하다. Server 저장소의 Secret은 AI 저장소로 자동 공유되지 않는다.

| 이름 | 용도 |
|---|---|
| HARBOR_USERNAME | 프로젝트 이미지 push 계정 |
| HARBOR_PASSWORD | 해당 Harbor 비밀번호 또는 로봇 토큰 |
| MANIFEST_TOKEN | Infra 저장소 Contents 읽기/쓰기 권한 토큰 |

값을 코드, 문서 또는 Actions 로그에 기록하지 않는다. PR 검사에서는 Secrets를 사용하지 않는다.

## 첫 배포 순서

1. AI 빌드 워크플로 PR을 `develop`에 반영한다.
2. Build and Push AI 성공과 Harbor의 `<project>/ai:<커밋 SHA>` 생성을 확인한다.
3. Infra `base/kustomization.yaml`의 `images`에 같은 AI SHA 태그가 추가됐는지 확인한다. 첫 실행은 AI 리소스 등록 전에 태그만 추가할 수 있다.
4. Infra AI 배포 PR에 최신 `develop`을 반영한 뒤 렌더링 결과의 AI 이미지가 위 SHA와 같은지 확인하고 병합한다. AI 태그가 없는 상태에서 배포 PR을 병합하지 않는다.
5. 기존 Argo CD 앱 `<argocd-app>`이 `develop`의 `base/`를 읽고 Synced/Healthy가 되는지 확인한다.

이후 AI `develop` 반영마다 검사를 통과한 이미지가 같은 경로로 배포된다. Actions → Build and Push AI → Run workflow에서 `develop`을 선택하면 같은 커밋을 다시 실행할 수 있다.

Infra push 충돌 시 최신 `develop`을 읽고 AI 이미지 태그만 다시 변경해 최대 3번 push한다. 강제 push는 사용하지 않는다. 백엔드 Actions가 동시에 push하여 실패했다면 해당 백엔드 실행을 재실행한다.

## 확인 명령

```bash
kubectl kustomize base
kubectl --context <context> -n <namespace> rollout status deployment/ai --timeout=120s
kubectl --context <context> -n <namespace> get pods -l app=ai
kubectl --context <context> -n <namespace> get deployment ai \
  -o jsonpath='{.spec.template.spec.containers[?(@.name=="ai")].image}{"\n"}'
kubectl --context <context> -n <namespace> logs deployment/ai --tail=100
```

Service를 통한 내부 통신 확인 (AI 이미지에 포함된 Python 사용):

```bash
kubectl --context <context> -n <namespace> exec deployment/ai -- \
  python -c 'import json, urllib.request; r=urllib.request.urlopen("http://ai:8000/health", timeout=5); assert r.status == 200; body=json.load(r); assert body == {"status":"ok"}; print(body)'
```

AI는 ClusterIP로 노출하며 클러스터 내부 주소는 `http://ai:8000`이다. 외부 Ingress 경로는 추가하지 않는다. 기본 FastAPI 서버의 리소스 설정이므로 모델이나 파이프라인을 연결할 때 사용량을 측정하여 조정한다.

## 검증 범위

- PR 자동 검사: linux/amd64 이미지 빌드와 컨테이너 `/health` 응답.
- develop 실행: Harbor 업로드 및 Infra 태그 갱신.
- EKS 확인: SHA 이미지 일치, Ready 상태, Service `/health` 응답.
- 마지막 두 항목은 실행 결과를 확인한 뒤 이슈에 완료로 기록한다.
