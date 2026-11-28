// Extrai o texto de um material: PDF (por página), TXT e MD. Sem rede, sem banco.
//
// `unpdf` roda em Node/Bun sem binário nativo e devolve um texto por página — é o que
// permite citar "página 12".

import { extractText } from 'unpdf'

import { normalizeText } from './chunk'

import type { SourcePage } from './chunk'

export type Extracted = { ok: true; pages: SourcePage[] } | { ok: false; message: string }

export const SCANNED_PDF_MESSAGE =
  'Este PDF é uma imagem escaneada — o tutor não consegue ler o texto dele.'
export const EMPTY_FILE_MESSAGE = 'O arquivo não tem texto.'
export const UNREADABLE_PDF_MESSAGE =
  'Não consegui abrir este PDF (arquivo corrompido ou protegido por senha).'

/** Abaixo disto, de letras e números somados, o material não tem texto de verdade. */
const MIN_READABLE_CHARS = 40

/** Letras e números de todas as páginas — espaço, quebra e pontuação não contam. */
export const readableChars = (pages: readonly SourcePage[]) =>
  pages.reduce((sum, p) => sum + (p.text.match(/[\p{L}\p{N}]/gu)?.length ?? 0), 0)

/** PDF escaneado é uma página de imagem: o texto extraído é vazio ou lixo de poucos caracteres. */
export const hasReadableText = (pages: readonly SourcePage[]) =>
  readableChars(pages) >= MIN_READABLE_CHARS

// kana, ideogramas e a pontuação japonesa (、。？！ e as formas de largura inteira)
const JA = '[\\u3001-\\u30ff\\u3400-\\u4dbf\\u4e00-\\u9fff\\uff01-\\uff60]'
/** Quatro ou mais caracteres japoneses **sozinhos**, cada um separado por um espaço. */
const SPACED_JA = new RegExp(`(?<![^ \\n])${JA}(?: ${JA}){3,}(?![^ \\n])`, 'g')

/**
 * Alguns PDFs devolvem o japonês letra a letra (`志 望 動 機`), e a busca não reconhece a
 * frase. Japonês não separa palavras por espaço, então juntar não perde nada. Só mexe em
 * sequências de caracteres isolados: leituras como `ほんじつ じかん` ficam como estão.
 * ⚠️ O mesmo efeito em português (`P o r q u e`) não tem conserto aqui: o espaço entre
 * palavras já chega perdido.
 */
export const joinSpacedJapanese = (text: string) =>
  text.replace(SPACED_JA, (run) => run.replaceAll(' ', ''))

export async function extractDocument(bytes: Uint8Array, mime: string): Promise<Extracted> {
  if (mime === 'application/pdf') {
    let perPage: string[]
    try {
      // cópia: o pdf.js assume a posse do buffer e o zera depois de ler
      const { text } = await extractText(new Uint8Array(bytes), { mergePages: false })
      perPage = text
    } catch {
      return { ok: false, message: UNREADABLE_PDF_MESSAGE }
    }
    const pages = perPage.map((text, i) => ({
      page: i + 1,
      text: joinSpacedJapanese(normalizeText(text)),
    }))
    return hasReadableText(pages)
      ? { ok: true, pages }
      : { ok: false, message: SCANNED_PDF_MESSAGE }
  }

  // TXT e MD: UTF-8, sem página. Byte inválido vira U+FFFD em vez de derrubar o job
  const pages = [{ page: null, text: normalizeText(new TextDecoder('utf-8').decode(bytes)) }]
  return hasReadableText(pages) ? { ok: true, pages } : { ok: false, message: EMPTY_FILE_MESSAGE }
}
