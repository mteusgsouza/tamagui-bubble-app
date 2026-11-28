#!/usr/bin/env bun

/**
 * @description Confere os embeddings do Cloudflare Workers AI antes de ir para produção:
 * a rota compatível com OpenAI, as 1024 dimensões, o lote do app e se o `TUTOR_MIN_SCORE`
 * calibrado no Ollama continua valendo. Só lê o banco; não grava nada.
 *
 *   bun run:dev scripts/tutor-embed-check.ts [baseUrl] [modelo]
 *
 * Precisa do Ollama local (a referência), do curso semeado já indexado e de um token de
 * Workers AI em `TUTOR_EMBED_API_KEY` (`.env.local`). Sem argumentos, a conta vem do
 * `CLOUDFLARE_R2_ENDPOINT`.
 */

import { eq } from 'drizzle-orm'

import { getDb } from '../src/database'
import { tutorChunk } from '../src/database/schema-private'
import { EMBED_BATCH_SIZE, embed } from '../src/server/ai/embeddings'
import { CHUNK_TARGET_CHARS } from '../src/server/tutor/ingest/chunk'
import { COVERED, OFF } from './helpers/tutor-calibration-questions'

const COURSE_ID = 'curso-aquisicao'

const accountId = process.env['CLOUDFLARE_R2_ENDPOINT']?.match(
  /^https:\/\/([0-9a-f]{32})\./,
)?.[1]
const baseUrl =
  process.argv[2] ??
  (accountId ? `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/v1` : null)
const model = process.argv[3] ?? '@cf/baai/bge-m3'

const fail = (message: string): never => {
  console.error(`🔴 ${message}`)
  process.exit(1)
}

if (!baseUrl) fail('sem baseUrl: passe como argumento ou preencha CLOUDFLARE_R2_ENDPOINT')
if (!process.argv[2] && !process.env['TUTOR_EMBED_API_KEY']) {
  fail('sem TUTOR_EMBED_API_KEY no .env.local (token de Workers AI; o do R2 não serve)')
}

const rows = await getDb()
  .select({ content: tutorChunk.content })
  .from(tutorChunk)
  .where(eq(tutorChunk.courseId, COURSE_ID))
if (rows.length === 0) fail(`nenhum trecho do ${COURSE_ID} no banco`)

const chunks = rows.map((r) => r.content)
const texts = [...chunks, ...COVERED, ...OFF]

// a referência primeiro, com a configuração que o ambiente já tem (Ollama)
const reference = await embed(texts)
if (!reference.ok) throw new Error(`referência (Ollama) falhou: ${reference.reason}`)

process.env['TUTOR_EMBED_BASE_URL'] = baseUrl!
process.env['TUTOR_EMBED_MODEL'] = model

// lote cheio, com textos do tamanho de um trecho real: é o pior caso da ingestão
const filler = 'Antes de falar o preço, qualifique o lead e entenda a dor dele. '
const full = Array.from({ length: EMBED_BATCH_SIZE }, (_, i) =>
  `${i} ${filler.repeat(Math.ceil(CHUNK_TARGET_CHARS / filler.length))}`.slice(
    0,
    CHUNK_TARGET_CHARS,
  ),
)
const startedAt = Date.now()
const batch = await embed(full)
if (!batch.ok) fail(`lote de ${EMBED_BATCH_SIZE} falhou (HTTP ${batch.status ?? '-'})`)
console.log(
  `✅ lote de ${EMBED_BATCH_SIZE} × ${CHUNK_TARGET_CHARS} caracteres em ${Date.now() - startedAt} ms, 1024 dimensões`,
)

const candidate = await embed(texts)
if (!candidate.ok) throw new Error(`candidato falhou (HTTP ${candidate.status ?? '-'})`)

const cosine = (a: number[], b: number[]) => {
  let dot = 0
  let na = 0
  let nb = 0
  for (let i = 0; i < a.length; i++) {
    dot += a[i]! * b[i]!
    na += a[i]! ** 2
    nb += b[i]! ** 2
  }
  return dot / Math.sqrt(na * nb)
}

const parity = texts.map((_, i) => cosine(reference.vectors[i]!, candidate.vectors[i]!))
console.log(
  `paridade com a referência (mesmo texto): mínima ${Math.min(...parity).toFixed(4)}`,
)

// melhor trecho por pergunta, em memória: o mesmo número que o limiar compara
const best = (vectors: number[][], question: number) =>
  Math.max(...chunks.map((_, i) => cosine(vectors[question]!, vectors[i]!)))

const range = (vectors: number[][]) => {
  const covered = COVERED.map((_, i) => best(vectors, chunks.length + i))
  const off = OFF.map((_, i) => best(vectors, chunks.length + COVERED.length + i))
  return { coveredMin: Math.min(...covered), offMax: Math.max(...off) }
}

const threshold = Number(process.env['TUTOR_MIN_SCORE'] ?? 0.45)
for (const [label, vectors] of [
  ['referência', reference.vectors],
  ['candidato ', candidate.vectors],
] as const) {
  const { coveredMin, offMax } = range(vectors)
  console.log(
    `${label}: coberta mínima ${coveredMin.toFixed(3)} · fora máxima ${offMax.toFixed(3)}`,
  )
}

const result = range(candidate.vectors)
if (result.offMax >= threshold || result.coveredMin < threshold) {
  fail(`TUTOR_MIN_SCORE=${threshold} não separa mais: recalibre`)
}
console.log(`🟢 TUTOR_MIN_SCORE=${threshold} continua separando`)
process.exit(0)
