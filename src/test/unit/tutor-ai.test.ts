import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { chatEvents } from '~/server/ai/chatStream'
import { embed } from '~/server/ai/embeddings'
import { chat, chatStream } from '~/server/ai/llm'
import { parseSse } from '~/server/ai/sse'

import type { ChatEvent } from '~/server/ai/chatStream'

// Os adaptadores do tutor (Fase 23): parser de SSE, leitura do stream de chat e os dois
// contratos de borda — sem provedor não lança, dimensão errada falha alto.

/** Um corpo de resposta que chega nos pedaços dados, na ordem. */
async function* pieces(...parts: (string | Uint8Array)[]) {
  for (const part of parts) yield part
}

const collect = async <T>(source: AsyncIterable<T>) => {
  const out: T[] = []
  for await (const item of source) out.push(item)
  return out
}

describe('parseSse', () => {
  it('devolve o data de cada evento', async () => {
    const out = await collect(parseSse(pieces('data: um\n\ndata: dois\n\n')))
    expect(out).toEqual(['um', 'dois'])
  })

  it('evento partido em dois chunks, no meio da linha', async () => {
    const out = await collect(parseSse(pieces('data: {"a":', '1}\n', '\ndata: segundo\n\n')))
    expect(out).toEqual(['{"a":1}', 'segundo'])
  })

  it('partido entre o \\r e o \\n do CRLF', async () => {
    const out = await collect(parseSse(pieces('data: x\r', '\n\r', '\ndata: y\r\n\r\n')))
    expect(out).toEqual(['x', 'y'])
  })

  it('ignora linha de comentário e campos que não são data', async () => {
    const out = await collect(
      parseSse(pieces(': keep-alive\n\nevent: ping\nid: 7\nretry: 100\ndata: ok\n\n')),
    )
    expect(out).toEqual(['ok'])
  })

  it('várias linhas data viram um texto só, unidas por \\n', async () => {
    const out = await collect(parseSse(pieces('data: a\ndata: b\n\n')))
    expect(out).toEqual(['a\nb'])
  })

  it('o último evento sem linha em branco depois ainda sai', async () => {
    const out = await collect(parseSse(pieces('data: fim')))
    expect(out).toEqual(['fim'])
  })

  it('aceita bytes e não quebra caractere multibyte partido entre chunks', async () => {
    const bytes = new TextEncoder().encode('data: ação\n\n')
    // corta no meio do "ç" (2 bytes)
    const cut = bytes.indexOf(0xc3) + 1
    const out = await collect(parseSse(pieces(bytes.slice(0, cut), bytes.slice(cut))))
    expect(out).toEqual(['ação'])
  })

  it('não interpreta [DONE]: quem consome decide', async () => {
    const out = await collect(parseSse(pieces('data: [DONE]\n\n')))
    expect(out).toEqual(['[DONE]'])
  })
})

const delta = (content: string) =>
  `data: ${JSON.stringify({ choices: [{ delta: { content }, finish_reason: null }] })}\n\n`

describe('chatEvents', () => {
  it('deltas de texto, depois usage e finish_reason', async () => {
    const out = await collect(
      chatEvents(
        pieces(
          delta('Olá'),
          delta(', mundo'),
          `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }] })}\n\n`,
          `data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 12, completion_tokens: 3 } })}\n\n`,
          'data: [DONE]\n\n',
        ),
      ),
    )
    expect(out).toEqual<ChatEvent[]>([
      { type: 'delta', text: 'Olá' },
      { type: 'delta', text: ', mundo' },
      { type: 'done', usage: { inputTokens: 12, outputTokens: 3 }, finishReason: 'stop' },
    ])
  })

  it('🔴 ignora reasoning_content: o raciocínio nunca chega ao aluno', async () => {
    const reasoning = `data: ${JSON.stringify({
      choices: [{ delta: { reasoning_content: 'segredo do raciocínio', content: null } }],
    })}\n\n`
    const out = await collect(chatEvents(pieces(reasoning, delta('resposta'), 'data: [DONE]\n\n')))
    const text = out.flatMap((e) => (e.type === 'delta' ? [e.text] : [])).join('')
    expect(text).toBe('resposta')
    expect(JSON.stringify(out)).not.toContain('segredo')
  })

  it('[DONE] encerra mesmo que venha lixo depois', async () => {
    const out = await collect(chatEvents(pieces(delta('a'), 'data: [DONE]\n\n', delta('b'))))
    expect(out.filter((e) => e.type === 'delta')).toHaveLength(1)
  })

  it('linha que não é JSON não derruba a resposta', async () => {
    const out = await collect(chatEvents(pieces('data: não é json\n\n', delta('ok'))))
    expect(out[0]).toEqual({ type: 'delta', text: 'ok' })
  })

  it('sem usage nem finish_reason, o done ainda sai (com nulos)', async () => {
    const out = await collect(chatEvents(pieces(delta('só texto'))))
    expect(out.at(-1)).toEqual({
      type: 'done',
      usage: { inputTokens: null, outputTokens: null },
      finishReason: null,
    })
  })
})

const ENV_KEYS = [
  'TUTOR_LLM_EXTRA_BODY',
  'TUTOR_LLM_BASE_URL',
  'TUTOR_LLM_API_KEY',
  'DEEPSEEK_API_KEY',
  'TUTOR_LLM_MODEL',
  'TUTOR_EMBED_BASE_URL',
  'TUTOR_EMBED_API_KEY',
  'TUTOR_EMBED_MODEL',
  'TUTOR_EMBED_DIM',
] as const

describe('provedores', () => {
  const saved: Record<string, string | undefined> = {}

  beforeEach(() => {
    for (const key of ENV_KEYS) {
      saved[key] = process.env[key]
      delete process.env[key]
    }
  })

  afterEach(() => {
    for (const key of ENV_KEYS) {
      if (saved[key] === undefined) delete process.env[key]
      else process.env[key] = saved[key]
    }
    vi.unstubAllGlobals()
  })

  it('sem provedor, nada lança: devolve no-provider', async () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)

    expect(await chat({ messages: [] })).toEqual({ ok: false, reason: 'no-provider' })
    expect(await chatStream({ messages: [] })).toEqual({ ok: false, reason: 'no-provider' })
    expect(await embed(['x'])).toEqual({ ok: false, reason: 'no-provider' })
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('embed: vetor na ordem da entrada, mesmo que o provedor devolva fora de ordem', async () => {
    process.env['TUTOR_EMBED_BASE_URL'] = 'http://ollama.test/v1/'
    process.env['TUTOR_EMBED_MODEL'] = 'bge-m3'
    const vec = (n: number) => Array.from({ length: 1024 }, () => n)
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          data: [
            { index: 1, embedding: vec(2) },
            { index: 0, embedding: vec(1) },
          ],
        }),
      ),
    )
    const out = await embed(['a', 'b'])
    expect(out.ok && out.vectors.map((v) => v[0])).toEqual([1, 2])
  })

  it('embed: o modelo devolve outra dimensão → lança (não grava vetor torto)', async () => {
    process.env['TUTOR_EMBED_BASE_URL'] = 'http://ollama.test/v1'
    process.env['TUTOR_EMBED_MODEL'] = 'outro-modelo'
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ data: [{ index: 0, embedding: [0.1, 0.2, 0.3] }] })),
    )
    await expect(embed(['a'])).rejects.toThrow(/3 dimensões, esperava 1024/)
  })

  it('embed: TUTOR_EMBED_DIM que não bate com a coluna lança antes de qualquer rede', async () => {
    process.env['TUTOR_EMBED_BASE_URL'] = 'http://ollama.test/v1'
    process.env['TUTOR_EMBED_MODEL'] = 'bge-m3'
    process.env['TUTOR_EMBED_DIM'] = '768'
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    await expect(embed(['a'])).rejects.toThrow(/vector\(1024\)/)
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('embed: provedor fora do ar → { ok:false }, sem lançar', async () => {
    process.env['TUTOR_EMBED_BASE_URL'] = 'http://ollama.test/v1'
    process.env['TUTOR_EMBED_MODEL'] = 'bge-m3'
    vi.stubGlobal('fetch', vi.fn(async () => new Response('x', { status: 503 })))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(await embed(['a'])).toEqual({ ok: false, reason: 'failed', status: 503 })
  })

  it('chat: manda Bearer só quando há chave, e nunca manda ferramentas', async () => {
    process.env['TUTOR_LLM_BASE_URL'] = 'https://llm.test/v1'
    process.env['TUTOR_LLM_MODEL'] = 'm'
    const fetchSpy = vi.fn(async (_url: string, _init: RequestInit) =>
      Response.json({ choices: [{ message: { content: 'oi' }, finish_reason: 'stop' }] }),
    )
    vi.stubGlobal('fetch', fetchSpy)

    await chat({ messages: [{ role: 'user', content: 'x' }] })
    const [url, init] = fetchSpy.mock.calls[0]!
    expect(url).toBe('https://llm.test/v1/chat/completions')
    expect((init.headers as Record<string, string>)['Authorization']).toBeUndefined()
    const body = JSON.parse(String(init.body)) as Record<string, unknown>
    expect(body['tools']).toBeUndefined()
    expect(body['tool_choice']).toBeUndefined()

    process.env['TUTOR_LLM_API_KEY'] = 'chave'
    await chat({ messages: [] })
    expect((fetchSpy.mock.calls[1]![1].headers as Record<string, string>)['Authorization']).toBe(
      'Bearer chave',
    )
  })

  it('chat: aceita DEEPSEEK_API_KEY, e TUTOR_LLM_API_KEY ganha quando as duas existem', async () => {
    process.env['TUTOR_LLM_BASE_URL'] = 'https://llm.test/v1'
    process.env['TUTOR_LLM_MODEL'] = 'm'
    const fetchSpy = vi.fn(async (_url: string, _init: RequestInit) =>
      Response.json({ choices: [{ message: { content: 'oi' } }] }),
    )
    vi.stubGlobal('fetch', fetchSpy)
    const auth = (i: number) =>
      (fetchSpy.mock.calls[i]![1].headers as Record<string, string>)['Authorization']

    process.env['DEEPSEEK_API_KEY'] = 'da-deepseek'
    await chat({ messages: [] })
    expect(auth(0)).toBe('Bearer da-deepseek')

    process.env['TUTOR_LLM_API_KEY'] = 'do-tutor'
    await chat({ messages: [] })
    expect(auth(1)).toBe('Bearer do-tutor')
  })

  it('chat: no mesmo endereço dos embeddings vale a chave deles, nunca a da DeepSeek', async () => {
    process.env['TUTOR_LLM_BASE_URL'] = 'https://cf.test/ai/v1/'
    process.env['TUTOR_LLM_MODEL'] = 'm'
    process.env['TUTOR_EMBED_BASE_URL'] = 'https://cf.test/ai/v1'
    process.env['TUTOR_EMBED_API_KEY'] = 'do-cloudflare'
    process.env['DEEPSEEK_API_KEY'] = 'da-deepseek'
    const fetchSpy = vi.fn(async (_url: string, _init: RequestInit) =>
      Response.json({ choices: [{ message: { content: 'oi' } }] }),
    )
    vi.stubGlobal('fetch', fetchSpy)
    const auth = (i: number) =>
      (fetchSpy.mock.calls[i]![1].headers as Record<string, string>)['Authorization']

    await chat({ messages: [] })
    expect(auth(0)).toBe('Bearer do-cloudflare')

    // endereços diferentes: a chave dos embeddings não vaza para o provedor do chat
    process.env['TUTOR_LLM_BASE_URL'] = 'https://outro.test/v1'
    await chat({ messages: [] })
    expect(auth(1)).toBe('Bearer da-deepseek')
  })

  it('chat: TUTOR_LLM_EXTRA_BODY soma ao corpo, sem sobrepor o app nem passar ferramentas', async () => {
    process.env['TUTOR_LLM_BASE_URL'] = 'https://llm.test/v1'
    process.env['TUTOR_LLM_MODEL'] = 'm'
    process.env['TUTOR_LLM_EXTRA_BODY'] = JSON.stringify({
      chat_template_kwargs: { enable_thinking: false },
      model: 'outro',
      stream: true,
      tools: [{}],
      tool_choice: 'auto',
    })
    const fetchSpy = vi.fn(async (_url: string, _init: RequestInit) =>
      Response.json({ choices: [{ message: { content: 'oi' } }] }),
    )
    vi.stubGlobal('fetch', fetchSpy)

    await chat({ messages: [{ role: 'user', content: 'x' }] })
    const body = JSON.parse(String(fetchSpy.mock.calls[0]![1].body))
    expect(body.chat_template_kwargs).toEqual({ enable_thinking: false })
    expect(body.model).toBe('m')
    expect(body.stream).toBe(false)
    expect(body.messages).toHaveLength(1)
    expect(body.tools).toBeUndefined()
    expect(body.tool_choice).toBeUndefined()
  })

  it('chat: TUTOR_LLM_EXTRA_BODY que não é objeto JSON lança', async () => {
    process.env['TUTOR_LLM_BASE_URL'] = 'https://llm.test/v1'
    process.env['TUTOR_LLM_MODEL'] = 'm'
    for (const bad of ['{quebrado', '[1]', '"texto"']) {
      process.env['TUTOR_LLM_EXTRA_BODY'] = bad
      await expect(chat({ messages: [] })).rejects.toThrow(/TUTOR_LLM_EXTRA_BODY/)
    }
  })
})
