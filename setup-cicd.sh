#!/usr/bin/env bash
# 팀 배포 준비: runner PC 점검 + .github/workflows/deploy.yml 생성.
# Usage (팀 저장소 루트에서): bash setup-cicd.sh <namespace>.json [서비스명=backend] [Dockerfile 디렉터리=./backend]
set -euo pipefail
CONF=${1:?Usage: setup-cicd.sh <namespace>.json [service] [context-dir]}
SVC=${2:-backend}
CTX=${3:-./$SVC}
command -v python3 >/dev/null || { echo "python3 가 필요합니다"; exit 1; }
get(){ python3 -c 'import json,sys;v=json.load(open(sys.argv[1]))[sys.argv[2]];print(",".join(v) if isinstance(v,list) else v)' "$CONF" "$1"; }
NS=$(get namespace); ROLE=$(get roleArn); REGION=$(get region); CLUSTER=$(get eksCluster); ECR=$(get ecrRepository); CIDRS=$(get classroomCidr)

echo "[1/3] runner PC 도구 확인"
for t in aws kubectl docker git; do
  if command -v "$t" >/dev/null; then echo "  OK  $t"; else echo "  없음 $t  ← 설치 필요"; MISSING=1; fi
done

echo "[2/3] 캠퍼스 네트워크 확인"
IP=$(curl -fsS --max-time 5 https://checkip.amazonaws.com || echo "")
if python3 - "$IP" "$CIDRS" <<'PY'
import ipaddress,sys
ip,cidrs=sys.argv[1].strip(),sys.argv[2].split(',')
sys.exit(0 if ip and any(ipaddress.ip_address(ip) in ipaddress.ip_network(c) for c in cidrs) else 1)
PY
then echo "  OK  공인 IP $IP (캠퍼스 네트워크)"
else echo "  경고 공인 IP '${IP:-확인 실패}' 는 캠퍼스 네트워크가 아닙니다. 이 PC 의 runner 로는 배포가 거부됩니다."; fi

echo "[3/3] .github/workflows/deploy.yml 생성 (service=$SVC, context=$CTX)"
mkdir -p .github/workflows
[[ -e .github/workflows/deploy.yml ]] && { cp .github/workflows/deploy.yml .github/workflows/deploy.yml.bak; echo "  기존 파일은 deploy.yml.bak 으로 보관"; }
cat > .github/workflows/deploy.yml <<YAML
name: deploy
on:
  push:
    branches: [main]
permissions:
  id-token: write
  contents: read
jobs:
  deploy:
    runs-on: self-hosted
    steps:
      - uses: actions/checkout@v4
      - uses: aws-actions/configure-aws-credentials@v4
        with:
          role-to-assume: ${ROLE}
          aws-region: ${REGION}
      - uses: aws-actions/amazon-ecr-login@v2
        id: ecr
      - name: Build & push
        run: |
          IMAGE=\${{ steps.ecr.outputs.registry }}/${ECR}:${SVC}-\${{ github.sha }}
          docker build -t \$IMAGE ${CTX}
          docker push \$IMAGE
          echo "IMAGE=\$IMAGE" >> \$GITHUB_ENV
      - name: Deploy
        run: |
          aws eks update-kubeconfig --name ${CLUSTER} --region ${REGION}
          kubectl -n ${NS} set image deployment/${SVC} ${SVC}=\$IMAGE
          kubectl -n ${NS} rollout status deployment/${SVC}
YAML
echo "  완료. 첫 배포 전에 Deployment '${SVC}' 를 kubectl apply -f 로 만들어 두세요 (안내문 PDF 5·6장)."
[[ -z ${MISSING:-} ]] || { echo "빠진 도구를 설치한 뒤 다시 실행하세요."; exit 1; }
