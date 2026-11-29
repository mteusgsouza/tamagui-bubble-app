import { PgDialect } from 'drizzle-orm/pg-core'
import { describe, expect, it } from 'vitest'

import {
  buildCitations,
  extractCitedNumbers,
  snippetOf,
} from '~/server/tutor/citations'
import { buildSearchText, fuse, isRelevant, LESSON_BOOST, RRF_K } from '~/server/tutor/fusion'
import {
  buildChatMessages,
  HISTORY_LIMIT,
  renderSources,
  SYSTEM_PROMPT,
} from '~/server/tutor/prompt'
import { scopedChunks, toReferences } from '~/server/tutor/retrieve'
import { planSummary } from '~/server/tutor/summaryPlan'

import type { PromptSource } from '~/server/tutor/citations'
import type { Hit } from '~/server/tutor/retrieve'
import type { TutorScope } from '~/server/tutor/scope'

const src = (n: number, extra: Partial<PromptSource> = {}): PromptSource => ({
  n,
  documentId: `doc-${n}`,
  title: `Doc ${n}`,
  page: null,
  lessonId: null,
  content: `conteúdo ${n}`,
  ...extra,
})

describe('extractCitedNumbers', () => {
  it('lê [n], na ordem, sem repetir', () => {
    expect(extractCitedNumbers('A [2] e B [1], de novo [2].')).toEqual([2, 1])
  })
  it('lê grupos e colados em pontuação', () => {
    expect(extractCitedNumbers('x [1, 3]; y [2][4].')).toEqual([1, 3, 2, 4])
    expect(extractCitedNumbers('fim.[5]')).toEqual([5])
  })
  it('ignora o que não é citação', () => {
    expect(extractCitedNumbers('lista[a] [] [1a] (3) [ 4 ]')).toEqual([])
  })
})

describe('buildCitations', () => {
  const sources = [src(1), src(2, { page: 3 }), src(3)]
  it('devolve todas as fontes e marca as citadas', () => {
    const out = buildCitations('Segundo [2], sim.', sources)
    expect(out.map((c) => [c.n, c.cited])).toEqual([
      [1, false],
      [2, true],
      [3, false],
    ])
    expect(out[1]!.page).toBe(3)
  })
  it('número inexistente não vira fonte', () => {
    const out = buildCitations('veja [9] e [1]', sources)
    expect(out).toHaveLength(3)
    expect(out.find((c) => c.n === 9)).toBeUndefined()
    expect(out.filter((c) => c.cited).map((c) => c.n)).toEqual([1])
  })
  it('sem citação nenhuma, as fontes consultadas continuam lá', () => {
    expect(buildCitations('sem citar', sources).every((c) => !c.cited)).toBe(true)
  })
  it('o trecho é curto e numa linha só', () => {
    const long = `${'palavra '.repeat(200)}\n\nfim`
    const s = snippetOf(long)
    expect(s.length).toBeLessThanOrEqual(241)
    expect(s).not.toContain('\n')
  })
})

describe('fuse (RRF)', () => {
  const c = (id: number, v: number | null, f: number | null, lessonId: string | null = null) => ({
    id,
    vectorRank: v,
    ftsRank: f,
    cosine: 0.5,
    lessonId,
  })
  it('quem aparece nas duas listas sobe', () => {
    const out = fuse([c(1, 1, null), c(2, 2, 1), c(3, null, 2)])
    expect(out[0]!.id).toBe(2)
    expect(out[0]!.score).toBeCloseTo(1 / (RRF_K + 2) + 1 / (RRF_K + 1))
  })
  it('respeita o limite', () => {
    const many = Array.from({ length: 20 }, (_, i) => c(i + 1, i + 1, null))
    expect(fuse(many, { limit: 5 })).toHaveLength(5)
  })
  it('a aula de onde o aluno perguntou ganha peso', () => {
    const out = fuse([c(1, 1, null, 'a'), c(2, 2, null, 'b')], { boostLessonId: 'b' })
    expect(out[0]!.id).toBe(2)
    expect(out[0]!.score).toBeCloseTo((1 / (RRF_K + 2)) * LESSON_BOOST)
  })
  it('empate é decidido pelo id (determinístico)', () => {
    expect(fuse([c(7, 1, null), c(3, 1, null)]).map((x) => x.id)).toEqual([3, 7])
  })
})

describe('isRelevant', () => {
  it('texto casou → passa, mesmo com cosseno baixo', () => {
    expect(isRelevant({ cosine: 0.1, ftsRank: 1 }, 0.5)).toBe(true)
  })
  it('só o cosseno decide sem texto', () => {
    expect(isRelevant({ cosine: 0.6, ftsRank: null }, 0.5)).toBe(true)
    expect(isRelevant({ cosine: 0.4, ftsRank: null }, 0.5)).toBe(false)
    expect(isRelevant({ cosine: 0.5, ftsRank: null }, 0.5)).toBe(true)
  })
  it('sem embedding e sem texto, não passa', () => {
    expect(isRelevant({ cosine: null, ftsRank: null }, 0.5)).toBe(false)
  })
})

describe('buildSearchText', () => {
  it('pergunta completa vai sozinha', () => {
    expect(buildSearchText('Qual é o código do curso de aquisição?', 'outra coisa')).toBe(
      'Qual é o código do curso de aquisição?',
    )
  })
  it('continuação curta leva a pergunta anterior junto', () => {
    expect(buildSearchText('e o segundo ponto?', 'Quais são os pilares do funil?')).toBe(
      'Quais são os pilares do funil? e o segundo ponto?',
    )
  })
  it('sem pergunta anterior, só a atual (espaços normalizados)', () => {
    expect(buildSearchText('  oi   tudo ', null)).toBe('oi tudo')
  })
})

describe('prompt', () => {
  it('system fixo, histórico limitado, fontes e pergunta por último', () => {
    const history = Array.from({ length: 12 }, (_, i) => ({
      role: (i % 2 === 0 ? 'user' : 'assistant') as 'user' | 'assistant',
      content: `m${i}`,
    }))
    const out = buildChatMessages({
      courseTitle: 'Aquisição',
      history,
      sources: [src(1, { page: 4 })],
      question: 'o que é X?',
    })
    expect(out[0]!.role).toBe('system')
    expect(out[0]!.content.startsWith(SYSTEM_PROMPT)).toBe(true)
    expect(out[0]!.content).toContain('«Aquisição»')
    expect(out).toHaveLength(1 + HISTORY_LIMIT + 1)
    expect(out[1]!.content).toBe('m4')
    const last = out.at(-1)!
    expect(last.role).toBe('user')
    expect(last.content).toContain('[1] «Doc 1» — p. 4')
    expect(last.content.endsWith('PERGUNTA: o que é X?')).toBe(true)
  })
  it('rotula aula e documento sem página', () => {
    const text = renderSources([src(1, { lessonId: 'l1' }), src(2)])
    expect(text).toContain('[1] aula «Doc 1»')
    expect(text).toContain('[2] «Doc 2»')
  })
  it('o system não leva nada de outro curso nem do aluno além do título', () => {
    const a = buildChatMessages({ courseTitle: 'A', history: [], sources: [], question: 'q' })
    const b = buildChatMessages({ courseTitle: 'B', history: [], sources: [], question: 'q' })
    // o prefixo fixo é o mesmo (cache de prefixo)
    expect(a[0]!.content.slice(0, SYSTEM_PROMPT.length)).toBe(
      b[0]!.content.slice(0, SYSTEM_PROMPT.length),
    )
  })
})

describe('planSummary', () => {
  const chunks = (n: number, tokens: number) => Array.from({ length: n }, () => ({ tokenCount: tokens }))
  it('cabendo, um lote só e nada de fora', () => {
    const p = planSummary(chunks(5, 100), 1000)
    expect(p.batches).toHaveLength(1)
    expect(p.omitted).toBe(0)
  })
  it('estourando, divide em lotes', () => {
    const p = planSummary(chunks(10, 400), 1000)
    expect(p.batches.map((b) => b.length)).toEqual([2, 2, 2, 2, 2])
    expect(p.omitted).toBe(0)
  })
  it('passando de 8 lotes, o resto fica de fora — e é contado', () => {
    const p = planSummary(chunks(30, 400), 1000)
    expect(p.batches).toHaveLength(8)
    expect(p.omitted).toBe(30 - 16)
  })
  it('um trecho maior que o orçamento ainda ganha o próprio lote', () => {
    const p = planSummary(chunks(2, 5000), 1000)
    expect(p.batches.map((b) => b.length)).toEqual([1, 1])
  })
  it('sem trechos, sem lotes', () => {
    expect(planSummary([], 1000)).toEqual({ batches: [], omitted: 0 })
  })
})

describe('scopedChunks (a relação que a busca lê)', () => {
  const scope = { courseId: 'curso-A', userId: 'u1' } as TutorScope
  const q = new PgDialect().sqlToQuery(scopedChunks(scope, 'bge-m3'))

  it('filtra pelo curso do escopo, por parâmetro', () => {
    expect(q.sql).toContain('c."courseId" = $1')
    expect(q.params[0]).toBe('curso-A')
  })
  it('só documento pronto, publicado e do modelo atual', () => {
    expect(q.sql).toContain(`d."status" = 'ready'`)
    expect(q.sql).toContain('d."published" = true')
    expect(q.sql).toContain('c."embeddingModel" = $2')
    expect(q.params[1]).toBe('bge-m3')
  })
  it('aula despublicada tira o texto do bot, e a aula tem de ser do mesmo curso', () => {
    expect(q.sql).toContain('d."lessonId" IS NULL OR l."published" = true')
    expect(q.sql).toContain('l."courseId" = c."courseId"')
  })
  it('o documento tem de ser do mesmo curso que o trecho', () => {
    expect(q.sql).toContain('d."courseId" = c."courseId"')
  })
})

describe('toReferences', () => {
  const hit = (documentId: string, page: number | null, content: string): Hit =>
    ({
      documentId,
      page,
      content,
      title: documentId,
      lessonId: page === null ? documentId : null,
      headline: content,
      ftsRank: 1,
    }) as unknown as Hit

  it('um cartão por documento e página, mantendo o primeiro (mais relevante)', () => {
    const refs = toReferences([
      hit('aula-1', null, 'melhor da aula'),
      hit('pdf', 3, 'p3 a'),
      hit('aula-1', null, 'outro da aula'),
      hit('pdf', 4, 'p4'),
      hit('pdf', 3, 'p3 b'),
    ])
    expect(refs.map((r) => r.snippet)).toEqual(['melhor da aula', 'p3 a', 'p4'])
  })
})
