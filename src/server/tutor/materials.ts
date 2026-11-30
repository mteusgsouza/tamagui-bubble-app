// Os materiais que o aluno pode pedir para o tutor resumir (documentos enviados).
//
// O texto das aulas fica de fora de propósito: a aula o aluno já tem, e resume pela aula
// (`target: { type: 'lesson' }`). Só entra documento `ready`, `published` e com texto — o
// mesmo critério de visibilidade da busca. Lê `tutorDocument`, não `tutorChunk`: o SQL sobre
// os trechos continua só em `retrieve.ts`.
//
// 🔴 O arquivo anexado numa aula **despublicada** não aparece: a regra é a de `scopedChunks`
// (`lessonId IS NULL OR lesson.published`, e a aula do mesmo curso). Sem isso o título do
// material de uma aula em rascunho vazaria para o aluno, e o resumo voltaria "não encontrei".
// "Resumir aula" também leva os materiais dela (`s."lessonId"` casa com os anexos) — é o que o
// criador espera de "resumir a aula".

import { and, asc, eq, gt, isNull, or } from 'drizzle-orm'

import { getDb } from '~/database'
import { lesson, tutorDocument } from '~/database/schema-public'

import type { TutorScope } from './scope'

export type MaterialDTO = { id: string; title: string }

export async function listMaterials(scope: TutorScope): Promise<MaterialDTO[]> {
  return getDb()
    .select({ id: tutorDocument.id, title: tutorDocument.title })
    .from(tutorDocument)
    // a aula tem que ser do mesmo curso, como no `JOIN` de `scopedChunks`
    .leftJoin(
      lesson,
      and(eq(lesson.id, tutorDocument.lessonId), eq(lesson.courseId, tutorDocument.courseId)),
    )
    .where(
      and(
        eq(tutorDocument.courseId, scope.courseId),
        eq(tutorDocument.sourceType, 'upload'),
        eq(tutorDocument.status, 'ready'),
        eq(tutorDocument.published, true),
        gt(tutorDocument.chunkCount, 0),
        or(isNull(tutorDocument.lessonId), eq(lesson.published, true)),
      ),
    )
    .orderBy(asc(tutorDocument.createdAt))
}
