#!/usr/bin/env bun

/**
 * @description Prova os dois provedores do tutor IA (Fase 23): chat em stream e embeddings.
 *
 *   bun run:dev scripts/tutor-smoke.ts
 *
 * Precisa de `TUTOR_LLM_API_KEY` no `.env.local` (DeepSeek) e do Ollama de pé com
 * `bge-m3` (`docker compose exec ollama ollama pull bge-m3`). Sem um deles, aquela ponta
 * é **pulada com aviso** — e o script sai com código 1, porque "pulei" não é "passou".
 *
 * O que vale conferir a olho: o texto da DeepSeek chega **em pedaços** (cada `·` é um
 * delta), e o vetor tem 1024 dimensões.
 */

import { TUTOR_EMBED_DIMENSIONS } from '../src/database/schema-private'
import { embed, embedConfigured } from '../src/server/ai/embeddings'
import { chatStream, llmConfigured } from '../src/server/ai/llm'

let failures = 0
const check = (name: string, ok: boolean, detail = '') => {
  if (!ok) failures += 1
  console.info(`${ok ? '✅' : '❌'} ${name}${detail ? ` — ${detail}` : ''}`)
}

// --- chat em stream ---------------------------------------------------------
if (!llmConfigured()) {
  failures += 1
  console.info('⏭️  chat pulado: TUTOR_LLM_BASE_URL / TUTOR_LLM_MODEL sem valor')
} else {
  const started = Date.now()
  const result = await chatStream({
    messages: [
      { role: 'system', content: 'Responda em português, em uma frase curta.' },
      { role: 'user', content: 'Diga o que é um tutor, em uma frase.' },
    ],
    maxTokens: 80,
  })

  if (!result.ok) {
    check('chat: provedor respondeu', false, `${result.reason}${result.status ? ` (${result.status})` : ''}`)
  } else {
    let text = ''
    let deltas = 0
    let firstDeltaMs = 0
    let done: { usage: { inputTokens: number | null; outputTokens: number | null }; finishReason: string | null } | null = null
    process.stdout.write('   ')
    for await (const event of result.events) {
      if (event.type === 'delta') {
        if (deltas === 0) firstDeltaMs = Date.now() - started
        deltas += 1
        text += event.text
        process.stdout.write('·')
      } else {
        done = event
      }
    }
    process.stdout.write('\n')
    console.info(`   "${text.trim()}"`)
    check('chat: texto chegou', text.trim().length > 0)
    check('chat: chegou em pedaços (stream de verdade)', deltas > 1, `${deltas} deltas, 1º em ${firstDeltaMs} ms`)
    check('chat: evento final com usage e finish_reason', done !== null && done.finishReason !== null,
      done ? `in=${done.usage.inputTokens} out=${done.usage.outputTokens} fim=${done.finishReason}` : 'sem evento final')
  }
}

// --- embeddings -------------------------------------------------------------
if (!embedConfigured()) {
  failures += 1
  console.info('⏭️  embeddings pulados: TUTOR_EMBED_BASE_URL / TUTOR_EMBED_MODEL sem valor')
} else {
  try {
    const out = await embed(['Como cancelar minha assinatura?', 'Resumo da aula 3'])
    if (!out.ok) {
      check('embeddings: provedor respondeu', false, `${out.reason}${out.status ? ` (${out.status})` : ''} — o Ollama está de pé e com o bge-m3?`)
    } else {
      check('embeddings: um vetor por texto', out.vectors.length === 2)
      check(`embeddings: ${TUTOR_EMBED_DIMENSIONS} dimensões`, out.vectors.every((v) => v.length === TUTOR_EMBED_DIMENSIONS), `modelo ${out.model}`)
      check('embeddings: os dois textos dão vetores diferentes', out.vectors[0]![0] !== out.vectors[1]![0])
    }
  } catch (error) {
    check('embeddings: configuração coerente', false, error instanceof Error ? error.message : String(error))
  }
}

console.info(failures === 0 ? '\n✅ tudo verde' : `\n❌ ${failures} problema(s)`)
process.exit(failures === 0 ? 0 : 1)
