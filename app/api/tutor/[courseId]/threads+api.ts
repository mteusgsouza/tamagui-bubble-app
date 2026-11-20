// GET    /api/tutor/<courseId>/threads              — as conversas do aluno neste curso
// GET    /api/tutor/<courseId>/threads?threadId=X   — uma conversa, com as mensagens
// DELETE /api/tutor/<courseId>/threads?threadId=X   — apaga uma conversa
//
// Presas ao aluno **e** ao curso: thread alheia ou de outro curso é 404.

import { fail, FAIL } from '~/server/api/respond'
import { authorizeTutor } from '~/server/tutor/http'
import { deleteThread, listThreads, readThread } from '~/server/tutor/threads'

import type { Endpoint } from 'one'

const ID_FROM_PATH = /\/api\/tutor\/([^/]+)\/threads\/?$/

export const GET: Endpoint = async (request) => {
  try {
    const ctx = await authorizeTutor(request, ID_FROM_PATH)
    if (!ctx.ok) return ctx.response
    const { scope } = ctx.scope

    const threadId = new URL(request.url).searchParams.get('threadId')
    if (threadId) {
      const found = await readThread(scope, threadId)
      return found ? Response.json(found) : FAIL.notFound('Conversa não encontrada.')
    }
    return Response.json({ threads: await listThreads(scope) })
  } catch (error) {
    console.error('[tutor] threads GET falhou', error)
    return fail(500, 'tutor-failed', 'Não deu para abrir as conversas.')
  }
}

export const DELETE: Endpoint = async (request) => {
  try {
    const ctx = await authorizeTutor(request, ID_FROM_PATH)
    if (!ctx.ok) return ctx.response
    const threadId = new URL(request.url).searchParams.get('threadId')
    if (!threadId) return FAIL.missingFields('Diga qual conversa apagar.')
    const removed = await deleteThread(ctx.scope.scope, threadId)
    return removed ? Response.json({ ok: true }) : FAIL.notFound('Conversa não encontrada.')
  } catch (error) {
    console.error('[tutor] threads DELETE falhou', error)
    return fail(500, 'tutor-failed', 'Não deu para apagar a conversa.')
  }
}
