import { readFile, writeFile, appendFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const ROOT = new URL('./', import.meta.url);
const PAGE_LIMIT = 30;
const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];
const STATUS_ICON = { '완료': '✅', '진행 중': '🚧', '검토 중': '🔍', '미착수': '⏳', '보류': '⏸️' };
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

export function seoulDate(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

export function nextMorningBriefing(now = new Date()) {
  const today = seoulDate(now);
  const date = now >= new Date(`${today}T22:00:00+09:00`)
    ? seoulDate(new Date(now.getTime() + 86400000))
    : today;
  const delivery = new Date(`${date}T09:00:00+09:00`);
  if (now >= delivery || [0, 6].includes(delivery.getUTCDay())) return null;
  return { date, postAt: delivery.getTime() / 1000 };
}

export function dateValue(value, required = false) {
  const raw = String(value ?? '').trim();
  if (!raw && !required) return '';
  const match = raw.match(/^(\d{4})\s*[-./]\s*(\d{1,2})\s*[-./]\s*(\d{1,2})\s*\.?$/);
  if (!match) throw new Error('WBS 날짜 형식 확인 필요: YYYY-MM-DD');
  const [, y, m, d] = match;
  const date = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  if (new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) !== date) throw new Error('WBS 날짜가 유효하지 않습니다.');
  return date;
}

// Sunday of the Monday–Sunday week that contains `date` (YYYY-MM-DD).
export function weekEnd(date) {
  const d = new Date(`${date}T00:00:00Z`);
  const offset = (7 - d.getUTCDay()) % 7;
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
}

export function shortDate(date) {
  if (!date) return '미정';
  const d = new Date(`${date}T00:00:00Z`);
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()}(${WEEKDAYS[d.getUTCDay()]})`;
}

export function parseCsv(input) {
  const rows = []; let row = [], cell = '', quoted = false;
  const csv = input.replace(/^\uFEFF/, '');
  for (let i = 0; i < csv.length; i++) {
    const c = csv[i];
    if (c === '"') {
      if (quoted && csv[i + 1] === '"') { cell += '"'; i++; }
      else if (quoted || cell === '') quoted = !quoted;
      else throw new Error('WBS CSV 따옴표 형식 오류');
    } else if (!quoted && (c === ',' || c === '\n' || c === '\r')) {
      row.push(cell); cell = '';
      if (c !== ',') { rows.push(row); row = []; if (c === '\r' && csv[i + 1] === '\n') i++; }
    } else cell += c;
  }
  if (quoted) throw new Error('WBS CSV가 잘렸습니다.');
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

export function parseWbs(csv, config) {
  const rows = parseCsv(csv);
  const header = rows.findIndex(r => r.includes('WBS ID') && r.includes('책임자'));
  if (header < 0) throw new Error('WBS 표 헤더를 찾지 못했습니다. CSV 공유/접근 상태를 확인하세요.');
  const columns = rows[header];
  const required = ['WBS ID','작업명','책임자','협업자','시작일','종료일','진행률(%)','상태','의존 작업','완료기준'];
  if (required.some(h => !columns.includes(h))) throw new Error('WBS 필수 열이 변경됐습니다.');
  const get = (r, key) => columns.includes(key) ? String(r[columns.indexOf(key)] ?? '').trim() : '';
  const tasks = []; const ids = new Set();
  for (const row of rows.slice(header + 1)) {
    const id = get(row, 'WBS ID');
    if (!/^\d+(?:\.\d+)*$/.test(id)) continue;
    if (ids.has(id)) throw new Error(`WBS 중복 ID: ${id}`);
    ids.add(id);
    const rawTitle = get(row, '작업명');
    if (!rawTitle) throw new Error(`WBS ${id}: 작업명이 비어 있습니다.`);
    const owner = get(row, '책임자');
    if (!config.members.some(m => m.name === owner)) throw new Error(`WBS ${id}: 알림 담당자 매핑 필요 (${owner})`);
    const start = dateValue(get(row, '시작일'), true);
    const end = dateValue(get(row, '종료일'));
    if (end && start > end) throw new Error(`WBS ${id}: 시작일이 종료일보다 늦습니다.`);
    const progress = get(row, '진행률(%)');
    const status = get(row, '상태');
    if (!progress || !status) throw new Error(`WBS ${id}: 진행률/상태 확인 필요`);
    // ■ 단계 요약 · ▸ 스프린트 요약 rows are auto-aggregated; only • 실행 작업 rows are actionable.
    const summary = get(row, '방법론/반복주기') === '요약' || /^[■▸]/.test(rawTitle);
    tasks.push({ id, title: rawTitle.replace(/^[•■▸]\s*/, ''), owner, start, end, progress, status, summary,
      complete: status === '완료' || /^100(?:\.0+)?%?$/.test(progress),
      collaborators: get(row, '협업자'), acceptance: get(row, '완료기준'),
      dependencies: get(row, '의존 작업').split(/[,\s]+/).filter(x => x && x !== '-'), note: get(row, '비고') });
  }
  if (!tasks.length) throw new Error('WBS 작업을 읽지 못했습니다.');
  return tasks;
}

// Retry only reads. A write timeout has an unknown outcome and must not be replayed.
export async function request(url, { method = 'GET', headers = {}, body, text = false, fetcher = fetch } = {}) {
  for (let attempt = 0; ; attempt++) {
    let response;
    try {
      response = await fetcher(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(25000) });
    } catch {
      if (method === 'GET' && attempt < 2) { await pause(500 * (attempt + 1)); continue; }
      throw new Error(`${new URL(url).hostname} ${method}: 연결 실패/시간 초과 (쓰기 결과는 불명확할 수 있음)`);
    }
    if (!response.ok) {
      if (method === 'GET' && attempt < 2 && (response.status === 429 || response.status >= 500)) {
        const seconds = Math.min(10, Number(response.headers.get('retry-after')) || 1);
        await pause(seconds * 1000); continue;
      }
      const error = new Error(`${new URL(url).hostname} ${method}: HTTP ${response.status}`);
      error.status = response.status;
      throw error;
    }
    if (text) return response.text();
    try { return await response.json(); }
    catch { throw new Error(`${new URL(url).hostname}: JSON 응답이 아닙니다.`); }
  }
}

function githubHeaders(token) {
  if (!token) throw new Error('GitHub 토큰 설정이 필요합니다.');
  return { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json', 'X-GitHub-Api-Version': '2022-11-28' };
}

export async function pages(url, headers, call = request) {
  const result = [];
  for (let page = 1; page <= PAGE_LIMIT; page++) {
    const next = new URL(url); next.searchParams.set('per_page', '100'); next.searchParams.set('page', String(page));
    const data = await call(next.href, { headers });
    if (!Array.isArray(data)) throw new Error('GitHub 목록 응답 형식 오류');
    result.push(...data);
    if (data.length < 100) return result;
  }
  throw new Error('GitHub 조회 페이지 한도 초과: 일부 결과로 발송하지 않습니다.');
}

export async function collect(config, env, call = request) {
  if (!env.JIRA_EMAIL || !env.JIRA_API_TOKEN) throw new Error('JIRA_EMAIL / JIRA_API_TOKEN 설정이 필요합니다.');
  const ghHeaders = githubHeaders(env.GH_READ_TOKEN);
  const csv = await call(config.wbsCsvUrl, { text: true });
  const tasks = parseWbs(csv, config);
  const jiraHeaders = { Authorization: `Basic ${Buffer.from(`${env.JIRA_EMAIL}:${env.JIRA_API_TOKEN}`).toString('base64')}`, Accept: 'application/json' };
  const jira = []; let token = '';
  for (let page = 0; page < PAGE_LIMIT; page++) {
    const url = new URL('/rest/api/3/search/jql', config.jiraBase);
    url.search = new URLSearchParams({ jql: `project = ${config.jiraProject} ORDER BY key ASC`, maxResults: '100', fields: 'summary,status,issuetype,parent,updated' });
    if (token) url.searchParams.set('nextPageToken', token);
    const data = await call(url.href, { headers: jiraHeaders });
    if (!Array.isArray(data.issues)) throw new Error('Jira 목록 응답 형식 오류');
    jira.push(...data.issues);
    if (data.isLast === true || !data.nextPageToken) break;
    token = data.nextPageToken;
    if (page === PAGE_LIMIT - 1) throw new Error('Jira 페이지 한도 초과');
  }
  if (!jira.length) throw new Error('Jira JEV 조회가 비어 있습니다. 권한을 확인하세요.');
  const repos = await Promise.all(config.repositories.map(async repo => {
    const prs = await pages(`https://api.github.com/repos/${repo}/pulls?state=all`, ghHeaders, call);
    return { repo, prs };
  }));
  return { tasks, jira, repos, capturedAt: new Date().toISOString() };
}

function clean(text) { return String(text ?? '').replaceAll('&', '&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('*','').replaceAll('`','').replaceAll('~','～').replace(/[\r\n]+/g,' ').slice(0,220); }

// Epic status plus how many child issues (parent = epic) are done.
export function epicInfo(key, snapshot) {
  const epic = snapshot.jira.find(i => i.key === key);
  const children = snapshot.jira.filter(i => i.fields?.parent?.key === key);
  const done = children.filter(i => i.fields?.status?.statusCategory?.key === 'done').length;
  return { key, epic, summary: epic?.fields?.summary || '', status: epic?.fields?.status?.name || '조회되지 않음', total: children.length, done };
}

function epicLine(task, config, snapshot) {
  const keys = config.epics?.[task.id] || [];
  if (!keys.length) return '';
  return keys.map(key => {
    const e = epicInfo(key, snapshot);
    const name = clean(e.summary).slice(0, 28) + (clean(e.summary).length > 28 ? '…' : '');
    const progress = e.total ? ` (${e.done}/${e.total})` : '';
    return `🧩 <${config.jiraBase}/browse/${key}|${key}> ${name}${progress}`;
  }).join('   ');
}

function dueLabel(task, date) {
  const diff = daysBetween(date, task.end);
  if (diff === 0) return '*오늘 마감*';
  if (diff < 0) return `*${-diff}일 지남*`;
  return `*D-${diff}*`;
}

// One task = bold title, one meta line, completion criteria as a quote, then Epic.
export function taskItem(task, config, snapshot, date) {
  const icon = STATUS_ICON[task.status] || '▫️';
  const meta = [`${dueLabel(task, date)} · ${shortDate(task.end)} 마감`, `${icon} ${clean(task.status)} ${clean(task.progress)}`];
  if (task.collaborators && task.collaborators !== '-') meta.push(`협업 ${clean(task.collaborators)}`);
  const lines = [`*${task.id}  ${clean(task.title)}*`, meta.join('  ·  ')];
  if (task.acceptance && task.acceptance !== '-') lines.push(`> ${clean(task.acceptance)}`);
  const epic = epicLine(task, config, snapshot);
  if (epic) lines.push(epic);
  return lines.join('\n');
}

export function seoulTime(iso) {
  const t = new Date(iso);
  if (Number.isNaN(t.getTime())) return String(iso ?? '');
  return new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(t);
}

function daysBetween(a, b) { return Math.round((new Date(`${b}T00:00:00Z`) - new Date(`${a}T00:00:00Z`)) / 86400000); }

const byEnd = (a, b) => a.end.localeCompare(b.end) || a.id.localeCompare(b.id, undefined, { numeric: true });

// Structured briefing: rendered to Slack blocks for delivery and to plain text for previews.
export function buildBriefing(member, date, snapshot, config, first = false) {
  const sunday = weekEnd(date);
  const work = snapshot.tasks.filter(t => !t.complete && !t.summary);
  const mine = work.filter(t => t.owner === member.name);
  const today = mine.filter(t => t.end === date).sort(byEnd);
  const week = mine.filter(t => t.end && t.end > date && t.end <= sunday).sort(byEnd);
  const overdue = mine.filter(t => t.end && t.end < date).sort(byEnd);
  const item = t => taskItem(t, config, snapshot, date);

  const sections = [];
  // 오늘 할 일 = due today, plus anything past due and not yet complete (marked "N일 지남").
  const todo = [...overdue, ...today];
  if (todo.length) sections.push({ heading: `🔥 오늘 할 일  ${todo.length}`, items: todo.map(item) });
  if (week.length) sections.push({ heading: `🗓️ 이번 주 마감  ${week.length}`, note: `~${shortDate(sunday)}까지`, items: week.map(item) });
  if (!sections.length) sections.push({ heading: '🗓️ 이번 주 마감', items: [date === sunday ? '이번 주 남은 날이 없습니다.' : '이번 주에 마감되는 담당 작업이 없어요 👍'] });
  return {
    title: `☀️ ${shortDate(date)} ${member.name}님 WBS 브리핑`,
    summary: `🔥 오늘 할 일 *${today.length + overdue.length}*   🗓️ 이번 주 마감 *${week.length}*`,
    notes: (config.notes || []).filter(n => n.member === member.name && n.from <= date && date <= n.to).map(n => clean(n.text)),
    sections,
    footer: `<${config.wbsUrl}|WBS 열기> · <${config.jiraBase}/issues/?jql=project%3DJEV|Jira 열기> · ${seoulTime(snapshot.capturedAt)} 기준`,
    fallback: `${shortDate(date)} ${member.name}님 · 오늘 할 일 ${today.length + overdue.length} · 이번 주 마감 ${week.length}`
  };
}

function chunks(text, size = 2900) {
  const out = []; let rest = text;
  while (rest.length > size) { const cut = rest.lastIndexOf('\n', size); const at = cut > 0 ? cut : size; out.push(rest.slice(0, at)); rest = rest.slice(at).replace(/^\n/, ''); }
  return [...out, rest];
}

export function toBlocks(b) {
  const blocks = [
    { type: 'header', text: { type: 'plain_text', text: b.title.slice(0, 150), emoji: true } },
    { type: 'context', elements: [{ type: 'mrkdwn', text: b.summary }] }
  ];
  for (const n of b.notes) blocks.push({ type: 'section', text: { type: 'mrkdwn', text: n } });
  for (const s of b.sections) {
    blocks.push({ type: 'divider' });
    blocks.push({ type: 'section', text: { type: 'mrkdwn', text: `*${s.heading}*` } });
    if (s.note) blocks.push({ type: 'context', elements: [{ type: 'mrkdwn', text: s.note }] });
    for (const it of s.items) for (const part of chunks(it)) blocks.push({ type: 'section', text: { type: 'mrkdwn', text: part } });
  }
  blocks.push({ type: 'divider' }, { type: 'context', elements: [{ type: 'mrkdwn', text: b.footer }] });
  if (blocks.length > 50) {
    // Slack caps a message at 50 blocks; keep the head and say how to see the rest.
    blocks.splice(48);
    blocks.push({ type: 'divider' }, { type: 'context', elements: [{ type: 'mrkdwn', text: `작업이 많아 일부만 표시했어요. ${b.footer}` }] });
  }
  return blocks;
}

export function toText(b) {
  const parts = [`*${b.title}*\n${b.summary}`, ...b.notes];
  for (const s of b.sections) parts.push(['───────────', `*${s.heading}*`, ...(s.note ? [`_${s.note}_`] : []), ...s.items.flatMap((it, i) => i ? ['', it] : [it])].join('\n'));
  parts.push(`───────────\n${b.footer}`);
  return parts.join('\n\n');
}

export function buildMessage(member, date, snapshot, config, first = false) {
  const result = toText(buildBriefing(member, date, snapshot, config, first));
  if (result.length > 35000) throw new Error(`${member.name}: 알림이 너무 깁니다. 작업 분할 확인 필요`);
  return result;
}

const isAccepted = item => item.status === 'sent' || item.status === 'scheduled';

export function readState(text) {
  let state;
  try { state = JSON.parse(text); }
  catch { throw new Error('발송 기록이 손상되어 중복 여부를 판단할 수 없습니다.'); }
  if (state.version !== 1 || !Array.isArray(state.deliveries)) throw new Error('발송 기록 스키마 오류');
  const keys = new Set();
  for (const item of state.deliveries) {
    if (!item.date || !item.member || !item.team || !['pending','sent','scheduled','rejected'].includes(item.status)) throw new Error('발송 기록 스키마 오류');
    const key = `${item.team}:${item.date}:${item.member}`;
    if (keys.has(key)) throw new Error('중복 발송 기록 확인 필요');
    keys.add(key);
  }
  return state.deliveries;
}

export async function stateStore(config, token, call = request) {
  const headers = githubHeaders(token);
  const base = `https://api.github.com/repos/${config.ledgerRepository}`;
  const file = `${base}/contents/${config.ledgerPath}`;
  let sha, exists = false, records = [];
  try {
    const current = await call(`${file}?ref=${encodeURIComponent(config.ledgerBranch)}`, {headers});
    if (current.encoding !== 'base64' || !current.sha) throw new Error('발송 기록 파일 응답 오류');
    records = readState(Buffer.from(current.content,'base64').toString('utf8'));
    sha = current.sha; exists = true;
  } catch (error) { if (error.status !== 404) throw error; }
  async function ensureBranch() {
    try { await call(`${base}/git/ref/heads/${config.ledgerBranch}`,{headers}); }
    catch (error) {
      if (error.status !== 404) throw error;
      const repository = await call(base,{headers});
      const ref = await call(`${base}/git/ref/heads/${repository.default_branch}`,{headers});
      await call(`${base}/git/refs`,{method:'POST',headers,body:{ref:`refs/heads/${config.ledgerBranch}`,sha:ref.object.sha}});
    }
  }
  async function save(next) {
    if (!exists) await ensureBranch();
    const result = await call(file,{method:'PUT',headers,body:{
      message:'chore(notify): persist delivery receipt [skip ci]',branch:config.ledgerBranch,
      content:Buffer.from(JSON.stringify({version:1,deliveries:next},null,2)+'\n').toString('base64'),
      ...(sha ? {sha} : {})
    }});
    if (!result.content?.sha) throw new Error('발송 기록 저장 응답 확인 실패');
    sha=result.content.sha; exists=true; records=next;
  }
  return {
    ledger:records.slice(),
    reserve:async item=>{
      const id=`${item.team}:${item.date}:${item.member}`;
      const next=records.filter(x=>`${x.team}:${x.date}:${x.member}` !== id);
      await save([...next,item]); return {id};
    },
    update:async(id,item)=>{
      if (!records.some(x=>`${x.team}:${x.date}:${x.member}` === id)) throw new Error('발송 예약 기록을 찾지 못했습니다.');
      await save(records.map(x=>`${x.team}:${x.date}:${x.member}` === id ? item : x));
    }
  };
}

export async function slack(method, token, body, call = request) {
  const url = new URL(`https://slack.com/api/${method}`);
  // users.info does not accept JSON bodies; send its arguments as query parameters.
  const read = method === 'users.info';
  if (read) url.search = new URLSearchParams(body).toString();
  const result = await call(url.href, read
    ? { method:'GET', headers:{Authorization:`Bearer ${token}`} }
    : { method:'POST', headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json; charset=utf-8'}, body });
  if (!result.ok) { const error = new Error(`Slack ${method}: ${result.error || '실패'}`); error.rejected = true; throw error; }
  return result;
}

export function validateRecipients(mapping, config) {
  if (!/^T[A-Z0-9]+$/.test(mapping?.team_id || '')) throw new Error('확인된 Slack 워크스페이스 ID 설정 필요');
  const users = mapping.users || {};
  const ids = config.members.map(m=>users[m.name]);
  if (ids.some(id=>!/^U[A-Z0-9]+$/.test(id || '')) || new Set(ids).size !== config.members.length) throw new Error('5명의 서로 다른 Slack 사용자 ID를 확인해 설정하세요.');
  return mapping;
}

export async function deliver({ config, members, date, postAt, snapshot, ledger, mapping, slackCall, reserve, update }) {
  const failures = [], results = [];
  for (const member of members) {
    const history = ledger.filter(x=>x.member === member.name && x.team === mapping.team_id);
    if (history.some(x=>x.date === date && isAccepted(x))) { results.push(`${member.name}: ${date} 발송 또는 예약 완료, 건너뜀`); continue; }
    if (history.some(x=>x.status === 'pending')) { failures.push(`${member.name}: 결과 불명확한 이전 발송 기록 확인 필요`); continue; }
    const first = !history.some(x=>x.date <= date && isAccepted(x));
    const item = { date,member:member.name,team:mapping.team_id,status:'pending',firstIncluded:first };
    let receipt;
    try {
      const dm = await slackCall('conversations.open',{users:mapping.users[member.name]});
      if (!/^D[A-Z0-9]+$/.test(dm.channel?.id || '')) throw new Error('Slack DM 채널 확인 실패');
      receipt = await reserve(item); // durable reservation before any message POST
      const briefing = buildBriefing(member,date,snapshot,config,first);
      const payload = {channel:dm.channel.id,text:briefing.fallback,blocks:toBlocks(briefing),unfurl_links:false,unfurl_media:false};
      let confirmation;
      if (postAt) {
        const scheduled = await slackCall('chat.scheduleMessage',{...payload,post_at:postAt});
        if (!scheduled.scheduled_message_id) throw new Error('Slack 예약 ID를 확인할 수 없습니다.');
        confirmation = {status:'scheduled',scheduledMessageId:scheduled.scheduled_message_id,postAt};
      } else {
        const sent = await slackCall('chat.postMessage',payload);
        confirmation = {status:'sent',ts:sent.ts};
      }
      const accepted = {...item,...confirmation,channel:dm.channel.id};
      await update(receipt.id,accepted);
      ledger.push(accepted);
      results.push(`${member.name}: ${postAt ? `${date} 09:00 KST 발송 예약 완료` : '발송 완료'}`);
    } catch (error) {
      if (receipt && error.rejected) {
        // An explicit Slack rejection means no message was accepted. Timeout remains pending.
        try { await update(receipt.id,{...item,status:'rejected'}); } catch { /* pending remains conservative */ }
      }
      failures.push(`${member.name}: ${error.message}`);
    }
  }
  return { results, failures };
}

export async function main(env = process.env, args = process.argv.slice(2)) {
  const config = JSON.parse(await readFile(new URL('config.json',ROOT),'utf8'));
  const send = env.SEND_MESSAGES === 'true';
  const schedule = send && env.SCHEDULE_FOR_NINE === 'true';
  const fixture = args.includes('--fixtures') ? args[args.indexOf('--fixtures')+1] : '';
  const dateArg = args.includes('--date') ? args[args.indexOf('--date')+1] : '';
  if (send && (fixture || dateArg)) throw new Error('실제 발송에서는 fixture/날짜 덮어쓰기를 사용할 수 없습니다.');
  const morning = schedule ? nextMorningBriefing() : null;
  if (schedule && !morning) {
    throw new Error('Slack 발송은 전날 22:00부터 평일 09:00 전까지 예약할 수 있습니다.');
  }
  const date = morning?.date ?? (dateArg ? dateValue(dateArg,true) : seoulDate());
  if (send && (date < config.startDate || [0,6].includes(new Date(`${date}T00:00:00Z`).getUTCDay()))) throw new Error('발송 시작일 이전 또는 주말입니다.');
  const members = env.ONLY_RECIPIENT ? config.members.filter(m=>m.name === env.ONLY_RECIPIENT) : config.members;
  if (!members.length) throw new Error('수신자 이름이 WBS 담당자와 일치하지 않습니다.');
  const snapshot = fixture ? JSON.parse(await readFile(fixture,'utf8')) : await collect(config,env);
  const state = fixture ? {ledger:[]} : await stateStore(config,env.GITHUB_TOKEN);
  const ledger = state.ledger;
  const previews = members.map(m=>`## ${m.name}\n\n${buildMessage(m,date,snapshot,config,!ledger.some(x=>x.member === m.name && x.date <= date && isAccepted(x)))}`);
  const mode = schedule ? '09:00 KST Slack 발송 예약' : send ? '발송 요청 실행' : '미리보기: Slack 발송 없음';
  const preview = `# ${date} 개발 알림 미리보기\n\n${mode}\n\n${previews.join('\n\n---\n\n')}\n`;
  await writeFile('notification-preview.md',preview);
  if (env.GITHUB_STEP_SUMMARY) await appendFile(env.GITHUB_STEP_SUMMARY,preview);
  if (!send) { console.log('미리보기 생성 완료: notification-preview.md'); return; }
  if (!env.SLACK_BOT_TOKEN || !env.SLACK_RECIPIENTS_JSON) throw new Error('Slack 봇 토큰·검증된 수신자 설정이 필요합니다.');
  const mapping = validateRecipients(JSON.parse(env.SLACK_RECIPIENTS_JSON),config);
  const auth = await slack('auth.test',env.SLACK_BOT_TOKEN,{});
  if (auth.team_id !== mapping.team_id) throw new Error('Slack 봇 워크스페이스와 확인한 수신자 워크스페이스가 다릅니다.');
  // Validate the entire selected audience before creating DMs or sending any messages.
  for (const member of members) {
    const { user } = await slack('users.info',env.SLACK_BOT_TOKEN,{user:mapping.users[member.name]});
    if (!user || user.deleted || user.is_bot || user.team_id !== mapping.team_id) throw new Error(`${member.name}: 활성 워크스페이스 멤버가 아닙니다.`);
  }
  const result = await deliver({config,members,date,postAt:morning?.postAt,snapshot,ledger,mapping,
    slackCall:(method,body)=>slack(method,env.SLACK_BOT_TOKEN,body),
    reserve:state.reserve, update:state.update
  });
  for (const line of [...result.results,...result.failures]) console.log(line);
  if (env.GITHUB_STEP_SUMMARY) await appendFile(env.GITHUB_STEP_SUMMARY,`\n## 발송 결과\n${[...result.results,...result.failures].map(x=>`- ${x}`).join('\n')}\n`);
  if (result.failures.length) throw new Error('일부 담당자 발송 실패. 위 결과와 notification-state 발송 기록을 확인하세요.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error=>{console.error(error.message); process.exitCode=1;});
}
