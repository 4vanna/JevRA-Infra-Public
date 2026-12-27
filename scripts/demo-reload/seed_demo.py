#!/usr/bin/env python3
"""운영 가상 프로필 적재: 템플릿 MD 업로드 → AI 정규화 대기 → HR 검토를 정답지로 확정 → 반영 완료 확인.

`demo-reload` 워크플로(apply)로 기존 가상 프로필을 지우고 V201~V500 사번을 예약한 뒤, 캠퍼스망에서 HR 계정으로 실행한다.
여러 번 실행해도 된다: 이미 올린 사번은 건너뛰고, 남은 검토만 처리한다.

    HR_PASSWORD=... python3 scripts/demo-reload/seed_demo.py \\
        --base https://api.example.com --hr-email <HR 계정>@sk.com \\
        --profiles ../JevRA-AI/data/template/profiles \\
        --gold ../JevRA-AI/data/template/gold_normalize.jsonl \\
        --from 1 --to 500

단계 (--phase 로 하나만 실행 가능)
    upload   사번마다 MD 업로드. 정규화 중(QUEUED·PROCESSING)인 파일이 --window 개를 넘지 않게 나눠 올린다
             (서버 정규화 풀 4개 · 작업 마감 15분)
    resolve  REVIEW_REQUIRED 판정을 정답지로 확정한다. 정답이 표준 ID면 OVERRIDE, 아니면(EXCLUDED·HR_REVIEW:*·정답 없음) EXCLUDE.
             같은 묶음(review cluster)의 정답이 모두 같으면 묶음으로, 다르면 판정마다 처리한다. 사유는 "seed-500: …"
    verify   대상 사번의 최신 파일 상태·그래프 반영 상태를 센다
"""
import argparse
import collections
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request
import uuid

ID = re.compile(r"[A-Z]{1,3}\d{1,4}")
REASON = "seed-500"


class Api:
    def __init__(self, base, email, password):
        self.base = base.rstrip("/") + "/api/v1"
        self.email, self.password, self.token = email, password, None
        self.login()

    def login(self):
        status, body = self._send("POST", "/auth/login", {"email": self.email, "password": self.password}, auth=False)
        if status != 200:
            sys.exit(f"HR 로그인 실패: {status} {body}")
        self.token = body["accessToken"]

    def _send(self, method, path, body=None, raw=None, ctype=None, auth=True):
        headers = {}
        if auth and self.token:
            headers["Authorization"] = "Bearer " + self.token
        data = None
        if raw is not None:
            data, headers["Content-Type"] = raw, ctype
        elif body is not None:
            data, headers["Content-Type"] = json.dumps(body).encode(), "application/json"
        req = urllib.request.Request(self.base + path, data=data, method=method, headers=headers)
        try:
            with urllib.request.urlopen(req, timeout=120) as r:
                text = r.read().decode()
                return r.status, json.loads(text) if text else None
        except urllib.error.HTTPError as e:
            text = e.read().decode()
            try:
                return e.code, json.loads(text)
            except ValueError:
                return e.code, text[:300]

    def call(self, method, path, body=None, raw=None, ctype=None):
        for attempt in range(5):
            status, data = self._send(method, path, body, raw, ctype)
            if status == 401:          # 토큰 만료 → 다시 로그인
                self.login()
                continue
            if status in (502, 503, 504):
                time.sleep(5 * (attempt + 1))
                continue
            return status, data
        return status, data

    def pages(self, path):
        page = 0
        while True:
            sep = "&" if "?" in path else "?"
            status, data = self.call("GET", f"{path}{sep}page={page}&size=100")
            if status != 200:
                raise RuntimeError(f"GET {path} → {status} {data}")
            yield from data["items"]
            if (page + 1) * 100 >= data.get("totalElements", 0):
                return
            page += 1


def employee_ids(start, end):
    return [f"V{n:03d}" for n in range(start, end + 1)]


def latest_file(api, employee_id):
    status, data = api.call("GET", f"/profile-files?employeeId={employee_id}&size=50")
    items = data.get("items", []) if status == 200 else []
    return max(items, key=lambda f: (f.get("version") or 0, f.get("uploadedAt") or ""), default=None)


def upload_one(api, employee_id, path):
    boundary = uuid.uuid4().hex
    head = (f"--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"{employee_id}.md\"\r\n"
            "Content-Type: text/markdown\r\n\r\n").encode()
    raw = head + open(path, "rb").read() + f"\r\n--{boundary}--\r\n".encode()
    return api.call("POST", f"/profile-files?employeeId={employee_id}", raw=raw,
                    ctype=f"multipart/form-data; boundary={boundary}")


def in_flight(api):
    return sum(1 for s in ("QUEUED", "PROCESSING") for _ in api.pages(f"/profile-files?status={s}"))


def phase_upload(api, ids, profiles, window):
    done = skipped = failed = 0
    for employee_id in ids:
        current = latest_file(api, employee_id)
        if current and current["status"] != "FAILED":
            skipped += 1
            continue
        while in_flight(api) >= window:
            time.sleep(5)
        status, body = upload_one(api, employee_id, os.path.join(profiles, f"{employee_id}.md"))
        if status == 202:
            done += 1
            print(f"업로드 {employee_id} {body['fileId']}", flush=True)
        else:
            failed += 1
            print(f"업로드 실패 {employee_id}: {status} {body}", flush=True)
    while (n := in_flight(api)) > 0:
        print(f"정규화 대기 {n}건", flush=True)
        time.sleep(15)
    print(f"업로드 {done}건, 건너뜀 {skipped}건, 실패 {failed}건")


def load_gold(path):
    gold = {}
    for line in open(path, encoding="utf-8"):
        g = json.loads(line)
        if not g.get("mention_id"):      # 직급만 있는 역할 등 mention이 안 생기는 행 (정답 EXCLUDED)
            continue
        index = int(g["mention_id"].rsplit(":", 1)[1])
        gold[(g["file_id"], int(g["line"]), g["field"], index)] = str(g["gold"])
    return gold


def target(gold, decision):
    """판정 → (action, standardId, 사유)."""
    answer = gold.get((decision["employeeId"], int(decision["line"]), decision["sourceField"],
                       int(decision.get("fragmentIndex") or 0)))
    if answer and ID.fullmatch(answer):
        return "OVERRIDE", answer, f"{REASON}: gold={answer}"
    return "EXCLUDE", None, f"{REASON}: {answer or 'no gold'}"


def phase_resolve(api, ids, gold):
    wanted = set(ids)
    files = [f for f in api.pages("/profile-files?status=REVIEW_REQUIRED") if f["employeeId"] in wanted]
    print(f"검토 대기 파일 {len(files)}건")
    clusters, singles = collections.defaultdict(list), []
    for f in files:
        status, data = api.call("GET", f"/profile-files/{f['fileId']}/decisions?status=REVIEW_REQUIRED")
        for d in data.get("items", []) if status == 200 else []:
            (clusters[d["reviewClusterId"]] if d.get("reviewClusterId") else singles).append(d)
    counts = collections.Counter()
    for cluster_id in clusters:
        status, detail = api.call("GET", f"/review-clusters/{cluster_id}")
        if status != 200 or detail.get("status") != "PENDING":
            continue
        mentions = [m for m in detail["mentions"] if m.get("status") == "REVIEW_REQUIRED"]
        answers = {target(gold, m)[:2] for m in mentions}
        if len(answers) == 1:
            action, standard_id, reason = target(gold, mentions[0])
            status, body = api.call("POST", f"/review-clusters/{cluster_id}/resolve",
                                    {"expectedVersion": detail["version"], "action": action,
                                     "standardId": standard_id, "reason": reason})
            counts[f"묶음 {action} {status}"] += 1
            if status != 200:
                print(f"묶음 실패 {cluster_id}: {status} {body}", flush=True)
        else:
            singles.extend(mentions)      # 정답이 섞인 묶음은 판정마다
    for d in singles:
        action, standard_id, reason = target(gold, d)
        status, body = api.call("POST", f"/decisions/{d['decisionId']}/reviews",
                                {"action": action, "standardId": standard_id, "reason": reason})
        counts[f"개별 {action} {status}"] += 1
        if status != 200:
            print(f"개별 실패 {d['decisionId']} ({d['employeeId']}:{d['line']}:{d['sourceField']}): {status} {body}",
                  flush=True)
    for key, n in sorted(counts.items()):
        print(f"  {key}: {n}")


def phase_verify(api, ids):
    counts = collections.Counter()
    missing = []
    for employee_id in ids:
        f = latest_file(api, employee_id)
        if not f:
            missing.append(employee_id)
            continue
        counts[(f["status"], f.get("graphSyncStatus"), f.get("isActive"))] += 1
    for (status, sync, active), n in sorted(counts.items(), key=lambda kv: -kv[1]):
        print(f"  {status:16} graph={sync:14} active={active}: {n}")
    if missing:
        print(f"  파일 없음 {len(missing)}건: {', '.join(missing[:20])}{' …' if len(missing) > 20 else ''}")
    return counts


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--base", required=True)
    p.add_argument("--hr-email", required=True)
    p.add_argument("--profiles", required=True, help="템플릿 MD 폴더 (V001.md …)")
    p.add_argument("--gold", required=True, help="정답지 gold_normalize.jsonl (템플릿 줄 번호 기준)")
    p.add_argument("--from", dest="start", type=int, default=1)
    p.add_argument("--to", dest="end", type=int, default=500)
    p.add_argument("--window", type=int, default=8, help="동시에 정규화 중인 파일 수 상한")
    p.add_argument("--phase", choices=["all", "upload", "resolve", "verify"], default="all")
    args = p.parse_args()
    password = os.environ.get("HR_PASSWORD") or sys.exit("HR_PASSWORD 환경 변수가 필요합니다.")
    api = Api(args.base, args.hr_email, password)
    ids = employee_ids(args.start, args.end)
    if args.phase in ("all", "upload"):
        phase_upload(api, ids, args.profiles, args.window)
    if args.phase in ("all", "resolve"):
        gold = load_gold(args.gold)
        for round_no in range(1, 4):          # 확정 뒤 남은 검토(묶음 안 다른 판정 등)를 다시 처리
            print(f"검토 처리 {round_no}회차")
            phase_resolve(api, ids, gold)
            remaining = [f for f in api.pages("/profile-files?status=REVIEW_REQUIRED") if f["employeeId"] in set(ids)]
            if not remaining:
                break
            time.sleep(10)
    if args.phase in ("all", "verify", "resolve"):
        time.sleep(5)
        print("반영 상태")
        phase_verify(api, ids)


if __name__ == "__main__":
    main()
