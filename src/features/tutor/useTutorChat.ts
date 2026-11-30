// O estado de uma conversa com o tutor: mensagens, o stream em andamento e o erro.
//
// A resposta em curso vive em estado **local** (cresce a cada `delta`); ao `done` a lista de
// conversas é invalidada. Sair da tela aborta o stream — o servidor para de pedir tokens ao
// LLM quando o cliente desconecta.
//
// Erro antes do stream (403, 429...) ou evento `error` sem texto nenhum devolve a pergunta
// em `restore`, para o compositor repor o que o aluno escreveu em vez de perdê-lo.

import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useRef, useState } from 'react'

import * as api from '~/data/client/api'
import { useKeys } from '~/data/client/hooks'
import { TUTOR_MESSAGES } from '~/data/client/messages'
import { ApiError } from '~/helpers/apiFetch'
import { apiStreamPost } from '~/helpers/apiStream'
import { apiMessage } from '~/helpers/apiMessage'

import type { TutorCitation } from '~/database/schema-public'

export type ChatItem = {
  key: string
  role: 'user' | 'assistant'
  mode: 'chat' | 'summary'
  content: string
  citations: TutorCitation[]
  /** epoch ms (UTC): da conversa carregada vem do servidor; no stream, é a hora do envio */
  createdAt: number | null
  /** o texto ainda está chegando */
  streaming?: boolean
  /** resposta pronta "não encontrei no material" (o LLM não foi chamado) */
  noAnswer?: boolean
}

export type SendArgs =
  | { mode: 'chat'; message: string }
  | {
      mode: 'summary'
      target: { type: 'lesson' | 'document'; id: string }
      /** o que aparece como a "pergunta" do aluno */
      label: string
    }

export type TutorError = { code: string; message: string }

const STOPPED_REPLY = 'Resposta interrompida.'

let seq = 0
const nextKey = () => `local-${(seq += 1)}`

export function useTutorChat(courseId: string, lessonId: string | null) {
  const client = useQueryClient()
  const { keys } = useKeys()

  const [items, setItems] = useState<ChatItem[]>([])
  const [threadId, setThreadId] = useState<string | null>(null)
  const [streaming, setStreaming] = useState(false)
  const [error, setError] = useState<TutorError | null>(null)
  const [restore, setRestore] = useState<{ text: string; nonce: number } | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const threadRef = useRef<string | null>(null)
  threadRef.current = threadId

  // sair da tela (ou trocar de curso) para o stream
  useEffect(() => () => abortRef.current?.abort(), [courseId])

  const invalidateThreads = useCallback(
    () => client.invalidateQueries({ queryKey: keys.tutor.threads(courseId) }),
    [client, keys, courseId],
  )

  const send = useCallback(
    async (args: SendArgs) => {
      if (abortRef.current && streaming) return
      const abort = new AbortController()
      abortRef.current = abort

      const question = args.mode === 'chat' ? args.message : args.label
      const userKey = nextKey()
      const replyKey = nextKey()
      setError(null)
      setStreaming(true)
      const sentAt = Date.now()
      setItems((list) => [
        ...list,
        {
          key: userKey,
          role: 'user',
          mode: args.mode,
          content: question,
          citations: [],
          createdAt: sentAt,
        },
        {
          key: replyKey,
          role: 'assistant',
          mode: args.mode,
          content: '',
          citations: [],
          createdAt: sentAt,
          streaming: true,
        },
      ])

      const patchReply = (patch: Partial<ChatItem>) =>
        setItems((list) =>
          list.map((item) => (item.key === replyKey ? { ...item, ...patch } : item)),
        )
      const dropTurn = () =>
        setItems((list) => list.filter((item) => item.key !== userKey && item.key !== replyKey))
      let text = ''
      let failed = false

      try {
        await apiStreamPost(
          tutorMessagesPath(courseId),
          {
            threadId: threadRef.current ?? undefined,
            mode: args.mode,
            ...(args.mode === 'chat' ? { message: args.message } : { target: args.target }),
            lessonId: lessonId ?? undefined,
          },
          {
            signal: abort.signal,
            onEvent: (event) => {
              switch (event.type) {
                case 'meta':
                  setThreadId(event.threadId)
                  threadRef.current = event.threadId
                  break
                case 'delta':
                  text += event.text
                  patchReply({ content: text })
                  break
                case 'citations':
                  patchReply({ citations: event.citations })
                  break
                case 'done':
                  patchReply({ streaming: false, noAnswer: event.noAnswer })
                  break
                case 'error':
                  failed = true
                  setError({ code: event.code, message: event.message })
                  break
              }
            },
          },
        )
        if (abort.signal.aborted) {
          // "Parar": fica o que já saiu; sem nada, diz que parou em vez de um balão vazio
          patchReply({ streaming: false, ...(text ? {} : { content: STOPPED_REPLY }) })
        } else if (failed) {
          if (text) patchReply({ streaming: false })
          else {
            dropTurn()
            setRestore({ text: question, nonce: Date.now() })
          }
        } else {
          patchReply({ streaming: false })
        }
      } catch (err) {
        // parar antes de o servidor responder também cai aqui (`AbortError`): não é falha
        if (abort.signal.aborted) {
          patchReply({ streaming: false, ...(text ? {} : { content: STOPPED_REPLY }) })
          return
        }
        // erro antes do stream: a pergunta volta para o compositor
        dropTurn()
        setRestore({ text: question, nonce: Date.now() })
        const code = err instanceof ApiError ? err.code : 'internal'
        setError({ code, message: apiMessage(err, TUTOR_MESSAGES) })
        // acesso mudou (matrícula revogada, plano vencido): o curso na tela tem de saber
        // A tela lê `keys.course(slug)`, que NÃO é prefixado por `keys.courses()` ('course' ≠
        // 'courses'): invalidar só a lista deixava a tela com o estado velho.
        if (err instanceof ApiError && err.status === 403) {
          void client.invalidateQueries({ queryKey: keys.courses() })
          void client.invalidateQueries({ queryKey: [...keys.root, 'course'] })
        }
      } finally {
        if (abortRef.current === abort) abortRef.current = null
        setStreaming(false)
        void invalidateThreads()
      }
    },
    [client, courseId, invalidateThreads, keys, lessonId, streaming],
  )

  const stop = useCallback(() => abortRef.current?.abort(), [])

  const reset = useCallback(() => {
    abortRef.current?.abort()
    setItems([])
    setThreadId(null)
    threadRef.current = null
    setError(null)
  }, [])

  const open = useCallback(
    async (id: string) => {
      abortRef.current?.abort()
      setError(null)
      try {
        const { messages } = await api.getTutorThread(courseId, id)
        setItems(
          messages.map((m) => ({
            key: m.id,
            role: m.role,
            mode: m.mode,
            content: m.content,
            citations: m.citations,
            createdAt: m.createdAt,
          })),
        )
        setThreadId(id)
        threadRef.current = id
      } catch (err) {
        setError({
          code: err instanceof ApiError ? err.code : 'internal',
          message: apiMessage(err, TUTOR_MESSAGES),
        })
      }
    },
    [courseId],
  )

  return { items, threadId, streaming, error, restore, send, stop, reset, open }
}

const tutorMessagesPath = (courseId: string) =>
  `/tutor/${encodeURIComponent(courseId)}/messages`
