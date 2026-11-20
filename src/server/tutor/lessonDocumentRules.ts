// Regras puras do documento que nasce do texto de uma aula. Sem banco: testável.

import { createHash } from 'node:crypto'

/**
 * O que identifica "o texto mudou". Título entra junto: o tutor cita a aula pelo título, e
 * renomeá-la tem que refletir no material sem esperar o corpo mudar.
 */
export function lessonContentHash(title: string, body: string | null | undefined): string {
  return createHash('sha256')
    .update(`${title}\n${(body ?? '').trim()}`)
    .digest('hex')
}

export type ExistingLessonDocument = { contentHash: string | null } | null

/**
 * - `create` — a aula ainda não tem documento
 * - `reindex` — o hash mudou: volta para `pending` (e o job apaga os chunks velhos)
 * - `keep` — salvar sem mudar o texto **não** reindexa (não gasta embedding à toa)
 */
export type LessonSyncAction = 'create' | 'reindex' | 'keep'

export function lessonSyncAction(
  existing: ExistingLessonDocument,
  hash: string,
): LessonSyncAction {
  if (!existing) return 'create'
  return existing.contentHash === hash ? 'keep' : 'reindex'
}
