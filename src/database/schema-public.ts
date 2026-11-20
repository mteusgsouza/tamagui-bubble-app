import { sql } from 'drizzle-orm'
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  real,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from 'drizzle-orm/pg-core'

import type { AnyPgColumn } from 'drizzle-orm/pg-core'

// every table in this file is replicated to zero: src/database/migrate.ts builds the
// `zero_takeout` publication from every table that is NOT in schema-private.ts.
// timestamps use `mode: 'string'` here; the zero column is `number()` (epoch ms).

// --- users ---

export const userPublic = pgTable(
  'userPublic',
  {
    id: text('id').primaryKey(),
    name: text('name'),
    username: text('username'),
    image: text('image'),
    joinedAt: timestamp('joinedAt', { mode: 'string' }).defaultNow().notNull(),
  },
  (table) => [index('userPublic_username_idx').on(table.username)],
)

export const userState = pgTable('userState', {
  userId: text('userId').primaryKey(),
  darkMode: boolean('darkMode').notNull().default(false),
  // Fase 22: opt-out do aviso de conteúdo novo. Ligado por padrão, desligável em Ajustes
  notifyNewPost: boolean('notifyNewPost').notNull().default(true),
  notifyNewLesson: boolean('notifyNewLesson').notNull().default(true),
})

// --- subscription ---

export const plan = pgTable(
  'plan',
  {
    id: text('id').primaryKey(),
    slug: text('slug').notNull(),
    name: text('name').notNull(),
    priceCents: integer('priceCents').notNull().default(0),
    currency: text('currency').notNull().default('BRL'),
    /**
     * `once` é compra avulsa: cobra uma vez e **não renova**.
     *
     * O acesso não deixa de ter prazo por isso — ele passa a vir de `accessDays`, e quem
     * derruba é o job `expire-subscriptions`. Sem prazo, "avulso" viraria vitalício.
     */
    interval: text('interval', { enum: ['month', 'year', 'once'] })
      .notNull()
      .default('month'),
    /** Dias de acesso de uma compra `once`. Nulo nos planos recorrentes, que renovam. */
    accessDays: integer('accessDays'),
    active: boolean('active').notNull().default(true),
    order: integer('order').notNull().default(0),
  },
  (table) => [uniqueIndex('plan_slug_uidx').on(table.slug)],
)

export const subscription = pgTable(
  'subscription',
  {
    id: text('id').primaryKey(),
    userId: text('userId')
      .notNull()
      .references(() => userPublic.id, { onDelete: 'cascade' }),
    // the creator whose content this subscription unlocks
    creatorId: text('creatorId')
      .notNull()
      .references(() => userPublic.id, { onDelete: 'cascade' }),
    planId: text('planId')
      .notNull()
      .references(() => plan.id),
    provider: text('provider').notNull().default('manual'),
    providerSubscriptionId: text('providerSubscriptionId'),
    status: text('status', {
      enum: ['trialing', 'active', 'past_due', 'canceled', 'expired'],
    })
      .notNull()
      .default('active'),
    currentPeriodEnd: timestamp('currentPeriodEnd', { mode: 'string' }),
    cancelAtPeriodEnd: boolean('cancelAtPeriodEnd').notNull().default(false),
    createdAt: timestamp('createdAt', { mode: 'string' }).defaultNow().notNull(),
    updatedAt: timestamp('updatedAt', { mode: 'string' }).defaultNow().notNull(),
  },
  (table) => [
    // the paywall join: is there an active subscription from this user to this creator
    index('subscription_userId_creatorId_status_idx').on(
      table.userId,
      table.creatorId,
      table.status,
    ),
    index('subscription_creatorId_idx').on(table.creatorId),
    index('subscription_planId_idx').on(table.planId),
  ],
)

// --- media ---

export const media = pgTable(
  'media',
  {
    id: text('id').primaryKey(),
    ownerId: text('ownerId')
      .notNull()
      .references(() => userPublic.id, { onDelete: 'cascade' }),
    provider: text('provider', { enum: ['r2'] })
      .notNull()
      .default('r2'),
    storageKey: text('storageKey').notNull(),
    // still frame for video/audio, uploaded as its own object
    posterKey: text('posterKey'),
    mime: text('mime').notNull(),
    kind: text('kind', { enum: ['photo', 'video', 'audio', 'document'] }).notNull(),
    // int4 caps a single file at ~2.1 GB, far above the app-level upload limit
    sizeBytes: integer('sizeBytes').notNull().default(0),
    durationSec: integer('durationSec'),
    width: integer('width'),
    height: integer('height'),
    /**
     * O ponto da imagem que **tem** que sobreviver ao recorte, normalizado em `0..1`
     * (`0.5/0.5` = centro, que é o comportamento de quem nunca ajustou).
     *
     * Mora aqui, e não em `postMedia`, porque recorte é propriedade da imagem: a mesma
     * linha serve o feed, a grade do composer e a capa de curso
     * (`course.coverMediaId` aponta direto para cá). O preço é que ajustar uma imagem
     * usada em dois lugares muda nos dois — e a tela diz isso.
     */
    focalX: real('focalX').notNull().default(0.5),
    focalY: real('focalY').notNull().default(0.5),
    status: text('status', { enum: ['pending', 'ready', 'failed'] })
      .notNull()
      .default('pending'),
    createdAt: timestamp('createdAt', { mode: 'string' }).defaultNow().notNull(),
  },
  (table) => [index('media_ownerId_createdAt_idx').on(table.ownerId, table.createdAt)],
)

// --- feed ---

export const post = pgTable(
  'post',
  {
    id: text('id').primaryKey(),
    // owner of the feed this post belongs to: the join key the paywall needs
    feedOwnerId: text('feedOwnerId')
      .notNull()
      .references(() => userPublic.id, { onDelete: 'cascade' }),
    kind: text('kind', { enum: ['text', 'photo', 'video', 'audio'] }).notNull(),
    title: text('title'),
    /**
     * A isca do post bloqueado. **Público de propósito** — sincroniza para quem não
     * assina, que é o ponto todo: sem isso o não-assinante vê feed vazio e não tem por
     * que pagar.
     *
     * ⚠️ Nunca gere isto cortando o `body`. Seria o `body` voltando à linha pública por
     * outro caminho. É campo que o criador escreve.
     */
    teaser: text('teaser'),
    visibility: text('visibility', { enum: ['public', 'subscribers'] })
      .notNull()
      .default('subscribers'),
    requiredPlanId: text('requiredPlanId').references(() => plan.id),
    published: boolean('published').notNull().default(false),
    publishedAt: timestamp('publishedAt', { mode: 'string' }),
    // Fase 22: carimbada **uma vez** pelo job de aviso (`UPDATE ... WHERE announcedAt IS NULL`).
    // Despublicar e republicar não limpa — é o que impede avisar o mesmo post duas vezes
    announcedAt: timestamp('announcedAt', { mode: 'string' }),
    // denormalized counters, maintained by the comment/reaction mutations
    likeCount: integer('likeCount').notNull().default(0),
    commentCount: integer('commentCount').notNull().default(0),
    deleted: boolean('deleted').notNull().default(false),
    createdAt: timestamp('createdAt', { mode: 'string' }).defaultNow().notNull(),
  },
  (table) => [
    index('post_feedOwnerId_publishedAt_idx').on(table.feedOwnerId, table.publishedAt),
    index('post_feedOwnerId_createdAt_idx').on(table.feedOwnerId, table.createdAt),
    index('post_requiredPlanId_idx').on(table.requiredPlanId),
  ],
)

/**
 * O conteúdo do post, separado do post.
 *
 * **O paywall é sobre o conteúdo, não sobre a existência do conteúdo.** `post` é
 * metadado público (título, tipo, data, contadores, `teaser`) e sincroniza para todo
 * mundo; o que é o produto mora aqui e passa pelo gate de assinatura.
 *
 * 🔴 Por que tabela, e não uma coluna escondida na tela: as permissions do Zero são por
 * **linha**, não por coluna. Não existe "sincroniza este post, menos o `body`" — deixar
 * `body` em `post` e esconder no componente entregaria o texto no cache local do
 * cliente, visível no devtools.
 */
export const postContent = pgTable('postContent', {
  postId: text('postId')
    .primaryKey()
    .references(() => post.id, { onDelete: 'cascade' }),
  body: text('body'),
})

export const postMedia = pgTable(
  'postMedia',
  {
    id: text('id').primaryKey(),
    postId: text('postId')
      .notNull()
      .references(() => post.id, { onDelete: 'cascade' }),
    mediaId: text('mediaId')
      .notNull()
      .references(() => media.id, { onDelete: 'cascade' }),
    position: integer('position').notNull().default(0),
  },
  (table) => [
    index('postMedia_postId_position_idx').on(table.postId, table.position),
    uniqueIndex('postMedia_postId_mediaId_uidx').on(table.postId, table.mediaId),
    index('postMedia_mediaId_idx').on(table.mediaId),
  ],
)

export const comment = pgTable(
  'comment',
  {
    id: text('id').primaryKey(),
    postId: text('postId')
      .notNull()
      .references(() => post.id, { onDelete: 'cascade' }),
    userId: text('userId')
      .notNull()
      .references(() => userPublic.id, { onDelete: 'cascade' }),
    // threading: null = top level
    parentId: text('parentId').references((): AnyPgColumn => comment.id, {
      onDelete: 'cascade',
    }),
    body: text('body').notNull(),
    deleted: boolean('deleted').notNull().default(false),
    createdAt: timestamp('createdAt', { mode: 'string' }).defaultNow().notNull(),
  },
  (table) => [
    index('comment_postId_createdAt_idx').on(table.postId, table.createdAt),
    index('comment_parentId_idx').on(table.parentId),
    index('comment_userId_idx').on(table.userId),
  ],
)

export const reaction = pgTable(
  'reaction',
  {
    id: text('id').primaryKey(),
    postId: text('postId')
      .notNull()
      .references(() => post.id, { onDelete: 'cascade' }),
    userId: text('userId')
      .notNull()
      .references(() => userPublic.id, { onDelete: 'cascade' }),
    type: text('type').notNull().default('like'),
    createdAt: timestamp('createdAt', { mode: 'string' }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('reaction_postId_userId_type_uidx').on(
      table.postId,
      table.userId,
      table.type,
    ),
    index('reaction_userId_idx').on(table.userId),
  ],
)

// --- courses ---

export const course = pgTable(
  'course',
  {
    id: text('id').primaryKey(),
    feedOwnerId: text('feedOwnerId')
      .notNull()
      .references(() => userPublic.id, { onDelete: 'cascade' }),
    slug: text('slug').notNull(),
    title: text('title').notNull(),
    description: text('description'),
    coverMediaId: text('coverMediaId').references(() => media.id, {
      onDelete: 'set null',
    }),
    visibility: text('visibility', { enum: ['public', 'subscribers'] })
      .notNull()
      .default('subscribers'),
    requiredPlanId: text('requiredPlanId').references(() => plan.id),
    published: boolean('published').notNull().default(false),
    // carimbada na primeira publicação; é com ela que `since-subscription` decide o retroativo
    publishedAt: timestamp('publishedAt', { mode: 'string' }),
    // o que a assinatura cobre deste curso — ver `subscriberAccessAllows`
    subscriberAccess: text('subscriberAccess', {
      enum: ['included', 'since-subscription', 'none'],
    })
      .notNull()
      .default('included'),
    // preço da compra avulsa, em centavos (moeda BRL). `null` = não vende avulso
    priceCents: integer('priceCents'),
    // certificado de conclusão (Fase 21). `completionRule` decide o que é "terminar" —
    // ver `isCourseComplete`; `minLessons` só vale com 'min-lessons'
    certificateEnabled: boolean('certificateEnabled').notNull().default(false),
    completionRule: text('completionRule', { enum: ['all', 'min-lessons'] })
      .notNull()
      .default('all'),
    minLessons: integer('minLessons'),
    // tutor IA (Fase 23): o curso escolhe o plano que abre o tutor. Ligar exige o plano —
    // validado na escrita (Fase 24): `tutorEnabled` sem `tutorPlanId` não abre para ninguém
    tutorEnabled: boolean('tutorEnabled').notNull().default(false),
    tutorPlanId: text('tutorPlanId').references(() => plan.id),
    order: integer('order').notNull().default(0),
    createdAt: timestamp('createdAt', { mode: 'string' }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('course_feedOwnerId_slug_uidx').on(table.feedOwnerId, table.slug),
    index('course_feedOwnerId_order_idx').on(table.feedOwnerId, table.order),
    index('course_coverMediaId_idx').on(table.coverMediaId),
  ],
)

/**
 * Matrícula: uma linha por (pessoa, curso), com origem e data. É o que dá acesso ao curso.
 *
 * `paymentId` NÃO mora aqui: `payment` é tabela privada e esta é pública. O elo da compra
 * avulsa vai no outro sentido (Fase 20: `payment.courseId`).
 */
export const enrollment = pgTable(
  'enrollment',
  {
    id: text('id').primaryKey(),
    userId: text('userId')
      .notNull()
      .references(() => userPublic.id, { onDelete: 'cascade' }),
    courseId: text('courseId')
      .notNull()
      .references(() => course.id, { onDelete: 'cascade' }),
    source: text('source', {
      enum: ['subscription', 'purchase', 'grant', 'free'],
    }).notNull(),
    // por onde a revogação encontra o que revogar
    subscriptionId: text('subscriptionId').references(() => subscription.id, {
      onDelete: 'set null',
    }),
    // userId do admin, quando source = 'grant'
    grantedBy: text('grantedBy'),
    createdAt: timestamp('createdAt', { mode: 'string' }).defaultNow().notNull(),
    // null = ativa
    revokedAt: timestamp('revokedAt', { mode: 'string' }),
  },
  (table) => [
    uniqueIndex('enrollment_userId_courseId_uidx').on(table.userId, table.courseId),
    index('enrollment_courseId_idx').on(table.courseId),
    index('enrollment_subscriptionId_idx').on(table.subscriptionId),
  ],
)

export const courseModule = pgTable(
  'courseModule',
  {
    id: text('id').primaryKey(),
    courseId: text('courseId')
      .notNull()
      .references(() => course.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    order: integer('order').notNull().default(0),
  },
  (table) => [index('courseModule_courseId_order_idx').on(table.courseId, table.order)],
)

export const lesson = pgTable(
  'lesson',
  {
    id: text('id').primaryKey(),
    courseId: text('courseId')
      .notNull()
      .references(() => course.id, { onDelete: 'cascade' }),
    // null = lesson sits directly under the course, outside any module
    moduleId: text('moduleId').references(() => courseModule.id, {
      onDelete: 'set null',
    }),
    title: text('title').notNull(),
    body: text('body'),
    mediaId: text('mediaId').references(() => media.id, { onDelete: 'set null' }),
    durationSec: integer('durationSec'),
    order: integer('order').notNull().default(0),
    published: boolean('published').notNull().default(false),
    // visible without an active subscription, even on a subscribers-only course
    freePreview: boolean('freePreview').notNull().default(false),
    // Fase 22: ver `post.announcedAt`
    announcedAt: timestamp('announcedAt', { mode: 'string' }),
    createdAt: timestamp('createdAt', { mode: 'string' }).defaultNow().notNull(),
  },
  (table) => [
    index('lesson_courseId_order_idx').on(table.courseId, table.order),
    index('lesson_moduleId_order_idx').on(table.moduleId, table.order),
    index('lesson_mediaId_idx').on(table.mediaId),
  ],
)

export const lessonProgress = pgTable(
  'lessonProgress',
  {
    id: text('id').primaryKey(),
    userId: text('userId')
      .notNull()
      .references(() => userPublic.id, { onDelete: 'cascade' }),
    lessonId: text('lessonId')
      .notNull()
      .references(() => lesson.id, { onDelete: 'cascade' }),
    positionSec: integer('positionSec').notNull().default(0),
    completedAt: timestamp('completedAt', { mode: 'string' }),
    updatedAt: timestamp('updatedAt', { mode: 'string' }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('lessonProgress_userId_lessonId_uidx').on(table.userId, table.lessonId),
    index('lessonProgress_lessonId_idx').on(table.lessonId),
  ],
)

/**
 * Certificado de conclusão. Emitir é **gravar uma linha**, não calcular na hora: o curso
 * contínuo ganha aula nova toda semana, e um certificado derivado voltaria a "80%
 * concluído" no dia seguinte. `lessonsTotal` é fotografia do dia da emissão.
 *
 * `code` é o que vai na URL pública de verificação — por isso é separado do `id`.
 */
export const certificate = pgTable(
  'certificate',
  {
    id: text('id').primaryKey(),
    userId: text('userId')
      .notNull()
      .references(() => userPublic.id, { onDelete: 'cascade' }),
    courseId: text('courseId')
      .notNull()
      .references(() => course.id, { onDelete: 'cascade' }),
    code: text('code').notNull(),
    issuedAt: timestamp('issuedAt', { mode: 'string' }).defaultNow().notNull(),
    lessonsCompleted: integer('lessonsCompleted').notNull(),
    lessonsTotal: integer('lessonsTotal').notNull(),
  },
  (table) => [
    uniqueIndex('certificate_code_uidx').on(table.code),
    uniqueIndex('certificate_userId_courseId_uidx').on(table.userId, table.courseId),
    index('certificate_courseId_idx').on(table.courseId),
  ],
)

// --- tutor IA (Fases 23–26) ---
//
// 🔴 O risco central é vazamento entre cursos: o bot de um curso não pode responder com o
// material de outro. `courseId` está em toda linha e `tutorChunk` (privada) o amarra ao
// documento por FK composta `(documentId, courseId)`.

/** Um material do tutor: PDF/TXT/MD enviado, ou o texto de uma aula (`lesson-body`). */
export const tutorDocument = pgTable(
  'tutorDocument',
  {
    id: text('id').primaryKey(), // 'tdoc-…'
    courseId: text('courseId')
      .notNull()
      .references(() => course.id, { onDelete: 'cascade' }),
    lessonId: text('lessonId').references(() => lesson.id, { onDelete: 'cascade' }),
    sourceType: text('sourceType', { enum: ['upload', 'lesson-body'] }).notNull(),
    mediaId: text('mediaId').references(() => media.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    // o tutor pode esconder um material do bot sem apagá-lo
    published: boolean('published').notNull().default(true),
    status: text('status', { enum: ['pending', 'processing', 'ready', 'failed'] })
      .notNull()
      .default('pending'),
    error: text('error'),
    contentHash: text('contentHash'),
    chunkCount: integer('chunkCount').notNull().default(0),
    embeddingModel: text('embeddingModel'),
    claimedAt: timestamp('claimedAt', { mode: 'string' }),
    processedAt: timestamp('processedAt', { mode: 'string' }),
    createdAt: timestamp('createdAt', { mode: 'string' }).defaultNow().notNull(),
  },
  (table) => [
    // alvo da FK composta de `tutorChunk`
    unique('tutorDocument_id_courseId_uq').on(table.id, table.courseId),
    uniqueIndex('tutorDocument_lessonId_uidx')
      .on(table.lessonId)
      .where(sql`${table.sourceType} = 'lesson-body'`),
    index('tutorDocument_courseId_status_idx').on(table.courseId, table.status),
    index('tutorDocument_mediaId_idx').on(table.mediaId),
  ],
)

/** Conversa de um aluno com o tutor de **um** curso. */
export const tutorThread = pgTable(
  'tutorThread',
  {
    id: text('id').primaryKey(),
    userId: text('userId')
      .notNull()
      .references(() => userPublic.id, { onDelete: 'cascade' }),
    courseId: text('courseId')
      .notNull()
      .references(() => course.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    createdAt: timestamp('createdAt', { mode: 'string' }).defaultNow().notNull(),
    updatedAt: timestamp('updatedAt', { mode: 'string' }).defaultNow().notNull(),
  },
  (table) => [
    index('tutorThread_userId_courseId_updatedAt_idx').on(
      table.userId,
      table.courseId,
      table.updatedAt,
    ),
    index('tutorThread_courseId_idx').on(table.courseId),
  ],
)

export type TutorCitation = {
  /** posição da fonte no prompt, o `[n]` do texto */
  n: number
  documentId: string
  title: string
  page: number | null
  lessonId: string | null
  /** trecho da fonte, para a tela mostrar de onde veio */
  snippet: string
  /** o texto da resposta citou este `[n]`? Fonte consultada e não citada também é devolvida */
  cited: boolean
}

export const tutorMessage = pgTable(
  'tutorMessage',
  {
    id: text('id').primaryKey(),
    threadId: text('threadId')
      .notNull()
      .references(() => tutorThread.id, { onDelete: 'cascade' }),
    role: text('role', { enum: ['user', 'assistant'] }).notNull(),
    mode: text('mode', { enum: ['chat', 'summary'] })
      .notNull()
      .default('chat'),
    content: text('content').notNull(),
    citations: jsonb('citations').$type<TutorCitation[]>().notNull().default([]),
    inputTokens: integer('inputTokens'),
    outputTokens: integer('outputTokens'),
    model: text('model'),
    finishReason: text('finishReason'),
    createdAt: timestamp('createdAt', { mode: 'string' }).defaultNow().notNull(),
  },
  (table) => [index('tutorMessage_threadId_createdAt_idx').on(table.threadId, table.createdAt)],
)
