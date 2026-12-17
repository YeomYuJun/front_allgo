export function randomSites(n) {
  return Array.from({ length: n }, () => [Math.random(), Math.random()])
}
