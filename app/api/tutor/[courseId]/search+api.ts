// GET /api/tutor/<courseId>/search?q=...&lessonId=... — "Encontrar referências".
//
// A mesma busca do chat (mesmo limiar), **sem LLM**: título, página ou aula e o trecho.
// Não conta na cota diária — não gasta token de chat —, mas exige o mesmo acesso.

import { fail, FAIL } from '~/server/api/respond'
import { authorizeTutor } from '~/server/tutor/http'
import { MAX_QUESTION_CHARS } from '~/server/tutor/limits'
import { lessonInScope, searchChunks, toReferences } from '~/server/tutor/retrieve'

import type { Endpoint } from 'one'

const ID_FROM_PATH = /\/api\/tutor\/([^/]+)\/search\/?$/

export const GET: Endpoint = async (request) => {
  try {
    const ctx = await authorizeTutor(request, ID_FROM_PATH)
    if (!ctx.ok) return ctx.response
    const { scope } = ctx.scope

    const params = new URL(request.url).searchParams
    const q = (params.get('q') ?? '').trim()
    if (!q) return FAIL.missingFields('Escreva o que procurar.')
    if (q.length > MAX_QUESTION_CHARS) return fail(422, 'question-too-long', 'Busca longa demais.')

    const lessonId = params.get('lessonId')
    if (lessonId && !(await lessonInScope(scope, lessonId))) {
      return FAIL.notFound('Aula não encontrada neste curso.')
    }

    const found = await searchChunks(scope, { question: q, lessonId, signal: request.signal })
    return Response.json({ references: toReferences(found.hits), degraded: found.degraded })
  } catch (error) {
    console.error('[tutor] search falhou', error)
    return fail(500, 'tutor-failed', 'A busca não respondeu. Tente de novo.')
  }
}
