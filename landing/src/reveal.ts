import type { Directive } from 'vue'

/*
  v-reveal="순서"  섹션 안 요소를 읽는 순서대로 한 번만 올림 (제목 → 글 → 그림).
  - 숨김은 CSS(.js [data-reveal])가 맡고, 여기서는 보이게 하는 클래스만 붙임
  - 화면 아래 6% 위로 들어오면 실행, 한 번 뒤 관찰 해제 (다시 들어와도 재생 안 함)
  - 목차 링크로 건너뛰어 화면 위로 지나간 요소도 바로 보이게 함 (숨은 채 남지 않도록)
*/
const pending = new Set<HTMLElement>()
let observer: IntersectionObserver | null = null
let ticking = false

function show(el: HTMLElement) {
  el.classList.add('is-in')
  pending.delete(el)
  observer?.unobserve(el)
}

/* 이미 지나간 요소 정리: 스크롤마다 한 프레임에 한 번 */
function sweep() {
  ticking = false
  const line = window.innerHeight
  for (const el of pending) {
    if (el.getBoundingClientRect().top < line) show(el)
  }
}

function onScroll() {
  if (ticking || !pending.size) return
  ticking = true
  requestAnimationFrame(sweep)
}

function getObserver() {
  if (observer) return observer
  observer = new IntersectionObserver(
    entries => {
      for (const entry of entries) {
        if (entry.isIntersecting) show(entry.target as HTMLElement)
      }
    },
    { rootMargin: '0px 0px -6% 0px', threshold: 0.05 },
  )
  window.addEventListener('scroll', onScroll, { passive: true })
  return observer
}

export const vReveal: Directive<HTMLElement, number | undefined> = {
  mounted(el, binding) {
    el.setAttribute('data-reveal', '')
    el.style.setProperty('--i', String(binding.value ?? 0))
    if (typeof IntersectionObserver === 'undefined') {
      el.classList.add('is-in')
      return
    }
    pending.add(el)
    getObserver().observe(el)
  },
  unmounted(el) {
    pending.delete(el)
    observer?.unobserve(el)
  },
}
