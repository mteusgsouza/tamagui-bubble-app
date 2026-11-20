#!/usr/bin/env bun

/**
 * @description Provas da Fase 25 que o canário (HTTP) não cobre, direto nos módulos, com
 * DeepSeek e Ollama reais:
 *  1. embeddings fora do ar → a busca degrada para só texto, não quebra;
 *  2. resumo map-reduce com orçamento minúsculo, e o aviso do que ficou de fora.
 *
 *   bun run:dev scripts/tutor-chat-smoke.ts
 */

import { eq, like } from 'drizzle-orm'

import { getDb } from '../src/database'
import { tutorMessage, tutorThread } from '../src/database/schema-public'
import { searchChunks } from '../src/server/tutor/retrieve'
import { runSummaryTurn } from '../src/server/tutor/summarize'

import type { ChunkRow } from '../src/server/tutor/retrieve'
import type { TutorScope } from '../src/server/tutor/scope'

const db = getDb()
const COURSE = 'curso-aquisicao'
const scope = { courseId: COURSE, userId: 'smoke' } as TutorScope

let failures = 0
const check = (name: string, ok: boolean, detail = '') => {
  if (!ok) failures += 1
  console.log(`${ok ? '✅' : '🔴'} ${name}${detail ? ` — ${detail}` : ''}`)
}

// 1. embeddings fora do ar
const realUrl = process.env.TUTOR_EMBED_BASE_URL
process.env.TUTOR_EMBED_BASE_URL = 'http://127.0.0.1:9/v1' // porta morta
const degraded = await searchChunks(scope, { question: 'ORQUIDEA-VERMELHA' })
check('sem embeddings: degrada para o texto', degraded.degraded && degraded.hits.length >= 1, `hits=${degraded.hits.length}`)
const degradedOff = await searchChunks(scope, { question: 'capital da França' })
check('sem embeddings e sem casamento de texto: nenhum trecho', degradedOff.hits.length === 0)
process.env.TUTOR_EMBED_BASE_URL = realUrl

// 2. map-reduce
const [owner] = await db.execute(
  (await import('drizzle-orm')).sql`SELECT "id" FROM "user" WHERE "email" = 'assinante@bubble.local'`,
).then((r) => r.rows as { id: string }[])
const threadId = `tth-smoke-${Date.now()}`
await db.insert(tutorThread).values({ id: threadId, userId: owner!.id, courseId: COURSE, title: 'smoke' })

const topics = [
  'A qualificação separa leads por faixa de orçamento antes de falar preço.',
  'Objeção declarada raramente é a objeção real; investigue com perguntas abertas.',
  'Ancoragem se faz mostrando primeiro o valor do resultado, e só depois o preço.',
  'Uma oferta clara dispensa reunião: o comprador entende sozinho o que recebe.',
  'A retenção depende da primeira semana: o aluno precisa de uma vitória rápida.',
  'Descontos ensinam o cliente a esperar promoção e corroem a margem.',
  'Prova social perto do botão de compra reduz a fricção na decisão.',
  'Garantias incondicionais deslocam o risco do comprador para o vendedor.',
  'Segmentar a lista por interesse dobra a taxa de abertura dos e-mails.',
  'Follow-up em até cinco minutos multiplica a chance de fechar o lead.',
  'Páginas curtas convertem melhor quando a oferta já é conhecida.',
  'Testar um título por vez é o único jeito de aprender o que mudou o resultado.',
]
const chunks: ChunkRow[] = topics.map((t, i) => ({
  id: i + 1,
  courseId: COURSE,
  documentId: 'tdoc-smoke',
  ordinal: i,
  page: i + 1,
  heading: null,
  content: t.repeat(3),
  tokenCount: 200, // > orçamento: cada trecho vira um lote
  title: 'Material de teste',
  lessonId: null,
  sourceType: 'upload',
}))

process.env.TUTOR_CONTEXT_BUDGET = '300' // 1 trecho por lote → 12 lotes, 8 cabem
let text = ''
let done = false
let errorMsg = ''
for await (const ev of runSummaryTurn({ threadId, chunks, signal: new AbortController().signal })) {
  if (ev.type === 'delta') text += ev.text
  if (ev.type === 'done') done = true
  if (ev.type === 'error') errorMsg = ev.message
}
check('map-reduce terminou', done && !errorMsg, errorMsg)
check('o aviso diz o que ficou de fora', /4 trecho\(s\) do final ficaram de fora/.test(text), text.slice(-140).replace(/\n/g, ' '))
const saved = await db.select().from(tutorMessage).where(eq(tutorMessage.threadId, threadId))
check('o aviso também foi gravado', saved.some((m) => m.mode === 'summary' && m.content.includes('ficaram de fora')))
console.log('\nresumo:\n' + text.slice(0, 500))

await db.delete(tutorThread).where(like(tutorThread.id, 'tth-smoke-%'))
console.log(failures === 0 ? '\n🟢 tudo verde' : `\n🔴 ${failures} falha(s)`)
process.exit(failures === 0 ? 0 : 1)
