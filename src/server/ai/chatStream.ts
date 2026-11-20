// Interpreta os eventos de uma resposta `chat/completions` em stream — puro.

import { parseSse } from './sse'

export type ChatUsage = { inputTokens: number | null; outputTokens: number | null }

export type ChatEvent =
  | { type: 'delta'; text: string }
  | { type: 'done'; usage: ChatUsage; finishReason: string | null }

type Chunk = {
  choices?: { delta?: { content?: string | null }; finish_reason?: string | null }[]
  usage?: { prompt_tokens?: number | null; completion_tokens?: number | null } | null
}

/**
 * Transforma o corpo em deltas de texto e, no fim, `usage` + `finish_reason`.
 *
 * 🔴 **Ignora `reasoning_content`.** O `deepseek-reasoner` manda o raciocínio nesse campo
 * do `delta`; ele nunca é a resposta e não pode chegar ao aluno. Só `content` entra.
 *
 * O `usage` vem em um chunk próprio **depois** do `finish_reason` (com
 * `stream_options.include_usage`), então o evento `done` só sai quando o corpo termina ou
 * chega `[DONE]` — senão os tokens se perderiam.
 */
export async function* chatEvents(
  body: AsyncIterable<Uint8Array | string>,
): AsyncGenerator<ChatEvent> {
  let finishReason: string | null = null
  let usage: ChatUsage = { inputTokens: null, outputTokens: null }

  for await (const payload of parseSse(body)) {
    if (payload.trim() === '[DONE]') break
    let chunk: Chunk
    try {
      chunk = JSON.parse(payload) as Chunk
    } catch {
      // linha que não é JSON (keep-alive de proxy, por exemplo): não derruba a resposta
      continue
    }
    const choice = chunk.choices?.[0]
    const text = choice?.delta?.content
    if (text) yield { type: 'delta', text }
    if (choice?.finish_reason) finishReason = choice.finish_reason
    if (chunk.usage) {
      usage = {
        inputTokens: chunk.usage.prompt_tokens ?? null,
        outputTokens: chunk.usage.completion_tokens ?? null,
      }
    }
  }

  yield { type: 'done', usage, finishReason }
}
