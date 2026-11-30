import { Link } from 'one'
import { useEffect, useMemo, useRef, useState } from 'react'
import { isWeb, SizableText, Spinner, useMedia, XStack, YStack } from 'tamagui'

import * as api from '~/data/client/api'
import { useTutorMaterials, useTutorThreads } from '~/data/client/hooks'
import { TUTOR_MESSAGES } from '~/data/client/messages'
import { BOTTOM_BAR_HEIGHT } from '~/constants/navigation'
import { ApiError } from '~/helpers/apiFetch'
import { apiMessage } from '~/helpers/apiMessage'
import { dateTimeAbsolute } from '~/features/feed/formatDate'
import { Button } from '~/interface/buttons/Button'
import { Pressable } from '~/interface/buttons/Pressable'
import { TextArea } from '~/interface/forms/TextArea'

import { MessageBubble } from './MessageBubble'
import { TutorComposer } from './TutorComposer'
import { useTutorChat } from './useTutorChat'

import type { Reference } from '~/server/tutor/retrieve'
import type { Course } from '~/features/courses/types'

type Mode = 'ask' | 'summary' | 'refs'

const MODES: { id: Mode; label: string }[] = [
  { id: 'ask', label: 'Perguntar' },
  { id: 'summary', label: 'Resumir' },
  { id: 'refs', label: 'Referências' },
]

const SUGGESTIONS = [
  'Quais são os pontos principais deste curso?',
  'Explique com outras palavras o que a aula atual ensina.',
]

type Props = {
  course: Course
  /** aula de onde o aluno veio — vira contexto da busca e atalho de resumo */
  lessonId: string | null
  /** aba com que abre (a aula oferece "Resumir esta aula") */
  initialMode?: Mode
}

/** O tutor do curso: conversa, resumo, referências e as conversas anteriores. */
export const TutorPanel = ({ course, lessonId: initialLesson, initialMode = 'ask' }: Props) => {
  const media = useMedia()
  const [mode, setMode] = useState<Mode>(initialMode)
  const [lessonId, setLessonId] = useState<string | null>(initialLesson)
  const [showThreads, setShowThreads] = useState(false)
  const chat = useTutorChat(course.id, lessonId)
  const endRef = useRef<any>(null)

  const lessons = useMemo(
    () => [...(course.lessons ?? [])].filter((l) => l.published !== false).sort((a, b) => a.order - b.order),
    [course.lessons],
  )
  const contextLesson = lessons.find((l) => l.id === lessonId) ?? null

  // a resposta cresce: acompanha o fim da conversa (web — no nativo o ScrollView da tela cuida)
  const last = chat.items[chat.items.length - 1]
  useEffect(() => {
    if (isWeb) endRef.current?.scrollIntoView?.({ block: 'end' })
  }, [chat.items.length, last?.content.length])

  const pinned = isWeb && !media.md

  return (
    // 🔴 sem `flex={1}`: com base zero o painel fica da altura da janela, o conteúdo
    // transborda e o compositor `sticky` (preso ao pai) para no meio da conversa
    <YStack grow={1} shrink={0} gap="$3" data-testid="tutor-panel">
      <XStack gap="$2" items="center">
        <XStack flex={1} gap="$1.5">
          {MODES.map((m) => (
            <Pressable
              key={m.id}
              onPress={() => setMode(m.id)}
              role="tab"
              aria-selected={mode === m.id}
              data-testid={`tutor-mode-${m.id}`}
            >
              <YStack
                px="$3"
                py="$1.5"
                rounded="$10"
                bg={mode === m.id ? '$accent9' : '$color2'}
                borderWidth={1}
                borderColor={mode === m.id ? '$accent9' : '$borderColor'}
              >
                <SizableText
                  size="$2"
                  fontWeight="600"
                  color={mode === m.id ? '$accentColor' : '$color11'}
                >
                  {m.label}
                </SizableText>
              </YStack>
            </Pressable>
          ))}
        </XStack>
        <Pressable onPress={() => setShowThreads((v) => !v)} role="button" data-testid="tutor-threads-toggle">
          <SizableText size="$2" fontWeight="600" color="$accent11">
            Conversas
          </SizableText>
        </Pressable>
      </XStack>

      {contextLesson ? (
        <XStack gap="$2" items="center" px="$3" py="$2" rounded="$4" bg="$accent2" borderWidth={1} borderColor="$accent7">
          <SizableText size="$2" color="$color11" flex={1} numberOfLines={1}>
            Sobre a aula: {contextLesson.title}
          </SizableText>
          <Pressable onPress={() => setLessonId(null)} role="button" aria-label="Tirar o contexto da aula">
            <SizableText size="$2" fontWeight="700" color="$accent11">
              ×
            </SizableText>
          </Pressable>
        </XStack>
      ) : null}

      {showThreads ? (
        <ThreadList
          courseId={course.id}
          currentId={chat.threadId}
          onNew={() => {
            chat.reset()
            setShowThreads(false)
            setMode('ask')
          }}
          onOpen={async (id) => {
            await chat.open(id)
            setShowThreads(false)
            setMode('ask')
          }}
          onDeleted={(id) => {
            if (id === chat.threadId) chat.reset()
          }}
        />
      ) : null}

      {mode === 'summary' ? (
        <SummaryPicker
          courseId={course.id}
          lessons={lessons.map((l) => ({ id: l.id, title: l.title }))}
          highlightLessonId={lessonId}
          disabled={chat.streaming}
          onPick={(target, label) => {
            setMode('ask')
            void chat.send({ mode: 'summary', target, label: `Resumir: ${label}` })
          }}
        />
      ) : null}

      {mode === 'refs' ? <References courseId={course.id} lessonId={lessonId} courseSlug={course.slug} /> : null}

      {mode === 'ask' ? (
        <>
          <YStack gap="$3" grow={1} shrink={0} data-testid="tutor-messages">
            {chat.items.length === 0 ? (
              <YStack gap="$2" py="$4">
                <SizableText size="$5" fontWeight="700">
                  Pergunte ao tutor
                </SizableText>
                <SizableText size="$3" color="$color10" lineHeight={22}>
                  Ele responde só com o material deste curso — aulas e documentos — e mostra de
                  onde tirou cada resposta.
                </SizableText>
                {SUGGESTIONS.map((s) => (
                  <Pressable key={s} onPress={() => void chat.send({ mode: 'chat', message: s })} role="button">
                    <YStack px="$3" py="$2.5" rounded="$4" borderWidth={1} borderColor="$borderColor">
                      <SizableText size="$3" color="$color11">
                        {s}
                      </SizableText>
                    </YStack>
                  </Pressable>
                ))}
              </YStack>
            ) : (
              chat.items.map((item) => <MessageBubble key={item.key} item={item} courseSlug={course.slug} />)
            )}

            {chat.items.at(-1)?.noAnswer ? (
              <SizableText size="$2" color="$color10" data-testid="tutor-no-answer-hint">
                Dica: use as palavras do material, ou abra "Referências" para ver o que existe sobre o assunto.
              </SizableText>
            ) : null}

            {chat.error ? (
              <YStack gap="$1.5" p="$3" rounded="$4" bg="$red2" borderWidth={1} borderColor="$red7" data-testid="tutor-error">
                <SizableText size="$3" color="$red11">
                  {chat.error.message}
                </SizableText>
                {chat.error.code === 'needs-tutor-plan' ? (
                  <Link href="/assinar">
                    <SizableText size="$3" fontWeight="700" color="$accent11">
                      Ver planos
                    </SizableText>
                  </Link>
                ) : null}
              </YStack>
            ) : null}
            <YStack ref={endRef} height={1} />
          </YStack>

          <YStack
            gap="$1"
            bg="$background"
            pt="$2"
            pb="$2"
            z={40}
            $platform-web={{
              position: 'sticky',
              bottom: pinned ? (`calc(${BOTTOM_BAR_HEIGHT}px + env(safe-area-inset-bottom))` as any) : 0,
            }}
          >
            <TutorComposer
              streaming={chat.streaming}
              restore={chat.restore}
              onSend={(message) => void chat.send({ mode: 'chat', message })}
              onStop={chat.stop}
            />
          </YStack>
        </>
      ) : null}
    </YStack>
  )
}

// --- conversas anteriores ---

const ThreadList = ({
  courseId,
  currentId,
  onNew,
  onOpen,
  onDeleted,
}: {
  courseId: string
  currentId: string | null
  onNew: () => void
  onOpen: (id: string) => void
  onDeleted: (id: string) => void
}) => {
  const { data, isPending, refetch } = useTutorThreads(courseId)
  const [busy, setBusy] = useState<string | null>(null)

  const remove = async (id: string) => {
    setBusy(id)
    try {
      await api.deleteTutorThread(courseId, id)
      onDeleted(id)
      await refetch()
    } finally {
      setBusy(null)
    }
  }

  return (
    <YStack gap="$2" p="$3" rounded="$4" borderWidth={1} borderColor="$borderColor" bg="$color2" data-testid="tutor-thread-list">
      <Button size="$3" variant="outlined" onPress={onNew} self="flex-start" data-testid="tutor-new-thread">
        Nova conversa
      </Button>
      {isPending ? (
        <Spinner size="small" color="$accent9" />
      ) : !data?.threads.length ? (
        <SizableText size="$2" color="$color10">
          Nenhuma conversa ainda.
        </SizableText>
      ) : (
        data.threads.map((t) => (
          <XStack key={t.id} gap="$2" items="center">
            <Pressable onPress={() => onOpen(t.id)} role="button" style={{ flex: 1 }}>
              <SizableText
                size="$3"
                numberOfLines={1}
                fontWeight={t.id === currentId ? '700' : '400'}
                color={t.id === currentId ? '$accent11' : '$color12'}
              >
                {t.title}
              </SizableText>
              {/* `updatedAt` acompanha a última mensagem da conversa */}
              {t.updatedAt ? (
                <SizableText size="$1" color="$color9" data-testid="tutor-thread-time">
                  {dateTimeAbsolute(t.updatedAt)}
                </SizableText>
              ) : null}
            </Pressable>
            <Pressable onPress={() => void remove(t.id)} disabled={busy === t.id} role="button" aria-label="Apagar conversa">
              <SizableText size="$2" color="$color9">
                {busy === t.id ? '…' : 'Apagar'}
              </SizableText>
            </Pressable>
          </XStack>
        ))
      )}
    </YStack>
  )
}

// --- resumir ---

const SummaryPicker = ({
  courseId,
  lessons,
  highlightLessonId,
  disabled,
  onPick,
}: {
  courseId: string
  lessons: { id: string; title: string }[]
  highlightLessonId: string | null
  disabled: boolean
  onPick: (target: { type: 'lesson' | 'document'; id: string }, label: string) => void
}) => {
  const { data, isPending } = useTutorMaterials(courseId)
  const ordered = highlightLessonId
    ? [...lessons].sort((a, b) => Number(b.id === highlightLessonId) - Number(a.id === highlightLessonId))
    : lessons

  const row = (key: string, title: string, onPress: () => void, highlight = false) => (
    <Pressable key={key} onPress={onPress} disabled={disabled} role="button" data-testid={`summary-${key}`}>
      <YStack
        px="$3"
        py="$2.5"
        rounded="$4"
        borderWidth={1}
        borderColor={highlight ? '$accent7' : '$borderColor'}
        bg={highlight ? '$accent2' : 'transparent'}
        opacity={disabled ? 0.5 : 1}
      >
        <SizableText size="$3" fontWeight={highlight ? '700' : '500'}>
          {highlight ? `Resumir esta aula — ${title}` : title}
        </SizableText>
      </YStack>
    </Pressable>
  )

  return (
    <YStack gap="$2" data-testid="tutor-summary">
      <SizableText size="$2" fontWeight="700" color="$color10">
        AULAS
      </SizableText>
      {ordered.length === 0 ? (
        <SizableText size="$2" color="$color10">
          Este curso ainda não tem aulas.
        </SizableText>
      ) : (
        ordered.map((l) =>
          row(`lesson-${l.id}`, l.title, () => onPick({ type: 'lesson', id: l.id }, l.title), l.id === highlightLessonId),
        )
      )}
      <SizableText size="$2" fontWeight="700" color="$color10" pt="$2">
        DOCUMENTOS
      </SizableText>
      {isPending ? (
        <Spinner size="small" color="$accent9" />
      ) : !data?.materials.length ? (
        <SizableText size="$2" color="$color10">
          O criador ainda não enviou documentos.
        </SizableText>
      ) : (
        data.materials.map((m) => row(`doc-${m.id}`, m.title, () => onPick({ type: 'document', id: m.id }, m.title)))
      )}
    </YStack>
  )
}

// --- referências ---

const References = ({
  courseId,
  lessonId,
  courseSlug,
}: {
  courseId: string
  lessonId: string | null
  courseSlug: string
}) => {
  const [q, setQ] = useState('')
  const [state, setState] = useState<
    | { status: 'idle' }
    | { status: 'loading' }
    | { status: 'done'; query: string; references: Reference[]; degraded: boolean }
    | { status: 'error'; message: string }
  >({ status: 'idle' })

  const search = async () => {
    const query = q.trim()
    if (!query) return
    setState({ status: 'loading' })
    try {
      const res = await api.searchTutor({ courseId, q: query, lessonId })
      setState({ status: 'done', query, references: res.references, degraded: res.degraded })
    } catch (err) {
      setState({
        status: 'error',
        message: apiMessage(err, TUTOR_MESSAGES),
      })
      if (!(err instanceof ApiError)) console.warn('[tutor] busca falhou', err)
    }
  }

  return (
    <YStack gap="$3" data-testid="tutor-refs">
      <SizableText size="$3" color="$color10" lineHeight={22}>
        Procure um assunto e veja em quais aulas e documentos ele aparece — sem conversa.
      </SizableText>
      <XStack gap="$2" items="center">
        <TextArea
          flex={1}
          rows={1}
          size="$3"
          value={q}
          onChangeText={setQ}
          placeholder="Ex.: ancoragem de preço"
          data-testid="tutor-refs-input"
        />
        <Button size="$3" variant="accent" onPress={() => void search()} disabled={!q.trim() || state.status === 'loading'} data-testid="tutor-refs-search">
          Buscar
        </Button>
      </XStack>

      {state.status === 'loading' ? <Spinner size="small" color="$accent9" /> : null}
      {state.status === 'error' ? (
        <SizableText size="$3" color="$red10">
          {state.message}
        </SizableText>
      ) : null}
      {state.status === 'done' ? (
        state.references.length === 0 ? (
          <SizableText size="$3" color="$color10" data-testid="tutor-refs-empty">
            Nada sobre "{state.query}" no material do curso.
          </SizableText>
        ) : (
          <YStack gap="$2">
            {state.references.map((r, i) => (
              <YStack key={`${r.documentId}-${i}`} gap="$1" px="$3" py="$2.5" rounded="$4" borderWidth={1} borderColor="$borderColor" data-testid="tutor-ref">
                <SizableText size="$3" fontWeight="600">
                  {r.page != null ? `${r.title} · p. ${r.page}` : r.lessonId ? `Aula: ${r.title}` : r.title}
                </SizableText>
                <SizableText size="$2" color="$color11" lineHeight={20}>
                  {r.snippet}
                </SizableText>
                {r.lessonId ? (
                  <Link href={`/home/courses/${courseSlug}/${r.lessonId}`}>
                    <SizableText size="$2" fontWeight="600" color="$accent11">
                      Abrir a aula
                    </SizableText>
                  </Link>
                ) : null}
              </YStack>
            ))}
          </YStack>
        )
      ) : null}
    </YStack>
  )
}
