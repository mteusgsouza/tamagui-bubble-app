// Quebra o texto de um material em pedaços para a busca — **puro**, sem banco nem rede.
//
// ~800 tokens por pedaço com ~100 de sobreposição. Sem tokenizador no servidor, a conta é
// por caracteres: ~4 por token em pt-BR. Quebra em parágrafo e em título antes de quebrar
// no meio de uma frase, e cada pedaço guarda a **página** em que começa e o **título**
// mais próximo — é com eles que a Fase 25 monta a citação "documento + página".

/** ~800 tokens. */
export const CHUNK_TARGET_CHARS = 3200
/** ~100 tokens: o fim de um pedaço reaparece no início do seguinte. */
export const CHUNK_OVERLAP_CHARS = 400

/** Uma página do material. `page` é `null` quando a origem não tem página (TXT, MD, aula). */
export type SourcePage = { page: number | null; text: string }

export type TextChunk = {
  ordinal: number
  /** página em que começa o conteúdo **novo** do pedaço (não a da sobreposição) */
  page: number | null
  heading: string | null
  content: string
  tokenCount: number
}

export const estimateTokens = (text: string) => Math.ceil(text.length / 4)

/**
 * 🔴 `\u0000` sai aqui: o Postgres recusa NUL em `text`, e PDF costuma trazê-lo. Sem isto
 * o documento inteiro cairia em `failed` por causa de um caractere invisível.
 */
export function normalizeText(text: string): string {
  return text
    .replace(/\u0000/g, '')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t ]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

const stripHash = (line: string) => line.replace(/^#{1,6}\s+/, '').trim()

/**
 * Título: linha **sozinha** num bloco. `# Título` do Markdown, ou linha curta, começando
 * em maiúscula ou número, sem pontuação de fim de frase. É heurística — errar para o lado
 * de tratar uma linha curta como título custa só um rótulo, nunca perde texto.
 */
export function isHeading(block: string): boolean {
  if (block.includes('\n')) return false
  if (/^#{1,6}\s+\S/.test(block)) return true
  if (block.length < 3 || block.length > 80) return false
  if (/[.:;,!?]$/.test(block)) return false
  if (block.split(' ').length > 12) return false
  return /^[\p{Lu}\d]/u.test(block)
}

/** Parte um bloco maior que `max` em frases e, por último, no corte seco (num espaço). */
function splitLong(text: string, max: number): string[] {
  if (text.length <= max) return [text]
  const pieces: string[] = []
  let current = ''
  const push = () => {
    if (current.trim()) pieces.push(current.trim())
    current = ''
  }
  for (const sentence of text.split(/(?<=[.!?])\s+|\n/)) {
    if (sentence.length > max) {
      push()
      let rest = sentence
      while (rest.length > max) {
        const window = rest.slice(0, max)
        const cut = window.lastIndexOf(' ')
        const at = cut > max * 0.8 ? cut : max
        pieces.push(rest.slice(0, at).trim())
        rest = rest.slice(at).trim()
      }
      current = rest
      continue
    }
    if (current && current.length + sentence.length + 1 > max) push()
    current = current ? `${current} ${sentence}` : sentence
  }
  push()
  return pieces
}

/** O fim do pedaço, começando numa palavra inteira. */
function tail(content: string, size: number): string {
  if (content.length <= size) return content
  const slice = content.slice(-size)
  const space = slice.indexOf(' ')
  return space === -1 ? slice : slice.slice(space + 1)
}

type Unit = { page: number | null; heading: string | null; text: string }

/**
 * A partir deste tamanho (de conteúdo novo), a virada de página fecha o pedaço: a citação
 * aponta a página em que o pedaço **começa**, e em slide (poucas linhas por página) um
 * pedaço de 3.200 caracteres juntava dez páginas sob o número da primeira.
 */
export const PAGE_BREAK_MIN_CHARS = 600

export function chunkPages(pages: readonly SourcePage[]): TextChunk[] {
  const units: Unit[] = []
  let heading: string | null = null

  for (const { page, text } of pages) {
    const normalized = normalizeText(text)
    if (!normalized) continue
    for (const block of normalized.split(/\n\s*\n/)) {
      const trimmed = block.trim()
      if (!trimmed) continue
      if (isHeading(trimmed)) {
        heading = stripHash(trimmed)
        units.push({ page, heading, text: trimmed })
        continue
      }
      // "- 2": os dois caracteres do separador entre a sobreposição e o primeiro bloco.
      // Com isto um chunk nunca passa de TARGET + OVERLAP, que é o que o teste garante
      for (const part of splitLong(trimmed, CHUNK_TARGET_CHARS - 2)) {
        units.push({ page, heading, text: part })
      }
    }
  }

  const chunks: TextChunk[] = []
  let current: string[] = []
  let currentLength = 0
  let first: Unit | null = null
  let lastPage: number | null = null
  let carry = ''

  const flush = () => {
    if (!first || current.length === 0) return
    const content = [carry, ...current].filter(Boolean).join('\n\n').trim()
    if (content) {
      chunks.push({
        ordinal: chunks.length,
        page: first.page,
        heading: first.heading,
        content,
        tokenCount: estimateTokens(content),
      })
      carry = tail(content, CHUNK_OVERLAP_CHARS)
    }
    current = []
    currentLength = 0
    first = null
  }

  for (const unit of units) {
    const cost = unit.text.length + 2
    // `current.length` garante progresso: um bloco sozinho nunca fica de fora
    const full = carry.length + currentLength + cost > CHUNK_TARGET_CHARS
    const turnedPage = unit.page !== lastPage && currentLength >= PAGE_BREAK_MIN_CHARS
    if (current.length > 0 && (full || turnedPage)) flush()
    if (!first) first = unit
    lastPage = unit.page
    current.push(unit.text)
    currentLength += cost
  }
  flush()

  return chunks
}
