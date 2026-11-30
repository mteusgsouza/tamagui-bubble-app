// O material do tutor no banco: criar, listar, esconder, reprocessar, apagar — e o texto das
// aulas virando documento sozinho.
//
// 🔴 Toda função recebe o `courseId` e confere que o documento é **daquele** curso antes de
// tocar nele. Rota de admin com `documentId` solto deixaria o criador mexer no material de
// um curso a partir da tela de outro — pouco grave com um criador só, mas é o mesmo erro de
// escopo que o tutor inteiro existe para não cometer.

import { and, eq, inArray } from 'drizzle-orm'

import { getDb } from '~/database'
import { course, lesson, media, plan, tutorDocument } from '~/database/schema-public'
import { requireContentAdmin } from '~/server/access/viewer'
import { purgeUnusedMedia } from '~/server/media/purge'
import { toEpoch } from '~/server/api/serialize'

import { lessonContentHash, lessonSyncAction } from './lessonDocumentRules'

import type { Viewer } from '~/server/access/viewer'
import type { WriteResult } from '~/server/content/interactions'

type Tx = Parameters<Parameters<ReturnType<typeof getDb>['transaction']>[0]>[0]
type Db = ReturnType<typeof getDb>

const forbidden = () => ({
  ok: false as const,
  status: 403,
  code: 'forbidden',
  message: 'Só o criador administra o tutor.',
})

const notFound = (message = 'Não encontrado.') => ({
  ok: false as const,
  status: 404,
  code: 'not-found',
  message,
})

const invalid = (code: string, message: string) => ({
  ok: false as const,
  status: 422,
  code,
  message,
})

export const newDocumentId = () => `tdoc-${crypto.randomUUID()}`

// ---------------------------------------------------------------------------
// Aula → documento
// ---------------------------------------------------------------------------

/**
 * Mantém o `tutorDocument` da aula em dia com o texto dela. Chamada **dentro** da transação
 * que grava a aula, para o documento nunca descrever um texto que não foi salvo.
 *
 * Só age em curso com o tutor ligado: indexar curso sem tutor gastaria embedding por nada, e
 * ligar o tutor depois faz o backfill (`syncCourseLessonDocuments`).
 *
 * Corpo vazio vira documento **sem chunks**: o job apaga os antigos e fecha em `ready`.
 */
export async function syncLessonTutorDocument(
  tx: Tx | Db,
  input: { id: string; courseId: string; title: string; body: string | null },
) {
  const [owner] = await tx
    .select({ tutorEnabled: course.tutorEnabled })
    .from(course)
    .where(eq(course.id, input.courseId))
    .limit(1)
  if (!owner?.tutorEnabled) return

  const hash = lessonContentHash(input.title, input.body)
  const [existing] = await tx
    .select({ id: tutorDocument.id, contentHash: tutorDocument.contentHash })
    .from(tutorDocument)
    .where(and(eq(tutorDocument.lessonId, input.id), eq(tutorDocument.sourceType, 'lesson-body')))
    .limit(1)

  const action = lessonSyncAction(existing ?? null, hash)
  if (action === 'keep') return

  if (action === 'create') {
    await tx
      .insert(tutorDocument)
      .values({
        id: newDocumentId(),
        courseId: input.courseId,
        lessonId: input.id,
        sourceType: 'lesson-body',
        title: input.title,
        contentHash: hash,
        status: 'pending',
      })
      // duas gravações da mesma aula ao mesmo tempo: a segunda vira reindex na próxima
      .onConflictDoNothing()
    return
  }

  await tx
    .update(tutorDocument)
    .set({ title: input.title, contentHash: hash, status: 'pending', error: null })
    .where(eq(tutorDocument.id, existing!.id))
}

/**
 * Ao ligar o tutor: cria (ou atualiza) o documento de **todas** as aulas do curso. Duas
 * queries, independente de quantas aulas — o hash decide o que de fato volta a `pending`.
 */
export async function syncCourseLessonDocuments(tx: Tx | Db, courseId: string) {
  const [lessons, docs] = await Promise.all([
    tx
      .select({ id: lesson.id, title: lesson.title, body: lesson.body })
      .from(lesson)
      .where(eq(lesson.courseId, courseId)),
    tx
      .select({ lessonId: tutorDocument.lessonId, contentHash: tutorDocument.contentHash })
      .from(tutorDocument)
      .where(
        and(eq(tutorDocument.courseId, courseId), eq(tutorDocument.sourceType, 'lesson-body')),
      ),
  ])
  const byLesson = new Map(docs.map((d) => [d.lessonId, d.contentHash]))

  const creates: (typeof tutorDocument.$inferInsert)[] = []
  const reindex: string[] = []
  for (const l of lessons) {
    const hash = lessonContentHash(l.title, l.body)
    const action = lessonSyncAction(
      byLesson.has(l.id) ? { contentHash: byLesson.get(l.id) ?? null } : null,
      hash,
    )
    if (action === 'create') {
      creates.push({
        id: newDocumentId(),
        courseId,
        lessonId: l.id,
        sourceType: 'lesson-body',
        title: l.title,
        contentHash: hash,
        status: 'pending',
      })
    } else if (action === 'reindex') reindex.push(l.id)
  }

  if (creates.length) await tx.insert(tutorDocument).values(creates).onConflictDoNothing()
  if (reindex.length) {
    // `contentHash` e `title` mudam por aula; marcar `pending` basta — o job relê a aula
    await tx
      .update(tutorDocument)
      .set({ status: 'pending', error: null })
      .where(
        and(
          eq(tutorDocument.courseId, courseId),
          eq(tutorDocument.sourceType, 'lesson-body'),
          inArray(tutorDocument.lessonId, reindex),
        ),
      )
  }
}

// ---------------------------------------------------------------------------
// Admin: leitura
// ---------------------------------------------------------------------------

export type TutorDocumentDTO = {
  id: string
  title: string
  sourceType: 'upload' | 'lesson-body'
  lessonId: string | null
  /** a aula a que o material pertence (o texto dela, ou um arquivo anexado nela) */
  lessonTitle: string | null
  /** o arquivo, quando `upload` — é por ele que o editor da aula casa a lista com o estado */
  mediaId: string | null
  published: boolean
  status: 'pending' | 'processing' | 'ready' | 'failed'
  error: string | null
  chunkCount: number
  processedAt: number | null
}

export type TutorAdminDTO = {
  courseId: string
  enabled: boolean
  planId: string | null
  /** planos do criador que podem ser escolhidos (os que estão à venda) */
  plans: { id: string; name: string }[]
  documents: TutorDocumentDTO[]
}

/** Config e lista do tutor de um curso: **3 queries**, qualquer que seja o nº de documentos. */
export async function loadTutorAdmin(
  viewer: Viewer,
  courseId: string,
): Promise<TutorAdminDTO | 'forbidden' | null> {
  if (!requireContentAdmin(viewer)) return 'forbidden'
  const db = getDb()

  const [[row], docs, plans] = await Promise.all([
    db
      .select({ tutorEnabled: course.tutorEnabled, tutorPlanId: course.tutorPlanId })
      .from(course)
      .where(eq(course.id, courseId))
      .limit(1),
    db
      .select({ doc: tutorDocument, lessonTitle: lesson.title })
      .from(tutorDocument)
      .leftJoin(lesson, eq(lesson.id, tutorDocument.lessonId))
      .where(eq(tutorDocument.courseId, courseId))
      .orderBy(tutorDocument.createdAt),
    db
      .select({ id: plan.id, name: plan.name })
      .from(plan)
      .where(eq(plan.active, true))
      .orderBy(plan.order, plan.priceCents),
  ])
  if (!row) return null

  return {
    courseId,
    enabled: row.tutorEnabled,
    planId: row.tutorPlanId,
    plans,
    documents: docs.map(({ doc: d, lessonTitle }) => ({
      id: d.id,
      title: d.title,
      sourceType: d.sourceType,
      lessonId: d.lessonId,
      lessonTitle,
      mediaId: d.mediaId,
      published: d.published,
      status: d.status,
      error: d.error,
      chunkCount: d.chunkCount,
      processedAt: toEpoch(d.processedAt),
    })),
  }
}

// ---------------------------------------------------------------------------
// Admin: escrita
// ---------------------------------------------------------------------------

/**
 * Liga/desliga o tutor e escolhe o plano.
 *
 * 🔴 **Ligar sem plano é recusado.** Sem `tutorPlanId` o gate nega a todos (falha para o lado
 * que fecha), mas aceitar a configuração pela metade esconde o erro do criador. O plano tem
 * que existir (o app tem um criador só, então `plan` não tem dono).
 */
export async function setTutorConfig(
  viewer: Viewer,
  args: { courseId: string; enabled: boolean; planId: string | null },
): Promise<WriteResult<{ courseId: string }>> {
  if (!requireContentAdmin(viewer)) return forbidden()

  const db = getDb()
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select({ id: course.id })
      .from(course)
      .where(eq(course.id, args.courseId))
      .limit(1)
    if (!row) return notFound('Curso não encontrado.')

    if (args.planId) {
      const [chosen] = await tx
        .select({ id: plan.id })
        .from(plan)
        .where(eq(plan.id, args.planId))
        .limit(1)
      if (!chosen) return invalid('invalid-plan', 'Esse plano não existe.')
    }
    if (args.enabled && !args.planId) {
      return invalid('plan-required', 'Escolha o plano que abre o tutor antes de ligar.')
    }

    await tx
      .update(course)
      .set({ tutorEnabled: args.enabled, tutorPlanId: args.planId })
      .where(eq(course.id, args.courseId))

    // ligar = indexar o texto das aulas que já existiam
    if (args.enabled) await syncCourseLessonDocuments(tx, args.courseId)
    return { ok: true as const, courseId: args.courseId }
  })
}

export type LessonMaterialInput = { mediaId: string; title: string }

export type LessonMaterialsResult =
  | { ok: true; added: number; removedMediaIds: string[] }
  | { ok: false; status: number; code: string; message: string }

/** Teto de materiais por aula: cada um é um arquivo para baixar e indexar. */
export const MAX_LESSON_MATERIALS = 20

/**
 * Deixa os materiais (arquivos enviados) da aula **iguais à lista** que o editor mandou ao
 * salvar. Chamada dentro da transação do `updateLesson`: a aula e os materiais dela gravam
 * juntos ou não gravam.
 *
 * - mídia nova na lista → nasce o documento `pending` (o job indexa depois do commit)
 * - mídia que estava gravada e saiu da lista → o documento é apagado (chunks por cascade),
 *   e o id volta em `removedMediaIds` para quem chamou apagar o arquivo do R2 **depois** do
 *   commit (`purgeUnusedMedia`)
 * - o que já estava e continua → intocado (não reindexa)
 *
 * Por que só no salvar, e não a cada upload: o criador pode subir o arquivo errado e tirar.
 * Indexar na hora gastava embedding com lixo e deixava o tutor respondendo com ele até
 * alguém notar. **Até quatro queries**, qualquer que seja o tamanho da lista.
 */
export async function syncLessonMaterials(
  tx: Tx,
  viewer: Viewer,
  args: { lessonId: string; courseId: string; materials: LessonMaterialInput[] },
): Promise<LessonMaterialsResult> {
  const wanted = new Map<string, string>()
  for (const item of args.materials) {
    if (!item.mediaId) continue
    wanted.set(item.mediaId, item.title.trim() || 'Material')
  }
  if (wanted.size > MAX_LESSON_MATERIALS) {
    return invalid('too-many-materials', `Até ${MAX_LESSON_MATERIALS} materiais por aula.`)
  }

  const current = await tx
    .select({ id: tutorDocument.id, mediaId: tutorDocument.mediaId })
    .from(tutorDocument)
    .where(and(eq(tutorDocument.lessonId, args.lessonId), eq(tutorDocument.sourceType, 'upload')))

  const currentMedia = new Set(current.map((d) => d.mediaId).filter(Boolean) as string[])
  const toAdd = [...wanted.keys()].filter((id) => !currentMedia.has(id))
  const toRemove = current.filter((d) => !d.mediaId || !wanted.has(d.mediaId))

  if (toAdd.length) {
    const [files, usedElsewhere] = await Promise.all([
      tx
        .select({ id: media.id, ownerId: media.ownerId, kind: media.kind, status: media.status })
        .from(media)
        .where(inArray(media.id, toAdd)),
      tx
        .select({ mediaId: tutorDocument.mediaId })
        .from(tutorDocument)
        .where(inArray(tutorDocument.mediaId, toAdd)),
    ])
    if (usedElsewhere.length) {
      return invalid('material-in-use', 'Um desses arquivos já é material de outra aula.')
    }
    const byId = new Map(files.map((f) => [f.id, f]))
    for (const id of toAdd) {
      const file = byId.get(id)
      if (!file) return notFound('Um dos arquivos não existe mais: envie de novo.')
      if (file.ownerId !== viewer.id && !viewer.isAdmin) {
        return { ok: false, status: 403, code: 'forbidden', message: 'Esse arquivo não é seu.' }
      }
      if (file.kind !== 'document') {
        return invalid('not-a-document', 'Só PDF, TXT ou MD servem de material do tutor.')
      }
      if (file.status !== 'ready') {
        return invalid('not-ready', 'O envio de um dos arquivos não terminou.')
      }
    }

    await tx.insert(tutorDocument).values(
      toAdd.map((mediaId) => ({
        id: newDocumentId(),
        courseId: args.courseId,
        lessonId: args.lessonId,
        sourceType: 'upload' as const,
        mediaId,
        title: wanted.get(mediaId)!,
        status: 'pending' as const,
      })),
    )
  }

  if (toRemove.length) {
    await tx.delete(tutorDocument).where(
      inArray(
        tutorDocument.id,
        toRemove.map((d) => d.id),
      ),
    )
  }

  return {
    ok: true,
    added: toAdd.length,
    removedMediaIds: toRemove.map((d) => d.mediaId).filter(Boolean) as string[],
  }
}

/** Os arquivos de material de uma aula — para apagar do R2 junto com ela. */
export async function lessonMaterialMediaIds(tx: Tx | Db, lessonId: string) {
  const rows = await tx
    .select({ mediaId: tutorDocument.mediaId })
    .from(tutorDocument)
    .where(and(eq(tutorDocument.lessonId, lessonId), eq(tutorDocument.sourceType, 'upload')))
  return rows.map((r) => r.mediaId).filter(Boolean) as string[]
}

/**
 * O criador enviou um arquivo para a aula e tirou **antes de salvar** (ou saiu da tela sem
 * salvar). Ele nunca virou documento, então apagar é só o arquivo: R2 e linha de `media`.
 *
 * Só documento, só do próprio dono, e `purgeUnusedMedia` ainda recusa o que alguma tabela
 * usa — esta rota não apaga o vídeo de uma aula nem um material já salvo.
 */
export async function discardUnsavedUpload(
  viewer: Viewer,
  args: { mediaId: string },
): Promise<WriteResult<{ mediaId: string }>> {
  if (!requireContentAdmin(viewer)) return forbidden()
  const [file] = await getDb()
    .select({ ownerId: media.ownerId, kind: media.kind })
    .from(media)
    .where(eq(media.id, args.mediaId))
    .limit(1)
  // já não existe: o objetivo (não ter o arquivo) está cumprido
  if (!file) return { ok: true, mediaId: args.mediaId }
  if (file.ownerId !== viewer.id && !viewer.isAdmin) {
    return { ok: false, status: 403, code: 'forbidden', message: 'Esse arquivo não é seu.' }
  }
  if (file.kind !== 'document') {
    return invalid('not-a-document', 'Só material do tutor se descarta por aqui.')
  }
  await purgeUnusedMedia([args.mediaId])
  return { ok: true, mediaId: args.mediaId }
}

/** Confere que o documento é do curso e devolve a linha — o escopo de toda ação abaixo. */
async function ownDocument(courseId: string, documentId: string) {
  const [row] = await getDb()
    .select({ id: tutorDocument.id })
    .from(tutorDocument)
    .where(and(eq(tutorDocument.id, documentId), eq(tutorDocument.courseId, courseId)))
    .limit(1)
  return row ?? null
}

export async function setDocumentPublished(
  viewer: Viewer,
  args: { courseId: string; documentId: string; published: boolean },
): Promise<WriteResult<{ documentId: string }>> {
  if (!requireContentAdmin(viewer)) return forbidden()
  if (!(await ownDocument(args.courseId, args.documentId))) return notFound('Material não encontrado.')
  await getDb()
    .update(tutorDocument)
    .set({ published: args.published })
    .where(eq(tutorDocument.id, args.documentId))
  return { ok: true, documentId: args.documentId }
}

/** Manda reindexar. Zera o erro e volta para `pending`; o job apaga os chunks velhos ao regravar. */
export async function reprocessDocument(
  viewer: Viewer,
  args: { courseId: string; documentId: string },
): Promise<WriteResult<{ documentId: string }>> {
  if (!requireContentAdmin(viewer)) return forbidden()
  if (!(await ownDocument(args.courseId, args.documentId))) return notFound('Material não encontrado.')
  await getDb()
    .update(tutorDocument)
    .set({ status: 'pending', error: null })
    .where(eq(tutorDocument.id, args.documentId))
  return { ok: true, documentId: args.documentId }
}

/**
 * Apaga o material (os chunks vão por cascade) e o arquivo dele no R2. Só de upload: o documento de uma aula nasce
 * e morre com a aula — apagar à mão faria o próximo salvamento recriá-lo. Para tirar o texto
 * de uma aula do bot, esconder (`published = false`).
 */
export async function deleteDocument(
  viewer: Viewer,
  args: { courseId: string; documentId: string },
): Promise<WriteResult<{ documentId: string }>> {
  if (!requireContentAdmin(viewer)) return forbidden()
  const db = getDb()
  const [row] = await db
    .select({ sourceType: tutorDocument.sourceType, mediaId: tutorDocument.mediaId })
    .from(tutorDocument)
    .where(and(eq(tutorDocument.id, args.documentId), eq(tutorDocument.courseId, args.courseId)))
    .limit(1)
  if (!row) return notFound('Material não encontrado.')
  if (row.sourceType === 'lesson-body') {
    return invalid(
      'lesson-document',
      'O texto de uma aula não se apaga daqui: esconda o material, ou apague a aula.',
    )
  }
  await db.delete(tutorDocument).where(eq(tutorDocument.id, args.documentId))
  // o arquivo sai do bucket junto: material apagado não fica ocupando o R2
  if (row.mediaId) await purgeUnusedMedia([row.mediaId])
  return { ok: true, documentId: args.documentId }
}

