// A busca do tutor — **o único arquivo que escreve SQL sobre `tutorChunk`**.
//
// 🔴 Camadas 1 e 3 do isolamento entre cursos:
//  - `scopedChunks(scope)` é o único construtor da relação de trechos, e ela sempre traz
//    o filtro do curso. Busca por vetor, busca por texto e resumo partem dela;
//  - o resultado passa por uma conferência em JS: trecho de outro curso derruba a resposta
//    (e é logado) em vez de seguir. Não deveria acontecer nunca — a FK composta e o filtro
//    já impedem —, e justamente por isso a conferência existe: é o cinto do suspensório.
//
// Busca híbrida **numa query só** (invariante 12): top 20 por distância de cosseno (KNN
// exato — sem HNSW, ver `schema-private.ts`) e top 20 por texto, fundidos por RRF em JS.

import { eq, and, sql } from 'drizzle-orm'

import { getDb } from '~/database'
import { lesson } from '~/database/schema-public'
import { embed } from '~/server/ai/embeddings'
import { embedConfig } from '~/server/ai/config'

import { snippetOf } from './citations'
import { buildSearchText, fuse, isRelevant } from './fusion'
import { minScore } from './limits'

import type { PromptSource } from './citations'
import type { Candidate } from './fusion'
import type { TutorScope } from './scope'

/** Candidatos por lista (vetor e texto). */
const LIST_SIZE = 20

/**
 * A relação de trechos que o aluno pode ler, **sempre presa ao curso do escopo**.
 *
 * Só entra trecho de documento `ready` e `published`, cujo `embeddingModel` seja o modelo
 * atual (há uma janela entre trocar de modelo e o job reindexar), e — para documento de
 * aula — de aula **publicada** e do mesmo curso. A publicação da aula não é copiada para o
 * documento, então despublicar tira o texto do bot na hora.
 */
export function scopedChunks(scope: TutorScope, model: string) {
  return sql`
    SELECT c."id", c."courseId", c."documentId", c."ordinal", c."page", c."heading",
           c."content", c."tokenCount", c."embedding", c."tsv",
           d."title", d."lessonId", d."sourceType"
    FROM "tutorChunk" c
    JOIN "tutorDocument" d ON d."id" = c."documentId" AND d."courseId" = c."courseId"
    LEFT JOIN "lesson" l ON l."id" = d."lessonId" AND l."courseId" = c."courseId"
    WHERE c."courseId" = ${scope.courseId}
      AND d."status" = 'ready'
      AND d."published" = true
      AND (d."lessonId" IS NULL OR l."published" = true)
      AND c."embeddingModel" = ${model}`
}

export type ChunkRow = {
  id: number
  courseId: string
  documentId: string
  ordinal: number
  page: number | null
  heading: string | null
  content: string
  tokenCount: number
  title: string
  lessonId: string | null
  sourceType: 'upload' | 'lesson-body'
}

/** Conferência final: nada de outro curso passa daqui. */
function assertInScope<T extends { courseId: string; id: number }>(scope: TutorScope, rows: T[]) {
  for (const row of rows) {
    if (row.courseId !== scope.courseId) {
      console.error(
        `[tutor] 🔴 VAZAMENTO BLOQUEADO: trecho ${row.id} do curso ${row.courseId} saiu numa busca do curso ${scope.courseId}`,
      )
      throw new Error('tutor-scope-violation')
    }
  }
}

const num = (v: unknown) => (v === null || v === undefined ? null : Number(v))

type HitRow = Omit<ChunkRow, 'id' | 'ordinal' | 'tokenCount'> & {
  id: number
  headline: string
  cosine: number | null
  vectorRank: number | null
  ftsRank: number | null
}

export type Hit = HitRow & Candidate & { score: number }

export type Retrieval = {
  /** trechos que passaram do limiar, melhores primeiro; vazio = "não encontrei" */
  hits: Hit[]
  /** os mesmos, no formato do prompt (numerados de 1) */
  sources: PromptSource[]
  /** o embedding da pergunta falhou e a busca seguiu só pelo texto */
  degraded: boolean
  /** melhor cosseno visto (para calibrar o limiar e para o log) */
  topCosine: number | null
}

/** O aluno veio de dentro de uma aula: ela existe **neste curso**? Uma query. */
export async function lessonInScope(scope: TutorScope, lessonId: string): Promise<boolean> {
  const [row] = await getDb()
    .select({ id: lesson.id })
    .from(lesson)
    .where(and(eq(lesson.id, lessonId), eq(lesson.courseId, scope.courseId)))
    .limit(1)
  return !!row
}

export type SearchOptions = {
  /** a pergunta do aluno */
  question: string
  /** a pergunta anterior dele na thread (continuação) */
  previousQuestion?: string | null
  /** aula de onde perguntou — **já validada** com `lessonInScope` */
  lessonId?: string | null
  /** `search` aceita trecho abaixo do limiar? Não: mesmo critério do chat */
  signal?: AbortSignal
}

/** Embedding da pergunta + a query híbrida. 1 chamada ao Ollama e 1 query ao Postgres. */
export async function searchChunks(
  scope: TutorScope,
  options: SearchOptions,
): Promise<Retrieval> {
  const config = embedConfig()
  if (!config) return { hits: [], sources: [], degraded: true, topCosine: null }

  const text = buildSearchText(options.question, options.previousQuestion ?? null)
  if (!text) return { hits: [], sources: [], degraded: false, topCosine: null }

  const embedded = await embed([text], options.signal)
  const vector = embedded.ok ? (embedded.vectors[0] ?? null) : null
  const vectorLiteral = vector ? `[${vector.join(',')}]` : null

  const res = await getDb().execute(sql`
    WITH s AS NOT MATERIALIZED (${scopedChunks(scope, config.model)}),
    q AS (
      SELECT CAST(${vectorLiteral} AS vector) AS v,
             websearch_to_tsquery('portuguese', ${text}) AS t
    ),
    vec AS (
      SELECT x."id", row_number() OVER (ORDER BY x."dist") AS rk
      FROM (
        SELECT s."id", s."embedding" <=> q.v AS "dist"
        FROM s CROSS JOIN q WHERE q.v IS NOT NULL
        ORDER BY "dist" LIMIT ${LIST_SIZE}
      ) x
    ),
    fts AS (
      SELECT x."id", row_number() OVER (ORDER BY x."rank" DESC) AS rk
      FROM (
        SELECT s."id", ts_rank_cd(s."tsv", q.t) AS "rank"
        FROM s CROSS JOIN q WHERE s."tsv" @@ q.t
        ORDER BY "rank" DESC LIMIT ${LIST_SIZE}
      ) x
    )
    SELECT s."id", s."courseId", s."documentId", s."page", s."heading", s."content",
           s."title", s."lessonId", s."sourceType",
           CASE WHEN q.v IS NULL THEN NULL ELSE 1 - (s."embedding" <=> q.v) END AS "cosine",
           vec.rk AS "vectorRank", fts.rk AS "ftsRank",
           ts_headline('portuguese', s."content", q.t,
                       'MaxFragments=1, MinWords=12, MaxWords=40') AS "headline"
    FROM s CROSS JOIN q
    LEFT JOIN vec ON vec."id" = s."id"
    LEFT JOIN fts ON fts."id" = s."id"
    WHERE vec."id" IS NOT NULL OR fts."id" IS NOT NULL
  `)

  const rows = (res.rows as Record<string, unknown>[]).map(
    (r) =>
      ({
        ...(r as unknown as HitRow),
        id: Number(r['id']),
        cosine: num(r['cosine']),
        vectorRank: num(r['vectorRank']),
        ftsRank: num(r['ftsRank']),
      }) satisfies HitRow,
  )
  assertInScope(scope, rows)

  const limiar = minScore()
  const ranked = fuse(rows, { boostLessonId: options.lessonId ?? null })
  const hits = ranked.filter((h) => isRelevant(h, limiar))
  const topCosine = rows.reduce<number | null>(
    (best, r) => (r.cosine !== null && (best === null || r.cosine > best) ? r.cosine : best),
    null,
  )

  return {
    hits,
    sources: hits.map((h, i) => ({
      n: i + 1,
      documentId: h.documentId,
      title: h.title,
      page: h.page,
      lessonId: h.lessonId,
      content: h.content,
    })),
    degraded: !vector,
    topCosine,
  }
}

/** Resultado do "Encontrar referências": a mesma busca, sem LLM. */
export type Reference = {
  documentId: string
  title: string
  page: number | null
  lessonId: string | null
  /** trecho com os termos da busca, ou o começo do trecho quando só o vetor casou */
  snippet: string
}

/**
 * Um cartão por **(documento, página)**: vários trechos da mesma aula (página `null`) ou da
 * mesma página de PDF repetiam o título na tela. Os hits já vêm do melhor para o pior, então
 * fica o primeiro de cada par — o mais relevante — e a ordem se mantém.
 */
export const toReferences = (hits: Hit[]): Reference[] => {
  const seen = new Set<string>()
  const unique = hits.filter((h) => {
    const key = `${h.documentId}:${h.page ?? ''}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
  return unique.map((h) => ({
    documentId: h.documentId,
    title: h.title,
    page: h.page,
    lessonId: h.lessonId,
    snippet: h.ftsRank !== null ? h.headline.replace(/<\/?b>/g, '') : snippetOf(h.content),
  }))
}

export type SummaryTarget = { type: 'lesson' | 'document'; id: string }

/**
 * Todos os trechos de **uma** aula ou **um** documento do curso do escopo, em ordem. Alvo
 * de outro curso não aparece na relação (o filtro é do `scopedChunks`) → lista vazia → o
 * chamador responde 404.
 */
export async function chunksOfTarget(
  scope: TutorScope,
  target: SummaryTarget,
): Promise<ChunkRow[]> {
  const config = embedConfig()
  if (!config) return []
  const where =
    target.type === 'lesson' ? sql`s."lessonId" = ${target.id}` : sql`s."documentId" = ${target.id}`
  const res = await getDb().execute(sql`
    WITH s AS NOT MATERIALIZED (${scopedChunks(scope, config.model)})
    SELECT s."id", s."courseId", s."documentId", s."ordinal", s."page", s."heading",
           s."content", s."tokenCount", s."title", s."lessonId", s."sourceType"
    FROM s WHERE ${where}
    ORDER BY s."documentId", s."ordinal"
  `)
  const rows = (res.rows as Record<string, unknown>[]).map((r) => ({
    ...(r as unknown as ChunkRow),
    id: Number(r['id']),
    tokenCount: Number(r['tokenCount']),
    ordinal: Number(r['ordinal']),
  }))
  assertInScope(scope, rows)
  return rows
}
