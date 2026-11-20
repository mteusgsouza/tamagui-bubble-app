// Fusão e texto da busca do tutor — **puro**, sem banco nem rede.

/** Constante clássica do RRF: amortece a diferença entre o 1º e o 5º lugar. */
export const RRF_K = 60
/** Trechos que vão para o prompt. */
export const MAX_SOURCES = 7
/** Peso extra de quem pertence à aula de onde o aluno perguntou. */
export const LESSON_BOOST = 1.5

/** Um trecho candidato, com a posição em cada lista (1 = melhor; `null` = fora da lista). */
export type Candidate = {
  id: number
  vectorRank: number | null
  ftsRank: number | null
  /** similaridade de cosseno (1 − distância) com a pergunta; `null` sem embedding */
  cosine: number | null
  lessonId: string | null
}

export type Ranked<T extends Candidate> = T & { score: number }

/**
 * Reciprocal Rank Fusion: `Σ 1 / (60 + posição)` nas duas listas. Quem aparece nas duas
 * sobe; quem aparece em uma só ainda entra. `boostLessonId` multiplica o peso dos trechos
 * da aula de onde o aluno perguntou.
 */
export function fuse<T extends Candidate>(
  candidates: T[],
  options: { boostLessonId?: string | null; limit?: number } = {},
): Ranked<T>[] {
  const { boostLessonId = null, limit = MAX_SOURCES } = options
  return candidates
    .map((c) => {
      const base =
        (c.vectorRank ? 1 / (RRF_K + c.vectorRank) : 0) +
        (c.ftsRank ? 1 / (RRF_K + c.ftsRank) : 0)
      const boosted = boostLessonId && c.lessonId === boostLessonId ? base * LESSON_BOOST : base
      return { ...c, score: boosted }
    })
    .sort((a, b) => b.score - a.score || a.id - b.id)
    .slice(0, limit)
}

/**
 * O trecho é relevante o bastante para ir ao prompt? Passa quem **casou no texto** (o
 * `websearch_to_tsquery` exige todos os termos, então casar é evidência forte) ou tem
 * **cosseno ≥ mínimo**. Sem embeddings (`cosine` nulo), só o texto decide.
 */
export function isRelevant(c: Pick<Candidate, 'cosine' | 'ftsRank'>, minScore: number): boolean {
  if (c.ftsRank !== null) return true
  return c.cosine !== null && c.cosine >= minScore
}

/**
 * O texto que alimenta a busca. Pergunta de continuação ("e o segundo ponto?") não diz
 * sobre o quê é — então a pergunta anterior do aluno vem junto, mas só quando a atual é
 * curta (≤ 6 palavras): pergunta completa não precisa de muleta, e concatenar diluiria o
 * vetor dela.
 */
export function buildSearchText(question: string, previousQuestion: string | null): string {
  const q = question.trim().replace(/\s+/g, ' ')
  if (!previousQuestion) return q
  const words = q.split(' ').filter(Boolean).length
  return words <= 6 ? `${previousQuestion.trim().replace(/\s+/g, ' ')} ${q}` : q
}
