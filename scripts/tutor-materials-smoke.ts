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

import { and, count, eq, inArray, like, sql } from 'drizzle-orm'

import { getDb } from '../src/database'
import { tutorChunk } from '../src/database/schema-private'
import {
  course,
  courseModule,
  lesson,
  media,
  plan,
  tutorDocument,
} from '../src/database/schema-public'
import { embedConfig } from '../src/server/ai/config'
import { removeLesson, removeModule, updateLesson } from '../src/server/content/adminCourses'
import {
  orphanMediaCandidates,
  purgeUnusedMedia,
  sweepOrphanMedia,
} from '../src/server/media/purge'
import {
  buildStorageKey,
  getSignedUploadUrl,
  headObject,
  isR2Configured,
} from '../src/server/storage/r2'
import { discardUnsavedUpload } from '../src/server/tutor/documents'
import { runTutorIngestJob } from '../src/server/tutor/ingest/job'
import { listMaterials } from '../src/server/tutor/materials'

import type { Viewer } from '../src/server/access/viewer'
import type { IngestDeps } from '../src/server/tutor/ingest/job'
import type { TutorScope } from '../src/server/tutor/scope'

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
  cover: `${tag}-cover`,
  mod: `${tag}-mod`,
  lessonVid: `${tag}-lesson-vid`,
}

const keyOf = new Map<string, string>()

/** Sobe um objeto de verdade no R2 (PUT assinado, como o cliente) e cria a linha de `media`. */
async function uploadFile(
  name: string,
  opts: {
    kind: 'document' | 'video' | 'photo'
    mime: string
    extension: string
    body: string
    status?: 'ready' | 'pending'
  },
) {
  const id = `${tag}-${name}`
  const storageKey = buildStorageKey({ ownerId: CREATOR, mediaId: id, extension: opts.extension })
  const put = getSignedUploadUrl({ key: storageKey, contentType: opts.mime })
  const res = await fetch(put.url, { method: 'PUT', headers: put.headers, body: opts.body })
  if (!res.ok) throw new Error(`PUT no R2 falhou (${res.status}) para ${name}`)
  await db.insert(media).values({
    id,
    ownerId: CREATOR,
    provider: 'r2',
    storageKey,
    mime: opts.mime,
    kind: opts.kind,
    sizeBytes: opts.body.length,
    status: opts.status ?? 'ready',
  })
  keyOf.set(id, storageKey)
  return id
}

/** Um .txt (material do tutor). */
const uploadDoc = (name: string, text: string) =>
  uploadFile(name, { kind: 'document', mime: 'text/plain', extension: 'txt', body: text })

/** Um "vídeo" minúsculo: o que importa é o objeto existir no bucket, não tocar. */
const uploadVideo = (name: string) =>
  uploadFile(name, { kind: 'video', mime: 'video/mp4', extension: 'mp4', body: `video-${name}` })

const chunksOfLesson = async (lessonId: string) => {
  const [row] = await db
    .select({ n: count() })
    .from(tutorChunk)
    .innerJoin(tutorDocument, eq(tutorDocument.id, tutorChunk.documentId))
    .where(eq(tutorDocument.lessonId, lessonId))
  return row?.n ?? 0
}
const docsOfLesson = async (lessonId: string) =>
  (
    await db
      .select({ id: tutorDocument.id })
      .from(tutorDocument)
      .where(eq(tutorDocument.lessonId, lessonId))
  ).length
const lessonRow = async (lessonId: string) =>
  (await db.select().from(lesson).where(eq(lesson.id, lessonId)).limit(1))[0]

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

  // --- 7. vídeo da aula: trocar, tirar, compartilhar, apagar ---------------------------------
  const scope = { courseId: ids.on, userId: CREATOR } as unknown as TutorScope
  const v1 = await uploadVideo('v1')
  const v2 = await uploadVideo('v2')
  const v3 = await uploadVideo('v3') // também é capa de outro curso
  const v4 = await uploadVideo('v4')
  const mvText = 'Material da aula do vídeo: o checklist de lançamento tem sete etapas.'
  const mv = await uploadDoc('mv', mvText)
  texts.set(mv, mvText)

  await db.insert(courseModule).values({ id: ids.mod, courseId: ids.on, title: 'Módulo (smoke)' })
  await db.insert(course).values({
    id: ids.cover,
    feedOwnerId: CREATOR,
    slug: ids.cover,
    title: 'Curso da capa',
    coverMediaId: v3,
  })
  await db.insert(lesson).values({
    id: ids.lessonVid,
    courseId: ids.on,
    moduleId: ids.mod,
    title: 'Aula com vídeo',
    mediaId: v1,
    published: false,
  })
  const rv = await updateLesson(viewer, {
    lessonId: ids.lessonVid,
    body: 'Texto da aula com vídeo: a oferta precisa de prazo, bônus e garantia.',
    materials: [{ mediaId: mv, title: 'Checklist' }],
  })
  await runTutorIngestJob(deps)
  const chunksBefore = await chunksOfLesson(ids.lessonVid)
  check(
    'aula com texto + material indexa chunks (> 0 antes de apagar)',
    rv.ok && chunksBefore > 0 && (await docsOfLesson(ids.lessonVid)) === 2,
    `chunks=${chunksBefore} ${JSON.stringify(rv)}`,
  )

  // listMaterials: aula em rascunho esconde o material; publicar mostra
  const titles = async () => (await listMaterials(scope)).map((m) => m.title)
  check('material de aula em rascunho fora da lista do "Resumir"', !(await titles()).includes('Checklist'))
  await updateLesson(viewer, { lessonId: ids.lessonVid, published: true })
  check('aula publicada: o material entra na lista', (await titles()).includes('Checklist'))
  await updateLesson(viewer, { lessonId: ids.lessonVid, published: false })
  check('despublicar de novo tira da lista', !(await titles()).includes('Checklist'))

  // trocar o vídeo
  await updateLesson(viewer, { lessonId: ids.lessonVid, mediaId: v2 })
  check(
    'trocar o vídeo: o antigo sai do bucket e de media, o novo fica',
    !(await inBucket(v1)) && !(await mediaRow(v1)) && (await inBucket(v2)) && Boolean(await mediaRow(v2)),
  )
  // salvar com o mesmo vídeo não apaga nada
  await updateLesson(viewer, { lessonId: ids.lessonVid, mediaId: v2 })
  check('salvar com o mesmo vídeo não apaga o arquivo', (await inBucket(v2)) && Boolean(await mediaRow(v2)))
  // tirar o vídeo
  await updateLesson(viewer, { lessonId: ids.lessonVid, mediaId: null })
  check(
    'tirar o vídeo (mediaId null): o arquivo sai do bucket e de media',
    !(await inBucket(v2)) && !(await mediaRow(v2)) && (await lessonRow(ids.lessonVid))?.mediaId === null,
  )
  // vídeo também usado como capa de curso
  await updateLesson(viewer, { lessonId: ids.lessonVid, mediaId: v3 })
  await updateLesson(viewer, { lessonId: ids.lessonVid, mediaId: null })
  check(
    'vídeo usado como capa de outro curso NÃO é apagado ao sair da aula',
    (await inBucket(v3)) && Boolean(await mediaRow(v3)),
  )
  await updateLesson(viewer, { lessonId: ids.lessonVid, mediaId: v4 })

  // apagar o módulo não toca em aula, chunks nem arquivos
  const rm = await removeModule(viewer, { moduleId: ids.mod })
  const afterModule = await lessonRow(ids.lessonVid)
  check(
    'apagar o módulo: a aula fica (fora de módulo), com chunks e arquivos intactos',
    rm.ok &&
      afterModule?.moduleId === null &&
      afterModule.mediaId === v4 &&
      (await chunksOfLesson(ids.lessonVid)) === chunksBefore &&
      (await docsOfLesson(ids.lessonVid)) === 2 &&
      (await inBucket(v4)) &&
      (await inBucket(mv)),
  )

  // apagar a aula
  await removeLesson(viewer, { lessonId: ids.lessonVid })
  check(
    'apagar a aula: 0 documentos, 0 chunks, vídeo e material fora do bucket e de media',
    (await docsOfLesson(ids.lessonVid)) === 0 &&
      (await chunksOfLesson(ids.lessonVid)) === 0 &&
      !(await inBucket(v4)) &&
      !(await mediaRow(v4)) &&
      !(await inBucket(mv)) &&
      !(await mediaRow(mv)),
  )
  check('apagar a aula não leva a capa do outro curso', (await inBucket(v3)) && Boolean(await mediaRow(v3)))

  // --- 8. varredura: upload que nunca terminou -----------------------------------------------
  const png = { kind: 'photo', mime: 'image/png', extension: 'png', body: 'x' } as const
  const velha = await uploadFile('pend-velha', { ...png, status: 'pending' })
  const emUso = await uploadFile('pend-uso', { ...png, status: 'pending' })
  const pronta = await uploadFile('pronta-velha', png)
  await db.update(lesson).set({ mediaId: emUso }).where(eq(lesson.id, ids.lessonOff))
  // "velha": 2 dias atrás (a varredura corta em 24 h)
  await db
    .update(media)
    .set({ createdAt: sql`now() - interval '2 days'` })
    .where(inArray(media.id, [velha, emUso, pronta]))
  const candidates = await orphanMediaCandidates(1000)
  const foreignOrphans = candidates.filter((id) => !id.startsWith(tag))
  check(
    'regra da varredura: pending velho entra como candidato; foto ready sem vínculo não',
    candidates.includes(velha) && !candidates.includes(pronta),
  )
  if (foreignOrphans.length) {
    // a varredura real apagaria órfão de verdade do banco de desenvolvimento
    console.log(
      `⚠️  varredura real PULADA: ${foreignOrphans.length} órfão(s) alheio(s) no banco, que ela apagaria. ` +
        'Usando purgeUnusedMedia só nos ids do smoke (prova a conferência das FKs, não a varredura).',
    )
    await purgeUnusedMedia([velha, emUso])
  } else {
    await sweepOrphanMedia()
  }
  check('pending velho e sem uso sai do bucket e de media', !(await inBucket(velha)) && !(await mediaRow(velha)))
  check('pending em uso (vídeo de aula) fica', (await inBucket(emUso)) && Boolean(await mediaRow(emUso)))
  check('foto ready sem vínculo não é apagada pela regra', (await inBucket(pronta)) && Boolean(await mediaRow(pronta)))

  // --- 9. apagar a aula ---------------------------------------------------------------------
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
