// Apagar mídia que ninguém usa: o objeto no R2 **e** a linha de `media`.
//
// 🔴 Ordem: primeiro o R2, depois a linha. Se o DELETE no bucket falhar, a linha fica — e é
// ela que a varredura (`sweepOrphanDocuments`) enxerga para tentar de novo. Apagar a linha
// antes deixaria o arquivo no bucket sem nada no banco que aponte para ele: lixo invisível.
//
// "Ninguém usa" é conferido aqui, contra **todas** as tabelas com FK para `media`
// (`postMedia`, `course.coverMediaId`, `lesson.mediaId`, `tutorDocument.mediaId`), e não
// confiado a quem chamou: o mesmo arquivo pode servir dois lugares. Tabela nova com FK para
// `media` tem que entrar em `referencedIds`.

import { and, eq, inArray, isNull, lt, sql } from 'drizzle-orm'

import { getDb } from '~/database'
import { course, lesson, media, postMedia, tutorDocument } from '~/database/schema-public'
import { deleteObject, isR2Configured } from '~/server/storage/r2'

/** Upload de material que ninguém salvou some depois disto (a tela foi abandonada). */
export const ORPHAN_DOCUMENT_HOURS = 24
/** Por execução da varredura: cada item é um DELETE no R2. */
const SWEEP_LIMIT = 100

/** Dos ids pedidos, os que alguma tabela ainda usa. Quatro queries, qualquer que seja o nº. */
async function referencedIds(ids: string[]): Promise<Set<string>> {
  const db = getDb()
  const [posts, covers, lessons, docs] = await Promise.all([
    db.select({ id: postMedia.mediaId }).from(postMedia).where(inArray(postMedia.mediaId, ids)),
    db
      .select({ id: course.coverMediaId })
      .from(course)
      .where(inArray(course.coverMediaId, ids)),
    db.select({ id: lesson.mediaId }).from(lesson).where(inArray(lesson.mediaId, ids)),
    db
      .select({ id: tutorDocument.mediaId })
      .from(tutorDocument)
      .where(inArray(tutorDocument.mediaId, ids)),
  ])
  return new Set(
    [...posts, ...covers, ...lessons, ...docs]
      .map((row) => row.id)
      .filter((id): id is string => Boolean(id)),
  )
}

/**
 * Apaga do R2 e do banco as mídias da lista que **ninguém** referencia. As que ainda são
 * usadas ficam intocadas. Devolve quantas foram de fato apagadas.
 *
 * Nunca lança: é chamada depois de a escrita principal já ter dado certo, e falhar aqui não
 * pode desfazer o salvamento da aula. O que não deu fica para a varredura.
 */
export async function purgeUnusedMedia(mediaIds: string[]): Promise<number> {
  const ids = [...new Set(mediaIds.filter(Boolean))]
  if (!ids.length) return 0
  if (!isR2Configured()) {
    console.warn('[media] R2 não configurado: mídia sem uso não foi apagada do bucket')
    return 0
  }

  try {
    const db = getDb()
    const [rows, used] = await Promise.all([
      db
        .select({ id: media.id, storageKey: media.storageKey, posterKey: media.posterKey })
        .from(media)
        .where(inArray(media.id, ids)),
      referencedIds(ids),
    ])

    const gone: string[] = []
    for (const row of rows) {
      if (used.has(row.id)) continue
      const keys = [row.storageKey, row.posterKey].filter((k): k is string => Boolean(k))
      const results = await Promise.all(keys.map(deleteObject))
      if (results.every(Boolean)) gone.push(row.id)
    }

    if (gone.length) {
      // confere de novo na própria query: alguém pode ter anexado o arquivo no meio do caminho
      await db.delete(media).where(
        and(
          inArray(media.id, gone),
          sql`NOT EXISTS (SELECT 1 FROM "postMedia" WHERE "mediaId" = ${media.id})`,
          sql`NOT EXISTS (SELECT 1 FROM "course" WHERE "coverMediaId" = ${media.id})`,
          sql`NOT EXISTS (SELECT 1 FROM "lesson" WHERE "mediaId" = ${media.id})`,
          sql`NOT EXISTS (SELECT 1 FROM "tutorDocument" WHERE "mediaId" = ${media.id})`,
        ),
      )
    }
    return gone.length
  } catch (error) {
    console.error('[media] falha ao apagar mídia sem uso', error)
    return 0
  }
}

/**
 * Material do tutor enviado e nunca salvo (a tela da aula foi fechada antes do "Salvar"):
 * documento sem `tutorDocument` há mais de `ORPHAN_DOCUMENT_HOURS`.
 *
 * Só `kind = 'document'`: é o único tipo que nasce **antes** de ter dono no banco por
 * desenho. Foto e vídeo gravam o vínculo na hora do upload (composer, aula, capa).
 */
export async function sweepOrphanDocuments(): Promise<number> {
  if (!isR2Configured()) return 0
  try {
    // `now()` do próprio banco, como o `defaultNow()` que gravou o `createdAt`
    const cutoff = sql`now() - make_interval(hours => ${ORPHAN_DOCUMENT_HOURS})`
    const rows = await getDb()
      .select({ id: media.id })
      .from(media)
      .leftJoin(tutorDocument, eq(tutorDocument.mediaId, media.id))
      .where(and(eq(media.kind, 'document'), isNull(tutorDocument.id), lt(media.createdAt, cutoff)))
      .limit(SWEEP_LIMIT)
    return await purgeUnusedMedia(rows.map((r) => r.id))
  } catch (error) {
    console.error('[media] varredura de documentos órfãos falhou', error)
    return 0
  }
}

let sweeping = false

/** Varredura em segundo plano, uma por vez por processo. Para chamar depois de uma escrita. */
export function triggerOrphanSweep() {
  if (sweeping) return
  sweeping = true
  void sweepOrphanDocuments().finally(() => {
    sweeping = false
  })
}
