import { describe, expect, it } from 'vitest'

import { plainText, splitCitations } from '~/features/tutor/citationText'
import { createSseParser } from '~/features/tutor/sse'

import type { TutorEvent } from '~/features/tutor/sse'

const collect = () => {
  const events: TutorEvent[] = []
  return { events, parser: createSseParser((e) => events.push(e)) }
}

const frame = (event: TutorEvent) => `data: ${JSON.stringify(event)}\n\n`

describe('createSseParser', () => {
  it('lê um frame inteiro', () => {
    const { events, parser } = collect()
    parser.push(frame({ type: 'delta', text: 'oi' }))
    expect(events).toEqual([{ type: 'delta', text: 'oi' }])
  })

  it('junta um frame partido entre dois pedaços', () => {
    const { events, parser } = collect()
    const raw = frame({ type: 'delta', text: 'olá mundo' })
    parser.push(raw.slice(0, 17))
    expect(events).toHaveLength(0)
    parser.push(raw.slice(17))
    expect(events).toEqual([{ type: 'delta', text: 'olá mundo' }])
  })

  it('parte exatamente no separador (\\n | \\n)', () => {
    const { events, parser } = collect()
    const raw = frame({ type: 'meta', threadId: 't1' })
    parser.push(raw.slice(0, -1))
    parser.push(raw.slice(-1))
    expect(events).toEqual([{ type: 'meta', threadId: 't1' }])
  })

  it('vários frames num pedaço só, na ordem', () => {
    const { events, parser } = collect()
    parser.push(
      frame({ type: 'meta', threadId: 't' }) +
        frame({ type: 'delta', text: 'a' }) +
        frame({ type: 'delta', text: 'b' }),
    )
    expect(events.map((e) => e.type)).toEqual(['meta', 'delta', 'delta'])
  })

  it('aceita CRLF e comentário de keep-alive', () => {
    const { events, parser } = collect()
    parser.push(': keep-alive\n\n')
    parser.push(frame({ type: 'delta', text: 'x' }).replace(/\n/g, '\r\n'))
    expect(events).toEqual([{ type: 'delta', text: 'x' }])
  })

  it('frame que não é JSON não derruba o resto', () => {
    const { events, parser } = collect()
    parser.push('data: {quebrado\n\n')
    parser.push(frame({ type: 'delta', text: 'ok' }))
    expect(events).toEqual([{ type: 'delta', text: 'ok' }])
  })

  it('texto com acento e quebra de linha dentro do JSON', () => {
    const { events, parser } = collect()
    parser.push(frame({ type: 'delta', text: 'ação\n\nnova linha' }))
    expect(events[0]).toEqual({ type: 'delta', text: 'ação\n\nnova linha' })
  })

  it('end() entrega o último frame sem a linha em branco', () => {
    const { events, parser } = collect()
    parser.push('data: {"type":"delta","text":"fim"}')
    expect(events).toHaveLength(0)
    parser.end()
    expect(events).toEqual([{ type: 'delta', text: 'fim' }])
  })
})

describe('plainText', () => {
  it('tira negrito, título e crase, e troca marcador de lista por •', () => {
    const markdown = ['## Temas', '**Erro:** pouco dado [1]', '- um', '* dois `x`'].join('\n')
    expect(plainText(markdown)).toBe(
      ['Temas', 'Erro: pouco dado [1]', '• um', '• dois x'].join('\n'),
    )
  })
  it('não mexe em hífen no meio da frase nem em asterisco solto', () => {
    expect(plainText('follow-up em 5 * 2 minutos')).toBe('follow-up em 5 * 2 minutos')
  })
})

describe('splitCitations', () => {
  const known = new Set([1, 2, 3])

  it('separa o texto dos marcadores', () => {
    expect(splitCitations('A [1] e B [2].', known)).toEqual([
      { type: 'text', text: 'A ' },
      { type: 'cite', n: 1, raw: '[1]' },
      { type: 'text', text: ' e B ' },
      { type: 'cite', n: 2, raw: '[2]' },
      { type: 'text', text: '.' },
    ])
  })

  it('[1, 3] vira dois marcadores; [1][2] também', () => {
    const out = splitCitations('x [1, 3] y [1][2]', known)
    expect(out.filter((s) => s.type === 'cite').map((s) => (s as { n: number }).n)).toEqual([
      1, 3, 1, 2,
    ])
  })

  it('número sem fonte fica como texto (nunca marcador que não abre nada)', () => {
    expect(splitCitations('veja [9]', known)).toEqual([{ type: 'text', text: 'veja [9]' }])
  })

  it('em grupo misto, só o conhecido vira marcador', () => {
    const out = splitCitations('[2, 9]', known)
    expect(out).toEqual([{ type: 'cite', n: 2, raw: '[2]' }])
  })

  it('colado em pontuação', () => {
    const out = splitCitations('fim.[1]', known)
    expect(out).toEqual([
      { type: 'text', text: 'fim.' },
      { type: 'cite', n: 1, raw: '[1]' },
    ])
  })

  it('sem fontes, o texto sai intacto', () => {
    expect(splitCitations('uma lista [a] [1]', new Set())).toEqual([
      { type: 'text', text: 'uma lista [a] [1]' },
    ])
  })
})
