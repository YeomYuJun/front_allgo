// Cryptography 응용 사례. preset 은 Cryptography.vue 의 applyPreset 이 읽는다.
// 앞에서 바꾼 값이 남지 않도록 사례마다 그 탭의 값을 모두 적는다. before 는 SHA-256 에서 바꾸기 전의 입력이다.
export default [
  {
    title: '메신저의 키 교환',
    body: '두 사람이 각자 비밀 수 k 를 정하고 kP 만 주고받습니다. kP 는 두 배와 더하기 몇 번으로 금방 구하지만, P 와 kP 를 보고 k 를 찾으려면 점을 하나씩 더해 보는 것보다 훨씬 나은 방법이 알려져 있지 않습니다. 실제 곡선은 소수 p 가 256비트입니다.',
    preset: { tab: 'curve', finite: true, a: 2, b: 3, prime: 97, k: 29, x: 0, upper: true, speed: 4, follow: true },
    presetLabel: '유한체에서 29P 구하기',
  },
  {
    title: '웹사이트 인증서의 서명',
    body: '인증서를 발급하는 기관은 비밀 지수 d 로 서명을 만들고, 브라우저는 공개 지수 e 로 거듭제곱해 원래 값이 나오는지 확인합니다. n 을 두 소수로 쪼개지 못하면 d 를 알 수 없습니다. 실제 n 은 2048비트 이상입니다.',
    preset: { tab: 'rsa', p: 61, q: 53, e: 17, m: 65, speed: 4, follow: true },
    presetLabel: 'm = 65 를 암호화하고 되돌리기',
  },
  {
    title: '내려받은 파일이 원본인지 확인하기',
    body: '배포하는 쪽이 파일의 SHA-256 해시를 함께 올려 두면, 받은 사람은 같은 계산을 해서 값이 같은지 봅니다. 파일이 한 글자만 달라도 해시의 비트가 절반쯤 바뀌므로 조금 고친 파일이 같은 해시를 내도록 만들 수 없습니다.',
    preset: { tab: 'sha', message: 'AllgoMath 1.0.1', before: 'AllgoMath 1.0.0', speed: 4, follow: true },
    presetLabel: '한 글자 다른 입력의 해시 보기',
  },
]
