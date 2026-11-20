#!/usr/bin/env bun

/**
 * @description Prova a ingestão do tutor (Fase 24) direto no Postgres.
 *
 *   bun run:dev scripts/tutor-ingest-smoke.ts
 *
 * Roda o job de verdade com `embed` e `download` **falsos** (vetores determinísticos, sem
 * Ollama nem R2). Cria plano, curso, aula e mídia descartáveis e apaga tudo ao final.
 *
 * 🔴 O job reivindica QUALQUER documento pendente, e o embedding falso gravaria vetor lixo
 * em material real. Por isso o script **recusa rodar** se houver documento `pending` ou
 * `processing` que não seja dele.
 */

import { and, count, eq, like, sql } from 'drizzle-orm'

import { getDb } from '../src/database'
import { tutorChunk } from '../src/database/schema-private'
import {
  course,
  lesson,
  media,
  plan,
  tutorDocument,
} from '../src/database/schema-public'
import { embedConfig } from '../src/server/ai/config'
import { syncLessonTutorDocument } from '../src/server/tutor/documents'
import { runTutorIngestJob } from '../src/server/tutor/ingest/job'

import type { IngestDeps } from '../src/server/tutor/ingest/job'

if (process.env.NODE_ENV === 'production') {
  console.error('❌ Não roda em produção.')
  process.exit(1)
}

const db = getDb()
const CREATOR = process.env.VITE_MASTER_USER_ID || 'demo-user-id'
const tag = `smoke-${Date.now()}`
const MODEL = embedConfig()?.model ?? 'bge-m3'

let failures = 0
const check = (name: string, ok: boolean, detail = '') => {
  if (!ok) failures += 1
  console.log(`${ok ? '✅' : '🔴'} ${name}${detail ? ` — ${detail}` : ''}`)
}

const ids = {
  plan: `${tag}-plan`,
  course: `${tag}-course`,
  other: `${tag}-other`,
  lesson: `${tag}-lesson`,
  media: `${tag}-media`,
  scanned: `${tag}-scanned`,
  docFile: `tdoc-${tag}-file`,
  docScanned: `tdoc-${tag}-scanned`,
}

const MARKDOWN = [
  '# Funil de vendas',
  '',
  'O funil de vendas organiza a jornada do cliente do primeiro contato até a compra.',
  '',
  '# Preço',
  '',
  'Cobre pelo valor que o curso entrega, não pelas horas gravadas.',
].join('\n')

// um PDF mínimo e válido, de uma página em branco: o equivalente a uma imagem escaneada
const BLANK_PDF = new TextEncoder().encode(
  [
    '%PDF-1.4',
    '1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj',
    '2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj',
    '3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj',
    'trailer<</Root 1 0 R/Size 4>>',
    '%%EOF',
  ].join('\n'),
)

/** vetor determinístico: o primeiro valor é o tamanho do texto, o resto é zero */
const vectorFor = (text: string) => {
  const v = new Array<number>(1024).fill(0)
  v[0] = text.length
  v[1] = 1
  return v
}

let embedCalls = 0
const fakeEmbed: IngestDeps['embed'] = async (texts) => {
  embedCalls += 1
  return { ok: true, vectors: texts.map(vectorFor), model: MODEL }
}

const downloads = new Map<string, Uint8Array>([
  [`${tag}/file.md`, new TextEncoder().encode(MARKDOWN)],
  [`${tag}/scanned.pdf`, BLANK_PDF],
])
const deps: IngestDeps = {
  embed: fakeEmbed,
  download: async (key) => downloads.get(key) ?? { error: 'objeto não existe no fake' },
}

const chunksOf = (documentId: string) =>
  db.select().from(tutorChunk).where(eq(tutorChunk.documentId, documentId)).orderBy(tutorChunk.ordinal)

const docRow = async (id: string) => {
  const [row] = await db.select().from(tutorDocument).where(eq(tutorDocument.id, id)).limit(1)
  return row!
}

const lessonDoc = async () => {
  const [row] = await db
    .select()
    .from(tutorDocument)
    .where(and(eq(tutorDocument.lessonId, ids.lesson), eq(tutorDocument.sourceType, 'lesson-body')))
    .limit(1)
  return row
}

async function cleanup() {
  await db.delete(course).where(like(course.id, `${tag}%`)) // documentos e chunks caem em cascata
  await db.delete(media).where(like(media.id, `${tag}%`))
  await db.delete(plan).where(like(plan.id, `${tag}%`))
}

try {
  // --- trava: nada de vetor falso em material real -----------------------------------
  const [foreign] = await db
    .select({ n: count() })
    .from(tutorDocument)
    .where(sql`${tutorDocument.status} IN ('pending', 'processing')`)
  if ((foreign?.n ?? 0) > 0) {
    console.error(
      `❌ Há ${foreign!.n} documento(s) pendente(s)/em processamento no banco. O job os reivindicaria com embedding falso. Deixe-os terminar ou apague-os e rode de novo.`,
    )
    process.exit(1)
  }

  // --- cenário -------------------------------------------------------------------------
  await db.insert(plan).values({ id: ids.plan, slug: `${tag}-plan`, name: 'Plano do tutor (smoke)' })
  for (const id of [ids.course, ids.other]) {
    await db.insert(course).values({
      id,
      feedOwnerId: CREATOR,
      slug: id,
      title: `Curso ${id}`,
      published: true,
      tutorEnabled: true,
      tutorPlanId: ids.plan,
    })
  }
  await db.insert(lesson).values({
    id: ids.lesson,
    courseId: ids.course,
    title: 'Aula 1',
    body: 'O funil começa no tráfego e termina na venda.',
    published: true,
  })
  await syncLessonTutorDocument(db, {
    id: ids.lesson,
    courseId: ids.course,
    title: 'Aula 1',
    body: 'O funil começa no tráfego e termina na venda.',
  })
  for (const [mediaId, key, mime] of [
    [ids.media, `${tag}/file.md`, 'text/markdown'],
    [ids.scanned, `${tag}/scanned.pdf`, 'application/pdf'],
  ] as const) {
    await db.insert(media).values({
      id: mediaId,
      ownerId: CREATOR,
      provider: 'r2',
      storageKey: key,
      mime,
      kind: 'document',
      sizeBytes: 100,
      status: 'ready',
    })
  }
  await db.insert(tutorDocument).values([
    { id: ids.docFile, courseId: ids.course, sourceType: 'upload', mediaId: ids.media, title: 'Apostila' },
    { id: ids.docScanned, courseId: ids.course, sourceType: 'upload', mediaId: ids.scanned, title: 'Escaneado' },
  ])

  const first = await lessonDoc()
  check('a aula nasceu com o documento dela, pending', first?.status === 'pending' && Boolean(first.contentHash))

  // --- 1. primeira rodada ---------------------------------------------------------------
  const r1 = await runTutorIngestJob(deps)
  check(
    'job processa os 3 documentos',
    r1.ok && r1.processed === 3 && r1.ready === 2 && r1.failed === 1,
    JSON.stringify(r1),
  )

  const file = await docRow(ids.docFile)
  const fileChunks = await chunksOf(ids.docFile)
  check(
    'upload MD: ready, com chunks, título e modelo',
    file.status === 'ready' &&
      file.chunkCount === fileChunks.length &&
      fileChunks.length > 0 &&
      file.embeddingModel === MODEL,
    `${fileChunks.length} chunk(s)`,
  )
  check(
    'chunk guarda o curso do documento e o título mais próximo',
    fileChunks.every((c) => c.courseId === ids.course) && fileChunks[0]?.heading === 'Funil de vendas',
    `heading=${fileChunks[0]?.heading}`,
  )
  const [tsvRows] = await db
    .select({ n: count() })
    .from(tutorChunk)
    .where(and(eq(tutorChunk.documentId, ids.docFile), sql`${tutorChunk.tsv} IS NOT NULL`))
  check('tsv (coluna gerada) vem preenchida', (tsvRows?.n ?? 0) === fileChunks.length)

  const [vec] = await db
    .select({ d: sql<number>`vector_dims(${tutorChunk.embedding})` })
    .from(tutorChunk)
    .where(eq(tutorChunk.documentId, ids.docFile))
    .limit(1)
  check('embedding gravado com 1024 dimensões', Number(vec?.d) === 1024)

  const lessonAfter = await lessonDoc()
  check(
    'aula: ready e o texto dela virou chunk',
    lessonAfter?.status === 'ready' && (await chunksOf(lessonAfter.id)).length > 0,
  )

  const scanned = await docRow(ids.docScanned)
  check(
    'PDF sem texto: failed com mensagem legível, sem chunk',
    scanned.status === 'failed' &&
      /escaneada|abrir/.test(scanned.error ?? '') &&
      (await chunksOf(ids.docScanned)).length === 0,
    scanned.error ?? '',
  )

  // --- 2. idempotência ------------------------------------------------------------------
  const calls = embedCalls
  const r2 = await runTutorIngestJob(deps)
  check('segunda rodada não tem o que fazer', r2.ok && r2.processed === 0 && embedCalls === calls)

  // reprocessar não duplica: apaga os chunks velhos e grava os novos
  const idsBefore = fileChunks.map((c) => c.id)
  await db.update(tutorDocument).set({ status: 'pending' }).where(eq(tutorDocument.id, ids.docFile))
  await runTutorIngestJob(deps)
  const reprocessed = await chunksOf(ids.docFile)
  check(
    'reprocessar não duplica chunk',
    reprocessed.length === fileChunks.length && reprocessed.every((c) => !idsBefore.includes(c.id)),
    `${reprocessed.length} chunk(s)`,
  )

  // --- 3. documento preso -----------------------------------------------------------------
  await db
    .update(tutorDocument)
    .set({ status: 'processing', claimedAt: sql`now() - interval '20 minutes'` })
    .where(eq(tutorDocument.id, ids.docFile))
  await runTutorIngestJob(deps)
  check('processing velho (20 min) é retomado', (await docRow(ids.docFile)).status === 'ready')

  await db
    .update(tutorDocument)
    .set({ status: 'processing', claimedAt: sql`now()` })
    .where(eq(tutorDocument.id, ids.docFile))
  const r3 = await runTutorIngestJob(deps)
  check(
    'processing recente NÃO é tocado (outro processo está nele)',
    r3.ok && r3.processed === 0 && (await docRow(ids.docFile)).status === 'processing',
  )
  await db.update(tutorDocument).set({ status: 'ready' }).where(eq(tutorDocument.id, ids.docFile))

  // --- 4. FK composta: chunk não mente sobre o curso -----------------------------------
  let fkRejected = false
  try {
    await db.insert(tutorChunk).values({
      courseId: ids.other, // o documento é de ids.course
      documentId: ids.docFile,
      ordinal: 999,
      content: 'infiltrado',
      tokenCount: 1,
      embedding: vectorFor('x'),
      embeddingModel: MODEL,
    })
  } catch (error) {
    const cause = (error as { cause?: { code?: string } }).cause
    fkRejected = cause?.code === '23503' || /foreign key/i.test(String(error))
  }
  check('FK composta recusa chunk com courseId diferente do documento', fkRejected)

  // --- 5. aula: o hash decide ------------------------------------------------------------
  const before = await lessonDoc()
  await syncLessonTutorDocument(db, {
    id: ids.lesson,
    courseId: ids.course,
    title: 'Aula 1',
    body: 'O funil começa no tráfego e termina na venda.',
  })
  check('salvar a aula sem mudar o texto não reindexa', (await lessonDoc())?.status === 'ready')

  await syncLessonTutorDocument(db, {
    id: ids.lesson,
    courseId: ids.course,
    title: 'Aula 1',
    body: 'Texto novo da aula, agora falando de retenção e recompra.',
  })
  check('mudar o texto volta o documento para pending', (await lessonDoc())?.status === 'pending')
  await db
    .update(lesson)
    .set({ body: 'Texto novo da aula, agora falando de retenção e recompra.' })
    .where(eq(lesson.id, ids.lesson))
  await runTutorIngestJob(deps)
  const reindexed = await chunksOf(before!.id)
  check(
    'reindexa com o texto novo e o hash novo',
    (await lessonDoc())?.status === 'ready' &&
      reindexed.some((c) => c.content.includes('retenção')) &&
      !reindexed.some((c) => c.content.includes('tráfego')),
  )

  // corpo vazio = documento sem chunks
  await db.update(lesson).set({ body: '' }).where(eq(lesson.id, ids.lesson))
  await syncLessonTutorDocument(db, { id: ids.lesson, courseId: ids.course, title: 'Aula 1', body: '' })
  await runTutorIngestJob(deps)
  check(
    'corpo vazio: ready e sem nenhum chunk',
    (await lessonDoc())?.status === 'ready' && (await chunksOf(before!.id)).length === 0,
  )

  // --- 6. texto trocado no meio do processamento -----------------------------------------
  await db.update(lesson).set({ body: 'Versão A do texto, longa o bastante para virar chunk.' }).where(eq(lesson.id, ids.lesson))
  await syncLessonTutorDocument(db, {
    id: ids.lesson,
    courseId: ids.course,
    title: 'Aula 1',
    body: 'Versão A do texto, longa o bastante para virar chunk.',
  })
  const racing: IngestDeps = {
    ...deps,
    embed: async (texts) => {
      // alguém salva a aula ENQUANTO o job gera os embeddings: o texto muda na aula
      // e o documento é marcado de novo, como faz `updateLesson`
      await db.update(lesson).set({ body: 'Versão B, salva no meio do caminho.' }).where(eq(lesson.id, ids.lesson))
      await syncLessonTutorDocument(db, {
        id: ids.lesson,
        courseId: ids.course,
        title: 'Aula 1',
        body: 'Versão B, salva no meio do caminho.',
      })
      return fakeEmbed(texts)
    },
  }
  const r4 = await runTutorIngestJob(racing)
  const raced = await lessonDoc()
  const racedChunks = await chunksOf(raced!.id)
  check(
    'texto trocado no meio: o resultado velho é descartado (superseded) e o job refaz com o novo',
    r4.ok && r4.superseded === 1 && raced?.status === 'ready',
    JSON.stringify(r4),
  )
  check(
    'e o que sobra no banco é a versão B, nunca a A',
    racedChunks.length > 0 &&
      racedChunks.some((c) => c.content.includes('Versão B')) &&
      !racedChunks.some((c) => c.content.includes('Versão A')),
  )

  // --- 7. troca de modelo de embeddings ---------------------------------------------------
  await db.update(lesson).set({ body: 'Versão B, salva no meio do caminho.' }).where(eq(lesson.id, ids.lesson))
  await runTutorIngestJob(deps)
  await db.update(tutorDocument).set({ embeddingModel: 'modelo-antigo' }).where(eq(tutorDocument.id, ids.docFile))
  const calls2 = embedCalls
  await runTutorIngestJob(deps)
  const swapped = await docRow(ids.docFile)
  check(
    'embeddingModel diferente do configurado → reindexa sozinho',
    embedCalls > calls2 && swapped.embeddingModel === MODEL && swapped.status === 'ready',
  )

  // --- 8. apagar o documento leva os chunks -----------------------------------------------
  await db.delete(tutorDocument).where(eq(tutorDocument.id, ids.docFile))
  check('apagar o documento leva os chunks por cascade', (await chunksOf(ids.docFile)).length === 0)
} finally {
  await cleanup()
}

console.log(failures ? `\n🔴 ${failures} falha(s)` : '\n✅ tudo verde')
process.exit(failures ? 1 : 0)
