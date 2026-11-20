// Cursos, módulos e aulas — montados no servidor.
//
// Mesmo orçamento fixo do feed: 4 queries para a lista inteira, independente de quantos
// cursos, módulos e aulas existam.
//
// 🔓 **Curso bloqueado existe.** É o tratamento que o post recebeu na Fase 12, agora
// aplicado ao curso: capa, título, descrição e currículo (títulos, ordem, duração)
// chegam a todo mundo; `body` e `media` da aula só para quem tem direito, e a aula de
// amostra abre mesmo em curso fechado.
//
// Antes a linha inteira era filtrada, e quem não assinava via "Nenhum curso por aqui" —
// exatamente a mentira que a própria tela admitia num comentário. Catálogo invisível não
// converte ninguém.

import { and, asc, eq, inArray } from 'drizzle-orm'

import { FOCAL_CENTER } from '~/constants/media'
import { getDb } from '~/database'
import {
  course,
  courseModule,
  lesson,
  lessonProgress,
  media,
  plan,
} from '~/database/schema-public'
import { courseAccess, lessonAccess, tutorAccess } from '~/server/access/contentAccess'
import { toEpoch } from '~/server/api/serialize'

import { loadCertificates } from './certificates'
import { loadEnrolledCourseIds } from './enrollments'

import type {
  CourseDTO,
  CourseTutorDTO,
  CourseModuleDTO,
  LessonDetailDTO,
  LessonDTO,
  LessonProgressDTO,
  MediaDTO,
} from './dto'
import type { Viewer } from '~/server/access/viewer'

type MediaColumns = {
  mediaId: string | null
  mediaKind: string | null
  mediaMime: string | null
  mediaPosterKey: string | null
  mediaDurationSec: number | null
  mediaWidth: number | null
  mediaHeight: number | null
  // anuláveis por causa do `leftJoin` da `media`, não da coluna (que é `NOT NULL`)
  mediaFocalX: number | null
  mediaFocalY: number | null
}

const MEDIA_COLUMNS = {
  mediaId: media.id,
  mediaKind: media.kind,
  mediaMime: media.mime,
  mediaPosterKey: media.posterKey,
  mediaDurationSec: media.durationSec,
  mediaWidth: media.width,
  mediaHeight: media.height,
  mediaFocalX: media.focalX,
  mediaFocalY: media.focalY,
}

const toMedia = (row: MediaColumns): MediaDTO | null =>
  row.mediaId
    ? {
        id: row.mediaId,
        kind: row.mediaKind ?? '',
        mime: row.mediaMime,
        posterKey: row.mediaPosterKey,
        durationSec: row.mediaDurationSec,
        width: row.mediaWidth,
        height: row.mediaHeight,
        focalX: row.mediaFocalX ?? FOCAL_CENTER,
        focalY: row.mediaFocalY ?? FOCAL_CENTER,
      }
    : null

/** Progresso do visitante nas aulas dadas. Uma query, vira `Map`. */
async function loadProgress(lessonIds: string[], userId: string) {
  const byLesson = new Map<string, LessonProgressDTO[]>()
  if (!lessonIds.length || !userId) return byLesson

  const db = getDb()
  const rows = await db
    .select({
      id: lessonProgress.id,
      lessonId: lessonProgress.lessonId,
      positionSec: lessonProgress.positionSec,
      completedAt: lessonProgress.completedAt,
      updatedAt: lessonProgress.updatedAt,
    })
    .from(lessonProgress)
    .where(
      and(inArray(lessonProgress.lessonId, lessonIds), eq(lessonProgress.userId, userId)),
    )

  for (const row of rows) {
    byLesson.set(row.lessonId, [
      {
        id: row.id,
        positionSec: row.positionSec,
        completedAt: toEpoch(row.completedAt),
        updatedAt: toEpoch(row.updatedAt),
      },
    ])
  }
  return byLesson
}

type LessonRow = typeof lesson.$inferSelect

/**
 * 🔴 **A duração é da mídia.** `media.durationSec` é medida do arquivo no upload;
 * `lesson.durationSec` era coluna solta preenchida pelo seed — duas verdades para o
 * mesmo número, e a tela mostrava "12:04" numa aula sem vídeo. A coluna fica como
 * resíduo (cobre as aulas semeadas) e nenhuma escrita nova a toca.
 *
 * Vem do `leftJoin` direto, não do `MediaDTO`: duração é vitrine e chega mesmo quando a
 * mídia, que é produto, foi retirada por causa do paywall.
 */
const lessonDuration = (row: LessonRow, mediaDurationSec: number | null) =>
  mediaDurationSec ?? row.durationSec

const toLesson = (
  row: LessonRow,
  mediaRow: MediaDTO | null,
  progress: LessonProgressDTO[],
  mediaDurationSec: number | null,
): LessonDTO => ({
  id: row.id,
  courseId: row.courseId,
  moduleId: row.moduleId,
  title: row.title,
  body: row.body,
  durationSec: lessonDuration(row, mediaDurationSec),
  order: row.order,
  published: row.published,
  freePreview: row.freePreview,
  media: mediaRow,
  progress,
})

/** Nome dos planos que abrem o tutor — uma query para todos os cursos (ou nenhuma). */
async function loadTutorPlans(
  planIds: (string | null)[],
): Promise<Map<string, { id: string; name: string }>> {
  const ids = [...new Set(planIds.filter((id): id is string => !!id))]
  if (!ids.length) return new Map()
  const rows = await getDb()
    .select({ id: plan.id, name: plan.name })
    .from(plan)
    .where(inArray(plan.id, ids))
  return new Map(rows.map((row) => [row.id, row]))
}

/** O tutor do curso para este visitante. Quem decide é `tutorAccess`; aqui só se traduz. */
function toTutor(
  row: typeof course.$inferSelect,
  viewer: Viewer,
  enrolled: ReadonlySet<string>,
  plans: ReadonlyMap<string, { id: string; name: string }>,
): CourseTutorDTO {
  const enabled = row.tutorEnabled && !!row.tutorPlanId
  const access = tutorAccess(viewer, row, enrolled)
  return {
    enabled,
    allowed: enabled && access.allowed,
    lockReason: enabled && !access.allowed ? access.reason : null,
    plan: row.tutorPlanId ? (plans.get(row.tutorPlanId) ?? null) : null,
  }
}

/**
 * Os cursos visíveis para o visitante, com módulos, aulas e progresso.
 *
 * `onlyPublished: false` é o modo admin — traz rascunho, e o chamador é quem garante
 * que só dono e admin chegam aqui.
 */
export async function loadCourses(
  viewer: Viewer,
  options: { feedOwnerId: string; onlyPublished?: boolean },
): Promise<CourseDTO[]> {
  const db = getDb()
  const onlyPublished = options.onlyPublished !== false

  const courseRows = await db
    .select({
      course,
      planId: plan.id,
      planName: plan.name,
      ...MEDIA_COLUMNS,
    })
    .from(course)
    .leftJoin(media, eq(media.id, course.coverMediaId))
    .leftJoin(plan, eq(plan.id, course.requiredPlanId))
    .where(
      onlyPublished
        ? and(eq(course.feedOwnerId, options.feedOwnerId), eq(course.published, true))
        : eq(course.feedOwnerId, options.feedOwnerId),
    )
    .orderBy(asc(course.order))

  const courseIds = courseRows.map((row) => row.course.id)
  if (!courseIds.length) return []

  const [enrolled, certificates, moduleRows, lessonRows] = await Promise.all([
    // uma query para todos os cursos — a matrícula é o que abre o conteúdo
    loadEnrolledCourseIds(viewer.id, courseIds),
    loadCertificates(viewer.id, courseIds),
    db
      .select()
      .from(courseModule)
      .where(inArray(courseModule.courseId, courseIds))
      .orderBy(asc(courseModule.order)),
    db
      .select({ lesson, ...MEDIA_COLUMNS })
      .from(lesson)
      .leftJoin(media, eq(media.id, lesson.mediaId))
      .where(
        onlyPublished
          ? and(inArray(lesson.courseId, courseIds), eq(lesson.published, true))
          : inArray(lesson.courseId, courseIds),
      )
      .orderBy(asc(lesson.order)),
  ])

  // a matrícula decide o **conteúdo**, não a existência
  const access = new Map(
    courseRows.map(
      (row) => [row.course.id, courseAccess(viewer, row.course, enrolled)] as const,
    ),
  )

  const progress = await loadProgress(
    lessonRows.map((row) => row.lesson.id),
    viewer.id,
  )
  const tutorPlans = await loadTutorPlans(courseRows.map((row) => row.course.tutorPlanId))

  const lessonsByCourse = new Map<string, LessonDTO[]>()
  for (const row of lessonRows) {
    const allowed = access.get(row.lesson.courseId)?.allowed ?? true
    // a aula de amostra abre mesmo em curso fechado — é o gancho de conversão
    const open = allowed || row.lesson.freePreview

    const item = toLesson(
      row.lesson,
      open ? toMedia(row) : null,
      progress.get(row.lesson.id) ?? [],
      row.mediaDurationSec,
    )
    // título, ordem e duração são vitrine; corpo e mídia são produto
    const list = lessonsByCourse.get(row.lesson.courseId) ?? []
    list.push(open ? item : { ...item, body: null })
    lessonsByCourse.set(row.lesson.courseId, list)
  }

  const modulesByCourse = new Map<string, CourseModuleDTO[]>()
  for (const row of moduleRows) {
    const list = modulesByCourse.get(row.courseId) ?? []
    list.push({
      id: row.id,
      title: row.title,
      order: row.order,
      lessons: (lessonsByCourse.get(row.courseId) ?? []).filter(
        (item) => item.moduleId === row.id,
      ),
    })
    modulesByCourse.set(row.courseId, list)
  }

  return courseRows.map((row) => ({
    id: row.course.id,
    feedOwnerId: row.course.feedOwnerId,
    slug: row.course.slug,
    title: row.course.title,
    description: row.course.description,
    visibility: row.course.visibility,
    requiredPlanId: row.course.requiredPlanId,
    published: row.course.published,
    subscriberAccess: row.course.subscriberAccess,
    priceCents: row.course.priceCents,
    certificateEnabled: row.course.certificateEnabled,
    completionRule: row.course.completionRule,
    minLessons: row.course.minLessons,
    certificate: certificates.get(row.course.id) ?? null,
    order: row.course.order,
    enrolled: enrolled.has(row.course.id),
    coverMedia: toMedia(row),
    requiredPlan: row.planId ? { id: row.planId, name: row.planName ?? '' } : null,
    modules: modulesByCourse.get(row.course.id) ?? [],
    lessons: lessonsByCourse.get(row.course.id) ?? [],
    tutor: toTutor(row.course, viewer, enrolled, tutorPlans),
    locked: !(access.get(row.course.id)?.allowed ?? true),
    lockReason: (() => {
      const result = access.get(row.course.id)
      return result && !result.allowed ? result.reason : null
    })(),
  }))
}

/** Um curso pelo slug. `null` só quando **não existe** — bloqueado vem, com `locked`. */
export async function loadCourseBySlug(
  viewer: Viewer,
  options: { feedOwnerId: string; slug: string },
): Promise<CourseDTO | null> {
  const all = await loadCourses(viewer, { feedOwnerId: options.feedOwnerId })
  return all.find((item) => item.slug === options.slug) ?? null
}

/**
 * Uma aula, com o contexto de módulo e curso.
 *
 * `null` quando não existe ou está fechada — a tela mostra "Aula indisponível" sem
 * distinguir os dois, igual ao que o Zero fazia.
 */
export async function loadLessonDetail(
  viewer: Viewer,
  lessonId: string,
): Promise<LessonDetailDTO | null> {
  const db = getDb()

  const [row] = await db
    .select({
      lesson,
      course,
      moduleId: courseModule.id,
      moduleTitle: courseModule.title,
      moduleOrder: courseModule.order,
      ...MEDIA_COLUMNS,
    })
    .from(lesson)
    .innerJoin(course, eq(course.id, lesson.courseId))
    .leftJoin(courseModule, eq(courseModule.id, lesson.moduleId))
    .leftJoin(media, eq(media.id, lesson.mediaId))
    .where(eq(lesson.id, lessonId))
    .limit(1)

  if (!row) return null
  const enrolled = await loadEnrolledCourseIds(viewer.id, [row.course.id])
  if (!lessonAccess(viewer, row.lesson, row.course, enrolled).allowed) return null

  const progress = await loadProgress([lessonId], viewer.id)

  return {
    ...toLesson(
      row.lesson,
      toMedia(row),
      progress.get(lessonId) ?? [],
      row.mediaDurationSec,
    ),
    module: row.moduleId
      ? { id: row.moduleId, title: row.moduleTitle ?? '', order: row.moduleOrder ?? 0 }
      : null,
    course: { id: row.course.id, slug: row.course.slug, title: row.course.title },
  }
}
