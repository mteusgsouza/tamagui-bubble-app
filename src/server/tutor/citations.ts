// Citações do tutor — **puro**.
//
// O modelo cita com `[n]`, em que n é a posição da fonte no prompt. Modelo pequeno cita mal
// (inventa número, cola em pontuação, repete), então: o que não existe é descartado, e a
// resposta carrega **todas** as fontes consultadas, com `cited` dizendo quais o texto usou.

import type { TutorCitation } from '~/database/schema-public'

/** O que o prompt mostrou ao modelo sob cada número. */
export type PromptSource = {
  n: number
  documentId: string
  title: string
  page: number | null
  lessonId: string | null
  content: string
}

const SNIPPET_CHARS = 240

/** Números `[n]` / `[1, 2]` / `[1][3]` do texto, na ordem em que aparecem, sem repetir. */
export function extractCitedNumbers(text: string): number[] {
  const found: number[] = []
  for (const group of text.matchAll(/\[(\d{1,3}(?:\s*[,;]\s*\d{1,3})*)\]/g)) {
    for (const part of group[1]!.split(/[,;]/)) {
      const n = Number(part.trim())
      if (!found.includes(n)) found.push(n)
    }
  }
  return found
}

export const snippetOf = (content: string) => {
  const flat = content.replace(/\s+/g, ' ').trim()
  return flat.length > SNIPPET_CHARS ? `${flat.slice(0, SNIPPET_CHARS).trimEnd()}…` : flat
}

/**
 * Todas as fontes enviadas, com `cited` = o texto final citou este número. Número que não
 * existe na lista enviada (`[9]` com 5 fontes) é ignorado — nunca vira fonte fantasma.
 */
export function buildCitations(text: string, sources: PromptSource[]): TutorCitation[] {
  const cited = new Set(extractCitedNumbers(text))
  return sources.map((s) => ({
    n: s.n,
    documentId: s.documentId,
    title: s.title,
    page: s.page,
    lessonId: s.lessonId,
    snippet: snippetOf(s.content),
    cited: cited.has(s.n),
  }))
}
