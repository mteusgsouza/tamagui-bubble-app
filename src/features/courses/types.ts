// Formas que a UI de cursos consome. Estruturais, como as do feed
// (`~/features/feed/types`), para o mesmo componente aceitar o resultado de `courses`
// e de `courseDetail`, que trazem campos diferentes.

import type { MediaViewMedia } from '~/features/media/MediaFrame'

/** `progress` chega como array porque a query filtra por `userId` — 0 ou 1 linha. */
export type LessonProgressRow = {
  id: string
  positionSec: number
  completedAt?: number | null
  updatedAt?: number
}

export type CourseLesson = {
  id: string
  courseId: string
  moduleId?: string | null
  title: string
  body?: string | null
  durationSec?: number | null
  order: number
  published?: boolean
  freePreview?: boolean
  media?: MediaViewMedia | null
  progress?: readonly LessonProgressRow[]
}

export type CourseModule = {
  id: string
  title: string
  order: number
  lessons?: readonly CourseLesson[]
}

export type CoursePlan = {
  id: string
  name: string
}

export type Course = {
  id: string
  feedOwnerId: string
  slug: string
  title: string
  description?: string | null
  visibility: string
  requiredPlanId?: string | null
  published?: boolean
  subscriberAccess?: 'included' | 'since-subscription' | 'none'
  /** centavos da compra avulsa; `null`/ausente = não vende */
  priceCents?: number | null
  certificateEnabled?: boolean
  completionRule?: 'all' | 'min-lessons'
  minLessons?: number | null
  /** o certificado do visitante neste curso, quando já foi emitido */
  certificate?: { code: string; issuedAt: number | null } | null
  /** matrícula ativa do visitante — a tela lê, nunca recalcula a regra */
  enrolled?: boolean
  /** o tutor IA do curso para este visitante (o servidor decide; a tela só lê) */
  tutor?: import('~/server/content/dto').CourseTutorDTO
  order: number
  coverMedia?: MediaViewMedia | null
  requiredPlan?: CoursePlan | null
  modules?: readonly CourseModule[]
  /** todas as aulas do curso, inclusive as soltas (sem `moduleId`) */
  lessons?: readonly CourseLesson[]

  /**
   * 🔓 Curso de assinante que este visitante ainda não pode abrir.
   *
   * O currículo **vem mesmo assim** — títulos, ordem e duração são vitrine. O que não
   * vem é `body` e `media` da aula. É o mesmo desenho do post bloqueado da Fase 12.
   */
  locked?: boolean
  lockReason?:
    | 'needs-subscription'
    | 'needs-plan'
    | 'needs-purchase'
    | 'needs-enrollment'
    | null
}

/** A linha de progresso do usuário nesta aula, ou `undefined`. */
export const lessonProgress = (lesson: CourseLesson) => lesson.progress?.[0]

export const isLessonComplete = (lesson: CourseLesson) =>
  Boolean(lessonProgress(lesson)?.completedAt)
