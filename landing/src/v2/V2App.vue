<script setup lang="ts">
/*
  새 랜딩 (/v2/): 과제 흐름 그대로 한 장에.
  관계 질문 영상 → Jev 표기 통합 → 지식 그래프 근거 경로 → 노드 클릭 → 검증 수치 → 다운로드.
  숫자는 모두 실제 값 (로컬 실행본 응답, Jev jev-1.13.0 판정, ai/config/models.yml 의 측정 주석).
*/
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import logoUrl from '../assets/logo.png'
import { DMG_RELEASES } from '../data/release'

const VIDEO = '/video/jevra-chat-intro.mp4?v=17'
const POSTER = '/video/jevra-chat-intro-poster.png?v=17'
const DURATION = 81.5   /* JevRA_v17.mp4 (1920x1080 60fps) */

interface Chapter { num: string; label: string; start: number; end: number; jump: number }
const CHAPTERS: Chapter[] = [
  { num: '01', label: '챗봇에 질문', start: 0, end: 5.75, jump: 0 },
  { num: '02', label: 'Jev 정규화', start: 5.75, end: 16, jump: 6.5 },
  { num: '03', label: '재질의 · 대화 맥락', start: 16, end: 27, jump: 16.5 },
  { num: '04', label: '인재 검색 · 핵심 태그', start: 27, end: 38.25, jump: 27.5 },
  { num: '05', label: '추천 근거', start: 38.25, end: 46.75, jump: 39 },
  { num: '06', label: '보기 전환', start: 46.75, end: 53.75, jump: 47.25 },
  { num: '07', label: '유사 경험', start: 53.75, end: 59.75, jump: 54.25 },
  { num: '08', label: '역할 분포', start: 59.75, end: 64.75, jump: 60.25 },
  { num: '09', label: '숙련도 비교', start: 64.75, end: 70.5, jump: 65.25 },
  { num: '10', label: '탐색 기록', start: 70.5, end: DURATION, jump: 71 },
]

/* 함께한 기관: 로고는 SKALA 공식 사이트 푸터(고용노동부·대한상공회의소·SKALA)와 팀 발표 템플릿(SK AX) 원본.
   -w 는 어두운 바탕용, -k 는 밝은 바탕용 (흰 글자만 검게, 태극·보라 획 등 색은 그대로) */
const PARTNERS = [
  { id: 'skax', name: 'SK AX', h: 46 },
  { id: 'moel', name: '고용노동부', h: 34 },
  { id: 'korcham', name: '대한상공회의소', h: 25 },
  { id: 'skala', name: 'SKALA', h: 27 },
]

/* 01 섹션: 경력 입력·Jev 정규화 모션그래픽 (mdnorm.html, 46.0초) */
const NORM_SRC = '/v2/mdnorm.html?embed=1&v=3'
const NORM_DURATION = 46
const NORM_CHAPTERS: Chapter[] = [
  { num: '01', label: '소개', start: 0, end: 4.4, jump: 0 },
  { num: '02', label: '화면에서 입력', start: 4.4, end: 15.35, jump: 4.9 },
  { num: '03', label: '템플릿 md', start: 15.35, end: 26.65, jump: 15.8 },
  { num: '04', label: '같은 md 결과', start: 26.65, end: 31, jump: 27.1 },
  { num: '05', label: 'Jev 정규화', start: 31, end: 41.6, jump: 31.5 },
  { num: '06', label: '정리', start: 41.6, end: NORM_DURATION, jump: 42.1 },
]

/* 실제 응답 1: 조건에 맞는 24명 중 10명, 상위 3명 (evidence.webp 실측) */
interface RecItem { rank: number; id: string; exp: string; now: string; chips: string[] }
const RECS_MATCH: RecItem[] = [
  { rank: 1, id: 'V013', exp: '경력 22년', now: '대기 중', chips: ['추천도 0.92', 'Spring Boot 0.90', '한국철도공사 0.95'] },
  { rank: 2, id: 'V107', exp: '경력 27.4년', now: '투입 중', chips: ['추천도 0.90', 'Spring Boot 0.87', '한국철도공사 0.94'] },
  { rank: 3, id: 'V162', exp: '경력 31.4년', now: '대기 중', chips: ['추천도 0.90', 'Spring Boot 0.86', '한국철도공사 0.95'] },
]
/* 실제 응답 2: P0297 참여자 50명 중 10명, 상위 3명 (drill.webp 실측) */
const RECS_DRILL: RecItem[] = [
  { rank: 1, id: 'V065', exp: '경력 30.3년', now: '대기 중', chips: ['추천도 0.93', 'P0297 포털 고도화 0.93'] },
  { rank: 2, id: 'V068', exp: '경력 27.2년', now: '대기 중', chips: ['추천도 0.93', 'P0297 포털 고도화 0.93'] },
  { rank: 3, id: 'V094', exp: '경력 30.4년', now: '대기 중', chips: ['추천도 0.92', 'P0297 포털 고도화 0.92'] },
]

interface ChatTurn {
  id: 'match' | 'drill'
  question: string
  tags: { label: string; tone: 'client' | 'tech' | 'proj' }[]
  summary: string
  graphTitle: string
  graphHint: string
  recsHead: string
  recs: RecItem[]
  nextPrompt: string
  nextCta: string
}

const CHAT_TURNS: Record<'match' | 'drill', ChatTurn> = {
  match: {
    id: 'match',
    question: '한국철도공사 프로젝트를 함께 수행한 사람 중 Spring Boot 경험이 있는 사람은?',
    tags: [
      { label: '한국철도공사', tone: 'client' },
      { label: 'Spring Boot', tone: 'tech' },
    ],
    summary: '조건에 맞는 24명 중 상위 10명을 찾았어요. 1위 V013은 한국철도공사 포털 고도화(P0297) PL 경력과 Spring Boot 역량을 모두 보유하고 있습니다.',
    graphTitle: '추천 근거 경로 · V013',
    graphHint: 'P0297 노드를 누르면 참여자를 바로 이어서 물어봅니다',
    recsHead: '조건에 맞는 24명 중 10명 · 상위 3명',
    recs: RECS_MATCH,
    nextPrompt: '한국철도공사 대국민 온라인 업무 포털 고도화 참여자들의 기술과 역할',
    nextCta: 'P0297 참여자들의 기술과 역할 이어서 물어보기',
  },
  drill: {
    id: 'drill',
    question: '한국철도공사 대국민 온라인 업무 포털 고도화 참여자들의 기술과 역할',
    tags: [
      { label: 'P0297 포털 고도화', tone: 'proj' },
      { label: '보유 기술 · 역할', tone: 'tech' },
    ],
    summary: 'P0297 참여자 50명 중 상위 10명과 연결된 기술·역할을 펼쳤어요. 1위 V065를 포함해 프로젝트 핵심 참여자를 바로 비교할 수 있습니다.',
    graphTitle: '꼬리 질문 확장 · P0297 참여자',
    graphHint: '프로젝트 중심 관계 확장 결과',
    recsHead: '조건에 맞는 50명 중 10명 · 상위 3명',
    recs: RECS_DRILL,
    nextPrompt: '한국철도공사 프로젝트를 함께 수행한 사람 중 Spring Boot 경험이 있는 사람은?',
    nextCta: '처음 인재 추천 질문으로 돌아가기',
  },
}

const chatMode = ref<'match' | 'drill'>('match')
const chatTyping = ref(false)
let chatTimer = 0
const currentTurn = computed(() => CHAT_TURNS[chatMode.value])

function switchChat(target?: 'match' | 'drill') {
  const next: 'match' | 'drill' = target ?? (chatMode.value === 'match' ? 'drill' : 'match')
  if (next === chatMode.value && !chatTyping.value) return
  window.clearTimeout(chatTimer)
  if (reduceMotion.value) {
    chatMode.value = next
    chatTyping.value = false
    return
  }
  chatTyping.value = true
  chatTimer = window.setTimeout(() => {
    chatMode.value = next
    chatTyping.value = false
  }, 340)
}

/* 측정값 (개발용 가상 프로필 200건, jev-1.13.0) */
const METRICS = [
  { value: '68.3', unit: '%', label: '자동 반영 비율', desc: '확신도 0.8 이상이라 사람 손 없이 즉시 그래프에 반영된 판정' },
  { value: '100', unit: '%', label: '자동 반영 정밀도', desc: '자동으로 합쳐진 판정 전부 정답, 잘못 묶인 오탐 0건' },
  { value: '97.2', unit: '%', label: '경계 구간 정답률', desc: '0.8~0.9의 애매한 경계에서도 1순위 후보가 정답' },
  { value: '45.6', unit: '%', label: '0.5 미만 정답률', desc: '절반 이하 구간은 억지로 추천하지 않고 HR 검토로 전달' },
  { value: '0.19', unit: '초', label: '판정 1건 평균', desc: '가장 느린 호출도 0.45초, 대화 흐름을 끊지 않는 속도' },
]

/* 근거 경로 배치: 챗봇 답변 안 임베드 그래프 (넓은 화면 / 모바일) */
type P = [number, number]
interface PathLayout { vb: string; v: P; p: P; c: P; s: P; q: P; lPart: P; lClient: P; lTech: P }
const WIDE: PathLayout = { vb: '0 0 620 248', v: [92, 162], p: [292, 82], c: [524, 82], s: [524, 188], q: [322, 212], lPart: [192, 122], lClient: [408, 82], lTech: [315, 194] }
const NARROW: PathLayout = { vb: '0 0 340 274', v: [58, 172], p: [170, 86], c: [284, 86], s: [284, 212], q: [180, 234], lPart: [114, 129], lClient: [227, 86], lTech: [176, 213] }
const narrow = ref(false)
const G = computed(() => (narrow.value ? NARROW : WIDE))

/* 꼬리 질문(P0297 중심 확장) 배치 */
interface DrillLayout { vb: string; center: P; p1: P; p2: P; p3: P; more: P; m1: P; m2: P; m3: P; mMore: P }
const DRILL_WIDE: DrillLayout = { vb: '0 0 620 248', center: [310, 128], p1: [116, 62], p2: [504, 62], p3: [116, 188], more: [504, 188], m1: [213, 95], m2: [407, 95], m3: [213, 158], mMore: [407, 158] }
const DRILL_NARROW: DrillLayout = { vb: '0 0 340 274', center: [170, 134], p1: [64, 60], p2: [276, 60], p3: [64, 206], more: [276, 206], m1: [117, 97], m2: [223, 97], m3: [117, 170], mMore: [223, 170] }
const D = computed(() => (narrow.value ? DRILL_NARROW : DRILL_WIDE))
const xy = (p: P) => `${p[0]} ${p[1]}`
const tr = (p: P) => `translate(${p[0]} ${p[1]})`

const pct = (v: number) => `${(v * 100).toFixed(2)}%`
const releases = [DMG_RELEASES.arm64, DMG_RELEASES.x64, DMG_RELEASES['win-x64']]

/* ── 영상: 스크롤해서 고정 자리에 딱 멈추면 처음부터 재생, 구간 바로가기 ── */
const video = ref<HTMLVideoElement | null>(null)
const stage = ref<HTMLElement | null>(null)
const now = ref(0)
const playing = ref(false)
const userPaused = ref(false)
const reduceMotion = ref(false)
let raf = 0
let io: IntersectionObserver | null = null
let inView = false   /* 영상이 25% 이상 보이는지 */
let started = false  /* 한 번이라도 재생을 시작했는지 (처음 고정 때만 0초로) */
let manual = false   /* 고정 전에 직접 재생·이동했으면 스크롤 규칙보다 우선 */
let blocked = false  /* 브라우저가 자동 재생을 막으면 사용자가 누를 때까지 다시 안 시도 */

const active = computed(() => {
  const i = CHAPTERS.findIndex(c => now.value >= c.start && now.value < c.end)
  return i === -1 ? CHAPTERS.length - 1 : i
})
const progress = computed(() => Math.min(1, now.value / DURATION))
const fill = (c: Chapter) => Math.min(1, Math.max(0, (now.value - c.start) / (c.end - c.start)))

/* ── 스크롤 고정: 맨 위에선 영상이 뒤로 기울어 있다가, 고정 자리(상단 바 아래)에 닿으면 평평해지고 잠시 머묾 ── */
const zone = ref<HTMLElement | null>(null)
const tilt = ref(0)
const PIN_TOP = 76 /* 상단 바 64 + 여백 12, CSS 의 .player top 과 같음 */
function updateTilt() {
  if (reduceMotion.value || !zone.value) { tilt.value = 1; return }
  const zoneTop = zone.value.getBoundingClientRect().top + window.scrollY
  const t = Math.min(1, Math.max(0, window.scrollY / Math.max(1, zoneTop - PIN_TOP)))
  tilt.value = Math.round(t * 1000) / 1000
}

/* 고정(--t = 1)되어 있고 화면에 보일 때만 재생. 고정 전·위로 되돌아가면 멈춤 */
function autoPlay() {
  const v = video.value
  if (!v || userPaused.value || blocked) return
  const want = inView && (tilt.value >= 1 || manual)
  if (want && v.paused) {
    if (!started) { v.currentTime = 0; now.value = 0; started = true }
    play()
  } else if (!want && !v.paused) v.pause()
}
function tick(ts: number) {
  if (video.value) now.value = video.value.currentTime
  updateTilt()
  autoPlay()
  tickNorm(ts)
  raf = requestAnimationFrame(tick)
}
function play() { video.value?.play().catch(() => { playing.value = false; blocked = true }) }
/* 사용자가 직접 재생·이동한 경우 */
function userPlay() { userPaused.value = false; blocked = false; started = true; manual = true; play() }
function toggle() {
  const v = video.value
  if (!v) return
  if (v.paused) userPlay()
  else { userPaused.value = true; v.pause() }
}
function seek(c: Chapter) {
  const v = video.value
  if (!v) return
  v.currentTime = c.jump
  now.value = c.jump
  userPlay()
}

/* ── 유튜브식 구간 바: 한 줄을 구간 길이대로 나눔. 누른 자리로 이동, 끌어서 탐색 ── */
const bar = ref<HTMLElement | null>(null)
const hoverT = ref<number | null>(null)
let dragging = false
const chapterAt = (t: number) => {
  const i = CHAPTERS.findIndex(c => t >= c.start && t < c.end)
  return i === -1 ? CHAPTERS.length - 1 : i
}
const hoverIdx = computed(() => (hoverT.value === null ? -1 : chapterAt(hoverT.value)))
const hoverFill = (c: Chapter) => (hoverT.value === null ? 0 : Math.min(1, Math.max(0, (hoverT.value - c.start) / (c.end - c.start))))
const fmt = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`
function timeAt(e: PointerEvent) {
  const r = bar.value!.getBoundingClientRect()
  return Math.min(DURATION - 0.05, Math.max(0, ((e.clientX - r.left) / r.width) * DURATION))
}
function seekTo(t: number) {
  const v = video.value
  if (!v) return
  v.currentTime = t
  now.value = t
  userPlay()
}
function onBarDown(e: PointerEvent) {
  dragging = true
  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  hoverT.value = timeAt(e)
  seekTo(hoverT.value)
}
function onBarMove(e: PointerEvent) {
  if (e.pointerType !== 'mouse' && !dragging) return
  hoverT.value = timeAt(e)
  if (dragging) seekTo(hoverT.value)
}
function onBarUp(e: PointerEvent) {
  dragging = false
  if (e.pointerType !== 'mouse') hoverT.value = null
}
function onBarLeave() { if (!dragging) hoverT.value = null }
/* 좌우 5초, PageUp/PageDown 은 앞뒤 구간, Home/End */
function onBarKey(e: KeyboardEvent) {
  const n = CHAPTERS.length
  if (e.key === 'ArrowRight' || e.key === 'ArrowUp') seekTo(Math.min(DURATION - 0.05, now.value + 5))
  else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') seekTo(Math.max(0, now.value - 5))
  else if (e.key === 'PageDown') seek(CHAPTERS[(active.value + 1) % n])
  else if (e.key === 'PageUp') seek(CHAPTERS[(active.value - 1 + n) % n])
  else if (e.key === 'Home') seek(CHAPTERS[0])
  else if (e.key === 'End') seek(CHAPTERS[n - 1])
  else return
  e.preventDefault()
}

/* ── 01 섹션 mdnorm.html 모션그래픽 제어 ── */
interface NormWindow extends Window {
  __render?: (t: number) => void
  __ready?: Promise<boolean>
}
const normStage = ref<HTMLElement | null>(null)
const normFrame = ref<HTMLIFrameElement | null>(null)
const normBar = ref<HTMLElement | null>(null)
const normNow = ref(0)
const normPlaying = ref(false)
const normHoverT = ref<number | null>(null)
let normReady = false
let normInView = false
let normUserPaused = false
let normDragging = false
let normLastTs = 0
let normIo: IntersectionObserver | null = null

const normActive = computed(() => {
  const i = NORM_CHAPTERS.findIndex(c => normNow.value >= c.start && normNow.value < c.end)
  return i === -1 ? NORM_CHAPTERS.length - 1 : i
})
const normProgress = computed(() => Math.min(1, normNow.value / NORM_DURATION))
const normFill = (c: Chapter) => Math.min(1, Math.max(0, (normNow.value - c.start) / (c.end - c.start)))
const normChapterAt = (t: number) => {
  const i = NORM_CHAPTERS.findIndex(c => t >= c.start && t < c.end)
  return i === -1 ? NORM_CHAPTERS.length - 1 : i
}
const normHoverIdx = computed(() => (normHoverT.value === null ? -1 : normChapterAt(normHoverT.value)))
const normHoverFill = (c: Chapter) => (normHoverT.value === null ? 0 : Math.min(1, Math.max(0, (normHoverT.value - c.start) / (c.end - c.start))))

function renderNorm(t: number) {
  const cw = normFrame.value?.contentWindow as NormWindow | null
  if (normReady && cw?.__render) cw.__render(t)
}
let normLoadBound = false
function onNormLoad() {
  if (normLoadBound) return
  const cw = normFrame.value?.contentWindow as NormWindow | null
  if (!cw || !cw.__ready) return
  normLoadBound = true
  Promise.resolve(cw.__ready).then(() => {
    normReady = true
    if (reduceMotion.value && normNow.value === 0) normNow.value = 38.2
    renderNorm(normNow.value)
  })
}
function tickNorm(ts: number) {
  const want = normReady && normInView && !normUserPaused && !normDragging
  normPlaying.value = want
  if (!want) {
    normLastTs = 0
    return
  }
  if (normLastTs > 0) {
    const dt = Math.min(0.1, (ts - normLastTs) / 1000)
    normNow.value = (normNow.value + dt) % NORM_DURATION
  }
  normLastTs = ts
  renderNorm(normNow.value)
}
function toggleNorm() {
  normUserPaused = !normUserPaused
  if (!normUserPaused) normLastTs = 0
}
function seekNormTo(t: number) {
  normNow.value = Math.min(NORM_DURATION - 0.05, Math.max(0, t))
  normUserPaused = false
  normLastTs = 0
  renderNorm(normNow.value)
}
function seekNorm(c: Chapter) { seekNormTo(c.jump) }
function normTimeAt(e: PointerEvent) {
  const r = normBar.value!.getBoundingClientRect()
  return Math.min(NORM_DURATION - 0.05, Math.max(0, ((e.clientX - r.left) / r.width) * NORM_DURATION))
}
function onNormBarDown(e: PointerEvent) {
  normDragging = true
  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  normHoverT.value = normTimeAt(e)
  seekNormTo(normHoverT.value)
}
function onNormBarMove(e: PointerEvent) {
  if (e.pointerType !== 'mouse' && !normDragging) return
  normHoverT.value = normTimeAt(e)
  if (normDragging) seekNormTo(normHoverT.value)
}
function onNormBarUp(e: PointerEvent) {
  normDragging = false
  if (e.pointerType !== 'mouse') normHoverT.value = null
}
function onNormBarLeave() { if (!normDragging) normHoverT.value = null }
function onNormBarKey(e: KeyboardEvent) {
  const n = NORM_CHAPTERS.length
  if (e.key === 'ArrowRight' || e.key === 'ArrowUp') seekNormTo(Math.min(NORM_DURATION - 0.05, normNow.value + 5))
  else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') seekNormTo(Math.max(0, normNow.value - 5))
  else if (e.key === 'PageDown') seekNorm(NORM_CHAPTERS[(normActive.value + 1) % n])
  else if (e.key === 'PageUp') seekNorm(NORM_CHAPTERS[(normActive.value - 1 + n) % n])
  else if (e.key === 'Home') seekNorm(NORM_CHAPTERS[0])
  else if (e.key === 'End') seekNorm(NORM_CHAPTERS[n - 1])
  else return
  e.preventDefault()
}

let mq: MediaQueryList | null = null
const onMq = () => { narrow.value = !!mq?.matches }

onMounted(() => {
  mq = window.matchMedia('(max-width: 640px)')
  onMq()
  mq.addEventListener('change', onMq)
  const v = video.value
  if (!v) return
  reduceMotion.value = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  v.addEventListener('play', () => { playing.value = true })
  v.addEventListener('pause', () => { playing.value = false })
  if (reduceMotion.value) {
    userPaused.value = true
    normUserPaused = true
    normNow.value = 38.2
  }
  /* 보이는지만 기록하고, 재생·정지는 autoPlay 가 고정 여부와 함께 판단 */
  io = new IntersectionObserver(([entry]) => { inView = entry.isIntersecting }, { threshold: 0.25 })
  if (stage.value) io.observe(stage.value)
  normIo = new IntersectionObserver(([entry]) => { normInView = entry.isIntersecting }, { threshold: 0.1 })
  if (normStage.value) normIo.observe(normStage.value)
  onNormLoad()
  raf = requestAnimationFrame(tick)
})
onBeforeUnmount(() => {
  cancelAnimationFrame(raf)
  window.clearTimeout(chatTimer)
  io?.disconnect()
  normIo?.disconnect()
  mq?.removeEventListener('change', onMq)
})
</script>

<template>
  <header class="nav">
    <div class="wrap nav-in">
      <a class="brand" href="#top" aria-label="JevRA 맨 위로">
        <img :src="logoUrl" alt="" width="16" height="24" />
        <span>JevRA</span>
      </a>
      <a class="btn btn-pri btn-sm" href="#download">다운로드</a>
    </div>
  </header>

  <main id="top">
    <!-- ───── 첫 화면 ───── -->
    <section class="hero" aria-labelledby="hero-title">
      <div class="hero-bg" aria-hidden="true" />
      <div class="wrap">
        <!-- 로고 + powered by Jev -->
        <div v-reveal class="lockup">
          <span class="lockup-brand"><img :src="logoUrl" alt="" width="28" height="42" />JevRA</span>
          <i class="lockup-div" aria-hidden="true" />
          <span class="lockup-pow">
            <svg viewBox="3.6 4.9 16 22.4" width="12" height="17" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="M12 6 L4.6 9.8 L4.6 18 L8.3 19.9 L8.3 24.2 L12 26.2 L18.6 22.8 L18.6 13.6 L16 12.2 L16 8.1 Z M12 6 V10.2 L8.4 12.1 L12 14 L16 12.1 L12 10.2 M8.4 12.1 V16 L4.6 18 M8.4 16 L12 18 L8.3 19.9 M12 14 V18 M16 12.1 V19.5 M8.3 23.3 L16 19.5 L18.6 20.8" /></svg>
            powered by <b>Jev</b>
          </span>
        </div>
        <h1 id="hero-title" v-reveal="1" class="hero-title">
          <span class="t-a">이 프로젝트, </span><br class="br-sm" /><span class="grad">누구한테 맡기죠?</span>
        </h1>
        <p v-reveal="2" class="hero-lead">
          JevRA에 그대로 물어보세요. <b>흩어진 경력을 하나로 묶어</b>, <b>근거 있는 적임자</b>를 바로 찾아드립니다.
        </p>
        <div v-reveal="3" class="hero-cta">
          <a class="btn btn-pri" :href="DMG_RELEASES.arm64.downloadUrl" download>
            <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" width="17" height="17"><path d="M18.71 19.5c-.83 1.24-1.71 2.45-3.05 2.47-1.34.03-1.77-.79-3.29-.79-1.53 0-2 .77-3.27.82-1.31.05-2.3-1.32-3.14-2.53C4.25 17 2.94 12.45 4.7 9.39c.87-1.52 2.43-2.48 4.12-2.51 1.28-.02 2.5.87 3.29.87.78 0 2.26-1.07 3.81-.91.65.03 2.47.26 3.64 1.98-.09.06-2.17 1.28-2.15 3.81.03 3.02 2.65 4.03 2.68 4.04-.03.07-.42 1.44-1.38 2.83M15.97 6.33c.67-.81 1.12-1.94 1-3.08-.96.04-2.13.64-2.82 1.45-.62.71-1.16 1.86-1.01 2.97 1.07.08 2.16-.54 2.83-1.34" /></svg>
            Mac용 다운로드<small>Apple Silicon</small>
          </a>
          <a class="btn btn-soft" :href="DMG_RELEASES.x64.downloadUrl" download>Intel용 다운로드</a>
          <a class="btn btn-soft" :href="DMG_RELEASES['win-x64'].downloadUrl" download>Windows용 다운로드</a>
        </div>

        <!-- 함께한 기관 (노션 고객사 줄처럼) -->
        <ul v-reveal="3" class="partners" aria-label="SKALA 과정을 함께한 기관">
          <li v-for="p in PARTNERS" :key="p.id">
            <img class="on-dark" :src="`/v2/partners/${p.id}-w.png`" :alt="p.name" :style="{ height: `${p.h}px` }" />
            <img class="on-light" :src="`/v2/partners/${p.id}-k.png`" alt="" :style="{ height: `${p.h}px` }" />
          </li>
        </ul>

        <!-- 영상: 스크롤하면 기울어진 화면이 펴지면서 화면에 잠시 고정 -->
        <div ref="zone" class="pin-zone">
        <div id="flow" ref="stage" class="player" :style="{ '--t': tilt }">
          <div class="player-in">
          <div class="frame">
            <video
              ref="video"
              :src="VIDEO"
              :poster="POSTER"
              muted
              loop
              playsinline
              preload="auto"
              aria-label="JevRA 인재 검색 시연 영상: 자연어 질문, Jev 자동 정규화, 대화 맥락 재질의, 인재 검색과 핵심 태그, 경력기술서 원문 추천 근거, 관계 그래프와 산점도 보기 전환, 유사 경험·역할 분포·숙련도 비교, 탐색 기록 다시 열기"
              @click="toggle"
            />
            <button type="button" class="play" :aria-label="playing ? '영상 일시정지' : '영상 재생'" @click="toggle">
              <svg v-if="playing" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6.5" y="5" width="4" height="14" rx="1.2" /><rect x="13.5" y="5" width="4" height="14" rx="1.2" /></svg>
              <svg v-else viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8.5 5.5v13l10.5-6.5z" /></svg>
            </button>
          </div>
          <!-- 유튜브식 구간 바 -->
          <div class="ctrl">
            <div
              ref="bar"
              class="tl"
              :class="{ hovering: hoverT !== null }"
              role="slider"
              tabindex="0"
              aria-label="영상 재생 위치 (PageUp·PageDown 으로 구간 이동)"
              :aria-valuemin="0"
              :aria-valuemax="Math.round(DURATION)"
              :aria-valuenow="Math.round(now)"
              :aria-valuetext="`${fmt(now)}, ${CHAPTERS[active].num} ${CHAPTERS[active].label}`"
              @pointerdown="onBarDown"
              @pointermove="onBarMove"
              @pointerup="onBarUp"
              @pointercancel="onBarUp"
              @pointerleave="onBarLeave"
              @keydown="onBarKey"
            >
              <span
                v-for="(c, i) in CHAPTERS"
                :key="c.num"
                class="seg"
                :class="{ hov: hoverIdx === i }"
                :style="{ left: pct(c.start / DURATION), width: `calc(${pct((c.end - c.start) / DURATION)} - 3px)` }"
              >
                <i class="seg-hov" :style="{ transform: `scaleX(${hoverFill(c)})` }" />
                <i class="seg-fill" :style="{ transform: `scaleX(${fill(c)})` }" />
              </span>
              <i class="knob" :style="{ left: pct(progress) }" aria-hidden="true" />
            </div>
            <!-- 구간 이름: 평소엔 숨기고 현재 구간(또는 바에 올린 구간)만 해당 칸 아래에 표시 -->
            <div class="labs">
              <button
                v-for="(c, i) in CHAPTERS"
                :key="c.num"
                type="button"
                class="lab"
                :class="{
                  on: active === i && (hoverIdx === -1 || hoverIdx === i),
                  hov: hoverIdx === i && active !== i,
                }"
                :style="{ left: pct(c.start / DURATION), width: `calc(${pct((c.end - c.start) / DURATION)} - 3px)` }"
                :aria-label="`${c.num} ${c.label} 구간으로 이동`"
                :aria-current="active === i ? 'step' : undefined"
                @click="seek(c)"
              ><span>{{ c.label }}</span></button>
            </div>
            <!-- 휴대폰: 칸이 좁아 지금 구간 이름만 -->
            <p class="lab-now" aria-hidden="true">
              <span :key="active" class="lab-now-tx">{{ CHAPTERS[active].label }}</span>
            </p>
          </div>
          </div>
        </div>
        </div>
      </div>
    </section>

    <!-- ───── 01 Jev 표기 통합 ───── -->
    <section id="jev" class="sec" aria-labelledby="jev-title">
      <div class="wrap split">
        <div class="copy">
          <p v-reveal class="kicker"><span>01</span>Jev 자동 표기 통합</p>
          <h2 id="jev-title" v-reveal="1">제각각 쓴 경력 표기,<br />Jev가 하나로 묶습니다</h2>
          <p v-reveal="2" class="lead">
            화면에서 입력하든 템플릿 md로 올리든 평소 쓰던 말 그대로 받습니다.<br class="br-md" />
            제출된 표기는 <b>Jev가 표준 이름과 ID로 묶고</b>, 애매한 건 <b>HR&nbsp;검토</b>로 넘깁니다.
          </p>
        </div>

        <div ref="normStage" v-reveal="2" class="norm-player">
          <div class="frame norm-frame" @click="toggleNorm">
            <iframe
              ref="normFrame"
              :src="NORM_SRC"
              title="JevRA 입력 단계 정규화 모션그래픽: 화면에서 자유롭게 입력하거나 템플릿 md를 업로드하면 같은 md가 만들어지고, Jev가 프로젝트·고객사·역할·기술·도메인 표기를 표준 ID로 맞추는 흐름"
              tabindex="-1"
              @load="onNormLoad"
            />
            <button type="button" class="play" :aria-label="normPlaying ? '모션 일시정지' : '모션 재생'" @click.stop="toggleNorm">
              <svg v-if="normPlaying" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6.5" y="5" width="4" height="14" rx="1.2" /><rect x="13.5" y="5" width="4" height="14" rx="1.2" /></svg>
              <svg v-else viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8.5 5.5v13l10.5-6.5z" /></svg>
            </button>
          </div>
          <!-- 유튜브식 구간 바 -->
          <div class="ctrl">
            <div
              ref="normBar"
              class="tl"
              :class="{ hovering: normHoverT !== null }"
              role="slider"
              tabindex="0"
              aria-label="정규화 모션 재생 위치 (PageUp·PageDown 으로 구간 이동)"
              :aria-valuemin="0"
              :aria-valuemax="NORM_DURATION"
              :aria-valuenow="Math.round(normNow)"
              :aria-valuetext="`${fmt(normNow)}, ${NORM_CHAPTERS[normActive].num} ${NORM_CHAPTERS[normActive].label}`"
              @pointerdown="onNormBarDown"
              @pointermove="onNormBarMove"
              @pointerup="onNormBarUp"
              @pointercancel="onNormBarUp"
              @pointerleave="onNormBarLeave"
              @keydown="onNormBarKey"
            >
              <span
                v-for="(c, i) in NORM_CHAPTERS"
                :key="c.num"
                class="seg"
                :class="{ hov: normHoverIdx === i }"
                :style="{ left: pct(c.start / NORM_DURATION), width: `calc(${pct((c.end - c.start) / NORM_DURATION)} - 3px)` }"
              >
                <i class="seg-hov" :style="{ transform: `scaleX(${normHoverFill(c)})` }" />
                <i class="seg-fill" :style="{ transform: `scaleX(${normFill(c)})` }" />
              </span>
              <i class="knob" :style="{ left: pct(normProgress) }" aria-hidden="true" />
            </div>
            <div class="labs">
              <button
                v-for="(c, i) in NORM_CHAPTERS"
                :key="c.num"
                type="button"
                class="lab"
                :class="{
                  on: normActive === i && (normHoverIdx === -1 || normHoverIdx === i),
                  hov: normHoverIdx === i && normActive !== i,
                }"
                :style="{ left: pct(c.start / NORM_DURATION), width: `calc(${pct((c.end - c.start) / NORM_DURATION)} - 3px)` }"
                :aria-label="`${c.num} ${c.label} 구간으로 이동`"
                :aria-current="normActive === i ? 'step' : undefined"
                @click="seekNorm(c)"
              ><span>{{ c.label }}</span></button>
            </div>
            <p class="lab-now" aria-hidden="true">
              <span :key="normActive" class="lab-now-tx">{{ NORM_CHAPTERS[normActive].label }}</span>
            </p>
          </div>
        </div>
      </div>
    </section>

    <!-- ───── 02 AI 챗봇 · 지식 그래프 근거 경로 ───── -->
    <section id="graph" class="sec" aria-labelledby="graph-title">
      <div class="wrap split rev">
        <div class="copy">
          <p v-reveal class="kicker"><span>02</span>AI 챗봇 · 지식 그래프</p>
          <h2 id="graph-title" v-reveal="1">사람 찾는 일,<br />챗봇과 채팅으로 끝내세요</h2>
          <p v-reveal="2" class="lead">
            동료에게 묻듯 <b>채팅창에 편하게</b> 적어보세요.<br class="br-md" />
            챗봇이 사람·프로젝트·고객사·기술의 관계를 따라 찾아<br class="br-md" />
            <b>왜 이 사람인지</b> 그래프로 보여주고, 궁금한 건 이어서 물으면 됩니다.
          </p>
          <ul v-reveal="3" class="legend">
            <li><i class="n-person" />사람</li>
            <li><i class="n-proj" />프로젝트</li>
            <li><i class="n-client" />고객사</li>
            <li><i class="n-tech" />기술</li>
            <li><u class="e-part" />참여</li>
            <li><u class="e-client" />고객사</li>
            <li><u class="e-tech" />보유 기술</li>
          </ul>
        </div>

        <div v-reveal="2" class="card ask">
          <!-- 챗봇 상단 바 -->
          <div class="chat-head">
            <div class="chat-id">
              <span class="bot-ava" aria-hidden="true"><img :src="logoUrl" alt="" width="15" height="22" /></span>
              <div>
                <b>JevRA AI 챗봇</b>
                <small><i aria-hidden="true" />실시간 지식 그래프 연동</small>
              </div>
            </div>
            <div class="chat-tabs" role="tablist" aria-label="챗봇 대화 예시 전환">
              <button type="button" role="tab" :class="{ on: chatMode === 'match' }" :aria-selected="chatMode === 'match'" @click="switchChat('match')">인재 추천</button>
              <button type="button" role="tab" :class="{ on: chatMode === 'drill' }" :aria-selected="chatMode === 'drill'" @click="switchChat('drill')">꼬리 질문</button>
            </div>
          </div>

          <!-- 대화 스레드 -->
          <div class="chat-body" aria-live="polite">
            <div class="msg-user">
              <span class="msg-who">나 · 팀장</span>
              <p class="bubble">{{ currentTurn.question }}</p>
            </div>

            <div class="msg-bot">
              <span class="bot-ava sm" aria-hidden="true"><img :src="logoUrl" alt="" width="12" height="18" /></span>
              <div class="bot-col">
                <p class="bot-meta"><b>JevRA AI</b><span>0.19초</span></p>

                <div v-if="chatTyping" class="bot-card typing" role="status">
                  <span class="dots" aria-hidden="true"><i /><i /><i /></span>
                  <span>지식 그래프에서 관계 근거를 찾는 중…</span>
                </div>

                <div v-else :key="currentTurn.id" class="bot-card">
                  <!-- 자연어에서 추출한 핵심 태그 (실제 앱 UI) -->
                  <div class="bot-tags">
                    <span class="tag-k">핵심 태그</span>
                    <span v-for="t in currentTurn.tags" :key="t.label" class="tag" :class="t.tone">{{ t.label }}</span>
                  </div>

                  <p class="bot-text">{{ currentTurn.summary }}</p>

                  <!-- 챗봇 답변 안 임베드 근거 그래프 -->
                  <div class="graph-embed">
                    <div class="ge-head">
                      <span class="ge-title"><i aria-hidden="true" />{{ currentTurn.graphTitle }}</span>
                      <span class="ge-hint">{{ currentTurn.graphHint }}</span>
                    </div>

                    <!-- Turn 1: V013 근거 경로 -->
                    <svg
                      v-if="currentTurn.id === 'match'"
                      class="path-svg"
                      :viewBox="G.vb"
                      role="img"
                      aria-label="근거 경로: V013이 P0297 한국철도공사 대국민 온라인 업무 포털 고도화에 PL로 참여, P0297의 고객사는 한국철도공사, V013은 Spring Boot 보유"
                    >
                      <g class="ep">
                        <path class="e e1" :d="`M${xy(G.v)} L${xy(G.p)}`" pathLength="1" />
                        <path class="e e2" :d="`M${xy(G.p)} L${xy(G.c)}`" pathLength="1" />
                        <path class="e e3" :d="`M${xy(G.v)} Q${xy(G.q)} ${xy(G.s)}`" pathLength="1" />
                      </g>
                      <g class="elabel">
                        <g :transform="tr(G.lPart)"><rect x="-40" y="-12" width="80" height="24" rx="12" class="lb-part" /><text>참여 · PL</text></g>
                        <g :transform="tr(G.lClient)"><rect x="-27" y="-12" width="54" height="24" rx="12" class="lb-client" /><text>고객사</text></g>
                        <g :transform="tr(G.lTech)"><rect x="-40" y="-12" width="80" height="24" rx="12" class="lb-tech" /><text>보유 기술</text></g>
                      </g>
                      <g :transform="tr(G.v)">
                        <circle r="24" class="nd person" />
                        <path d="M0 -9.5a5 5 0 1 1 0 10a5 5 0 1 1 0-10Zm-9 20a9 8.5 0 0 1 18 0Z" fill="#fff" />
                        <g transform="translate(17 -17)"><circle r="9" fill="#facc15" stroke="#0c0d12" stroke-width="2" /><text class="rank">1</text></g>
                        <text class="nl" y="42">V013</text>
                      </g>
                      <g :transform="tr(G.p)" class="nd-click" role="button" tabindex="0" aria-label="P0297 프로젝트 참여자 꼬리 질문하기" @click="switchChat('drill')" @keydown.enter.prevent="switchChat('drill')">
                        <circle r="29" class="nd-pulse" />
                        <circle r="24" class="nd proj" />
                        <path d="M-10 -5.8a1.5 1.5 0 0 1 1.5-1.5h5l2 2.2h10a1.5 1.5 0 0 1 1.5 1.5v9.4a1.5 1.5 0 0 1-1.5 1.5h-17a1.5 1.5 0 0 1-1.5-1.5Z" fill="#fff" />
                        <text class="nl" y="-54">P0297</text>
                        <text class="ns" y="-36">대국민 온라인 업무 포털 고도화</text>
                      </g>
                      <g :transform="tr(G.c)">
                        <circle r="24" class="nd client" />
                        <g fill="none" stroke="#fff" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" transform="translate(-10 -10) scale(0.84)"><path d="M6 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18Z" /><path d="M6 12H4a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2" /><path d="M18 9h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-2" /><path d="M10 6h4M10 10h4M10 14h4M10 18h4" /></g>
                        <text class="nl" y="42">한국철도공사</text>
                      </g>
                      <g :transform="tr(G.s)">
                        <circle r="24" class="nd tech" />
                        <g fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" transform="translate(-10 -10) scale(0.84)"><polyline points="16 18 22 12 16 6" /><polyline points="8 6 2 12 8 18" /></g>
                        <text class="nl" y="42">Spring Boot</text>
                      </g>
                    </svg>

                    <!-- Turn 2: P0297 참여자 중심 확장 (drill.webp 실측) -->
                    <svg
                      v-else
                      class="path-svg drill-svg"
                      :viewBox="D.vb"
                      role="img"
                      aria-label="꼬리 질문 결과: P0297 프로젝트를 중심으로 참여자 50명 중 상위 10명(V065, V068, V094 등)과 보유 기술·역할이 연결됨"
                    >
                      <g class="ep">
                        <path class="e e1" :d="`M${xy(D.center)} L${xy(D.p1)}`" pathLength="1" />
                        <path class="e e1" :d="`M${xy(D.center)} L${xy(D.p2)}`" pathLength="1" />
                        <path class="e e1" :d="`M${xy(D.center)} L${xy(D.p3)}`" pathLength="1" />
                        <path class="e e3" :d="`M${xy(D.center)} L${xy(D.more)}`" pathLength="1" />
                      </g>
                      <g class="elabel">
                        <g :transform="tr(D.m1)"><rect x="-24" y="-11" width="48" height="22" rx="11" class="lb-part" /><text>참여</text></g>
                        <g :transform="tr(D.m2)"><rect x="-24" y="-11" width="48" height="22" rx="11" class="lb-part" /><text>참여</text></g>
                        <g :transform="tr(D.m3)"><rect x="-24" y="-11" width="48" height="22" rx="11" class="lb-part" /><text>참여</text></g>
                        <g :transform="tr(D.mMore)"><rect x="-36" y="-11" width="72" height="22" rx="11" class="lb-tech" /><text>기술 · 역할</text></g>
                      </g>
                      <g :transform="tr(D.center)">
                        <circle r="26" class="nd proj" />
                        <path d="M-10.5 -6a1.5 1.5 0 0 1 1.5-1.5h5.2l2.1 2.3h10.2a1.5 1.5 0 0 1 1.5 1.5v9.8a1.5 1.5 0 0 1-1.5 1.5h-17.5a1.5 1.5 0 0 1-1.5-1.5Z" fill="#fff" />
                        <text class="nl" y="44">P0297</text>
                        <text class="ns" y="61">포털 고도화</text>
                      </g>
                      <g :transform="tr(D.p1)">
                        <circle r="22" class="nd person" />
                        <path d="M0 -8.5a4.6 4.6 0 1 1 0 9.2a4.6 4.6 0 1 1 0-9.2Zm-8 18.5a8 7.6 0 0 1 16 0Z" fill="#fff" />
                        <g transform="translate(16 -16)"><circle r="8.5" fill="#facc15" stroke="#0c0d12" stroke-width="2" /><text class="rank">1</text></g>
                        <text class="nl" y="38">V065</text>
                      </g>
                      <g :transform="tr(D.p2)">
                        <circle r="22" class="nd person" />
                        <path d="M0 -8.5a4.6 4.6 0 1 1 0 9.2a4.6 4.6 0 1 1 0-9.2Zm-8 18.5a8 7.6 0 0 1 16 0Z" fill="#fff" />
                        <g transform="translate(16 -16)"><circle r="8.5" fill="#facc15" stroke="#0c0d12" stroke-width="2" /><text class="rank">2</text></g>
                        <text class="nl" y="38">V068</text>
                      </g>
                      <g :transform="tr(D.p3)">
                        <circle r="22" class="nd person" />
                        <path d="M0 -8.5a4.6 4.6 0 1 1 0 9.2a4.6 4.6 0 1 1 0-9.2Zm-8 18.5a8 7.6 0 0 1 16 0Z" fill="#fff" />
                        <g transform="translate(16 -16)"><circle r="8.5" fill="#facc15" stroke="#0c0d12" stroke-width="2" /><text class="rank">3</text></g>
                        <text class="nl" y="38">V094</text>
                      </g>
                      <g :transform="tr(D.more)">
                        <circle r="22" class="nd more-nd" />
                        <text class="more-num">+7명</text>
                        <text class="ns" y="38">외 50명 · 기술/역할</text>
                      </g>
                    </svg>
                  </div>

                  <!-- 챗봇 답변 안 추천 카드 리스트 -->
                  <div class="recs">
                    <p class="recs-h">{{ currentTurn.recsHead }}</p>
                    <ol>
                      <li v-for="r in currentTurn.recs" :key="r.id" :class="{ top: r.rank === 1 }">
                        <div class="rec-top">
                          <span class="rk">{{ r.rank }}</span>
                          <b>{{ r.id }}</b>
                          <span class="exp">{{ r.exp }}</span>
                          <span class="now">· {{ r.now }}</span>
                          <span v-if="r.rank === 1" class="rec-badge">추천</span>
                        </div>
                        <span class="chips"><span v-for="c in r.chips" :key="c">{{ c }}</span></span>
                      </li>
                    </ol>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <!-- 챗봇 하단 추천 질문 칩 + 입력창 -->
          <div class="chat-foot">
            <button type="button" class="quick-q" @click="switchChat()">
              <span class="qq-tag">{{ chatMode === 'match' ? '이어서 질문' : '처음 질문' }}</span>
              <span class="qq-txt">{{ currentTurn.nextCta }}</span>
              <svg viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 10h12M11 5l5 5-5 5" /></svg>
            </button>
            <div class="composer" @click="switchChat()">
              <span class="comp-ph">찾는 인재 조건을 입력하세요</span>
              <button type="button" class="comp-send" :aria-label="currentTurn.nextCta" @click.stop="switchChat()">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 2 11 13" /><path d="M22 2 15 22 11 13 2 9Z" /></svg>
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>

    <!-- ───── 03 노드 클릭 ───── -->
    <section id="click" class="sec" aria-labelledby="click-title">
      <div class="wrap">
        <div class="copy center">
          <p v-reveal class="kicker"><span>03</span>챗봇 × 그래프 탐색</p>
          <h2 id="click-title" v-reveal="1">누르면 근거만 남고,<br />한 번 더 누르면 바로 꼬리 질문</h2>
          <p v-reveal="2" class="lead">채팅창과 그래프가 실시간으로 이어져 있어, 타이핑 없이 클릭만으로 탐색을 이어갈 수 있습니다.</p>
        </div>
        <div class="steps">
          <figure v-reveal="2" class="step">
            <div class="shot"><img src="/v2/evidence.webp" width="1600" height="900" loading="lazy" alt="1위 V013을 누른 화면: 나머지 노드는 흐려지고 V013에서 P0297 프로젝트를 거쳐 한국철도공사로, 또 Spring Boot로 이어진 길이 강조되며, 채팅의 V013 카드가 함께 빛남" /></div>
            <figcaption>
              <span class="step-n">1</span>
              <div><b>클릭 1번 · 근거 경로만 또렷하게</b><p>1위 V013을 누르면 나머지는 흐려지고 <b>P0297 → 한국철도공사</b>, <b>Spring Boot</b> 근거만 남습니다. 옆 채팅창의 V013 카드도 함께 빛납니다.</p></div>
            </figcaption>
          </figure>
          <figure v-reveal="3" class="step">
            <div class="shot"><img src="/v2/drill.webp" width="1600" height="900" loading="lazy" alt="P0297 프로젝트 노드를 한 번 더 누른 화면: 프로젝트를 가운데 두고 참여자 10명과 그들의 기술·역할 노드가 펼쳐지고, 채팅에는 참여자들의 기술과 역할을 묻는 질문과 50명 중 10명 답변이 보임" /></div>
            <figcaption>
              <span class="step-n">2</span>
              <div><b>클릭 2번 · 타이핑 없이 꼬리 질문</b><p>프로젝트 노드를 한 번 더 누르면 <b>“참여자들의 기술과 역할”</b>이 챗봇에 바로 질문되고, 관련 참여자·기술·역할이 한눈에 펼쳐집니다.</p></div>
            </figcaption>
          </figure>
        </div>
      </div>
    </section>

    <!-- ───── 04 검증 ───── -->
    <section id="check" class="sec" aria-labelledby="check-title">
      <div class="wrap">
        <div class="copy center">
          <p v-reveal class="kicker"><span>04</span>검증된 성능</p>
          <h2 id="check-title" v-reveal="1">자동 반영은 오답 0건,<br />판정은 평균 0.19초</h2>
          <p v-reveal="2" class="lead">
            Jev의 정확도와 속도를 직접 측정해 기준을 세웠습니다.<br class="br-md" />
            자동 반영된 판정은 <b>100% 정확</b>했고, 애매한 구간은 <b>HR&nbsp;검토</b>로 안전하게 넘깁니다.
          </p>
        </div>
        <ul class="metrics">
          <li v-for="(m, i) in METRICS" :key="m.label" v-reveal="i + 1" class="metric">
            <p class="m-val">{{ m.value }}<small>{{ m.unit }}</small></p>
            <p class="m-label">{{ m.label }}</p>
            <p class="m-desc">{{ m.desc }}</p>
          </li>
        </ul>
        <p class="footnote">측정 기준: 개발용 가상 프로필 200건 · 결정 모델 Jev jev-1.13.0 · 프로젝트는 접미어(_인터페이스, -1팀 PJT) 특성상 0.7부터 자동 반영 (0.7~0.8 구간 272건 전원 정답) · 평균 응답 속도는 가상 프로필 10건 기준</p>
      </div>
    </section>

    <!-- ───── 다운로드 ───── -->
    <section id="download" class="sec dl" aria-labelledby="dl-title">
      <div class="wrap">
        <div v-reveal class="dl-card">
          <div class="dl-glow" aria-hidden="true" />
          <img class="dl-logo" :src="logoUrl" alt="" width="40" height="60" />
          <p class="dl-kicker">JevRA Desktop</p>
          <h2 id="dl-title">이제 필터 대신,<br />챗봇으로 딱 맞는 사람을 찾으세요</h2>
          <p class="lead">팀장이 승인한 경력으로 지식 그래프를 세우고, 채팅 한 줄로 근거 있는 적임자를 바로 추천받습니다.</p>
          <div class="dl-btns">
            <a v-for="r in releases" :key="r.arch" class="btn btn-pri" :href="r.downloadUrl" download>
              {{ r.label }}용 다운로드<small>{{ r.size }}</small>
            </a>
          </div>
          <p class="dl-meta">{{ releases[0].version }} · macOS 13 Ventura 이상 (Apple Silicon · Intel) · Windows 10/11 (x64)</p>
        </div>
      </div>
    </section>
  </main>

  <footer class="foot">
    <div class="wrap foot-in">
      <span class="brand"><img :src="logoUrl" alt="" width="12" height="18" />JevRA</span>
      <span>대화형 인재 검색 챗봇 · 결정 모델 Jev · 지식 그래프</span>
    </div>
  </footer>
</template>

<style scoped>
/* ───── 상단 ───── */
/* 색은 모두 v2.css 의 토큰(--pri-bg, --title-b …)으로 받음. 팔레트는 html[data-palette] 로 갈아끼움 */
.nav { position: sticky; top: 0; z-index: 20; background: var(--nav-bg); backdrop-filter: saturate(160%) blur(16px); -webkit-backdrop-filter: saturate(160%) blur(16px); border-bottom: 1px solid var(--line); }
.nav-in { height: 64px; display: flex; align-items: center; justify-content: space-between; gap: 24px; }
.brand { display: inline-flex; align-items: center; gap: 9px; font-weight: 700; font-size: 18px; letter-spacing: -0.02em; }
.brand img { filter: var(--logo-filter); } /* 로고 원본이 검은 말 */

/* 버튼: 노션처럼 납작한 사각 버튼 */
.btn { display: inline-flex; align-items: center; justify-content: center; gap: 8px; height: 46px; padding: 0 24px; border-radius: 10px; font-size: 16.5px; font-weight: 600; white-space: nowrap; transition: background 0.15s, color 0.15s; }
.btn small { font-size: 12.5px; font-weight: 500; opacity: 0.72; }
.btn-sm { height: 36px; padding: 0 14px; border-radius: 8px; font-size: 14.5px; }
.btn-pri { color: var(--pri-ink); background: var(--pri-bg); }
.btn-pri:hover { background: var(--pri-hover); }
.btn-soft { color: var(--soft-ink); background: var(--soft-bg); }
.btn-soft:hover { background: var(--soft-hover); }

/* ───── 첫 화면 ───── */
/* overflow: clip — hidden 이면 안쪽 영상의 sticky 고정이 안 먹음 */
.hero { position: relative; padding: 64px 0 40px; overflow: clip; }
.hero-bg { position: absolute; inset: 0; pointer-events: none;
  background:
    radial-gradient(900px 520px at 50% -8%, var(--glow), transparent 70%),
    linear-gradient(var(--grid) 1px, transparent 1px) 0 0 / 48px 48px,
    linear-gradient(90deg, var(--grid) 1px, transparent 1px) 0 0 / 48px 48px;
  mask-image: linear-gradient(180deg, #000 0%, #000 30%, transparent 60%);
  -webkit-mask-image: linear-gradient(180deg, #000 0%, #000 30%, transparent 60%); }
.hero .wrap { position: relative; text-align: center; }

/* 로고 + powered by Jev */
.lockup { display: inline-flex; align-items: center; gap: 16px; }
.lockup-brand { display: inline-flex; align-items: center; gap: 10px; font-size: 27px; font-weight: 750; letter-spacing: -0.03em; color: var(--ink); }
.lockup-brand img { width: auto; height: 38px; filter: var(--logo-filter); }
.lockup-div { width: 1px; height: 22px; background: var(--line-strong); }
.lockup-pow { display: inline-flex; align-items: center; gap: 7px; font-size: 14.5px; color: var(--muted); letter-spacing: -0.01em; }
.lockup-pow b { color: var(--ink); font-weight: 700; }

/* 제목은 넓은 화면에서 한 줄. 좁은 화면에서만 쉼표 뒤에서 내림. 앞은 --title-a, 뒤는 --title-b */
.hero-title { margin-top: 30px; font-size: clamp(34px, 5.2vw, 76px); line-height: 1.14; font-weight: 750; letter-spacing: -0.045em; }
.t-a { color: var(--title-a); }
.grad { background: var(--title-b); -webkit-background-clip: text; background-clip: text; color: transparent; }
.hero-lead { margin: 22px auto 0; font-size: clamp(16px, 1.45vw, 20px); line-height: 1.7; color: var(--muted); text-wrap: balance; }
.hero-lead b { color: var(--ink); font-weight: 600; }
.br-md { display: none; }
@media (min-width: 640px) { .br-md { display: inline; } }
.br-sm { display: inline; }
@media (min-width: 760px) {
  .hero-title { white-space: nowrap; }
  .br-sm { display: none; }
}
.hero-cta { display: flex; flex-wrap: wrap; justify-content: center; gap: 12px; margin-top: 30px; }
.hero-cta .btn { min-width: 200px; }

/* 함께한 기관: 노션 고객사 줄처럼 가운데 점으로 구분 */
.partners { display: flex; flex-wrap: wrap; justify-content: center; align-items: center; row-gap: 14px; margin-top: 48px; }
.partners li { display: flex; align-items: center; }
.partners li + li::before { content: ''; flex: none; width: 4px; height: 4px; border-radius: 50%; background: var(--faint); margin: 0 28px; }
.partners img { width: auto; max-width: none; }
.partners .on-dark { display: var(--on-dark); }
.partners .on-light { display: var(--on-light); }
/* 좁은 화면: 점 없이 2×2 로 */
@media (max-width: 640px) {
  .partners { display: grid; grid-template-columns: repeat(2, auto); justify-content: center; align-items: center; gap: 18px 36px; }
  .partners li { justify-content: center; }
  .partners li + li::before { display: none; }
  .partners img { zoom: 0.8; }
}

/* ───── 영상 고정 ─────
   pin-zone 아래 여백만큼 스크롤하는 동안 영상이 상단 바 아래에 붙어 있음.
   --t(0→1)는 스크립트가 넣음: 맨 위 0(뒤로 기울고 조금 작음) → 고정 자리에 닿으면 1(평평, 원래 크기) */
/* 머무는 구간은 padding 이 아니라 빈 블록으로 (sticky 는 부모의 padding 안으로는 안 움직임) */
.pin-zone { margin-top: 56px; }
.pin-zone::after { content: ''; display: block; height: 62svh; }
.player { position: sticky; top: 76px; width: min(100%, calc((100svh - 160px) * 16 / 9)); margin: 0 auto; }
.player-in { transform-origin: 50% 0; transform: perspective(1800px) rotateX(calc((1 - var(--t, 1)) * 26deg)) scale(calc(0.9 + 0.1 * var(--t, 1))); will-change: transform; }
.frame { position: relative; border-radius: 20px; overflow: hidden; background: #000; aspect-ratio: 16 / 9; box-shadow: var(--frame-shadow); }
.frame video { width: 100%; height: 100%; object-fit: cover; cursor: pointer; }
@media (max-width: 759px) {
  .pin-zone { margin-top: 44px; }
  .pin-zone::after { display: none; }
  .player { position: static; }
}
@media (prefers-reduced-motion: reduce) {
  .pin-zone::after { display: none; }
  .player { position: static; }
  .player-in { transform: none; }
}

/* ───── 유튜브식 구간 바: 한 줄을 구간 길이만큼 나눠 칸마다 진행을 채움 ───── */
.ctrl { margin-top: 10px; text-align: left; }
.tl { position: relative; height: 22px; cursor: pointer; touch-action: none; border-radius: 4px; }
.tl:focus-visible { outline-offset: 2px; }
.seg { position: absolute; top: 50%; height: 4px; transform: translateY(-50%); border-radius: 2px; overflow: hidden; background: var(--track); transition: height 0.12s; }
.seg > i { position: absolute; inset: 0; transform-origin: 0 50%; }
.seg-hov { background: var(--track-hov); }
.seg-fill { background: var(--accent); }
.tl.hovering .seg, .tl:focus-visible .seg { height: 6px; }
.tl .seg.hov { height: 9px; }
.knob { position: absolute; top: 50%; width: 14px; height: 14px; margin: -7px 0 0 -7px; border-radius: 50%; background: var(--accent); box-shadow: 0 0 0 3px var(--accent-ring); transform: scale(0); transition: transform 0.12s; pointer-events: none; }
.tl.hovering .knob, .tl:focus-visible .knob { transform: scale(1); }
/* 구간 이름: 평소엔 숨겼다가 해당 구간이 될 때(또는 바 hover 시)만 부드럽게 표시 */
.labs { position: relative; height: 34px; margin-top: 2px; }
.lab { position: absolute; top: 0; padding: 5px 0 0; border: 0; background: none; display: flex; justify-content: center; font-size: 13.5px; font-weight: 700; line-height: 1.3; color: var(--accent-label); white-space: nowrap; opacity: 0; transform: translateY(4px); pointer-events: none; transition: opacity 0.28s cubic-bezier(0.2, 0.7, 0.2, 1), transform 0.28s cubic-bezier(0.2, 0.7, 0.2, 1), color 0.15s; }
.lab.on { opacity: 1; transform: translateY(0); color: var(--accent-label); pointer-events: auto; cursor: pointer; }
.lab.hov { opacity: 0.85; transform: translateY(0); color: var(--muted); font-weight: 600; }
.lab:focus-visible { opacity: 1; transform: translateY(0); pointer-events: auto; }
.lab-now { display: none; margin-top: 6px; font-size: 13.5px; font-weight: 700; color: var(--accent-label); text-align: center; }
.lab-now-tx { display: inline-block; animation: labIn 0.28s cubic-bezier(0.2, 0.7, 0.2, 1); }
@keyframes labIn { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: translateY(0); } }
@media (prefers-reduced-motion: reduce) {
  .lab { transition: none; transform: none; }
  .lab-now-tx { animation: none; }
}
@media (max-width: 640px) {
  .labs { display: none; }
  .lab-now { display: block; }
}
/* 재생 버튼: 영상 오른쪽 아래 */
.play { position: absolute; right: 14px; bottom: 14px; width: 40px; height: 40px; border: 0; border-radius: 50%; display: grid; place-items: center; cursor: pointer; color: #fff; background: rgb(10 10 14 / 0.62); backdrop-filter: blur(10px); -webkit-backdrop-filter: blur(10px); box-shadow: inset 0 0 0 1px rgb(255 255 255 / 0.18); transition: background 0.15s; }
.play:hover { background: rgb(30 30 36 / 0.8); }
.play svg { width: 18px; height: 18px; }

/* ───── 공통 섹션 ───── */
.sec { padding: 96px 0; border-top: 1px solid var(--line); }
@media (min-width: 960px) { .sec { padding: 128px 0; } }
.split { display: grid; gap: 40px; align-items: center; }
@media (min-width: 960px) {
  .split { grid-template-columns: 5fr 7fr; gap: 64px; }
  .split.rev > .copy { order: 0; }
}
.copy h2 { margin-top: 16px; font-size: clamp(30px, 4.4vw, 46px); line-height: 1.18; font-weight: 720; letter-spacing: -0.04em; text-wrap: balance; }
.copy .lead, .lead { margin-top: 20px; font-size: 16.5px; line-height: 1.78; color: var(--muted); text-wrap: pretty; }
.lead b { color: var(--ink); font-weight: 600; }
.copy.center { text-align: center; max-width: 760px; margin: 0 auto; }
.kicker { display: inline-flex; align-items: center; gap: 10px; font-size: 13.5px; font-weight: 600; color: var(--blue-hi); }
.kicker span { font: 600 12px var(--mono); color: var(--faint); padding: 3px 7px; border-radius: 6px; box-shadow: inset 0 0 0 1px var(--line-strong); letter-spacing: 0; }
.card { border-radius: 22px; background: linear-gradient(180deg, var(--surface-2), var(--surface)); box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.05), 0 0 0 1px var(--line), 0 30px 80px rgb(0 0 0 / 0.5); padding: 20px; min-width: 0; }
@media (min-width: 640px) { .card { padding: 26px; } }

/* ───── 01 정규화 모션 플레이어 (mdnorm.html) ───── */
/* 02처럼 왼쪽 글 · 오른쪽 모션 (좁은 화면은 글 아래로) */
.norm-player { width: 100%; min-width: 0; }
.norm-frame { background: #0b0b0d; cursor: pointer; }
.norm-frame iframe { display: block; width: 100%; height: 100%; border: 0; pointer-events: none; }

/* ───── AI 챗봇 + 근거 경로 카드 ───── */
.legend { margin-top: 28px; display: flex; flex-wrap: wrap; gap: 10px 18px; font-size: 13.5px; color: var(--muted); }
.legend li { display: inline-flex; align-items: center; gap: 8px; }
.legend i { width: 11px; height: 11px; border-radius: 50%; }
.legend u { width: 18px; border-top: 2.5px solid; border-radius: 2px; }
.n-person { background: #16a34a; }
.n-proj { background: #262931; box-shadow: 0 0 0 1.5px #d5d9e2; }
.n-client { background: #7c3aed; }
.n-tech { background: #2f6fed; }
.e-part { border-color: #22c55e; }
.e-client { border-color: var(--purple); }
.e-tech { border-color: #5b93ff; }

.card.ask { padding: 0; overflow: hidden; display: flex; flex-direction: column; }

.chat-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; padding: 14px 18px; background: rgb(255 255 255 / 0.025); border-bottom: 1px solid var(--line); }
.chat-id { display: flex; align-items: center; gap: 10px; }
.chat-id b { display: block; font-size: 14px; font-weight: 700; line-height: 1.25; }
.chat-id small { display: inline-flex; align-items: center; gap: 6px; margin-top: 2px; font-size: 11.5px; color: var(--faint); }
.chat-id small i { width: 6px; height: 6px; border-radius: 50%; background: var(--ok); box-shadow: 0 0 8px rgb(74 222 128 / 0.85); }

.bot-ava { width: 34px; height: 34px; border-radius: 11px; flex: none; display: grid; place-items: center; background: linear-gradient(180deg, #121824, #0a0d14); box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.14), 0 0 0 1px rgb(10 132 255 / 0.4), 0 0 18px rgb(10 132 255 / 0.25); }
.bot-ava img { filter: invert(1); }
.bot-ava.sm { width: 28px; height: 28px; border-radius: 9px; margin-top: 2px; }

.chat-tabs { display: inline-flex; gap: 3px; padding: 3px; border-radius: 10px; background: rgb(0 0 0 / 0.35); box-shadow: inset 0 0 0 1px var(--line); }
.chat-tabs button { border: 0; background: transparent; color: var(--faint); font-size: 12px; font-weight: 650; padding: 5px 10px; border-radius: 7px; cursor: pointer; transition: color 0.18s, background 0.18s; }
.chat-tabs button:hover { color: var(--ink); }
.chat-tabs button.on { color: #fff; background: rgb(10 132 255 / 0.26); box-shadow: inset 0 0 0 1px rgb(74 163 255 / 0.45); }

.chat-body { padding: 18px 16px 16px; display: flex; flex-direction: column; gap: 14px; background: radial-gradient(480px 240px at 85% 0%, rgb(10 132 255 / 0.08), transparent 70%); }
@media (min-width: 640px) { .chat-body { padding: 20px 22px 18px; } }

.msg-user { display: flex; flex-direction: column; align-items: flex-end; gap: 5px; }
.msg-who { font-size: 11px; font-weight: 600; color: var(--faint); padding-right: 4px; }
.bubble { width: fit-content; max-width: min(100%, 420px); padding: 10px 15px; border-radius: 18px 18px 4px 18px; font-size: 14px; font-weight: 500; line-height: 1.5; color: #fff; background: linear-gradient(180deg, #2f97ff, #0a84ff 55%, #0a79f0); box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.28), 0 8px 24px rgb(10 132 255 / 0.28); }

.msg-bot { display: flex; align-items: flex-start; gap: 10px; }
.bot-col { flex: 1; min-width: 0; }
.bot-meta { display: flex; align-items: center; gap: 7px; margin-bottom: 6px; font-size: 12px; }
.bot-meta b { font-weight: 700; color: var(--ink); }
.bot-meta span { font: 600 11px var(--mono); color: var(--blue-hi); padding: 1px 6px; border-radius: 6px; background: rgb(10 132 255 / 0.12); letter-spacing: 0; }

.bot-card { padding: 14px; border-radius: 4px 18px 18px 18px; background: rgb(255 255 255 / 0.035); box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.06), inset 0 0 0 1px var(--line-strong); }
@media (min-width: 640px) { .bot-card { padding: 16px; } }
.bot-card.typing { display: inline-flex; align-items: center; gap: 10px; font-size: 13px; color: var(--muted); padding: 12px 16px; }
.dots { display: inline-flex; gap: 4px; }
.dots i { width: 6px; height: 6px; border-radius: 50%; background: var(--blue-hi); animation: dotPulse 0.9s infinite ease-in-out; }
.dots i:nth-child(2) { animation-delay: 0.15s; }
.dots i:nth-child(3) { animation-delay: 0.3s; }
@keyframes dotPulse { 0%, 80%, 100% { opacity: 0.3; transform: translateY(0); } 40% { opacity: 1; transform: translateY(-3px); } }

.bot-tags { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.tag-k { font-size: 11.5px; font-weight: 650; color: var(--faint); margin-right: 2px; }
.tag { font-size: 11.5px; font-weight: 650; padding: 3px 9px; border-radius: 7px; }
.tag.client { color: #d8b4fe; background: rgb(124 58 237 / 0.2); box-shadow: inset 0 0 0 1px rgb(167 139 250 / 0.35); }
.tag.tech { color: #93c5fd; background: rgb(47 111 237 / 0.2); box-shadow: inset 0 0 0 1px rgb(91 147 255 / 0.38); }
.tag.proj { color: #e2e8f0; background: rgb(255 255 255 / 0.07); box-shadow: inset 0 0 0 1px rgb(255 255 255 / 0.2); }

.bot-text { margin-top: 10px; font-size: 13.5px; line-height: 1.62; color: var(--muted); }

/* 챗봇 답변 안 임베드 그래프 */
.graph-embed { margin-top: 12px; border-radius: 14px; padding: 10px 12px 6px; background: radial-gradient(rgb(255 255 255 / 0.055) 1px, transparent 1px) 0 0 / 16px 16px, #090b10; box-shadow: inset 0 0 0 1px rgb(255 255 255 / 0.08); }
.ge-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px; margin-bottom: 2px; }
.ge-title { display: inline-flex; align-items: center; gap: 6px; font-size: 11.5px; font-weight: 700; color: var(--ink); }
.ge-title i { width: 6px; height: 6px; border-radius: 50%; background: var(--blue-hi); box-shadow: 0 0 8px var(--blue); }
.ge-hint { font-size: 11px; color: var(--faint); }

.path-svg { width: 100%; height: auto; margin: 4px 0 0; overflow: visible; }
.path-svg text { font-family: var(--font); text-anchor: middle; dominant-baseline: middle; }
.path-svg .e { fill: none; stroke-width: 3; stroke-linecap: round; stroke-dasharray: 1 1; stroke-dashoffset: 1; }
.path-svg .e1 { stroke: #22c55e; }
.path-svg .e2 { stroke: var(--purple); }
.path-svg .e3 { stroke: #5b93ff; }
.nd { stroke: #090b10; stroke-width: 3; }
.nd.person { fill: #16a34a; }
.nd.proj { fill: #262931; stroke: #d5d9e2; stroke-width: 2; }
.nd.client { fill: #7c3aed; }
.nd.tech { fill: #2f6fed; }
.nd.more-nd { fill: rgb(10 132 255 / 0.14); stroke: #5b93ff; stroke-width: 1.6; stroke-dasharray: 4 3; }
.more-num { fill: #93c5fd; font-size: 12.5px; font-weight: 750; }
.nl { fill: #eef0f4; font-size: 14px; font-weight: 700; }
.ns { fill: var(--muted); font-size: 11.5px; font-weight: 500; }
.rank { fill: #3d3300; font-size: 10.5px; font-weight: 800; }
.elabel rect { fill: #090b10; stroke-width: 1; }
.elabel text { font-size: 11.5px; font-weight: 700; }
.lb-part { stroke: rgb(74 222 128 / 0.6); }
.lb-part + text { fill: #4ade80; }
.lb-client { stroke: rgb(167 139 250 / 0.6); }
.lb-client + text { fill: #b9a2ff; }
.lb-tech { stroke: rgb(91 147 255 / 0.6); }
.lb-tech + text { fill: #7fa9ff; }
.nd-click { cursor: pointer; outline: none; }
.nd-pulse { fill: none; stroke: rgb(74 163 255 / 0.45); stroke-width: 1.5; stroke-dasharray: 4 4; transition: stroke 0.2s, transform 0.2s; }
.nd-click:hover .nd-pulse, .nd-click:focus-visible .nd-pulse { stroke: #7cc0ff; }

.elabel { opacity: 0; }
@keyframes drawEdge { from { stroke-dashoffset: 1; } to { stroke-dashoffset: 0; } }
@keyframes fadeLabel { from { opacity: 0; } to { opacity: 1; } }
@media (prefers-reduced-motion: no-preference) {
  .card.is-in .path-svg .e { animation: drawEdge 0.8s cubic-bezier(0.6, 0, 0.3, 1) forwards; }
  .card.is-in .path-svg .e2 { animation-delay: 0.35s; }
  .card.is-in .path-svg .e3 { animation-delay: 0.18s; }
  .card.is-in .elabel { animation: fadeLabel 0.45s 0.75s forwards; }
}
html:not(.js) .path-svg .e { stroke-dashoffset: 0; }
html:not(.js) .elabel { opacity: 1; }
@media (prefers-reduced-motion: reduce) {
  .path-svg .e { stroke-dashoffset: 0; animation: none; }
  .elabel { opacity: 1; animation: none; }
  .dots i { animation: none; opacity: 0.8; }
}

.recs { margin-top: 12px; }
.recs-h { font-size: 11.5px; font-weight: 700; color: var(--faint); }
.recs ol { margin-top: 8px; display: grid; gap: 6px; }
.recs li { display: flex; flex-direction: column; gap: 7px; padding: 9px 11px; border-radius: 11px; background: rgb(0 0 0 / 0.24); box-shadow: inset 0 0 0 1px var(--line); font-size: 13.5px; }
.recs li.top { background: rgb(10 132 255 / 0.06); box-shadow: inset 0 0 0 1.5px rgb(74 222 128 / 0.55); }
.rec-top { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; }
.rk { width: 20px; height: 20px; border-radius: 50%; display: grid; place-items: center; font-size: 11px; font-weight: 800; color: #3d3300; background: var(--gold); flex: none; }
.recs .exp, .recs .now { font-size: 12px; color: var(--faint); }
.rec-badge { margin-left: auto; font-size: 11px; font-weight: 700; color: #4ade80; padding: 1px 7px; border-radius: 99px; background: rgb(34 197 94 / 0.14); }
.chips { display: flex; flex-wrap: wrap; gap: 5px; }
.chips span { font-size: 11px; font-weight: 600; padding: 2px 8px; border-radius: 99px; color: #86efac; background: rgb(34 197 94 / 0.12); white-space: nowrap; }

/* 챗봇 하단 추천 질문 + 입력창 */
.chat-foot { padding: 12px 16px 14px; background: rgb(0 0 0 / 0.28); border-top: 1px solid var(--line); display: flex; flex-direction: column; gap: 9px; }
@media (min-width: 640px) { .chat-foot { padding: 12px 20px 16px; } }
.quick-q { display: flex; align-items: center; gap: 8px; width: 100%; padding: 8px 11px; border: 0; border-radius: 11px; cursor: pointer; text-align: left; color: var(--ink); background: rgb(10 132 255 / 0.1); box-shadow: inset 0 0 0 1px rgb(74 163 255 / 0.3); transition: background 0.18s, box-shadow 0.18s; }
.quick-q:hover { background: rgb(10 132 255 / 0.18); box-shadow: inset 0 0 0 1px rgb(74 163 255 / 0.55); }
.qq-tag { flex: none; font-size: 11px; font-weight: 700; color: #93c5fd; padding: 2px 7px; border-radius: 6px; background: rgb(10 132 255 / 0.22); }
.qq-txt { flex: 1; min-width: 0; font-size: 12.5px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.quick-q svg { flex: none; color: var(--blue-hi); }

.composer { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 7px 7px 7px 14px; border-radius: 14px; background: rgb(255 255 255 / 0.04); box-shadow: inset 0 0 0 1px var(--line-strong); cursor: pointer; transition: box-shadow 0.18s, background 0.18s; }
.composer:hover { background: rgb(255 255 255 / 0.06); box-shadow: inset 0 0 0 1px rgb(74 163 255 / 0.45); }
.comp-ph { font-size: 13px; color: var(--faint); }
.comp-send { width: 32px; height: 32px; border: 0; border-radius: 10px; display: grid; place-items: center; cursor: pointer; color: #fff; background: linear-gradient(180deg, #2f97ff, #0a7af0); box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.28), 0 4px 14px rgb(10 132 255 / 0.4); flex: none; }
.comp-send:hover { filter: brightness(1.08); }
@media (max-width: 480px) {
  .msg-bot { gap: 0; }
  .bot-ava.sm { display: none; }
  .ge-hint { display: none; }
}

/* ───── 노드 클릭 ───── */
.steps { margin-top: 48px; display: grid; gap: 20px; }
@media (min-width: 960px) { .steps { grid-template-columns: 1fr 1fr; gap: 24px; } }
.step { border-radius: 22px; overflow: hidden; background: var(--surface); box-shadow: 0 0 0 1px var(--line), 0 30px 80px rgb(0 0 0 / 0.45); }
.shot { aspect-ratio: 16 / 9; background: #000; }
.shot img { width: 100%; height: 100%; object-fit: cover; }
.step figcaption { display: flex; gap: 14px; padding: 20px 22px 24px; }
.step-n { flex: none; width: 28px; height: 28px; border-radius: 50%; display: grid; place-items: center; font-size: 13px; font-weight: 800; color: #fff; background: var(--blue); box-shadow: 0 0 16px var(--blue-glow); }
.step b { display: block; font-size: 17px; }
.step p { margin-top: 6px; font-size: 14.5px; line-height: 1.72; color: var(--muted); }
.step p b { display: inline; font-size: inherit; color: var(--ink); font-weight: 600; }

/* ───── 검증 ───── */
.metrics { margin-top: 48px; display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 12px; }
.metric { padding: 22px; border-radius: 18px; background: linear-gradient(180deg, var(--surface-2), var(--surface)); box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.04), 0 0 0 1px var(--line); }
.m-val { font-size: 44px; font-weight: 750; letter-spacing: -0.04em; line-height: 1; font-variant-numeric: tabular-nums; }
.m-val small { margin-left: 3px; font-size: 18px; font-weight: 600; color: var(--muted); letter-spacing: 0; }
.metric:nth-child(1) .m-val, .metric:nth-child(2) .m-val { color: #fff; }
.metric:nth-child(2) .m-val { background: linear-gradient(90deg, #7cc0ff, #0a84ff); -webkit-background-clip: text; background-clip: text; color: transparent; }
.m-label { margin-top: 14px; font-size: 15px; font-weight: 650; }
.m-desc { margin-top: 6px; font-size: 13.5px; line-height: 1.62; color: var(--faint); }
.footnote { margin-top: 20px; font-size: 12.5px; line-height: 1.65; color: var(--faint); text-align: center; }

/* ───── 다운로드 ───── */
.dl { border-top: 1px solid var(--line); }
.dl-card { position: relative; overflow: hidden; text-align: center; padding: 64px 20px; border-radius: 28px; background: linear-gradient(180deg, #0f1118, #08090d); box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.06), 0 0 0 1px var(--line); }
.dl-glow { position: absolute; inset: 0; pointer-events: none; background: radial-gradient(600px 300px at 50% 0%, rgb(10 132 255 / 0.22), transparent 70%); }
.dl-card > * { position: relative; }
.dl-logo { margin: 0 auto; width: 40px; height: auto; filter: invert(1) drop-shadow(0 0 18px rgb(10 132 255 / 0.5)); }
.dl-kicker { margin-top: 18px; font-size: 13.5px; font-weight: 650; color: var(--blue-hi); letter-spacing: 0.01em; }
.dl-card h2 { margin-top: 10px; font-size: clamp(28px, 4.2vw, 44px); line-height: 1.18; font-weight: 720; letter-spacing: -0.04em; text-wrap: balance; }
.dl-card .lead { max-width: 560px; margin: 16px auto 0; }
.dl-btns { margin-top: 30px; display: flex; flex-wrap: wrap; justify-content: center; gap: 10px; }
.dl-meta { margin-top: 18px; font-size: 13px; color: var(--faint); }

.foot { border-top: 1px solid var(--line); padding: 28px 0 40px; }
.foot-in { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 10px; font-size: 13px; color: var(--faint); }
.foot .brand { font-size: 14px; color: var(--muted); gap: 7px; }
</style>
