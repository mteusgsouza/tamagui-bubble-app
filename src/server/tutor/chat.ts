// O turno do tutor: busca → (limiar) → LLM em stream → citações → gravação.
//
// 🔴 Camada 2 do isolamento: o modelo **não tem ferramentas** (`llm.ts` nem sabe passá-las).
// A única coisa que ele vê do mundo são as fontes que `searchChunks` devolveu, já presas ao
// curso do escopo.
//
// O servidor reempacota o `ChatEvent` do provedor no evento dele (`TutorEvent`): a tela não
// depende do formato da DeepSeek.

import { chatStream, llmConfigured } from '~/server/ai/llm'

import { buildCitations } from './citations'
import { buildChatMessages, NOT_FOUND_ANSWER } from './prompt'
import { searchChunks } from './retrieve'
import { saveAssistantMessage } from './threads'

import type { TutorCitation } from '~/database/schema-public'
import type { HistoryTurn } from './prompt'
import type { TutorScope } from './scope'

export type TutorEvent =
  | { type: 'meta'; threadId: string }
  | { type: 'delta'; text: string }
  | { type: 'citations'; citations: TutorCitation[] }
  | {
      type: 'done'
      messageId: string
      /** `true` = não havia material que cobrisse: resposta pronta, o LLM não foi chamado */
      noAnswer: boolean
      usage: { inputTokens: number | null; outputTokens: number | null }
      finishReason: string | null
    }
  | { type: 'error'; code: 'llm-unavailable' | 'llm-failed' | 'internal'; message: string }

export type ChatTurn = {
  scope: TutorScope
  courseTitle: string
  threadId: string
  question: string
  previousQuestion: string | null
  history: HistoryTurn[]
  lessonId: string | null
  signal: AbortSignal
}

export async function* runChatTurn(turn: ChatTurn): AsyncGenerator<TutorEvent> {
  const started = Date.now()
  const found = await searchChunks(turn.scope, {
    question: turn.question,
    previousQuestion: turn.previousQuestion,
    lessonId: turn.lessonId,
    signal: turn.signal,
  })
  console.info(
    `[tutor] curso=${turn.scope.courseId} trechos=${found.hits.length} topCos=${found.topCosine?.toFixed(3) ?? '-'} degradado=${found.degraded} busca=${Date.now() - started}ms`,
  )

  // nada cobre a pergunta: resposta pronta, **sem chamar o LLM** (custo e alucinação)
  if (found.sources.length === 0) {
    yield { type: 'delta', text: NOT_FOUND_ANSWER }
    const messageId = await saveAssistantMessage({
      threadId: turn.threadId,
      mode: 'chat',
      content: NOT_FOUND_ANSWER,
      citations: [],
      inputTokens: null,
      outputTokens: null,
      model: null,
      finishReason: 'no-sources',
    })
    yield { type: 'citations', citations: [] }
    yield {
      type: 'done',
      messageId,
      noAnswer: true,
      usage: { inputTokens: null, outputTokens: null },
      finishReason: 'no-sources',
    }
    return
  }

  if (!llmConfigured()) {
    yield {
      type: 'error',
      code: 'llm-unavailable',
      message: 'O tutor está indisponível no momento. Tente de novo mais tarde.',
    }
    return
  }

  const result = await chatStream({
    messages: buildChatMessages({
      courseTitle: turn.courseTitle,
      history: turn.history,
      sources: found.sources,
      question: turn.question,
    }),
    signal: turn.signal,
    temperature: 0.2,
  })
  if (!result.ok) {
    yield {
      type: 'error',
      code: 'llm-failed',
      message: 'O tutor não conseguiu responder agora. Tente de novo em instantes.',
    }
    return
  }

  let text = ''
  let usage: { inputTokens: number | null; outputTokens: number | null } = {
    inputTokens: null,
    outputTokens: null,
  }
  let finishReason: string | null = null
  try {
    for await (const event of result.events) {
      if (event.type === 'delta') {
        text += event.text
        yield { type: 'delta', text: event.text }
      } else {
        usage = event.usage
        finishReason = event.finishReason
      }
    }
  } catch (error) {
    // aluno fechou a aba: guarda o que já saiu, para a thread não ficar com pergunta órfã
    if (turn.signal.aborted) {
      if (text) {
        await saveAssistantMessage({
          threadId: turn.threadId,
          mode: 'chat',
          content: text,
          citations: buildCitations(text, found.sources),
          inputTokens: null,
          outputTokens: null,
          model: result.model,
          finishReason: 'aborted',
        })
      }
      return
    }
    console.error('[tutor] stream do LLM caiu', error instanceof Error ? error.message : error)
    yield {
      type: 'error',
      code: 'llm-failed',
      message: 'A resposta foi interrompida. Tente de novo.',
    }
    return
  }

  const citations = buildCitations(text, found.sources)
  const messageId = await saveAssistantMessage({
    threadId: turn.threadId,
    mode: 'chat',
    content: text,
    citations,
    inputTokens: usage.inputTokens,
    outputTokens: usage.outputTokens,
    model: result.model,
    finishReason,
  })
  yield { type: 'citations', citations }
  yield { type: 'done', messageId, noAnswer: false, usage, finishReason }
}
