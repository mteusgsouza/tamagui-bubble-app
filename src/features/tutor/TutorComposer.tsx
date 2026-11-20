import { useEffect, useRef, useState } from 'react'
import { isWeb, SizableText, Spinner, XStack, YStack } from 'tamagui'

import { Pressable } from '~/interface/buttons/Pressable'
import { TextArea } from '~/interface/forms/TextArea'

const MAX_INPUT_HEIGHT = 120
export const MAX_QUESTION_CHARS = 2000

type Props = {
  streaming: boolean
  disabled?: boolean
  placeholder?: string
  /** pergunta devolvida por um erro antes do stream — o texto não se perde */
  restore: { text: string; nonce: number } | null
  onSend: (text: string) => void
  onStop: () => void
}

/**
 * O campo de pergunta: a mesma pílula do composer de comentários (campo que cresce até ~5
 * linhas e a ação de enviar na mesma linha). Em resposta, a ação vira "Parar".
 */
export const TutorComposer = ({
  streaming,
  disabled,
  placeholder = 'Pergunte sobre o material do curso…',
  restore,
  onSend,
  onStop,
}: Props) => {
  const [text, setText] = useState('')
  const inputRef = useRef<any>(null)

  useEffect(() => {
    if (restore) setText(restore.text)
  }, [restore])

  // `<textarea>` não cresce sozinho na web: mede o conteúdo a cada tecla
  useEffect(() => {
    const element = inputRef.current
    if (!isWeb || !element?.style) return
    element.style.height = '0px'
    element.style.height = `${Math.min(element.scrollHeight, MAX_INPUT_HEIGHT)}px`
  }, [text])

  const trimmed = text.trim()
  const tooLong = trimmed.length > MAX_QUESTION_CHARS
  const canSend = Boolean(trimmed) && !tooLong && !streaming && !disabled

  const submit = () => {
    if (!canSend) return
    onSend(trimmed)
    setText('')
  }

  return (
    <YStack gap="$1">
      <XStack
        items="center"
        gap="$2"
        pl="$3.5"
        pr="$3"
        py="$2.5"
        rounded="$10"
        bg="$color2"
        borderWidth={1}
        borderColor="$borderColor"
      >
        <TextArea
          ref={inputRef}
          data-testid="tutor-input"
          flex={1}
          value={text}
          onChangeText={setText}
          placeholder={placeholder}
          disabled={disabled}
          size="$3"
          rows={1}
          px={0}
          py={0}
          borderWidth={0}
          bg="transparent"
          focusVisibleStyle={{ outlineWidth: 0, borderWidth: 0 }}
          $platform-web={{ resize: 'none' as any }}
          // Enter envia, Shift+Enter quebra a linha (web). `onKeyPress` não dispara com Enter
          // no textarea da web; `onKeyDown` é o evento do DOM.
          {...(isWeb
            ? ({
                onKeyDown: (event: KeyboardEvent) => {
                  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
                    event.preventDefault()
                    submit()
                  }
                },
              } as Record<string, unknown>)
            : {})}
        />

        {streaming ? (
          <Pressable onPress={onStop} role="button" aria-label="Parar a resposta" data-testid="tutor-stop">
            <XStack gap="$1.5" items="center">
              <Spinner size="small" color="$accent9" />
              <SizableText size="$3" fontWeight="700" color="$accent11">
                Parar
              </SizableText>
            </XStack>
          </Pressable>
        ) : (
          <Pressable
            onPress={submit}
            disabled={!canSend}
            role="button"
            aria-label="Enviar pergunta"
            data-testid="tutor-send"
            hoverStyle={{ opacity: 0.7 }}
          >
            <SizableText size="$3" fontWeight="700" color={canSend ? '$accent11' : '$color8'}>
              Enviar
            </SizableText>
          </Pressable>
        )}
      </XStack>
      {tooLong ? (
        <SizableText size="$1" color="$red10">
          {trimmed.length}/{MAX_QUESTION_CHARS} — resuma a pergunta.
        </SizableText>
      ) : null}
    </YStack>
  )
}
