import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parseCsv,parseWbs,seoulDate,nextMorningBriefing,dateValue,weekEnd,shortDate,epicInfo,buildMessage,buildBriefing,toBlocks,readState,stateStore,validateRecipients,deliver,pages,request,collect,slack } from './briefing.mjs';

const config = JSON.parse(await readFile(new URL('config.json',import.meta.url),'utf8'));
const header = 'WBS ID,상위 WBS,방법론/반복주기,작업명,책임자,협업자,시작일,종료일,진행률(%),상태,의존 작업,완료기준,비고';
const row = '4.1.2,4.1,Scrum,• 정규화 규칙 보강·확신도 저장,Member C,Member E,2026-11-23,2026-11-25,0%,미착수,4.1.1,확신도 저장 검증,';
const summaryRow = '4.1,4,요약,▸ Sprint 1 — 데이터·그래프·챗봇 기반 구현,Member C,전체 팀원,2026-11-20,2026-12-01,0%,미착수,-,-,';
const jira = [
  {key:'JEV-5',fields:{summary:'FR-01 경력 데이터 전처리 및 엔티티 정규화',status:{name:'해야 할 일',statusCategory:{key:'new'}}}},
  {key:'JEV-90',fields:{summary:'규칙 보강',parent:{key:'JEV-5'},status:{name:'완료',statusCategory:{key:'done'}}}},
  {key:'JEV-91',fields:{summary:'확신도 저장',parent:{key:'JEV-5'},status:{name:'진행 중',statusCategory:{key:'indeterminate'}}}}
];
const base = (rows=[row]) => ({tasks:parseWbs([header,...rows].join('\n'),config),jira,repos:[{repo:'4vanna/JevRA-AI',prs:[{number:55,title:'정규화 (JEV-90)',body:'',html_url:'https://github.com/4vanna/JevRA-AI/pull/55',user:{login:'member-c'},state:'closed',merged_at:'2026-11-16T00:00:00Z'}]}],capturedAt:'2026-11-23T00:00:00Z'});
const member = config.members.find(m=>m.name === 'Member C');
const mapping = {team_id:'T123',users:Object.fromEntries(config.members.map((m,i)=>[m.name,`U123${i}`]))};
const section = (msg, title) => msg.split('───────────').find(s => s.includes(title)) || '';

test('Korean date uses UTC+9 across midnight',()=> {
  assert.equal(seoulDate(new Date('2026-11-16T15:00:00Z')),'2026-11-17');
  assert.equal(seoulDate(new Date('2026-11-16T14:59:59Z')),'2026-11-16');
  assert.equal(dateValue('2026. 11. 17'),'2026-11-17');
  assert.throws(()=>dateValue('2026-02-30'));
});
test('Sunday night and Monday morning prepare the same weekday 09:00 KST message',()=> {
  const expected = {date:'2026-11-23',postAt:Date.parse('2026-11-23T00:00:00Z') / 1000};
  assert.deepEqual(nextMorningBriefing(new Date('2026-11-22T22:17:00+09:00')),expected);
  assert.deepEqual(nextMorningBriefing(new Date('2026-11-23T08:59:59+09:00')),expected);
});

test('past the delivery time and on weekend mornings there is no eligible briefing',()=> {
  for (const date of ['2026-11-23T09:00:00+09:00','2026-11-23T16:40:00+09:00','2026-11-27T22:17:00+09:00','2026-11-29T08:30:00+09:00']) {
    assert.equal(nextMorningBriefing(new Date(date)),null);
  }
});

test('week ends on Sunday and short dates carry the weekday',()=> {
  assert.equal(weekEnd('2026-11-23'),'2026-11-29');
  assert.equal(weekEnd('2026-11-27'),'2026-11-29');
  assert.equal(weekEnd('2026-11-29'),'2026-11-29');
  assert.equal(shortDate('2026-11-23'),'11/23(월)');
});
test('CSV supports Korean headings, comma, quotes, embedded newlines and BOM',()=> {
  assert.deepEqual(parseCsv('\uFEFFa,b\r\n"x,y","line1\nline2 ""ok"""\r\n'),[['a','b'],['x,y','line1\nline2 "ok"']]);
  assert.throws(()=>parseCsv('"truncated'));
});
test('WBS rejects sign-in HTML, missing columns, unknown owners, duplicate ids and date inversion',()=> {
  for (const csv of ['<html>sign in</html>',header.replace('책임자','owner')+'\n'+row,header+'\n'+row.replace('Member C','동명이인'),header+'\n'+row+'\n'+row,header+'\n'+row.replace('2026-11-23','2026-11-26')]) assert.throws(()=>parseWbs(csv,config));
});
test('summary rows are marked and bullet prefixes stripped',()=> {
  const tasks = parseWbs([header,summaryRow,row].join('\n'),config);
  assert.equal(tasks[0].summary,true); assert.equal(tasks[1].summary,false);
  assert.equal(tasks[1].title,'정규화 규칙 보강·확신도 저장');
  assert.deepEqual(tasks[0].dependencies,[]);
});
test('task due today goes to today; due later this week goes to this week; next week is omitted',()=> {
  const snapshot = base();
  const due = buildMessage(member,'2026-11-25',snapshot,config);
  assert.match(section(due,'🔥 오늘 할 일  1'),/4\.1\.2  정규화 규칙[\s\S]*\*오늘 마감\*/);
  const early = buildMessage(member,'2026-11-23',snapshot,config);
  assert.doesNotMatch(early,/🔥 오늘 할 일  /);
  assert.match(section(early,'🗓️ 이번 주 마감  1'),/4\.1\.2  정규화 규칙[\s\S]*\*D-2\* · 11\/25\(수\) 마감/);
  const nextWeek = buildMessage(member,'2026-11-23',base([row.replaceAll('2026-11-25','2026-12-02')]),config);
  assert.doesNotMatch(nextWeek,/4\.1\.2/);
  assert.match(nextWeek,/이번 주에 마감되는 담당 작업이 없어요/);
});
test('overdue incomplete task appears under today with days past due; completed and summary rows never appear',()=> {
  const late = buildMessage(member,'2026-11-26',base(),config);
  assert.match(section(late,'🔥 오늘 할 일  1'),/4\.1\.2[\s\S]*\*1일 지남\*/);
  const done = buildMessage(member,'2026-11-25',base([row.replace('미착수','완료')]),config);
  assert.doesNotMatch(done,/4\.1\.2/);
  const summary = buildMessage(member,'2026-12-01',base([summaryRow]),config);
  assert.doesNotMatch(summary,/Sprint 1/);
});
test('Epic link shows status and child issue progress',()=> {
  const e = epicInfo('JEV-5',base());
  assert.deepEqual([e.total,e.done],[2,1]);
  const msg = buildMessage(member,'2026-11-25',base(),config);
  assert.match(msg,/🧩 <https:\/\/jira\.example\.com\/browse\/JEV-5\|JEV-5> FR-01 경력 데이터[^\n]*\(1\/2\)/);
  assert.match(msg,/\n> 확신도 저장 검증\n/);
});
test('unmapped tasks render without an Epic line; summary counts are shown',()=> {
  const msg = buildMessage(member,'2026-11-25',base([row.replace('4.1.2,','9.9,')]),config);
  assert.doesNotMatch(msg,/🧩/);
  assert.match(msg,/🔥 오늘 할 일 \*1\*   🗓️ 이번 주 마감 \*0\*/);
});
test('Slack blocks have a header, dividers per section and stay under limits',()=> {
  const b = toBlocks(buildBriefing(member,'2026-11-23',base(),config,true));
  assert.equal(b[0].type,'header'); assert.match(b[0].text.text,/Member C님 WBS 브리핑/);
  assert.ok(b.length <= 50);
  assert.ok(b.every(x => x.type !== 'section' || x.text.text.length <= 3000));
  assert.ok(b.filter(x => x.type === 'divider').length >= 2);
  const many = base(Array.from({length:60},(_,i)=>row.replace('4.1.2,',`9.${i+1},`)));
  const big = toBlocks(buildBriefing(member,'2026-11-23',many,config));
  assert.ok(big.length <= 50); assert.match(big.at(-1).elements[0].text,/일부만 표시/);
});
test('notes show only for the named member within the date range',()=> {
  const cfg = {...config, notes:[{member:'Member C',from:'2026-11-23',to:'2026-11-24',text:'공지 메모'}]};
  assert.match(buildMessage(member,'2026-11-24',base(),cfg),/공지 메모/);
  assert.doesNotMatch(buildMessage(member,'2026-11-25',base(),cfg),/공지 메모/);
  assert.doesNotMatch(buildMessage(config.members[0],'2026-11-24',base(),cfg),/공지 메모/);
});
test('only today and this-week sections are shown (no collaboration, unscheduled or PR sections)',()=> {
  const other = config.members.find(m=>m.name === 'Member E');
  assert.doesNotMatch(buildMessage(other,'2026-11-23',base(),config),/협업 요청|4\.1\.2/);
  assert.doesNotMatch(buildMessage(member,'2026-11-24',base([row.replace('2026-11-25','')]),config),/종료일 미정|4\.1\.2/);
  const msg = buildMessage(member,'2026-11-23',base(),config,true);
  assert.doesNotMatch(msg,/첫 알림|PR|협업 요청|마감 지남/);
  const headings = buildBriefing(member,'2026-11-26',base([row, row.replace('4.1.2,','4.1.9,').replaceAll('2026-11-25','2026-11-27')]),config).sections.map(s=>s.heading);
  assert.deepEqual(headings,['🔥 오늘 할 일  1','🗓️ 이번 주 마감  1']);
});
test('untrusted titles are escaped so source cannot inject Slack mentions',()=> {
  const snapshot=base(); snapshot.tasks[0].title='<!everyone> <@U123>';
  const msg=buildMessage(member,'2026-11-25',snapshot,config);
  assert.doesNotMatch(msg,/<!everyone>|<@U123>/); assert.match(msg,/&lt;!everyone&gt;/);
  snapshot.tasks[0].title='FR-01~06·NFR-01~02';
  assert.match(buildMessage(member,'2026-11-25',snapshot,config),/FR-01～06·NFR-01～02/);
});
test('state corruption and duplicate delivery receipts fail closed',()=> {
  const entry={date:'2026-11-17',member:'Member C',team:'T123',status:'sent'};
  assert.equal(readState(JSON.stringify({version:1,deliveries:[entry]})).length,1);
  assert.throws(()=>readState('bad json'));
  assert.throws(()=>readState(JSON.stringify({version:1,deliveries:[entry,entry]})));
});
test('recipients require all five verified distinct ids and workspace',()=> {
  assert.equal(validateRecipients(mapping,config),mapping);
  assert.throws(()=>validateRecipients({...mapping,users:{...mapping.users,'Member B':mapping.users['Member A']}},config));
  assert.throws(()=>validateRecipients({team_id:'',users:mapping.users},config));
});

function harness(overrides={}) {
  const calls=[],writes=[];
  return { calls,writes,options:{config,members:[member],date:'2026-11-23',snapshot:base(),ledger:[],mapping,
    slackCall:async(method,body)=>{calls.push({method,body});return method==='conversations.open'?{channel:{id:'D123'}}:{ts:'123.456'};},
    reserve:async item=>{writes.push({...item});return{id:99};},
    update:async(id,item)=>{writes.push({...item});},...overrides}};
}
test('first success stores receipt; same-day rerun sends zero additional messages',async()=> {
  const h=harness(); const result=await deliver(h.options);
  assert.equal(result.failures.length,0); assert.equal(h.writes[0].status,'pending'); assert.equal(h.writes[1].status,'sent');
  assert.equal(h.writes[1].firstIncluded,true);
  const post=h.calls.find(c=>c.method==='chat.postMessage').body;
  assert.equal(post.blocks[0].type,'header'); assert.match(post.text,/Member C님/);
  const rerun=harness({ledger:h.options.ledger}); await deliver(rerun.options); assert.equal(rerun.calls.length,0);
});
test('later-day delivery still posts a block message',async()=> {
  const h=harness({ledger:[{date:'2026-11-20',member:member.name,team:'T123',status:'sent'}]});
  await deliver(h.options); assert.equal(h.calls[1].body.blocks[0].type,'header');
});
test('scheduling saves a Slack receipt and blocks duplicate scheduled or immediate sends',async()=> {
  const postAt = Date.parse('2026-11-23T09:00:00+09:00') / 1000;
  const h = harness({postAt,slackCall:async(method,body)=>{
    h.calls.push({method,body});
    return method === 'conversations.open' ? {channel:{id:'D123'}} : {scheduled_message_id:'Q123'};
  }});
  const result = await deliver(h.options);
  assert.deepEqual(result.failures,[]);
  assert.deepEqual(h.calls.map(c=>c.method),['conversations.open','chat.scheduleMessage']);
  assert.equal(h.calls[1].body.post_at,postAt);
  assert.equal(h.calls[1].body.blocks[0].type,'header');
  assert.equal(h.writes[0].status,'pending');
  const [accepted] = readState(JSON.stringify({version:1,deliveries:h.options.ledger}));
  assert.deepEqual(accepted,{date:'2026-11-23',member:member.name,team:'T123',status:'scheduled',
    firstIncluded:true,scheduledMessageId:'Q123',postAt,channel:'D123'});

  for (const retryPostAt of [postAt,undefined]) {
    const retry = harness({ledger:[accepted],postAt:retryPostAt});
    assert.deepEqual((await deliver(retry.options)).failures,[]);
    assert.deepEqual(retry.calls,[]);
  }
});

test('an unconfirmed Slack schedule stays pending and prevents an automatic retry',async()=> {
  const h = harness({postAt:Date.parse('2026-11-23T09:00:00+09:00') / 1000});
  assert.equal((await deliver(h.options)).failures.length,1);
  assert.equal(h.writes.length,1);
  assert.equal(h.writes[0].status,'pending');
  const retry = harness({ledger:h.writes,postAt:h.options.postAt});
  assert.equal((await deliver(retry.options)).failures.length,1);
  assert.deepEqual(retry.calls,[]);
});
test('reservation failure prevents message; ambiguous delivery never retries automatically',async()=> {
  const h=harness({reserve:async()=>{throw new Error('reservation failed');}});
  assert.equal((await deliver(h.options)).failures.length,1); assert.equal(h.calls.filter(c=>c.method==='chat.postMessage').length,0);
  const ambiguous=harness({ledger:[{date:'2026-11-20',member:member.name,team:'T123',status:'pending'}]});
  assert.equal((await deliver(ambiguous.options)).failures.length,1); assert.equal(ambiguous.calls.length,0);
});
test('post succeeds but receipt save fails: pending reservation remains',async()=> {
  const h=harness({update:async()=>{throw new Error('ledger write failed');}});
  assert.equal((await deliver(h.options)).failures.length,1);
  assert.equal(h.writes.length,1); assert.equal(h.writes[0].status,'pending');
});
test('one rejected recipient does not stop other recipients and can be retried safely',async()=> {
  let n=0; const h=harness({members:[member,config.members[0]],slackCall:async(method)=>{
    if(method==='conversations.open')return{channel:{id:'D123'}};
    if(n++===0){const e=new Error('Slack rejected');e.rejected=true;throw e;}
    return{ts:'1.2'};
  }});
  const result=await deliver(h.options);
  assert.equal(result.failures.length,1); assert.equal(result.results.length,1);
  assert.equal(h.writes[1].status,'rejected'); assert.equal(h.writes[3].status,'sent');
});
test('GitHub pages do not silently truncate at 100',async()=> {
  let n=0; const items=await pages('https://api.github.com/repos/a/b/pulls',{},async()=>++n===1?Array(100).fill({}):[{}]);
  assert.equal(items.length,101); assert.equal(n,2);
});
test('HTTP write timeout is attempted once; no blind delivery retry',async()=> {
  let n=0;
  await assert.rejects(()=>request('https://slack.com/api/chat.postMessage',{method:'POST',fetcher:async()=>{n++;throw new Error('timeout');}}));
  assert.equal(n,1);
});
test('source failures abort collection rather than treat missing Jira as zero progress',async()=> {
  await assert.rejects(()=>collect(config,{GH_READ_TOKEN:'test',JIRA_EMAIL:'test',JIRA_API_TOKEN:'test'},async(url)=>url.includes('google')?header+'\n'+row:{issues:[],isLast:true}),/Jira JEV 조회가 비어/);
});

test('state storage uses branch and optimistic blob SHA for reservation then acknowledgement',async()=> {
  const writes=[]; let counter=0;
  const store=await stateStore(config,'test-token',async(url,options)=>{
    if(options.method==='PUT') { writes.push(options.body); return {content:{sha:`new${++counter}`}}; }
    if(url.includes('/contents/')) return {sha:'old',encoding:'base64',content:Buffer.from(JSON.stringify({version:1,deliveries:[]})).toString('base64')};
    throw new Error('unexpected request');
  });
  const item={date:'2026-11-17',member:member.name,team:'T123',status:'pending'};
  const receipt=await store.reserve(item); await store.update(receipt.id,{...item,status:'sent'});
  assert.equal(writes[0].branch,'notification-state'); assert.equal(writes[0].sha,'old');
  assert.equal(writes[1].sha,'new1');
  assert.equal(readState(Buffer.from(writes[1].content,'base64').toString('utf8'))[0].status,'sent');
});
test('state write conflict aborts reservation',async()=> {
  const store=await stateStore(config,'test',async(url,options)=>{
    if(options.method==='PUT') throw new Error('HTTP 409');
    return{sha:'old',encoding:'base64',content:Buffer.from('{"version":1,"deliveries":[]}').toString('base64')};
  });
  await assert.rejects(()=>store.reserve({date:'2026-11-17',member:member.name,team:'T123',status:'pending'}),/409/);
});

test('Slack user lookup sends the user outside a JSON body',async()=> {
  const expectedUser='U123TEST';
  const wire=[];
  const call=(url,options)=>request(url,{...options,fetcher:async(input,init)=>{
    const parsed=new URL(input);
    wire.push({url:parsed,init});
    // This endpoint ignores JSON bodies, like Slack users.info.
    const user=parsed.searchParams.get('user');
    return {ok:true,json:async()=>user===expectedUser
      ? {ok:true,user:{id:user,team_id:'T123'}}
      : {ok:false,error:'user_not_found'}};
  }});
  const result=await slack('users.info','test-token',{user:expectedUser},call);
  assert.equal(result.user.id,expectedUser);
  assert.equal(wire.length,1);
  assert.equal(wire[0].init.method,'GET');
  assert.equal(wire[0].init.body,undefined);
  assert.equal(wire[0].init.headers.Authorization,'Bearer test-token');
  assert.equal(wire[0].url.searchParams.has('token'),false);
});

test('Slack message payload stays JSON and an ambiguous send is never retried',async()=> {
  const wire=[];
  const body={channel:'D123',text:'개발 일정 & 확인'};
  const call=(url,options)=>request(url,{...options,fetcher:async(input,init)=>{
    wire.push({input,init});
    throw new Error('timeout after write');
  }});
  await assert.rejects(()=>slack('chat.postMessage','test-token',body,call),/연결 실패\/시간 초과/);
  assert.equal(wire.length,1);
  assert.equal(wire[0].input,'https://slack.com/api/chat.postMessage');
  assert.equal(wire[0].init.method,'POST');
  assert.equal(wire[0].init.headers['Content-Type'],'application/json; charset=utf-8');
  assert.deepEqual(JSON.parse(wire[0].init.body),body);
});
