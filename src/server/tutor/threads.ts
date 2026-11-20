// Threads, mensagens e cota do tutor.
//
// 🔴 Camada 4 do isolamento: a thread é presa ao curso **e** ao aluno. Toda leitura é
// `WHERE id = $1 AND "userId" = $2 AND "courseId" = $3` — uma thread de outro curso, ou de
// outro aluno, é indistinguível de uma que não existe (404).

import { and, count, desc, eq, gt, sql } from 'drizzle-orm'

import { getDb } from '~/database'
import { tutorMessage, tutorThread } from '~/database/schema-public'
import { toEpoch } from '~/server/api/serialize'

import { dailyLimit } from './limits'

import type { TutorCitation } from '~/database/schema-public'
import type { HistoryTurn } from './prompt'
import type { TutorScope } from './scope'

export const newThreadId = () => `tth-${crypto.randomUUID()}`
export const newMessageId = () => `tmsg-${crypto.randomUUID()}`

/** Quantas perguntas o aluno já fez nas últimas 24 h, em **todos** os cursos. Uma query. */
export async function questionsInLast24h(userId: string): Promise<number> {
  const [row] = await getDb()
    .select({ n: count() })
    .from(tutorMessage)
    .innerJoin(tutorThread, eq(tutorThread.id, tutorMessage.threadId))
    .where(
      and(
        eq(tutorThread.userId, userId),
        eq(tutorMessage.role, 'user'),
        gt(tutorMessage.createdAt, sql`now() - interval '24 hours'`),
      ),
    )
  return Number(row?.n ?? 0)
}

export const overQuota = (used: number) => used >= dailyLimit()

const titleFrom = (text: string) => {
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length > 60 ? `${flat.slice(0, 60).trimEnd()}…` : flat || 'Nova conversa'
}

export type OpenedThread = { id: string; created: boolean; history: HistoryTurn[] }

/**
 * Abre a thread da mensagem: a existente (do aluno, **neste curso**) com o histórico, ou
 * uma nova. `null` = `threadId` informado que não é dele neste curso.
 */
export async function openThread(
  scope: TutorScope,
  threadId: string | null,
  firstMessage: string,
): Promise<OpenedThread | null> {
  const db = getDb()
  if (!threadId) {
    const id = newThreadId()
    await db.insert(tutorThread).values({
      id,
      userId: scope.userId,
      courseId: scope.courseId,
      title: titleFrom(firstMessage),
    })
    return { id, created: true, history: [] }
  }

  const [thread] = await db
    .select({ id: tutorThread.id })
    .from(tutorThread)
    .where(
      and(
        eq(tutorThread.id, threadId),
        eq(tutorThread.userId, scope.userId),
        eq(tutorThread.courseId, scope.courseId),
      ),
    )
    .limit(1)
  if (!thread) return null

  const recent = await db
    .select({ role: tutorMessage.role, content: tutorMessage.content })
    .from(tutorMessage)
    .where(eq(tutorMessage.threadId, thread.id))
    .orderBy(desc(tutorMessage.createdAt), desc(tutorMessage.id))
    .limit(8)
  return { id: thread.id, created: false, history: recent.reverse() }
}

/** A última pergunta do aluno nesta thread — a muleta da busca de continuação. */
export const lastQuestion = (history: HistoryTurn[]): string | null =>
  [...history].reverse().find((h) => h.role === 'user')?.content ?? null

export async function saveUserMessage(
  threadId: string,
  content: string,
  mode: 'chat' | 'summary',
): Promise<void> {
  await getDb().insert(tutorMessage).values({
    id: newMessageId(),
    threadId,
    role: 'user',
    mode,
    content,
  })
}

export async function saveAssistantMessage(args: {
  threadId: string
  mode: 'chat' | 'summary'
  content: string
  citations: TutorCitation[]
  inputTokens: number | null
  outputTokens: number | null
  model: string | null
  finishReason: string | null
}): Promise<string> {
  const db = getDb()
  const id = newMessageId()
  await db.insert(tutorMessage).values({ id, role: 'assistant', ...args })
  await db
    .update(tutorThread)
    .set({ updatedAt: sql`now()` })
    .where(eq(tutorThread.id, args.threadId))
  return id
}

// --- leitura para a tela ---

export type ThreadSummary = { id: string; title: string; updatedAt: number | null }
export type MessageDto = {
  id: string
  role: 'user' | 'assistant'
  mode: 'chat' | 'summary'
  content: string
  citations: TutorCitation[]
  createdAt: number | null
}

/** As threads **do aluno neste curso**, mais recentes primeiro. */
export async function listThreads(scope: TutorScope): Promise<ThreadSummary[]> {
  const rows = await getDb()
    .select({
      id: tutorThread.id,
      title: tutorThread.title,
      updatedAt: tutorThread.updatedAt,
    })
    .from(tutorThread)
    .where(and(eq(tutorThread.userId, scope.userId), eq(tutorThread.courseId, scope.courseId)))
    .orderBy(desc(tutorThread.updatedAt))
    .limit(50)
  return rows.map((r) => ({ id: r.id, title: r.title, updatedAt: toEpoch(r.updatedAt) }))
}

/** Uma thread com as mensagens, ou `null` (não é dele, ou não é deste curso). 2 queries. */
export async function readThread(
  scope: TutorScope,
  threadId: string,
): Promise<{ thread: ThreadSummary; messages: MessageDto[] } | null> {
  const db = getDb()
  const [thread] = await db
    .select({ id: tutorThread.id, title: tutorThread.title, updatedAt: tutorThread.updatedAt })
    .from(tutorThread)
    .where(
      and(
        eq(tutorThread.id, threadId),
        eq(tutorThread.userId, scope.userId),
        eq(tutorThread.courseId, scope.courseId),
      ),
    )
    .limit(1)
  if (!thread) return null

  const rows = await db
    .select()
    .from(tutorMessage)
    .where(eq(tutorMessage.threadId, thread.id))
    .orderBy(tutorMessage.createdAt, tutorMessage.id)
  return {
    thread: { id: thread.id, title: thread.title, updatedAt: toEpoch(thread.updatedAt) },
    messages: rows.map((m) => ({
      id: m.id,
      role: m.role,
      mode: m.mode,
      content: m.content,
      citations: m.citations,
      createdAt: toEpoch(m.createdAt),
    })),
  }
}

/** Apaga a thread (as mensagens vão por cascata). `false` = não existe para este aluno/curso. */
export async function deleteThread(scope: TutorScope, threadId: string): Promise<boolean> {
  const rows = await getDb()
    .delete(tutorThread)
    .where(
      and(
        eq(tutorThread.id, threadId),
        eq(tutorThread.userId, scope.userId),
        eq(tutorThread.courseId, scope.courseId),
      ),
    )
    .returning({ id: tutorThread.id })
  return rows.length > 0
}
