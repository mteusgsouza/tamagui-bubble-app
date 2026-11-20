// Parser dos eventos do tutor — **puro**.
//
// O servidor manda frames `data: {json}\n\n`. Um frame pode chegar partido entre dois
// pedaços do corpo (ou dois frames colados num pedaço só), então o parser guarda o resto
// incompleto entre chamadas. Frame que não é JSON é ignorado (comentário `:` de keep-alive,
// por exemplo) em vez de derrubar a conversa.

import type { TutorEvent } from '~/server/tutor/chat'

export type { TutorEvent }

export function createSseParser(onEvent: (event: TutorEvent) => void) {
  let rest = ''

  const frame = (raw: string) => {
    const data = raw
      .split('\n')
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).replace(/^ /, ''))
      .join('\n')
    if (!data) return
    try {
      onEvent(JSON.parse(data) as TutorEvent)
    } catch {
      // frame que não é JSON: ignora
    }
  }

  return {
    push(chunk: string) {
      rest += chunk.replace(/\r\n/g, '\n')
      let at: number
      while ((at = rest.indexOf('\n\n')) >= 0) {
        frame(rest.slice(0, at))
        rest = rest.slice(at + 2)
      }
    },
    /** o corpo acabou: um último frame sem a linha em branco ainda vale */
    end() {
      if (rest.trim()) frame(rest)
      rest = ''
    },
  }
}
