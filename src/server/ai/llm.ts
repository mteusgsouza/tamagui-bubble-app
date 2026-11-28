// O LLM do tutor, por `fetch` puro (sem SDK) — mesmo padrão de `email/send.ts`.
//
// Protocolo compatível com OpenAI: `POST {TUTOR_LLM_BASE_URL}/chat/completions`.
// 🔴 **O modelo não recebe ferramentas.** Este adaptador nem tem como passá-las: é uma das
// seis camadas de isolamento entre cursos — prompt injection não tem a quem pedir outro curso.
//
// Sem provedor configurado as funções **não lançam**: devolvem `{ ok:false, reason }`,
// como `emailConfigured()` na Fase 22. O corpo da requisição (pergunta do aluno + material
// do curso) **nunca** vai para o log — só o status.

import { chatEvents } from './chatStream'
import { authHeaders, llmConfig } from './config'

import type { LlmConfig } from './config'
import type { ChatEvent, ChatUsage } from './chatStream'

export type { ChatEvent, ChatUsage }

export type ChatMessage = { role: 'system' | 'user' | 'assistant'; content: string }

export type ChatOptions = {
  messages: ChatMessage[]
  signal?: AbortSignal
  maxTokens?: number
  temperature?: number
}

export type LlmFailure = { ok: false; reason: 'no-provider' | 'failed'; status?: number }

export type ChatResult =
  | { ok: true; text: string; usage: ChatUsage; finishReason: string | null; model: string }
  | LlmFailure

export type ChatStreamResult =
  | { ok: true; events: AsyncIterable<ChatEvent>; model: string }
  | LlmFailure

export const llmConfigured = () => llmConfig() !== null

type Requested = { failure: LlmFailure } | { res: Response; config: LlmConfig }

async function request(options: ChatOptions, stream: boolean): Promise<Requested> {
  const config = llmConfig()
  if (!config) return { failure: { ok: false, reason: 'no-provider' } }

  try {
    const res = await fetch(`${config.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders(config.apiKey) },
      signal: options.signal,
      body: JSON.stringify({
        // primeiro: o que o app define abaixo sempre vence
        ...config.extraBody,
        model: config.model,
        messages: options.messages,
        stream,
        ...(stream ? { stream_options: { include_usage: true } } : {}),
        ...(options.maxTokens ? { max_tokens: options.maxTokens } : {}),
        ...(options.temperature !== undefined ? { temperature: options.temperature } : {}),
      }),
    })
    if (!res.ok) {
      console.error(`[tutor-llm] provedor recusou (${res.status})`)
      return { failure: { ok: false, reason: 'failed', status: res.status } }
    }
    return { res, config }
  } catch (error) {
    // cancelamento pelo cliente não é falha do provedor
    if (!(error instanceof Error && error.name === 'AbortError')) {
      console.error('[tutor-llm] falhou', error instanceof Error ? error.message : error)
    }
    return { failure: { ok: false, reason: 'failed' } }
  }
}

/** Resposta inteira de uma vez — para o que não precisa aparecer aos poucos (resumos em lote). */
export async function chat(options: ChatOptions): Promise<ChatResult> {
  const out = await request(options, false)
  if ('failure' in out) return out.failure
  try {
    const json = (await out.res.json()) as {
      choices?: { message?: { content?: string | null }; finish_reason?: string | null }[]
      usage?: { prompt_tokens?: number | null; completion_tokens?: number | null }
    }
    return {
      ok: true,
      text: json.choices?.[0]?.message?.content ?? '',
      usage: {
        inputTokens: json.usage?.prompt_tokens ?? null,
        outputTokens: json.usage?.completion_tokens ?? null,
      },
      finishReason: json.choices?.[0]?.finish_reason ?? null,
      model: out.config.model,
    }
  } catch {
    return { ok: false, reason: 'failed' }
  }
}

/** Resposta em stream: deltas de texto e, por último, `usage` e `finish_reason`. */
export async function chatStream(options: ChatOptions): Promise<ChatStreamResult> {
  const out = await request(options, true)
  if ('failure' in out) return out.failure
  const body = out.res.body
  if (!body) return { ok: false, reason: 'failed' }
  return {
    ok: true,
    events: chatEvents(body as unknown as AsyncIterable<Uint8Array>),
    model: out.config.model,
  }
}
