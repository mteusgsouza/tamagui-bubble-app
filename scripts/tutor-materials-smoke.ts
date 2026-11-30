#!/usr/bin/env bun

/**
 * @description Prova os materiais do tutor por aula: indexar só no salvar, e limpar o R2.
 *
 *   bun run:dev scripts/tutor-materials-smoke.ts
 *
 * Postgres **e R2 de verdade**: sobe objetos minúsculos no bucket com URL assinada (como o
 * app faz), salva, tira, apaga a aula — e confere por HEAD que o objeto sumiu do bucket. O
 * job de ingestão roda com `embed` e `download` falsos (sem gastar embedding).
 *
 * 🔴 Como o `tutor-ingest-smoke`, recusa rodar com documento `pending`/`processing` alheio no
 * banco: o job falso reivindicaria material real.
 */

import { and, count, eq, like, sql } from 'drizzle-orm'

import { getDb } from '../src/database'
import { course, lesson, media, plan, tutorDocument } from '../src/database/schema-public'
import { embedConfig } from '../src/server/ai/config'
import { removeLesson, updateLesson } from '../src/server/content/adminCourses'
import { purgeUnusedMedia } from '../src/server/media/purge'
import {
  buildStorageKey,
  getSignedUploadUrl,
  headObject,
  isR2Configured,
} from '../src/server/storage/r2'
import { discardUnsavedUpload } from '../src/server/tutor/documents'
import { runTutorIngestJob } from '../src/server/tutor/ingest/job'

import type { Viewer } from '../src/server/access/viewer'
import type { IngestDeps } from '../src/server/tutor/ingest/job'

if (process.env.NODE_ENV === 'production') {
  console.error('❌ Não roda em produção.')
  process.exit(1)
}
if (!isR2Configured()) {
  console.error('❌ R2 não configurado: este smoke prova justamente a limpeza do bucket.')
  process.exit(1)
}

const db = getDb()
const CREATOR = process.env.VITE_MASTER_USER_ID || 'demo-user-id'
const tag = `smoke-${Date.now()}`
const MODEL = embedConfig()?.model ?? 'bge-m3'

const viewer: Viewer = {
  id: CREATOR,
  isAdmin: false,
  creators: new Set(),
  plans: new Set(),
  subscriptions: new Map(),
}

let failures = 0
const check = (name: string, ok: boolean, detail = '') => {
  if (!ok) failures += 1
  console.log(`${ok ? '✅' : '🔴'} ${name}${detail ? ` — ${detail}` : ''}`)
}

const ids = {
  plan: `${tag}-plan`,
  on: `${tag}-on`,
  off: `${tag}-off`,
  lessonOn: `${tag}-lesson-on`,
  lessonOff: `${tag}-lesson-off`,
}

const keyOf = new Map<string, string>()

/** Sobe um .txt de verdade no R2 (PUT assinado, como o cliente) e cria a linha `ready`. */
async function uploadDoc(name: string, text: string) {
  const id = `${tag}-${name}`
  const storageKey = buildStorageKey({ ownerId: CREATOR, mediaId: id, extension: 'txt' })
  const put = getSignedUploadUrl({ key: storageKey, contentType: 'text/plain' })
  const res = await fetch(put.url, { method: 'PUT', headers: put.headers, body: text })
  if (!res.ok) throw new Error(`PUT no R2 falhou (${res.status}) para ${name}`)
  await db.insert(media).values({
    id,
    ownerId: CREATOR,
    provider: 'r2',
    storageKey,
    mime: 'text/plain',
    kind: 'document',
    sizeBytes: text.length,
    status: 'ready',
  })
  keyOf.set(id, storageKey)
  return id
}

const inBucket = async (mediaId: string) => Boolean(await headObject(keyOf.get(mediaId)!))
const mediaRow = async (mediaId: string) =>
  (await db.select({ id: media.id }).from(media).where(eq(media.id, mediaId)).limit(1))[0]
const uploadDocsOf = (lessonId: string) =>
  db
    .select()
    .from(tutorDocument)
    .where(and(eq(tutorDocument.lessonId, lessonId), eq(tutorDocument.sourceType, 'upload')))

const texts = new Map<string, string>()
const deps: IngestDeps = {
  embed: async (chunks) => ({
    ok: true,
    vectors: chunks.map((t) => {
      const v = new Array<number>(1024).fill(0)
      v[0] = t.length
      v[1] = 1
      return v
    }),
    model: MODEL,
  }),
  download: async (key) => {
    const text = [...keyOf.entries()].find(([, k]) => k === key)?.[0]
    return text ? new TextEncoder().encode(texts.get(text) ?? 'texto') : { error: 'sem fake' }
  },
}

async function cleanup() {
  await db.delete(course).where(like(course.id, `${tag}%`)) // aulas, documentos, chunks
  await purgeUnusedMedia([...keyOf.keys()]) // o que sobrou no bucket
  await db.delete(media).where(like(media.id, `${tag}%`))
  await db.delete(plan).where(like(plan.id, `${tag}%`))
}

try {
  const [foreign] = await db
    .select({ n: count() })
    .from(tutorDocument)
    .where(sql`${tutorDocument.status} IN ('pending', 'processing')`)
  if ((foreign?.n ?? 0) > 0) {
    console.error(`❌ Há ${foreign!.n} documento(s) pendente(s) no banco; o job falso os pegaria.`)
    process.exit(1)
  }

  // --- cenário --------------------------------------------------------------------------
  await db.insert(plan).values({ id: ids.plan, slug: ids.plan, name: 'Plano (smoke)' })
  await db.insert(course).values([
    { id: ids.on, feedOwnerId: CREATOR, slug: ids.on, title: 'Com tutor', tutorEnabled: true, tutorPlanId: ids.plan },
    { id: ids.off, feedOwnerId: CREATOR, slug: ids.off, title: 'Sem tutor', tutorEnabled: false },
  ])
  await db.insert(lesson).values([
    { id: ids.lessonOn, courseId: ids.on, title: 'Aula 1' },
    { id: ids.lessonOff, courseId: ids.off, title: 'Aula sem tutor' },
  ])

  const a = await uploadDoc('a', 'Apostila certa: o funil de vendas começa no tráfego e termina na compra do curso.')
  const errado = await uploadDoc('errado', 'Arquivo errado que nunca devia ser lido.')
  const solto = await uploadDoc('solto', 'Enviado e descartado antes de salvar.')
  texts.set(a, 'Apostila certa: o funil de vendas começa no tráfego e termina na compra do curso.')
  check('upload sobe para o R2 sem virar material', (await inBucket(a)) && (await uploadDocsOf(ids.lessonOn)).length === 0)

  // --- 1. descartar antes de salvar ------------------------------------------------------
  const discarded = await discardUnsavedUpload(viewer, { mediaId: solto })
  check(
    'tirar arquivo não salvo apaga do R2 e do banco na hora',
    discarded.ok && !(await inBucket(solto)) && !(await mediaRow(solto)),
  )

  // --- 2. salvar com a lista ---------------------------------------------------------------
  const r1 = await updateLesson(viewer, {
    lessonId: ids.lessonOn,
    title: 'Aula 1',
    materials: [
      { mediaId: a, title: 'Apostila' },
      { mediaId: errado, title: 'Errado' },
    ],
  })
  const afterSave = await uploadDocsOf(ids.lessonOn)
  check(
    'salvar a aula cria um documento pending por arquivo, preso à aula',
    r1.ok && afterSave.length === 2 && afterSave.every((d) => d.status === 'pending' && d.courseId === ids.on),
    JSON.stringify(r1),
  )

  // --- 3. tirar um salvo e salvar de novo -------------------------------------------------
  const r2 = await updateLesson(viewer, {
    lessonId: ids.lessonOn,
    materials: [{ mediaId: a, title: 'Apostila' }],
  })
  const afterRemove = await uploadDocsOf(ids.lessonOn)
  check(
    'tirar e salvar apaga o documento, o arquivo do R2 e a linha de media',
    r2.ok &&
      afterRemove.length === 1 &&
      afterRemove[0]!.mediaId === a &&
      !(await inBucket(errado)) &&
      !(await mediaRow(errado)),
  )
  check('o que continua na lista fica no R2 e não é recriado', (await inBucket(a)) && afterRemove[0]!.id === afterSave.find((d) => d.mediaId === a)!.id)

  // --- 4. recusa desfaz tudo --------------------------------------------------------------
  const r3 = await updateLesson(viewer, {
    lessonId: ids.lessonOn,
    title: 'Título que não pode gravar',
    materials: [{ mediaId: `${tag}-nao-existe`, title: 'Fantasma' }],
  })
  const [titleNow] = await db.select({ title: lesson.title }).from(lesson).where(eq(lesson.id, ids.lessonOn))
  check(
    'arquivo inválido recusa o salvamento inteiro (título não muda)',
    !r3.ok && titleNow?.title === 'Aula 1' && (await uploadDocsOf(ids.lessonOn)).length === 1,
    !r3.ok ? r3.code : 'aceitou',
  )

  // --- 5. material salvo não se descarta pela rota de upload solto ------------------------
  await discardUnsavedUpload(viewer, { mediaId: a })
  check('a rota de descarte não apaga material já salvo', (await inBucket(a)) && Boolean(await mediaRow(a)))

  // --- 6. curso sem tutor: guarda, não indexa ---------------------------------------------
  const b = await uploadDoc('b', 'Material de curso sem tutor.')
  await updateLesson(viewer, { lessonId: ids.lessonOff, materials: [{ mediaId: b, title: 'B' }] })
  const run = await runTutorIngestJob(deps)
  const [docOn] = await uploadDocsOf(ids.lessonOn)
  const [docOff] = await uploadDocsOf(ids.lessonOff)
  // o `updateLesson` já dispara o job de verdade; `runTutorIngestJob` espera essa execução
  check(
    'job indexa o material do curso com tutor',
    docOn?.status === 'ready' && docOn.chunkCount > 0,
    `${docOn?.status} ${docOn?.error ?? ''} ${JSON.stringify(run)}`,
  )
  check('curso com tutor desligado: material fica guardado, pending', docOff?.status === 'pending')

  // --- 7. apagar a aula ---------------------------------------------------------------------
  await removeLesson(viewer, { lessonId: ids.lessonOn })
  check(
    'apagar a aula leva documento, arquivo do R2 e linha de media',
    (await uploadDocsOf(ids.lessonOn)).length === 0 && !(await inBucket(a)) && !(await mediaRow(a)),
  )
} finally {
  await cleanup()
}

console.log(failures ? `\n🔴 ${failures} falha(s)` : '\n✅ tudo verde')
process.exit(failures ? 1 : 0)
