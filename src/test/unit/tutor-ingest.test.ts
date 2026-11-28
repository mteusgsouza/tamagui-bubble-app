import { describe, expect, it } from 'vitest'

import {
  CHUNK_OVERLAP_CHARS,
  CHUNK_TARGET_CHARS,
  chunkPages,
  isHeading,
  normalizeText,
} from '~/server/tutor/ingest/chunk'
import {
  EMPTY_FILE_MESSAGE,
  extractDocument,
  hasReadableText,
  SCANNED_PDF_MESSAGE,
  joinSpacedJapanese,
  UNREADABLE_PDF_MESSAGE,
} from '~/server/tutor/ingest/extract'
import { lessonContentHash, lessonSyncAction } from '~/server/tutor/lessonDocumentRules'

// A ingestão do tutor (Fase 24): o que é puro é testado aqui; o job no Postgres tem o seu
// próprio script (`scripts/tutor-ingest-smoke.ts`).

const paragraph = (n: number, size = 400) => `Parágrafo ${n}. ${'palavra '.repeat(size / 8)}`.trim()

describe('normalizeText', () => {
  it('🔴 tira o NUL, que o Postgres recusa em text', () => {
    expect(normalizeText('a\u0000b')).toBe('ab')
  })

  it('unifica quebras, espaços e linhas em branco demais', () => {
    expect(normalizeText('a \t b\r\n\r\n\r\n\r\nc  ')).toBe('a b\n\nc')
  })
})

describe('isHeading', () => {
  it('# do Markdown e linha curta sem ponto final', () => {
    expect(isHeading('# Introdução')).toBe(true)
    expect(isHeading('Capítulo 2 — Funil')).toBe(true)
  })

  it('frase, linha longa e várias linhas não são título', () => {
    expect(isHeading('Isto é uma frase completa.')).toBe(false)
    expect(isHeading('a'.repeat(120))).toBe(false)
    expect(isHeading('Linha um\nLinha dois')).toBe(false)
    expect(isHeading('minúscula solta')).toBe(false)
  })
})

describe('chunkPages', () => {
  it('texto vazio não gera chunk', () => {
    expect(chunkPages([])).toEqual([])
    expect(chunkPages([{ page: 1, text: '   \n\n ' }])).toEqual([])
  })

  it('texto curto vira um chunk só, com página e ordinal 0', () => {
    const out = chunkPages([{ page: 3, text: 'Um parágrafo curto sobre funil de vendas.' }])
    expect(out).toHaveLength(1)
    expect(out[0]).toMatchObject({ ordinal: 0, page: 3, heading: null })
    expect(out[0]!.tokenCount).toBeGreaterThan(0)
  })

  it('passa de ~800 tokens: quebra em mais de um, ordinais em sequência e nenhum estoura o teto', () => {
    const text = Array.from({ length: 30 }, (_, i) => paragraph(i)).join('\n\n')
    const out = chunkPages([{ page: null, text }])
    expect(out.length).toBeGreaterThan(2)
    expect(out.map((c) => c.ordinal)).toEqual(out.map((_, i) => i))
    for (const c of out) {
      expect(c.content.length).toBeLessThanOrEqual(CHUNK_TARGET_CHARS + CHUNK_OVERLAP_CHARS)
    }
  })

  it('o fim de um chunk reaparece no início do seguinte (sobreposição)', () => {
    const text = Array.from({ length: 30 }, (_, i) => paragraph(i)).join('\n\n')
    const out = chunkPages([{ page: null, text }])
    const endOfFirst = out[0]!.content.slice(-60)
    expect(out[1]!.content).toContain(endOfFirst.trim())
  })

  it('a página é a de onde o conteúdo NOVO começa', () => {
    const out = chunkPages([
      { page: 1, text: paragraph(1, 2000) },
      { page: 2, text: paragraph(2, 2000) },
      { page: 3, text: paragraph(3, 2000) },
    ])
    const pages = out.map((c) => c.page)
    expect(pages[0]).toBe(1)
    expect(pages.at(-1)).toBe(3)
    // página nunca anda para trás
    expect([...pages].sort()).toEqual(pages)
  })

  it('virada de página fecha o pedaço quando já há conteúdo bastante', () => {
    const out = chunkPages([1, 2, 3].map((page) => ({ page, text: paragraph(page, 900) })))
    expect(out.map((c) => c.page)).toEqual([1, 2, 3])
  })

  it('páginas curtas (slides) continuam juntas', () => {
    const out = chunkPages([1, 2, 3].map((page) => ({ page, text: paragraph(page, 100) })))
    expect(out).toHaveLength(1)
    expect(out[0]!.page).toBe(1)
  })

  it('guarda o título mais próximo e o inclui no texto', () => {
    const out = chunkPages([
      { page: null, text: '# Preço\n\nQuanto cobrar pelo curso.\n\n# Funil\n\nComo montar o funil.' },
    ])
    expect(out).toHaveLength(1)
    expect(out[0]!.heading).toBe('Preço')
    expect(out[0]!.content).toContain('# Funil')
  })

  it('o título vale para os blocos seguintes, mesmo em outro chunk', () => {
    const text = `# Capítulo\n\n${Array.from({ length: 20 }, (_, i) => paragraph(i)).join('\n\n')}`
    const out = chunkPages([{ page: null, text }])
    expect(out.length).toBeGreaterThan(1)
    expect(out.every((c) => c.heading === 'Capítulo')).toBe(true)
  })

  it('parágrafo gigante (sem quebra nenhuma) é cortado, e nenhum pedaço passa do teto', () => {
    const giant = 'palavra '.repeat(2000) // ~16 000 chars, um bloco só
    const out = chunkPages([{ page: 1, text: giant }])
    expect(out.length).toBeGreaterThan(3)
    for (const c of out) {
      expect(c.content.length).toBeLessThanOrEqual(CHUNK_TARGET_CHARS + CHUNK_OVERLAP_CHARS)
    }
  })

  it('palavra única maior que o teto também não trava nem estoura', () => {
    const out = chunkPages([{ page: 1, text: 'x'.repeat(CHUNK_TARGET_CHARS * 2 + 10) }])
    expect(out.length).toBeGreaterThanOrEqual(2)
    for (const c of out) expect(c.content.length).toBeLessThanOrEqual(CHUNK_TARGET_CHARS + CHUNK_OVERLAP_CHARS)
  })

  it('é determinística: o mesmo texto dá os mesmos chunks', () => {
    const pages = [{ page: 1, text: Array.from({ length: 12 }, (_, i) => paragraph(i)).join('\n\n') }]
    expect(chunkPages(pages)).toEqual(chunkPages(pages))
  })
})

describe('extração', () => {
  it('junta japonês que o PDF devolve letra a letra', () => {
    expect(joinSpacedJapanese('志 望 動 機 は 何 で す か ？')).toBe('志望動機は何ですか？')
  })

  it('não mexe em leituras separadas por palavra nem em português', () => {
    for (const text of ['ほんじつ じかん', 'わたし に ほん', 'P o r q u e v o c ê', 'a o de']) {
      expect(joinSpacedJapanese(text)).toBe(text)
    }
  })

  it('hasReadableText: PDF escaneado devolve texto vazio ou lixo de poucos caracteres', () => {
    expect(hasReadableText([{ page: 1, text: '' }, { page: 2, text: ' \n ' }])).toBe(false)
    expect(hasReadableText([{ page: 1, text: '.. -- ..' }])).toBe(false)
    expect(hasReadableText([{ page: 1, text: 'Texto de verdade, com bastante conteúdo útil aqui.' }])).toBe(true)
  })

  it('TXT/MD: lê UTF-8 sem página', async () => {
    const bytes = new TextEncoder().encode('# Aula 1\n\nConteúdo da aula sobre funil de vendas, com acentuação.')
    const out = await extractDocument(bytes, 'text/markdown')
    expect(out.ok && out.pages).toEqual([
      { page: null, text: '# Aula 1\n\nConteúdo da aula sobre funil de vendas, com acentuação.' },
    ])
  })

  it('arquivo de texto vazio falha com mensagem legível', async () => {
    const out = await extractDocument(new TextEncoder().encode('  \n '), 'text/plain')
    expect(out).toEqual({ ok: false, message: EMPTY_FILE_MESSAGE })
  })

  it('PDF corrompido falha com mensagem legível, sem lançar', async () => {
    const out = await extractDocument(new TextEncoder().encode('isto não é um pdf'), 'application/pdf')
    expect(out).toEqual({ ok: false, message: UNREADABLE_PDF_MESSAGE })
  })

  it('mensagem de escaneado diz o que fazer', () => {
    expect(SCANNED_PDF_MESSAGE).toMatch(/imagem escaneada/)
  })
})

describe('documento da aula', () => {
  it('o hash muda com o título ou com o texto, e ignora espaço nas pontas do corpo', () => {
    const base = lessonContentHash('Aula 1', 'texto')
    expect(lessonContentHash('Aula 1', 'texto  \n')).toBe(base)
    expect(lessonContentHash('Aula 1', 'texto novo')).not.toBe(base)
    expect(lessonContentHash('Aula 1 (revisada)', 'texto')).not.toBe(base)
  })

  it('corpo nulo e corpo vazio dão o mesmo hash', () => {
    expect(lessonContentHash('A', null)).toBe(lessonContentHash('A', ''))
  })

  it('decide pelo hash: criar, reindexar ou manter', () => {
    const hash = lessonContentHash('A', 'x')
    expect(lessonSyncAction(null, hash)).toBe('create')
    expect(lessonSyncAction({ contentHash: 'outro' }, hash)).toBe('reindex')
    expect(lessonSyncAction({ contentHash: null }, hash)).toBe('reindex')
    // salvar sem mudar o texto não reindexa
    expect(lessonSyncAction({ contentHash: hash }, hash)).toBe('keep')
  })
})
