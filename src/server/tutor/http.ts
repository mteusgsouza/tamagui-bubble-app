// Cola HTTP das rotas do tutor: autenticação + escopo (a cada requisição) e o SSE.

import { getAuthDataFromRequest } from '@take-out/better-auth-utils/server'

import { authServer } from '~/features/auth/server/authServer'
import { loadViewer } from '~/server/access/viewer'
import { fail, FAIL, pathParam } from '~/server/api/respond'

import { resolveTutorScope } from './scope'

import type { Viewer } from '~/server/access/viewer'
import type { TutorEvent } from './chat'
import type { ScopeResult } from './scope'

type Authorized =
  | { ok: true; viewer: Viewer; scope: Extract<ScopeResult, { ok: true }> }
  | { ok: false; response: Response }

const MESSAGES_FOR: Record<string, string> = {
  'tutor-disabled': 'Este curso não tem tutor.',
  'needs-tutor-plan': 'O tutor deste curso exige um plano que você ainda não tem.',
  'needs-enrollment': 'Comece o curso para conversar com o tutor.',
  'needs-subscription': 'Assine para conversar com o tutor deste curso.',
  'needs-plan': 'O seu plano não abre este curso.',
  'needs-purchase': 'Compre o curso para conversar com o tutor.',
}

/**
 * Sessão → viewer (role e plano relidos do banco) → `resolveTutorScope`. **Toda** rota do
 * aluno começa aqui, e cada requisição repete: revogou a matrícula, a próxima é 403.
 * O `code` do 403 é o motivo (`TutorLockReason`), que a tela traduz.
 */
export async function authorizeTutor(
  request: Request,
  idPattern: RegExp,
): Promise<Authorized> {
  const auth = await getAuthDataFromRequest(authServer, request)
  if (!auth?.id) return { ok: false, response: FAIL.unauthenticated() }

  const courseId = pathParam(request, idPattern)
  if (!courseId) return { ok: false, response: fail(400, 'invalid-id', 'Curso inválido.') }

  const viewer = await loadViewer(auth)
  const scope = await resolveTutorScope(viewer, courseId)
  if (!scope.ok) {
    return {
      ok: false,
      response:
        scope.status === 404
          ? FAIL.notFound('Curso não encontrado.')
          : fail(403, scope.reason, MESSAGES_FOR[scope.reason] ?? 'Você não tem acesso ao tutor.'),
    }
  }
  return { ok: true, viewer, scope }
}

const encoder = new TextEncoder()
const frame = (event: TutorEvent) => encoder.encode(`data: ${JSON.stringify(event)}\n\n`)

/**
 * `TutorEvent`s como `text/event-stream`. Fechar a aba aborta o `signal` (e com ele o fetch
 * ao LLM): o aluno que sai não continua custando tokens.
 */
export function sseResponse(
  events: (signal: AbortSignal) => AsyncGenerator<TutorEvent>,
  request: Request,
): Response {
  const abort = new AbortController()
  request.signal.addEventListener('abort', () => abort.abort())
  const gen = events(abort.signal)

  // depois do `cancel` o controller está fechado: escrever nele lança
  let cancelled = false

  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const next = await gen.next()
        if (cancelled) return
        if (next.done) controller.close()
        else controller.enqueue(frame(next.value))
      } catch (error) {
        console.error('[tutor] turno falhou', error instanceof Error ? error.message : error)
        if (cancelled) return
        controller.enqueue(
          frame({
            type: 'error',
            code: 'internal',
            message: 'Algo deu errado. Tente de novo.',
          }),
        )
        controller.close()
      }
    },
    async cancel() {
      cancelled = true
      abort.abort()
      // 🔴 esvaziar, e não `gen.return()`: com o gerador parado num `yield`, `return()` o
      // encerra ali mesmo e a gravação da resposta parcial nunca roda. Retomado, ele esbarra
      // no `signal` abortado e fecha pelo caminho dele.
      try {
        for (let next = await gen.next(); !next.done; next = await gen.next()) {
          // eventos de depois do cancelamento não têm para onde ir
        }
      } catch (error) {
        console.error('[tutor] fim do turno cancelado', error instanceof Error ? error.message : error)
      }
    },
  })

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  })
}
