import { Link } from 'one'
import { memo, useMemo, useState } from 'react'
import { SizableText, Spinner, XStack, YStack } from 'tamagui'

import { dateTimeAbsolute } from '~/features/feed/formatDate'
import { Pressable } from '~/interface/buttons/Pressable'

import { plainText, splitCitations } from './citationText'

import type { TutorCitation } from '~/database/schema-public'
import type { ChatItem } from './useTutorChat'

type Props = {
  item: ChatItem
  courseSlug: string
}

/**
 * Uma mensagem. A do tutor mostra os `[n]` como marcadores tocáveis (só os que têm fonte) e,
 * abaixo, **todas** as fontes consultadas — as citadas em destaque —, porque modelo pequeno
 * cita mal e a pessoa tem direito de ver de onde veio a resposta.
 */
export const MessageBubble = memo(({ item, courseSlug }: Props) => {
  const [open, setOpen] = useState<number | null>(null)
  const known = useMemo(() => new Set(item.citations.map((c) => c.n)), [item.citations])
  const segments = useMemo(
    () => splitCitations(plainText(item.content), known),
    [item.content, known],
  )

  // data e hora absolutas: é o que diz se a resposta veio antes ou depois de o material mudar
  const when = dateTimeAbsolute(item.createdAt)
  const stamp = when ? (
    <SizableText size="$1" color="$color9" data-testid="tutor-message-time">
      {when}
    </SizableText>
  ) : null

  if (item.role === 'user') {
    return (
      <YStack items="flex-end" gap="$1" data-testid="tutor-user-message">
        <YStack
          maxW="85%"
          px="$3.5"
          py="$2.5"
          rounded="$6"
          bg="$accent9"
          borderBottomRightRadius="$2"
        >
          <SizableText size="$4" color="$accentColor" selectable>
            {item.content}
          </SizableText>
        </YStack>
        {stamp}
      </YStack>
    )
  }

  return (
    <YStack gap="$2" maxW="95%" data-testid="tutor-reply">
      <YStack
        px="$3.5"
        py="$3"
        rounded="$6"
        bg="$color2"
        borderWidth={1}
        borderColor="$borderColor"
        borderBottomLeftRadius="$2"
      >
        {item.content === '' && item.streaming ? (
          <XStack gap="$2" items="center">
            <Spinner size="small" color="$accent9" />
            <SizableText size="$3" color="$color10">
              Procurando no material do curso…
            </SizableText>
          </XStack>
        ) : (
          <SizableText size="$4" lineHeight={24} selectable>
            {segments.map((segment, index) =>
              segment.type === 'text' ? (
                segment.text
              ) : (
                <SizableText
                  key={index}
                  size="$3"
                  fontWeight="700"
                  color="$accent11"
                  cursor="pointer"
                  onPress={() => setOpen(open === segment.n ? null : segment.n)}
                  data-testid={`cite-${segment.n}`}
                >
                  {segment.raw}
                </SizableText>
              ),
            )}
            {item.streaming ? '▍' : ''}
          </SizableText>
        )}
      </YStack>
      {stamp}

      {!item.streaming && item.citations.length > 0 ? (
        <YStack gap="$1.5" data-testid="tutor-sources">
          <SizableText size="$1" fontWeight="700" color="$color10">
            {item.mode === 'summary' ? 'MATERIAL RESUMIDO' : 'FONTES CONSULTADAS'}
          </SizableText>
          {item.citations.map((citation) => (
            <SourceRow
              key={citation.n}
              citation={citation}
              courseSlug={courseSlug}
              expanded={open === citation.n}
              onToggle={() => setOpen(open === citation.n ? null : citation.n)}
            />
          ))}
        </YStack>
      ) : null}
    </YStack>
  )
})

const sourceLabel = (c: TutorCitation) =>
  c.page != null ? `${c.title} · p. ${c.page}` : c.lessonId ? `Aula: ${c.title}` : c.title

const SourceRow = ({
  citation,
  courseSlug,
  expanded,
  onToggle,
}: {
  citation: TutorCitation
  courseSlug: string
  expanded: boolean
  onToggle: () => void
}) => (
  <YStack
    gap="$1"
    px="$3"
    py="$2"
    rounded="$4"
    borderWidth={1}
    borderColor={citation.cited ? '$accent7' : '$borderColor'}
    bg={citation.cited ? '$accent2' : 'transparent'}
    data-testid={`source-${citation.n}`}
  >
    <Pressable onPress={onToggle} role="button" aria-expanded={expanded}>
      <XStack gap="$2" items="center">
        <SizableText size="$2" fontWeight="700" color="$accent11">
          [{citation.n}]
        </SizableText>
        <SizableText size="$2" fontWeight="600" flex={1} numberOfLines={expanded ? undefined : 1}>
          {sourceLabel(citation)}
        </SizableText>
        {citation.cited ? null : (
          <SizableText size="$1" color="$color9">
            não citada
          </SizableText>
        )}
      </XStack>
    </Pressable>
    {expanded ? (
      <YStack gap="$1.5">
        <SizableText size="$2" color="$color11" lineHeight={20}>
          {citation.snippet}
        </SizableText>
        {citation.lessonId ? (
          <Link href={`/home/courses/${courseSlug}/${citation.lessonId}`} data-testid="source-open-lesson">
            <SizableText size="$2" fontWeight="600" color="$accent11">
              Abrir a aula
            </SizableText>
          </Link>
        ) : null}
      </YStack>
    ) : null}
  </YStack>
)
