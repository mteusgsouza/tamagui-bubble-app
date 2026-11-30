import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core'
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { Link } from 'one'
import { useEffect, useRef, useState } from 'react'
import { SizableText, XStack, YStack } from 'tamagui'

import { adminCourses } from '~/data/client/api'
import { useInvalidateAfterAdminWrite } from '~/data/client/mutations'
import { AdminEmpty, AdminSection } from '~/features/admin/AdminShell'
import { formatDuration } from '~/features/media/formatDuration'
import { Button } from '~/interface/buttons/Button'
import { Pressable } from '~/interface/buttons/Pressable'
import { dialogConfirm } from '~/interface/dialogs/actions'
import { Input } from '~/interface/forms/Input'
import { showToast } from '~/interface/toast/helpers'

import { reorderModuleList, reorderWithinModule, sequenceLessons } from './lessonOrder'

import type {
  DndContextProps,
  DragEndEvent,
  DraggableAttributes,
  DraggableSyntheticListeners,
} from '@dnd-kit/core'
import type { CSSProperties, ReactNode } from 'react'

type ModuleRow = { id: string; title: string; order: number }
type LessonRow = {
  id: string
  title: string
  moduleId?: string | null
  order: number
  published?: boolean
  freePreview?: boolean
  durationSec?: number | null
  media?: { id: string } | null
}

/**
 * Montagem do currículo: módulos e aulas.
 *
 * ⚠️ **`lesson.order` é global no curso, não por módulo.** É ele que define
 * "AULA 3 DE 24" e a "próxima aula" (`lessonPosition`/`lessonAfter` em
 * `~/features/courses/courseStats`). Arrastar uma aula pela alça `⋮⋮` reordena só o
 * **módulo dela** (`reorderWithinModule`) e o servidor regrava a numeração inteira numa
 * transação — sem buraco e sem empate. Reordenar assim preserva o progresso de quem
 * assistiu; apagar e recriar não preservava (`lessonProgress` é `cascade`).
 *
 * **Otimista.** A ordem nova aparece na hora (`override`, por cima do que veio do
 * servidor) e a lista completa de ids vai para a API. Se a gravação falhar, o `override`
 * volta ao que era e um toast avisa. O `override` sai sozinho quando os dados
 * revalidados já trazem a mesma ordem. Só uma gravação de ordem por vez: enquanto uma
 * está em voo, as alças ficam desligadas.
 *
 * Um `DndContext` para os módulos e **um por módulo** para as aulas (e um para as soltas):
 * é isso que impede soltar uma aula em outro módulo — nem existe alvo lá.
 */

/** A ordem local, enquanto o servidor ainda não devolveu a nova. */
type Override = { moduleIds?: string[]; lessonIds?: string[] }

const sortedIds = (rows: readonly { id: string; order: number }[]) =>
  [...rows]
    .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id))
    .map((row) => row.id)

const sameIds = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((id, index) => id === b[index])

/** `ids` só vale se for exatamente o conjunto de `rows` (aula criada/apagada invalida). */
const fits = (rows: readonly { id: string }[], ids: readonly string[]) =>
  ids.length === rows.length && rows.every((row) => ids.includes(row.id))

const applyOrder = <T extends { id: string; order: number }>(
  rows: T[],
  ids: string[] | undefined,
): T[] => {
  if (!ids || !fits(rows, ids)) return rows
  return rows.map((row) => ({ ...row, order: ids.indexOf(row.id) }))
}

/** Textos do leitor de tela em português (o padrão do dnd-kit é inglês). */
const accessibilityFor = (labelOf: (id: string) => string): DndContextProps['accessibility'] => ({
  screenReaderInstructions: {
    draggable:
      'Para reordenar, aperte espaço ou Enter, use as setas para mover e aperte espaço ou Enter de novo para soltar. Esc cancela.',
  },
  announcements: {
    onDragStart: ({ active }) => `Você pegou ${labelOf(String(active.id))}.`,
    onDragOver: ({ active, over }) =>
      over
        ? `${labelOf(String(active.id))} está sobre ${labelOf(String(over.id))}.`
        : `${labelOf(String(active.id))} não está sobre nenhum item.`,
    onDragEnd: ({ active, over }) =>
      over
        ? `${labelOf(String(active.id))} foi solto na posição de ${labelOf(String(over.id))}.`
        : `${labelOf(String(active.id))} foi solto no lugar de origem.`,
    onDragCancel: ({ active }) =>
      `Reordenação cancelada. ${labelOf(String(active.id))} voltou ao lugar.`,
  },
})

type LessonDnd = {
  sensors: ReturnType<typeof useSensors>
  saving: boolean
  onDragEnd: (event: DragEndEvent) => void
  accessibility: DndContextProps['accessibility']
}

export const CourseCurriculumEditor = ({
  courseId,
  modules,
  lessons,
}: {
  courseId: string
  modules: ModuleRow[]
  lessons: LessonRow[]
}) => {
  const invalidate = useInvalidateAfterAdminWrite()
  const [newModule, setNewModule] = useState('')
  const [override, setOverride] = useState<Override | null>(null)
  const [saving, setSaving] = useState(false)
  // o ref fecha a corrida que o `saving` (estado) deixa: dois soltares no mesmo tick
  const savingRef = useRef(false)

  // mouse com distância mínima (um clique na alça não vira arrasto); toque com atraso, para
  // não brigar com a rolagem; teclado com o sortável. `MouseSensor` e não `PointerSensor`:
  // o PointerSensor também dispara no toque e anularia o atraso.
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )

  const shownModules = applyOrder(modules, override?.moduleIds)
  const shownLessons = applyOrder(lessons, override?.lessonIds)

  // o `override` cumpriu o papel quando os dados revalidados trazem a mesma ordem — ou
  // quando o conjunto mudou (aula criada/apagada, outro admin) e ele deixou de servir
  useEffect(() => {
    if (!override) return
    const settled = (rows: { id: string; order: number }[], ids?: string[]) =>
      !ids || !fits(rows, ids) || sameIds(sortedIds(rows), ids)
    if (settled(modules, override.moduleIds) && settled(lessons, override.lessonIds)) {
      setOverride(null)
    }
  }, [override, modules, lessons])

  const orderedLessons = [...shownLessons].sort((a, b) => a.order - b.order)
  const orderedModules = [...shownModules].sort((a, b) => a.order - b.order)
  const positionOf = (lessonId: string) =>
    orderedLessons.findIndex((item) => item.id === lessonId) + 1

  /**
   * Mostra a ordem nova já e grava. Falhou: volta ao que se via antes e avisa.
   * Uma por vez — um segundo arrasto durante o voo é ignorado (as alças já estão
   * desligadas; o ref cobre o resto).
   */
  const persist = async (next: Override, body: Record<string, unknown>) => {
    if (savingRef.current) return
    savingRef.current = true
    setSaving(true)
    const before = override
    setOverride({ ...before, ...next })
    try {
      await adminCourses({ ...body, courseId })
      invalidate()
    } catch {
      setOverride(before)
      showToast('Não foi possível salvar a nova ordem. A ordem anterior foi restaurada.', {
        type: 'error',
      })
      invalidate()
    } finally {
      savingRef.current = false
      setSaving(false)
    }
  }

  const onModulesDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || savingRef.current) return
    const moduleIds = reorderModuleList(shownModules, String(active.id), String(over.id))
    if (!moduleIds) return
    // o servidor reordena as aulas junto (as de cada módulo seguem o módulo); mostrar o
    // mesmo aqui, senão "AULA 3 DE 24" só mudaria depois da revalidação
    const lessonIds = sequenceLessons(
      moduleIds.map((id, order) => ({ id, order })),
      shownLessons,
    )
    void persist({ moduleIds, lessonIds }, { action: 'reorderModules', moduleIds })
  }

  const onLessonsDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || savingRef.current) return
    // `null` quando `over` é de outro módulo — o contexto por módulo já impede, isto é
    // o cinto além do suspensório
    const lessonIds = reorderWithinModule(shownLessons, String(active.id), String(over.id))
    if (!lessonIds) return
    void persist({ lessonIds }, { action: 'reorderLessons', lessonIds })
  }

  const lessonDnd: LessonDnd = {
    sensors,
    saving,
    onDragEnd: onLessonsDragEnd,
    accessibility: accessibilityFor(
      (id) => lessons.find((item) => item.id === id)?.title ?? 'a aula',
    ),
  }

  const addModule = async () => {
    const title = newModule.trim()
    if (!title) return
    // a `order` sai do servidor (`max + 1`): mandar `modules.length` corria — dois
    // cliques rápidos geravam a mesma posição
    await adminCourses({ action: 'addModule', courseId, title })
    invalidate()
    setNewModule('')
  }

  const loose = orderedLessons.filter(
    (lesson) => !modules.some((courseModule) => courseModule.id === lesson.moduleId),
  )

  return (
    <AdminSection
      title="Currículo"
      detail={`${modules.length} módulos · ${lessons.length} aulas`}
    >
      <YStack gap="$4">
        {modules.length === 0 && lessons.length === 0 ? (
          <AdminEmpty>Comece criando um módulo.</AdminEmpty>
        ) : null}

        <DndContext
          id="curriculum-modules"
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={onModulesDragEnd}
          accessibility={accessibilityFor(
            (id) => `o módulo ${modules.find((item) => item.id === id)?.title ?? ''}`.trim(),
          )}
        >
          <SortableContext
            items={orderedModules.map((item) => item.id)}
            strategy={verticalListSortingStrategy}
          >
            {orderedModules.map((courseModule, index) => (
              <SortableItem
                key={courseModule.id}
                id={courseModule.id}
                label={`Arrastar para reordenar o módulo ${courseModule.title}`}
                testID="module-drag-handle"
                disabled={saving}
              >
                {(handle, dragging) => (
                  <ModuleBlock
                    index={index}
                    courseModule={courseModule}
                    courseId={courseId}
                    lessons={orderedLessons.filter((l) => l.moduleId === courseModule.id)}
                    positionOf={positionOf}
                    handle={handle}
                    dragging={dragging}
                    lessonDnd={lessonDnd}
                  />
                )}
              </SortableItem>
            ))}
          </SortableContext>
        </DndContext>

        {loose.length > 0 ? (
          <YStack gap="$2">
            <SizableText size="$3" fontWeight="700">
              Aulas fora de módulo
            </SizableText>
            <SortableLessons id="curriculum-loose" lessons={loose} dnd={lessonDnd}>
              {(lesson, handle, dragging) => (
                <LessonLine
                  lesson={lesson}
                  position={positionOf(lesson.id)}
                  handle={handle}
                  dragging={dragging}
                />
              )}
            </SortableLessons>
          </YStack>
        ) : null}

        <XStack gap="$2" items="center" pt="$2">
          <Input
            flex={1}
            value={newModule}
            onChangeText={setNewModule}
            placeholder="Nome do novo módulo"
            data-testid="new-module-title"
          />
          <Button
            size="$3"
            variant="outlined"
            onPress={addModule}
            disabled={!newModule.trim()}
            data-testid="add-module"
          >
            Criar módulo
          </Button>
        </XStack>
      </YStack>
    </AdminSection>
  )
}

const ModuleBlock = ({
  index,
  courseModule,
  courseId,
  lessons,
  positionOf,
  handle,
  dragging,
  lessonDnd,
}: {
  index: number
  courseModule: ModuleRow
  courseId: string
  lessons: LessonRow[]
  positionOf: (lessonId: string) => number
  /** a alça `⋮⋮` do módulo */
  handle: ReactNode
  dragging: boolean
  lessonDnd: LessonDnd
}) => {
  const invalidate = useInvalidateAfterAdminWrite()
  const [newLesson, setNewLesson] = useState('')
  // `null` = não está renomeando; string = o rascunho do nome
  const [renaming, setRenaming] = useState<string | null>(null)

  const rename = async () => {
    const title = (renaming ?? '').trim()
    if (!title) return
    if (title !== courseModule.title) {
      await adminCourses({ action: 'updateModule', moduleId: courseModule.id, title })
      invalidate()
    }
    setRenaming(null)
  }

  const addLesson = async () => {
    const title = newLesson.trim()
    if (!title) return
    // a numeração global do curso agora é calculada no servidor
    await adminCourses({ action: 'addLesson', courseId, moduleId: courseModule.id, title })
    invalidate()
    setNewLesson('')
  }

  const removeModule = async () => {
    // as aulas ficam: `lesson.moduleId` é `set null` no schema, então elas caem em
    // "fora de módulo" em vez de sumirem junto — e a pergunta diz isso
    const confirmed = await dialogConfirm({
      title: `Remover o módulo "${courseModule.title}"?`,
      description:
        'As aulas dele não são apagadas: passam para "fora de módulo" e você pode movê-las depois.',
      confirmLabel: 'Remover módulo',
    })
    if (!confirmed) return
    await adminCourses({ action: 'removeModule', moduleId: courseModule.id })
    invalidate()
  }

  return (
    <YStack
      gap="$2"
      p="$3"
      rounded="$6"
      borderWidth={1}
      borderColor={dragging ? '$accent8' : '$borderColor'}
      bg={dragging ? '$background' : undefined}
      opacity={dragging ? 0.9 : 1}
      boxShadow={dragging ? DRAG_SHADOW : undefined}
    >
      <XStack items="center" justify="space-between" gap="$2" flexWrap="wrap">
        {handle}
        {renaming !== null ? (
          <XStack gap="$2" items="center" flex={1} minW={220}>
            <Input
              flex={1}
              size="$3"
              height={40}
              value={renaming}
              onChangeText={setRenaming}
              data-testid="module-rename-input"
            />
            <Button
              size="$2"
              variant="accent"
              onPress={rename}
              disabled={!renaming.trim()}
              data-testid="module-rename-save"
            >
              Salvar
            </Button>
            <Button size="$2" variant="outlined" onPress={() => setRenaming(null)}>
              Cancelar
            </Button>
          </XStack>
        ) : (
          <SizableText size="$3" fontWeight="700" flex={1} minW={160}>
            Módulo {index + 1} · {courseModule.title}
          </SizableText>
        )}

        <XStack gap="$3" items="center">
          <Pressable
            onPress={() => setRenaming(courseModule.title)}
            role="button"
            data-testid="module-rename"
          >
            <SizableText size="$1" fontWeight="600" color="$accent11">
              Renomear
            </SizableText>
          </Pressable>
          <Pressable onPress={removeModule} role="button">
            <SizableText size="$1" fontWeight="600" color="$red10">
              Remover módulo
            </SizableText>
          </Pressable>
        </XStack>
      </XStack>

      <SortableLessons id={`curriculum-lessons-${courseModule.id}`} lessons={lessons} dnd={lessonDnd}>
        {(lesson, lessonHandle, lessonDragging) => (
          <LessonLine
            lesson={lesson}
            position={positionOf(lesson.id)}
            handle={lessonHandle}
            dragging={lessonDragging}
          />
        )}
      </SortableLessons>

      <XStack gap="$2" items="center" pt="$1">
        <Input
          flex={1}
          size="$3"
          height={40}
          value={newLesson}
          onChangeText={setNewLesson}
          placeholder="Título da nova aula"
        />
        <Button
          size="$2"
          variant="outlined"
          onPress={addLesson}
          disabled={!newLesson.trim()}
        >
          Criar aula
        </Button>
      </XStack>
    </YStack>
  )
}

const LessonLine = ({
  lesson,
  position,
  handle,
  dragging,
}: {
  lesson: LessonRow
  /** posição na numeração global do curso (1-based) — a mesma do "AULA 3 DE 24" */
  position: number
  /** a alça `⋮⋮` da aula */
  handle: ReactNode
  dragging: boolean
}) => {
  const invalidate = useInvalidateAfterAdminWrite()

  const toggle = (field: 'published' | 'freePreview') => async () => {
    await adminCourses({ action: 'updateLesson', lessonId: lesson.id, [field]: !lesson[field] })
    invalidate()
  }

  // 🔴 sem volta: apagar a aula leva o vídeo e os materiais do R2 e tira tudo do tutor
  // (Fase 27). Nunca apagar no primeiro toque.
  const remove = async () => {
    const confirmed = await dialogConfirm({
      title: `Apagar a aula "${lesson.title}"?`,
      description:
        'O vídeo (ou áudio, ou foto), os materiais do tutor e o progresso dos alunos nesta aula são apagados para sempre. Não dá para desfazer.',
      confirmLabel: 'Apagar aula',
      destructive: true,
    })
    if (!confirmed) return
    await adminCourses({ action: 'removeLesson', lessonId: lesson.id })
    invalidate()
  }

  return (
    <XStack
      gap="$2"
      py="$2"
      items="center"
      borderTopWidth={1}
      borderColor="$borderColor"
      flexWrap="wrap"
      bg={dragging ? '$color2' : undefined}
      opacity={dragging ? 0.9 : 1}
      boxShadow={dragging ? DRAG_SHADOW : undefined}
    >
      {handle}

      <SizableText size="$1" color="$color9" width={28}>
        #{position}
      </SizableText>

      <Link href={`/admin/lessons/${lesson.id}`} style={{ flex: 1, minWidth: 160 }}>
        <SizableText
          size="$3"
          color="$color12"
          textDecorationLine="underline"
          data-testid="lesson-open"
        >
          {lesson.title}
        </SizableText>
      </Link>

      {!lesson.media ? (
        <SizableText size="$1" color="$orange10">
          sem vídeo
        </SizableText>
      ) : null}

      {formatDuration(lesson.durationSec) ? (
        <SizableText size="$1" color="$color10">
          {formatDuration(lesson.durationSec)}
        </SizableText>
      ) : null}

      <Toggle on={Boolean(lesson.published)} onPress={toggle('published')}>
        publicada
      </Toggle>
      <Toggle on={Boolean(lesson.freePreview)} onPress={toggle('freePreview')}>
        grátis
      </Toggle>

      <Pressable onPress={remove} role="button">
        <SizableText size="$1" fontWeight="600" color="$red10">
          remover
        </SizableText>
      </Pressable>
    </XStack>
  )
}

/** a sombra do item no ar — as mesmas variáveis de tema do `Toast` (nada de cor fixa) */
const DRAG_SHADOW = '0 4px 8px var(--shadow2), 0 16px 40px var(--shadow4)'

/**
 * A alça `⋮⋮`. É um `<button>` do DOM de propósito: os `attributes` e `listeners` do
 * dnd-kit são props de elemento DOM (o admin é web-only), e **só ela** recebe os
 * listeners — a linha inteira tem link, toggles e botões que não podem iniciar arrasto.
 * `touch-action: manipulation` é o que o dnd-kit pede para o `TouchSensor` com atraso.
 */
const DragHandle = ({
  label,
  attributes,
  listeners,
  activatorRef,
  disabled,
  dragging,
  testID,
}: {
  label: string
  attributes: DraggableAttributes
  listeners: DraggableSyntheticListeners
  activatorRef: (node: HTMLElement | null) => void
  disabled: boolean
  dragging: boolean
  testID: string
}) => (
  <button
    type="button"
    ref={activatorRef}
    {...attributes}
    {...listeners}
    aria-label={label}
    aria-disabled={disabled || undefined}
    data-testid={testID}
    style={{
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      width: 24,
      height: 28,
      padding: 0,
      border: 0,
      background: 'transparent',
      cursor: disabled ? 'default' : dragging ? 'grabbing' : 'grab',
      opacity: disabled ? 0.3 : 1,
      touchAction: 'manipulation',
      userSelect: 'none',
    }}
  >
    <SizableText size="$3" fontWeight="700" color="$color10" select="none">
      ⋮⋮
    </SizableText>
  </button>
)

/**
 * Um item arrastável da lista. Quem chama recebe a alça pronta e se o item está no ar.
 * O movimento é só vertical (`x: 0`), então a linha não sai para os lados.
 */
const SortableItem = ({
  id,
  label,
  testID,
  disabled,
  children,
}: {
  id: string
  label: string
  testID: string
  disabled: boolean
  children: (handle: ReactNode, dragging: boolean) => ReactNode
}) => {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id, disabled })

  const style: CSSProperties = {
    transform: CSS.Translate.toString(transform ? { ...transform, x: 0 } : null),
    transition,
    position: 'relative',
    zIndex: isDragging ? 2 : undefined,
  }

  return (
    <div ref={setNodeRef} style={style}>
      {children(
        <DragHandle
          label={label}
          attributes={attributes}
          listeners={listeners}
          activatorRef={setActivatorNodeRef}
          disabled={disabled}
          dragging={isDragging}
          testID={testID}
        />,
        isDragging,
      )}
    </div>
  )
}

/**
 * As aulas de **um** grupo (um módulo, ou as "fora de módulo") num `DndContext` só delas:
 * sem alvo em outro grupo, não há como soltar a aula em outro módulo.
 */
const SortableLessons = ({
  id,
  lessons,
  dnd,
  children,
}: {
  id: string
  lessons: LessonRow[]
  dnd: LessonDnd
  children: (lesson: LessonRow, handle: ReactNode, dragging: boolean) => ReactNode
}) => (
  <DndContext
    id={id}
    sensors={dnd.sensors}
    collisionDetection={closestCenter}
    onDragEnd={dnd.onDragEnd}
    accessibility={dnd.accessibility}
  >
    <SortableContext items={lessons.map((item) => item.id)} strategy={verticalListSortingStrategy}>
      {lessons.map((lesson) => (
        <SortableItem
          key={lesson.id}
          id={lesson.id}
          label={`Arrastar para reordenar a aula ${lesson.title}`}
          testID="lesson-drag-handle"
          disabled={dnd.saving}
        >
          {(handle, dragging) => children(lesson, handle, dragging)}
        </SortableItem>
      ))}
    </SortableContext>
  </DndContext>
)

const Toggle = ({
  on,
  onPress,
  children,
}: {
  on: boolean
  onPress: () => void
  children: string
}) => (
  <Pressable
    onPress={onPress}
    px="$2"
    py="$0.5"
    rounded="$12"
    borderWidth={1}
    borderColor={on ? '$accent7' : '$borderColor'}
    bg={on ? '$accent3' : 'transparent'}
    role="button"
  >
    <SizableText size="$1" fontWeight="600" color={on ? '$accent11' : '$color10'}>
      {children}
    </SizableText>
  </Pressable>
)
