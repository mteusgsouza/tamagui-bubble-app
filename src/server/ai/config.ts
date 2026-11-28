// Configuração dos provedores do tutor IA, lida do ambiente a cada chamada.
//
// Duas pontas independentes, ambas pelo protocolo compatível com OpenAI
// (`/chat/completions` e `/embeddings`): DeepSeek, Ollama, LM Studio, vLLM e llama.cpp
// falam o mesmo formato, então trocar de provedor — inclusive para o LLM local — é trocar
// variável, não código.
//
// ⚠️ Lido de `process.env` direto, como `RESEND_API_KEY` em `email/send.ts`, e **não**
// pelo bloco `env` do `package.json`: aquele bloco grava a chave vazia no `.env` gerado, e
// uma variável que mora em dois arquivos resolve diferente conforme o carregador
// (invariante 6). Valores de dev em `.env.development`, chaves em `.env.local`.

export type LlmConfig = {
  baseUrl: string
  apiKey: string | null
  model: string
  /** parâmetros próprios do provedor, somados ao corpo do `/chat/completions` */
  extraBody: Record<string, unknown>
}
export type EmbedConfig = {
  baseUrl: string
  apiKey: string | null
  model: string
  dimensions: number
}

const clean = (value: string | undefined) => {
  const v = value?.trim()
  return v ? v : null
}

/** `https://api.deepseek.com/v1/` e `https://api.deepseek.com/v1` valem o mesmo. */
const trimSlash = (url: string) => url.replace(/\/+$/, '')

// o adaptador não passa ferramentas ao modelo (isolamento entre cursos), e a configuração
// também não pode abrir essa porta
const TOOL_KEYS = ['tools', 'tool_choice', 'functions', 'function_call']

/** `TUTOR_LLM_EXTRA_BODY`: objeto JSON. Inválido lança, como `TUTOR_EMBED_DIM`. */
function extraBody(raw: string | null): Record<string, unknown> {
  if (!raw) return {}
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    parsed = null
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('TUTOR_LLM_EXTRA_BODY inválida: esperava um objeto JSON')
  }
  return Object.fromEntries(
    Object.entries(parsed).filter(([key]) => !TOOL_KEYS.includes(key)),
  )
}

/** `null` = sem provedor de chat configurado (o chamador devolve `no-provider`). */
export function llmConfig(): LlmConfig | null {
  const baseUrl = clean(process.env['TUTOR_LLM_BASE_URL'])
  const model = clean(process.env['TUTOR_LLM_MODEL'])
  if (!baseUrl || !model) return null
  return {
    baseUrl: trimSlash(baseUrl),
    // `DEEPSEEK_API_KEY` é o nome que o `.env.local` usa hoje; `TUTOR_LLM_API_KEY` vale
    // para qualquer outro provedor (LLM local, vLLM...) e ganha se as duas existirem
    apiKey: clean(process.env['TUTOR_LLM_API_KEY']) ?? clean(process.env['DEEPSEEK_API_KEY']),
    model,
    extraBody: extraBody(clean(process.env['TUTOR_LLM_EXTRA_BODY'])),
  }
}

/** `null` = sem provedor de embeddings configurado. */
export function embedConfig(): EmbedConfig | null {
  const baseUrl = clean(process.env['TUTOR_EMBED_BASE_URL'])
  const model = clean(process.env['TUTOR_EMBED_MODEL'])
  if (!baseUrl || !model) return null
  const dimensions = Number(clean(process.env['TUTOR_EMBED_DIM']) ?? 1024)
  if (!Number.isInteger(dimensions) || dimensions <= 0) {
    throw new Error(`TUTOR_EMBED_DIM inválida: "${process.env['TUTOR_EMBED_DIM']}"`)
  }
  return {
    baseUrl: trimSlash(baseUrl),
    apiKey: clean(process.env['TUTOR_EMBED_API_KEY']),
    model,
    dimensions,
  }
}

export const authHeaders = (apiKey: string | null): Record<string, string> =>
  apiKey ? { Authorization: `Bearer ${apiKey}` } : {}
