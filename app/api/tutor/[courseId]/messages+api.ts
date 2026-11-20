// POST /api/tutor/<courseId>/messages — pergunta ao tutor (ou pede um resumo), em SSE.
//
//   corpo: { threadId?, mode: 'chat' | 'summary', message?, target?: { type, id }, lessonId? }
//   eventos (`data: {...}`): meta (threadId) · delta · citations · done · error
//
// Antes do stream, os erros são HTTP comum (401, 403 com o motivo, 404, 422, 429). Depois
// dele, `error` vira evento. O escopo é resolvido **a cada mensagem**.

import { fail, FAIL, readJson } from '~/server/api/respond'
import { runChatTurn } from '~/server/tutor/chat'
import { authorizeTutor, sseResponse } from '~/server/tutor/http'
import { dailyLimit, MAX_QUESTION_CHARS } from '~/server/tutor/limits'
import { chunksOfTarget, lessonInScope } from '~/server/tutor/retrieve'
import { runSummaryTurn } from '~/server/tutor/summarize'
import {
  lastQuestion,
  openThread,
  overQuota,
  questionsInLast24h,
  saveUserMessage,
} from '~/server/tutor/threads'

import type { Endpoint } from 'one'

const ID_FROM_PATH = /\/api\/tutor\/([^/]+)\/messages\/?$/

type Body = {
  threadId?: unknown
  mode?: unknown
  message?: unknown
  target?: unknown
  lessonId?: unknown
}

const str = (v: unknown) => (typeof v === 'string' ? v : '')

export const POST: Endpoint = async (request) => {
  try {
    const ctx = await authorizeTutor(request, ID_FROM_PATH)
    if (!ctx.ok) return ctx.response
    const { scope, courseTitle } = ctx.scope

    const body = await readJson<Body>(request)
    if (!body) return FAIL.invalidJson()

    const mode = body.mode === 'summary' ? 'summary' : body.mode === 'chat' ? 'chat' : null
    if (!mode) return fail(400, 'invalid-mode', 'Modo inválido.')
    const threadId = str(body.threadId) || null
    const lessonId = str(body.lessonId) || null

    let question = ''
    let target: { type: 'lesson' | 'document'; id: string } | null = null
    if (mode === 'chat') {
      question = str(body.message).trim()
      if (!question) return FAIL.missingFields('Escreva a sua pergunta.')
      if (question.length > MAX_QUESTION_CHARS) {
        return fail(
          422,
          'question-too-long',
          `A pergunta passa de ${MAX_QUESTION_CHARS} caracteres. Resuma e tente de novo.`,
        )
      }
    } else {
      const t = body.target as { type?: unknown; id?: unknown } | null
      const type = t?.type === 'lesson' || t?.type === 'document' ? t.type : null
      const id = str(t?.id)
      if (!type || !id) return FAIL.missingFields('Diga o que resumir.')
      target = { type, id }
    }

    // cota diária: uma query, em todos os cursos do aluno
    if (overQuota(await questionsInLast24h(scope.userId))) {
      return fail(
        429,
        'daily-limit',
        `Você chegou ao limite de ${dailyLimit()} perguntas por dia. Volte amanhã.`,
      )
    }

    if (lessonId && !(await lessonInScope(scope, lessonId))) {
      return FAIL.notFound('Aula não encontrada neste curso.')
    }

    // resumo: o alvo tem de ser do curso do escopo — de outro curso nem aparece (404)
    const chunks = target ? await chunksOfTarget(scope, target) : []
    if (target && chunks.length === 0) {
      return FAIL.notFound('Não achei esse material neste curso.')
    }

    const label = target ? `Resumir: ${chunks[0]!.title}` : question
    const thread = await openThread(scope, threadId, label)
    if (!thread) return FAIL.notFound('Conversa não encontrada.')
    await saveUserMessage(thread.id, label, mode)

    return sseResponse(async function* (signal) {
      yield { type: 'meta', threadId: thread.id }
      if (target) {
        yield* runSummaryTurn({ threadId: thread.id, chunks, signal })
      } else {
        yield* runChatTurn({
          scope,
          courseTitle,
          threadId: thread.id,
          question,
          previousQuestion: lastQuestion(thread.history),
          history: thread.history,
          lessonId,
          signal,
        })
      }
    }, request)
  } catch (error) {
    console.error('[tutor] messages falhou', error)
    return fail(500, 'tutor-failed', 'O tutor não respondeu. Tente de novo.')
  }
}
