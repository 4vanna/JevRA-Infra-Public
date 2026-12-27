#!/usr/bin/env bash
# 일회용 Job을 만들고 끝날 때까지 기다린다: run-job.sh <Job 이름> <Job YAML 파일>
# 로그는 화면과 $RUNNER_TEMP/<Job 이름>.log에 남긴다. 실패하면 Job·Pod 상태를 출력하고 1로 끝난다.
# (kubectl wait --for=condition=complete는 실패한 Job도 시간 초과까지 기다리므로 상태를 직접 확인한다)
set -uo pipefail
name=$1
manifest=$2
timeout_seconds=${JOB_TIMEOUT_SECONDS:-900}

kubectl -n "$K8S_NAMESPACE" apply -f "$manifest" || exit 1

status=1
for _ in $(seq 1 $((timeout_seconds / 5))); do
  state=$(kubectl -n "$K8S_NAMESPACE" get job "$name" -o jsonpath='{.status.succeeded}/{.status.failed}' 2>/dev/null || true)
  case "$state" in
    1/*) status=0; break ;;
    */1) status=1; break ;;
  esac
  sleep 5
done

kubectl -n "$K8S_NAMESPACE" logs "job/$name" > "$RUNNER_TEMP/$name.log" 2>&1 || true
cat "$RUNNER_TEMP/$name.log"
if [ "$status" -ne 0 ]; then
  echo "::error::Job $name 실패 또는 ${timeout_seconds}초 초과 (상태: ${state:-없음})"
  kubectl -n "$K8S_NAMESPACE" describe job "$name" || true
  kubectl -n "$K8S_NAMESPACE" get pods -l "job-name=$name" -o wide || true
fi
exit "$status"
