// Plotter 의 함수 6종. value 는 백엔드의 이름, eq 는 무대 위의 식(v-html 로 그리는 정적 문자열)
export const FUNCTIONS = [
  { value: 'bowl', label: 'Paraboloid', eq: 'z = x² + y²' },
  { value: 'saddle', label: 'Saddle', eq: 'z = x² − y²' },
  { value: 'monkey', label: 'Monkey saddle', eq: 'z = x³ − 3xy²' },
  { value: 'gaussian', label: 'Gaussian well', eq: 'z = −e<sup>−(x² + y²)</sup>' },
  { value: 'ripple', label: 'Ripple', eq: 'z = 0.1(x² + y²) + 0.2 sin x sin y' },
  { value: 'rosenbrock', label: 'Rosenbrock', eq: 'z = (1 − x)² + 100(y − x²)²' },
]
