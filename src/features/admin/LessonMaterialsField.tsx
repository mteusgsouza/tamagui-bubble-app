import { SizableText, XStack, YStack } from 'tamagui'

import { formatBytes, MAX_UPLOAD_BYTES } from '~/constants/media'
import { adminTutor } from '~/data/client/api'
import { useMediaUpload } from '~/features/media/useMediaUpload'
import { Button } from '~/interface/buttons/Button'

import { pickFile } from './pickFile'

import type { TutorDocumentDTO } from '~/server/tutor/documents'

/** Um material na lista do editor. `saved = false` = subiu para o R2 mas a aula não foi salva. */
export type LessonMaterialDraft = { mediaId: string; title: string; saved: boolean }

const STATUS_LABEL: Record<TutorDocumentDTO['status'], string> = {
  pending: 'Na fila',
  processing: 'Indexando…',
  ready: 'Pronto',
  failed: 'Falhou',
}

const STATUS_COLOR = {
  pending: '$color10',
  processing: '$orange10',
  ready: '$green10',
  failed: '$red10',
} as const satisfies Record<TutorDocumentDTO['status'], string>

/** "Apostila final.pdf" → "Apostila final" */
const titleFromName = (name?: string) => (name ? name.replace(/\.[^.]+$/, '') : 'Material')

/** Descarta no servidor um upload que nunca foi salvo (R2 + linha de `media`). */
export const discardUnsavedMaterial = (courseId: string, mediaId: string) =>
  adminTutor(courseId, { action: 'discardUpload', mediaId }).catch(() => {
    // a varredura de órfãos leva embora depois de 24 h; não vale incomodar o criador
  })

/**
 * Os materiais do tutor (PDF, TXT, MD) de **uma aula**.
 *
 * 🔴 Nada aqui grava no tutor. O arquivo sobe para o R2 na hora (não há outro jeito de o
 * servidor ler depois), mas só vira material indexado quando a aula é **salva** — a lista
 * inteira vai junto com o "Salvar" (`updateLesson` → `syncLessonMaterials`). Assim o criador
 * pode subir o arquivo errado e tirar sem o tutor jamais ter lido.
 *
 * Tirar um arquivo que ainda não foi salvo apaga do R2 na hora; tirar um já salvo só vale no
 * próximo "Salvar" (e aí sai do tutor e do R2 juntos).
 */
export const LessonMaterialsField = ({
  courseId,
  items,
  onChange,
  documents,
  tutorEnabled,
  disabled,
  removedSavedCount,
}: {
  courseId: string
  items: LessonMaterialDraft[]
  onChange: (next: LessonMaterialDraft[]) => void
  /** os documentos já gravados desta aula, para mostrar o estado da indexação */
  documents: TutorDocumentDTO[]
  tutorEnabled: boolean
  disabled?: boolean
  /** quantos materiais salvos foram tirados e ainda esperam o "Salvar" */
  removedSavedCount: number
}) => {
  const { upload, isUploading, progress, phase, error, reset } = useMediaUpload()
  const byMedia = new Map(documents.map((d) => [d.mediaId, d]))

  const onAdd = async () => {
    reset()
    const file = await pickFile('document')
    if (!file) return
    const mediaId = await upload({ blob: file.blob, mime: file.mime })
    if (!mediaId) return
    onChange([...items, { mediaId, title: titleFromName(file.name), saved: false }])
  }

  const onRemove = (item: LessonMaterialDraft) => {
    if (!item.saved) void discardUnsavedMaterial(courseId, item.mediaId)
    onChange(items.filter((i) => i.mediaId !== item.mediaId))
  }

  const uploadStatus =
    phase === 'signing'
      ? 'Preparando…'
      : phase === 'finishing'
        ? 'Confirmando…'
        : isUploading
          ? `Enviando ${Math.round(progress * 100)}%`
          : null

  const unsaved = items.filter((i) => !i.saved).length + removedSavedCount

  return (
    <YStack gap="$3" data-testid="lesson-materials">
      <YStack gap="$1">
        <SizableText size="$3" fontWeight="700">
          Materiais para o tutor IA
        </SizableText>
        <SizableText size="$2" color="$color10">
          {tutorEnabled
            ? 'Apostila, exercícios, anotações. O tutor lê estes arquivos e o texto da aula depois que você salvar.'
            : 'O tutor deste curso está desligado: os arquivos ficam guardados com a aula e entram no tutor quando você ligá-lo na tela do curso.'}
        </SizableText>
      </YStack>

      {items.length ? (
        <YStack gap="$2">
          {items.map((item) => {
            const doc = item.saved ? byMedia.get(item.mediaId) : undefined
            return (
              <YStack
                key={item.mediaId}
                gap="$1"
                p="$2.5"
                rounded="$4"
                borderWidth={1}
                borderColor="$borderColor"
                data-testid={`lesson-material-${item.mediaId}`}
              >
                <XStack gap="$3" items="center">
                  <SizableText size="$3" fontWeight="600" flex={1} numberOfLines={1}>
                    {item.title}
                  </SizableText>
                  {doc ? (
                    <SizableText size="$2" fontWeight="600" color={STATUS_COLOR[doc.status]}>
                      {tutorEnabled ? STATUS_LABEL[doc.status] : 'Guardado'}
                    </SizableText>
                  ) : (
                    <SizableText size="$2" fontWeight="600" color="$orange10">
                      Novo · entra ao salvar
                    </SizableText>
                  )}
                  <Button
                    size="$2"
                    variant="outlined"
                    disabled={disabled || isUploading}
                    onPress={() => onRemove(item)}
                    data-testid={`lesson-material-remove-${item.mediaId}`}
                  >
                    Tirar
                  </Button>
                </XStack>
                {doc?.error ? (
                  <SizableText size="$2" color="$red10">
                    {doc.error}
                  </SizableText>
                ) : null}
              </YStack>
            )
          })}
        </YStack>
      ) : null}

      <XStack gap="$3" items="center">
        <Button
          size="$3"
          variant="outlined"
          disabled={disabled || isUploading}
          onPress={onAdd}
          data-testid="lesson-material-add"
        >
          Adicionar PDF, TXT ou MD
        </Button>
        <SizableText size="$2" color="$color10">
          {uploadStatus ?? `até ${formatBytes(MAX_UPLOAD_BYTES.document)} cada`}
        </SizableText>
      </XStack>

      {error ? (
        <SizableText size="$2" color="$red10">
          {error.message}
        </SizableText>
      ) : null}

      {unsaved ? (
        <SizableText size="$2" color="$orange10" data-testid="lesson-materials-unsaved">
          Há mudanças nos materiais que só valem depois de salvar a aula.
        </SizableText>
      ) : (
        <SizableText size="$1" color="$color10">
          PDF escaneado (só imagem) não funciona: o tutor precisa do texto.
        </SizableText>
      )}
    </YStack>
  )
}
