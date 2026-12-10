/* prefers-reduced-motion 감지. true 면 전환을 보간 없이 바로 끝낸다 */
export function prefersReducedMotion() {
  return typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}
