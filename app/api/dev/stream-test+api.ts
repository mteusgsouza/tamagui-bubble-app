// GET /api/dev/stream-test — só em desenvolvimento. Um evento SSE por segundo.
//
// Existe para provar, antes da Fase 25, que **One + Caddy + navegador** entregam a
// resposta aos poucos e não tudo no fim. Se o One acumular o corpo, o chat do tutor teria
// que ser JSON sem stream (plano B da Fase 25) — melhor saber agora.
//
//   web:    abra http://localhost:8081/api/dev/stream-test e veja os eventos chegarem
//   curl:   curl -N http://localhost:8081/api/dev/stream-test   (um por segundo)
//   nativo: o cliente lê com `fetch` do `expo/fetch` (corpo como stream no SDK 55)
//
// Fora de `development` a rota responde 404: ela não tem o que fazer em produção.

import type { Endpoint } from 'one'

const EVENTS = 8

export const GET: Endpoint = (request) => {
  if (process.env.NODE_ENV !== 'development') {
    return Response.json({ error: 'Não encontrado.', code: 'not-found' }, { status: 404 })
  }

  const encoder = new TextEncoder()
  let timer: ReturnType<typeof setInterval> | undefined

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let n = 0
      const send = () => {
        n += 1
        const at = new Date().toISOString()
        controller.enqueue(encoder.encode(`data: ${JSON.stringify({ n, at })}\n\n`))
        if (n >= EVENTS) {
          controller.enqueue(encoder.encode('data: [DONE]\n\n'))
          clearInterval(timer)
          controller.close()
        }
      }
      send() // o primeiro sai já: se ele também demora, o acúmulo está antes do corpo
      timer = setInterval(send, 1000)
    },
    cancel() {
      clearInterval(timer)
    },
  })

  // o aluno fechou a aba: para o relógio
  request.signal.addEventListener('abort', () => clearInterval(timer))

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      // `no-transform` impede proxy de comprimir/reempacotar; o resto, de reter
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      // nginx e afins só respeitam este cabeçalho; o Caddy dá flush sozinho em event-stream
      'X-Accel-Buffering': 'no',
    },
  })
}
