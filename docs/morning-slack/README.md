# 담당자별 아침 개발 알림

일요일부터 목요일까지 한국시간 오후 10시 17분에 WBS, Jira JEV, GitHub Client·Server·AI·Infra를 읽고 Slack 개인 DM을 예약합니다. Slack이 알림을 예약한 다음 평일 오전 9시에 보냅니다. 알림에는 예약 준비 시점의 데이터가 반영됩니다.

## 동작

- 첫 성공 발송: 작성자별 누적 병합 PR 요약 + 오늘 WBS 목표.
- 이후: 오늘 진행기간의 WBS·완료 여부를 확인할 종료 항목·협업 범위·작성한 열린 PR.
- WBS 날짜와 책임자를 기준으로 하며 구간 내 세부 작업은 `오늘 권장 작업`으로 표시합니다.
- `config.json`의 WBS→Jira 연결과 새 티켓에 연결된 PR을 매번 대조합니다. 새 WBS도 일정에는 포함되지만 세부 Jira 연결은 설정에 추가해야 합니다.
- 코드 병합, Jira 완료 기록, WBS 전체 완료기준을 구분합니다. AI 분기 구현만으로 서버 저장·그래프·E2E 완료라고 표시하지 않습니다.
- 조회 실패·빈 Jira·알 수 없는 WBS 담당자·잘못된 CSV는 발송 전에 중단합니다.
- 발송 기록은 `notification-state` 브랜치의 JSON 파일에 남깁니다. 매일 이슈·댓글을 생성하지 않습니다.

## 초기 설정

### 1. Slack 봇

1. https://api.slack.com/apps → Create New App → From a manifest.
2. 팀 워크스페이스를 선택하고 [slack-app-manifest.json](slack-app-manifest.json)을 입력합니다.
3. 권한 `chat:write`(메시지), `im:write`(DM 열기), `users:read`(활성 멤버 검증)를 확인하고 설치합니다.
4. OAuth & Permissions의 Bot User OAuth Token을 Infra Actions Secret `MORNING_SLACK_BOT_TOKEN`에 저장합니다. 토큰을 채팅·Git·스크린샷에 남기지 않습니다.
5. 각 사람의 Slack 프로필에서 멤버 ID를 복사합니다. 이름뿐 아니라 팀 소속을 확인합니다.
6. [recipients.example.json](recipients.example.json)의 워크스페이스 ID와 5명 멤버 ID를 채워 전체 JSON을 Secret `MORNING_SLACK_RECIPIENTS`로 저장합니다. 워크스페이스 ID는 Slack 웹 주소 `/client/T.../`에서 확인할 수 있습니다.

실행 시 토큰의 워크스페이스와 JSON의 `team_id`, 사용자의 워크스페이스·활성 상태를 검사합니다. 다른 사용자 ID를 이름으로 추측해서 선택하지 않습니다. Slack 설치·토큰 저장·수신자 확인은 한 번만 필요합니다. ChatGPT Slack 앱 연결은 필요하지 않습니다.

### 2. 저장소 읽기 권한

GitHub fine-grained PAT를 만들고 `4vanna`의 네 저장소만 선택합니다.

| Repository permission | 권한 |
|---|---|
| Metadata | Read |
| Contents | Read — 최근 커밋 조회 |
| Issues | Read |
| Pull requests | Read |

토큰은 Infra Actions Secret `MORNING_GH_READ_TOKEN`에 저장합니다. 조직 승인 요구가 있으면 승인까지 필요합니다. 이 토큰은 조회 전용입니다. Infra 발송 기록 저장에는 실행마다 발급되는 `GITHUB_TOKEN`의 Contents write 권한을 사용합니다.

### 3. Jira와 WBS

- 기존 Infra Secret `JIRA_EMAIL`, `JIRA_API_TOKEN`을 재사용합니다. JEV 읽기 권한이 필요합니다.
- WBS는 기존 링크 공개 범위에서 인증 없이 CSV를 읽습니다. 비공개로 변경되면 발송을 중단하므로 그때 인증 방식 변경이 필요합니다. 자동화를 위해 새로 공개 범위를 넓히지 않습니다.
- ID·책임자·시작일·종료일 등 열 이름을 바꾸면 파서를 함께 수정합니다. 신규 담당자는 Slack 수신자와 config에 추가해야 합니다.

## 검증 후 활성화

1. PR 테스트를 통과하고 `develop`(현재 기본 브랜치)에 병합합니다. 실제 Slack 설정 전에도 예약 발송은 기본 비활성입니다.
2. Actions → **Morning development briefing** → Run workflow, `send=false`로 실행합니다.
3. Job Summary에서 5명의 최신 WBS·Jira·PR 근거를 확인합니다. 이 모드는 Slack 토큰이 없어도 실행되며 메시지·발송 기록을 쓰지 않습니다.
4. 설정이 끝나면 원하는 담당자를 `recipient`에 입력하고 `send=true`로 실제 발송을 검증합니다. 발송 대상 날짜는 2026-11-17 이후의 평일입니다.
5. Actions Repository Variable `MORNING_SLACK_ENABLED=true`를 설정합니다. 다음 예약 준비 시간부터 실행됩니다. false로 바꾸거나 워크플로를 Disable하면 새 예약을 중단합니다. 이미 Slack에 등록된 예약은 Slack에서 취소할 수 있습니다.

첫 발송 검증도 그날 알림으로 기록됩니다. 같은 날짜에 이미 발송했거나 예약한 사람은 건너뜁니다. 최초 누적 요약은 각 사람의 첫 성공 발송에만 들어갑니다.

## 발송 실패와 재실행

GitHub와 Slack 간에 분산 트랜잭션이 없어 정확히 한 번을 무조건 보장할 수는 없습니다. 이 구현은 중복보다 확인을 우선합니다.

- 메시지 전 발송 예약(`pending`)을 원격 저장합니다.
- Slack이 예약을 수락하면 `scheduled`, 예약 ID, 발송 예정 시각을 저장합니다. 즉시 발송이 성공하면 `sent`와 메시지 시각을 저장합니다.
- GitHub 실행이 늦어 오전 9시가 지나면 자동 발송을 건너뜁니다. 전날 오후 10시부터 오전 9시 전까지 `send=true`와 `schedule_for_nine=true`로 수동 예약을 재시도할 수 있습니다.
- Slack이 명확히 거절하면 `rejected`를 저장해 재실행할 수 있습니다.
- 타임아웃·성공 후 기록 저장 실패는 `pending`으로 남아 자동 재발송을 막습니다.
- 부분 실패 시 다른 사람의 발송은 계속하고 Job Summary에 결과를 표시합니다. 전체 재실행은 이미 성공한 사람을 건너뜁니다.
- `pending`이 있으면 Slack 예약과 실제 수신 여부를 확인한 뒤 상태 브랜치 JSON을 수정합니다. 예약이 확인되면 `scheduled`, 전달됐다면 `sent`, 둘 다 없음을 확인했다면 `rejected`로 변경합니다.

상태 브랜치를 develop에 병합하지 않습니다. 기록이 손상되거나 GitHub 쓰기 권한이 없으면 메시지를 보내지 않습니다. workflow concurrency로 예약·수동 실행을 직렬화합니다.

## 무료 한도

일반 Linux 러너를 사용하고 런타임 의존성 설치·AI API·별도 서버·아티팩트 업로드가 없습니다. 실제 사용량은 기존 빌드·배포와 GitHub 무료 한도를 공유합니다. Billing의 사용량·예산에서 초과 사용 차단을 확인하세요. 이 PR은 결제 설정을 변경하지 않습니다.

## 로컬 검증

```bash
node --test scripts/notifications/briefing.test.mjs
```

실제 원본 조회 미리보기에는 `GH_READ_TOKEN`, `GITHUB_TOKEN`, `JIRA_EMAIL`, `JIRA_API_TOKEN` 환경변수가 필요합니다. `SEND_MESSAGES`는 기본 false입니다.

```bash
node scripts/notifications/briefing.mjs
```

테스트용 스냅샷은 `--fixtures snapshot.json --date 2026-11-17`로 읽을 수 있습니다. 실발송에서 fixture나 날짜 덮어쓰기를 허용하지 않습니다. 결과 `notification-preview.md`는 커밋하지 않습니다.

## 공식 참고

- https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule
- https://docs.github.com/en/billing/concepts/product-billing/github-actions
- https://docs.slack.dev/reference/methods/chat.postMessage/
- https://docs.slack.dev/reference/methods/chat.scheduleMessage/
- https://docs.slack.dev/reference/methods/conversations.open/

