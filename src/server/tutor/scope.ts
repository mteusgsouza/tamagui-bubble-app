// A porta de entrada do tutor: quem pergunta, e **de qual curso**.
//
// 🔴 `TutorScope` é *branded* e **só este arquivo o constrói** (camada 1 do isolamento entre
// cursos). Toda função que lê material (`retrieve.ts`, `summarize.ts`) exige um, então não
// existe caminho de código que busque trecho sem antes ter passado por `tutorAccess` —
// chamada **a cada requisição**: revogou a matrícula ou venceu o plano, a próxima é 403.

import { eq } from 'drizzle-orm'

import { getDb } from '~/database'
import { course } from '~/database/schema-public'
import { tutorAccess } from '~/server/access/contentAccess'
import { loadEnrolledCourseIds } from '~/server/content/enrollments'

import type { TutorLockReason } from '~/server/access/contentAccess'
import type { Viewer } from '~/server/access/viewer'

declare const brand: unique symbol

export type TutorScope = {
  readonly courseId: string
  readonly userId: string
} & { readonly [brand]: 'TutorScope' }

export type ScopeResult =
  | { ok: true; scope: TutorScope; courseTitle: string }
  | { ok: false; status: 403; reason: TutorLockReason }
  | { ok: false; status: 404; reason: 'not-found' }

/**
 * Duas queries (curso e matrículas) além do `loadViewer` do chamador. Curso inexistente é
 * 404; curso existente sem direito é 403 com o motivo, que é o que a tela traduz.
 */
export async function resolveTutorScope(viewer: Viewer, courseId: string): Promise<ScopeResult> {
  if (!viewer.id || !courseId) return { ok: false, status: 404, reason: 'not-found' }

  const [row] = await getDb().select().from(course).where(eq(course.id, courseId)).limit(1)
  if (!row) return { ok: false, status: 404, reason: 'not-found' }

  const enrolled = await loadEnrolledCourseIds(viewer.id, [row.id])
  const access = tutorAccess(viewer, row, enrolled)
  if (!access.allowed) return { ok: false, status: 403, reason: access.reason }

  // o único lugar do projeto em que um TutorScope nasce
  const scope = { courseId: row.id, userId: viewer.id } as TutorScope
  return { ok: true, scope, courseTitle: row.title }
}
