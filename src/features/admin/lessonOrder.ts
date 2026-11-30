// Ordem do currículo — as contas por trás do arrastar e soltar.
//
// Puro, sem I/O (e sem `@dnd-kit`: o servidor também importa este arquivo): é o que
// permite testar os casos de borda sem banco nem tela.
//
// `lesson.order` é **global no curso** (é ele que define "AULA 3 DE 24"), mas a tela
// mostra as aulas agrupadas por módulo. Soltar uma aula numa nova posição reordena só o
// **grupo dela** (um módulo, ou as "fora de módulo"): as vagas que o grupo ocupa na lista
// global são reaproveitadas, e as aulas de outros módulos não saem do lugar.

export type OrderedLesson = { id: string; moduleId?: string | null; order: number }

const byOrder = <T extends { order: number; id: string }>(a: T, b: T) =>
  a.order - b.order || a.id.localeCompare(b.id)

/** Move o item de `from` para `to`, empurrando os do meio (como o `arrayMove` do dnd-kit). */
const moveItem = <T>(list: readonly T[], from: number, to: number): T[] => {
  const next = [...list]
  const [item] = next.splice(from, 1)
  next.splice(to, 0, item!)
  return next
}

/**
 * A nova ordem global das aulas (lista **completa** de ids, como o servidor exige) depois
 * de soltar `activeId` na posição de `overId`. `null` quando não há o que gravar: algum id
 * não existe, `over` é de **outro módulo** (aula só se move dentro do próprio) ou soltou
 * no mesmo lugar.
 */
export function reorderWithinModule(
  lessons: readonly OrderedLesson[],
  activeId: string,
  overId: string,
): string[] | null {
  if (activeId === overId) return null

  const sorted = [...lessons].sort(byOrder)
  const active = sorted.find((item) => item.id === activeId)
  const over = sorted.find((item) => item.id === overId)
  if (!active || !over) return null

  const group = active.moduleId ?? null
  if ((over.moduleId ?? null) !== group) return null

  // posições globais que o grupo ocupa, e os ids do grupo nessa mesma sequência
  const slots: number[] = []
  const members: string[] = []
  sorted.forEach((item, index) => {
    if ((item.moduleId ?? null) === group) {
      slots.push(index)
      members.push(item.id)
    }
  })

  const reordered = moveItem(members, members.indexOf(activeId), members.indexOf(overId))
  const ids = sorted.map((item) => item.id)
  slots.forEach((slot, i) => {
    ids[slot] = reordered[i]!
  })
  return ids
}

/** O mesmo para módulos: a lista nova de ids, ou `null` (id inexistente ou mesmo lugar). */
export function reorderModuleList(
  modules: readonly { id: string; order: number }[],
  activeId: string,
  overId: string,
): string[] | null {
  if (activeId === overId) return null

  const ids = [...modules].sort(byOrder).map((item) => item.id)
  const from = ids.indexOf(activeId)
  const to = ids.indexOf(overId)
  if (from < 0 || to < 0) return null

  return moveItem(ids, from, to)
}

/**
 * A ordem global que o servidor grava depois de mexer em módulos: aulas seguem a
 * sequência dos módulos, e as soltas (sem módulo) vão por último. Sem isso, subir um
 * módulo mudaria a lista na tela mas não o "próxima aula" do player.
 */
export function sequenceLessons(
  modules: readonly { id: string; order: number }[],
  lessons: readonly OrderedLesson[],
): string[] {
  const rank = new Map(
    [...modules].sort(byOrder).map((item, index) => [item.id, index] as const),
  )
  const loose = modules.length
  return [...lessons]
    .sort(
      (a, b) =>
        (rank.get(a.moduleId ?? '') ?? loose) - (rank.get(b.moduleId ?? '') ?? loose) ||
        byOrder(a, b),
    )
    .map((item) => item.id)
}
