// Parser de Server-Sent Events — puro, sem rede, testável com strings.
//
// O corpo de uma resposta em stream chega em pedaços que **não respeitam fronteira de
// evento**: um `data: {...}` pode vir partido no meio de uma linha, e dois eventos podem
// vir no mesmo pedaço. O parser guarda o resto incompleto até o próximo pedaço.

/**
 * Devolve o `data` de cada evento, na ordem. Ignora linhas de comentário (`: ping`),
 * campos que não são `data` (`event:`, `id:`, `retry:`) e aceita `\n`, `\r\n` e `\r`.
 * Um evento com várias linhas `data:` vira um texto só, unidas por `\n` (como manda a spec).
 *
 * Não interpreta `[DONE]` — é convenção da OpenAI, não do SSE; quem consome decide.
 */
export async function* parseSse(
  chunks: AsyncIterable<Uint8Array | string>,
): AsyncGenerator<string> {
  const decoder = new TextDecoder()
  let buffer = ''
  let data: string[] = []

  // processa uma linha já inteira; devolve o evento quando a linha em branco o fecha
  const line = (raw: string): string | null => {
    if (raw === '') {
      if (data.length === 0) return null
      const event = data.join('\n')
      data = []
      return event
    }
    if (raw.startsWith(':')) return null
    const colon = raw.indexOf(':')
    const field = colon === -1 ? raw : raw.slice(0, colon)
    if (field !== 'data') return null
    let value = colon === -1 ? '' : raw.slice(colon + 1)
    if (value.startsWith(' ')) value = value.slice(1)
    data.push(value)
    return null
  }

  for await (const chunk of chunks) {
    buffer += typeof chunk === 'string' ? chunk : decoder.decode(chunk, { stream: true })
    let start = 0
    for (let i = 0; i < buffer.length; i++) {
      const c = buffer[i]
      if (c !== '\n' && c !== '\r') continue
      // um `\r` solto no fim do pedaço pode ser a metade de um `\r\n`: espera o próximo
      if (c === '\r' && i === buffer.length - 1) break
      const event = line(buffer.slice(start, i))
      if (event !== null) yield event
      if (c === '\r' && buffer[i + 1] === '\n') i++
      start = i + 1
    }
    buffer = buffer.slice(start)
  }

  // fim do corpo: o último evento pode não ter linha em branco depois
  if (buffer !== '') line(buffer.replace(/\r$/, ''))
  if (data.length > 0) yield data.join('\n')
}
