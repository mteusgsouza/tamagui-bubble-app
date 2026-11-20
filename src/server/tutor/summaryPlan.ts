// Como o resumo cabe no orçamento de contexto — **puro**.
//
// Cabendo, um passe. Senão, map-reduce: lotes resumidos à parte e depois os resumos
// resumidos — no máximo `MAX_BATCHES` lotes. O que passar disso **não é resumido, e a
// resposta diz isso** (nunca truncar em silêncio).

export const MAX_BATCHES = 8

export type PlanChunk = { tokenCount: number }

export type SummaryPlan<T extends PlanChunk> = {
  /** um lote = um passe; com um lote só, é o resumo direto */
  batches: T[][]
  /** quantos trechos ficaram de fora */
  omitted: number
}

export function planSummary<T extends PlanChunk>(
  chunks: T[],
  budgetTokens: number,
  maxBatches = MAX_BATCHES,
): SummaryPlan<T> {
  const batches: T[][] = []
  let current: T[] = []
  let used = 0
  let consumed = 0
  for (const chunk of chunks) {
    if (current.length && used + chunk.tokenCount > budgetTokens) {
      batches.push(current)
      current = []
      used = 0
      if (batches.length >= maxBatches) break
    }
    current.push(chunk)
    used += chunk.tokenCount
    consumed += 1
  }
  if (current.length && batches.length < maxBatches) batches.push(current)
  return { batches, omitted: chunks.length - consumed }
}
