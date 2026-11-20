// POST que devolve eventos aos poucos (SSE) — o par de `apiFetch` para o tutor.
//
// Mesma sessão do `apiFetch` (cookie na web, Bearer no nativo) e o mesmo `ApiError` para
// os erros **antes** do stream (401, 403 com o motivo, 429...). Depois que o stream abre,
// falha vira evento `error` do próprio servidor — ou, se a conexão cair, `onEvent` recebe
// um `error` sintético (`code: 'connection'`).

import { createSseParser } from '~/features/tutor/sse'
import { API_URL } from '~/constants/urls'
import { authState } from '~/features/auth/client/authClient'

import { ApiError } from './apiFetch'
import { streamFetch } from './streamFetch'

import type { TutorEvent } from '~/features/tutor/sse'

export async function apiStreamPost(
  path: string,
  body: unknown,
  options: { signal?: AbortSignal; onEvent: (event: TutorEvent) => void },
): Promise<void> {
  const headers = new Headers({
    'Content-Type': 'application/json',
    Accept: 'text/event-stream',
  })
  const token = authState.value?.session?.token
  if (token) headers.set('Authorization', `Bearer ${token}`)

  const res = await streamFetch(`${API_URL}${path}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    credentials: 'include',
    signal: options.signal,
  })

  if (!res.ok) {
    const json = (await res.json().catch(() => null)) as {
      error?: string
      code?: string
    } | null
    throw new ApiError(
      res.status,
      json?.code || 'http-error',
      json?.error || `Erro ${res.status} em ${path}`,
    )
  }
  if (!res.body) {
    throw new ApiError(500, 'no-stream', 'O servidor não abriu a resposta em partes.')
  }

  const parser = createSseParser(options.onEvent)
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      parser.push(decoder.decode(value, { stream: true }))
    }
    parser.end()
  } catch (error) {
    // abortar é decisão do chamador (saiu da tela, parou a resposta), não falha
    if (options.signal?.aborted) return
    options.onEvent({
      type: 'error',
      code: 'internal',
      message: 'A conexão caiu no meio da resposta. Tente de novo.',
    })
    console.warn('[tutor] stream caiu', error instanceof Error ? error.message : error)
  }
}
