// Embeddings do tutor, por `fetch` puro: `POST {TUTOR_EMBED_BASE_URL}/embeddings`.
//
// Hoje é o Ollama com `bge-m3` (1024 dimensões, multilíngue); a DeepSeek não tem API de
// embeddings, por isso esta ponta é separada da do chat.

import { TUTOR_EMBED_DIMENSIONS } from '~/database/schema-private'

import { authHeaders, embedConfig } from './config'

export type EmbedResult =
  | { ok: true; vectors: number[][]; model: string }
  | { ok: false; reason: 'no-provider' | 'failed'; status?: number }

export const embedConfigured = () => embedConfig() !== null

/** Textos por requisição. O Ollama aceita lote; lotes pequenos evitam estourar o contexto. */
export const EMBED_BATCH_SIZE = 32

type EmbeddingsResponse = { data?: { index?: number; embedding?: number[] }[] }

/**
 * Um vetor por texto, **na mesma ordem** da entrada.
 *
 * 🔴 **Dimensão errada lança, não devolve `{ ok: false }`.** Não é falha de rede: é
 * configuração incoerente (`TUTOR_EMBED_DIM` ou o modelo não bate com `vector(1024)` da
 * tabela), e gravar vetor de outro tamanho ou com outro modelo corrompe a busca em silêncio.
 * Falhar alto, já na primeira chamada, é o que impede isso.
 */
export async function embed(texts: string[], signal?: AbortSignal): Promise<EmbedResult> {
  const config = embedConfig()
  if (!config) return { ok: false, reason: 'no-provider' }
  if (config.dimensions !== TUTOR_EMBED_DIMENSIONS) {
    throw new Error(
      `TUTOR_EMBED_DIM=${config.dimensions}, mas a coluna tutorChunk.embedding é vector(${TUTOR_EMBED_DIMENSIONS}). ` +
        'Outra dimensão exige migration da coluna.',
    )
  }
  if (texts.length === 0) return { ok: true, vectors: [], model: config.model }

  const vectors: number[][] = []
  for (let from = 0; from < texts.length; from += EMBED_BATCH_SIZE) {
    const batch = texts.slice(from, from + EMBED_BATCH_SIZE)
    let json: EmbeddingsResponse
    try {
      const res = await fetch(`${config.baseUrl}/embeddings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders(config.apiKey) },
        signal,
        body: JSON.stringify({ model: config.model, input: batch }),
      })
      if (!res.ok) {
        console.error(`[tutor-embed] provedor recusou (${res.status})`)
        return { ok: false, reason: 'failed', status: res.status }
      }
      json = (await res.json()) as EmbeddingsResponse
    } catch (error) {
      if (!(error instanceof Error && error.name === 'AbortError')) {
        console.error('[tutor-embed] falhou', error instanceof Error ? error.message : error)
      }
      return { ok: false, reason: 'failed' }
    }

    // a spec manda `index`; sem ele, vale a ordem em que vieram
    const rows = (json.data ?? [])
      .map((row, i) => ({ index: row.index ?? i, embedding: row.embedding }))
      .sort((a, b) => a.index - b.index)
    if (rows.length !== batch.length) {
      throw new Error(`embeddings: pedi ${batch.length} vetor(es) e vieram ${rows.length}`)
    }
    for (const row of rows) {
      if (!row.embedding || row.embedding.length !== config.dimensions) {
        throw new Error(
          `embeddings: o modelo "${config.model}" devolveu ${row.embedding?.length ?? 0} dimensões, esperava ${config.dimensions}`,
        )
      }
      vectors.push(row.embedding)
    }
  }
  return { ok: true, vectors, model: config.model }
}
