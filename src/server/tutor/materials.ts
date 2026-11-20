// Os materiais que o aluno pode pedir para o tutor resumir (documentos enviados).
//
// O texto das aulas fica de fora de propósito: a aula o aluno já tem, e resume pela aula
// (`target: { type: 'lesson' }`). Só entra documento `ready`, `published` e com texto — o
// mesmo critério de visibilidade da busca. Lê `tutorDocument`, não `tutorChunk`: o SQL sobre
// os trechos continua só em `retrieve.ts`.

import { and, asc, eq, gt } from 'drizzle-orm'

import { getDb } from '~/database'
import { tutorDocument } from '~/database/schema-public'

import type { TutorScope } from './scope'

export type MaterialDTO = { id: string; title: string }

export async function listMaterials(scope: TutorScope): Promise<MaterialDTO[]> {
  return getDb()
    .select({ id: tutorDocument.id, title: tutorDocument.title })
    .from(tutorDocument)
    .where(
      and(
        eq(tutorDocument.courseId, scope.courseId),
        eq(tutorDocument.sourceType, 'upload'),
        eq(tutorDocument.status, 'ready'),
        eq(tutorDocument.published, true),
        gt(tutorDocument.chunkCount, 0),
      ),
    )
    .orderBy(asc(tutorDocument.createdAt))
}
