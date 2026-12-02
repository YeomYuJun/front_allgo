import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

// public/sandbox.html 의 표시 사이에 있는 stdinBuffer 함수를 꺼내 실행한다(실제로 배포되는 코드를 시험한다)
const html = readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../public/sandbox.html'), 'utf8')
const src = html.slice(html.indexOf('// STDIN-BUFFER-BEGIN'), html.indexOf('// STDIN-BUFFER-END'))
const stdinBuffer = new Function(`${src}\nreturn stdinBuffer`)()

describe('sandbox stdin without an encoding', () => {
  it('reads like a Node Buffer: bytes by index, byte length, toString with and without a range', () => {
    const buf = stdinBuffer('3\n가 b\n')
    expect(buf).toBeInstanceOf(Uint8Array)
    expect(buf.length).toBe(8)
    expect([buf[0], buf[1]]).toEqual([51, 10])
    expect(buf.toString()).toBe('3\n가 b\n')
    expect(buf.toString('utf8')).toBe('3\n가 b\n')
    expect(buf.toString('utf8', 2, 5)).toBe('가')
    expect(buf.subarray(0, 1).toString()).toBe('3')
  })

  it('runs a typical byte-level fast input reader', () => {
    const buf = stdinBuffer('3\n10 -20 30\n')
    let at = 0
    const next = () => {
      while (buf[at] === 32 || buf[at] === 10 || buf[at] === 13) at++
      let sign = 1, n = 0
      if (buf[at] === 45) { sign = -1; at++ }
      while (at < buf.length && buf[at] >= 48 && buf[at] <= 57) n = n * 10 + buf[at++] - 48
      return sign * n
    }
    const count = next()
    const values = Array.from({ length: count }, next)
    expect(values).toEqual([10, -20, 30])
    expect(buf.toString().trim().split('\n')).toEqual(['3', '10 -20 30'])
  })
})
