import { describe, expect, test } from 'vitest'

import {
  reorderModuleList,
  reorderWithinModule,
  sequenceLessons,
} from '~/features/admin/lessonOrder'

const l = (id: string, order: number, moduleId: string | null) => ({ id, order, moduleId })

// m1: a b · m2: c d · soltas: e
const lessons = [
  l('a', 0, 'm1'),
  l('b', 1, 'm1'),
  l('c', 2, 'm2'),
  l('d', 3, 'm2'),
  l('e', 4, null),
]

describe('reorderWithinModule — arrastar dentro do módulo', () => {
  test('arrastar para baixo: a aula toma o lugar da de destino', () => {
    expect(reorderWithinModule(lessons, 'a', 'b')).toEqual(['b', 'a', 'c', 'd', 'e'])
  })

  test('arrastar para cima', () => {
    expect(reorderWithinModule(lessons, 'd', 'c')).toEqual(['a', 'b', 'd', 'c', 'e'])
  })

  test('três ou mais no grupo: início para o fim e fim para o início', () => {
    const m = [l('a', 0, 'm1'), l('b', 1, 'm1'), l('c', 2, 'm1'), l('x', 3, 'm2')]
    expect(reorderWithinModule(m, 'a', 'c')).toEqual(['b', 'c', 'a', 'x'])
    expect(reorderWithinModule(m, 'c', 'a')).toEqual(['c', 'a', 'b', 'x'])
  })

  test('soltar em aula de outro módulo não grava nada', () => {
    expect(reorderWithinModule(lessons, 'b', 'c')).toBeNull()
    expect(reorderWithinModule(lessons, 'a', 'e')).toBeNull()
    expect(reorderWithinModule(lessons, 'e', 'a')).toBeNull()
  })

  test('soltar no mesmo lugar não grava nada', () => {
    expect(reorderWithinModule(lessons, 'b', 'b')).toBeNull()
  })

  test('ids inexistentes', () => {
    expect(reorderWithinModule(lessons, 'nope', 'a')).toBeNull()
    expect(reorderWithinModule(lessons, 'a', 'nope')).toBeNull()
  })

  test('aulas fora de módulo só se reordenam entre si', () => {
    const withLoose = [...lessons, l('f', 5, null)]
    expect(reorderWithinModule(withLoose, 'f', 'e')).toEqual(['a', 'b', 'c', 'd', 'f', 'e'])
    expect(reorderWithinModule(withLoose, 'f', 'a')).toBeNull()
  })

  test('numeração intercalada: aulas de outros módulos ficam onde estão', () => {
    const mixed = [l('a', 0, 'm1'), l('x', 1, 'm2'), l('b', 2, 'm1')]
    expect(reorderWithinModule(mixed, 'b', 'a')).toEqual(['b', 'x', 'a'])
  })

  test('empate de `order` desempata por id, sem depender da ordem de entrada', () => {
    const tied = [l('b', 0, 'm1'), l('a', 0, 'm1')]
    expect(reorderWithinModule(tied, 'b', 'a')).toEqual(['b', 'a'])
  })

  test('entrada fora de ordem é ordenada antes', () => {
    const shuffled = [lessons[3]!, lessons[0]!, lessons[4]!, lessons[1]!, lessons[2]!]
    expect(reorderWithinModule(shuffled, 'c', 'd')).toEqual(['a', 'b', 'd', 'c', 'e'])
  })
})

describe('reorderModuleList', () => {
  const modules = [
    { id: 'm1', order: 0 },
    { id: 'm2', order: 1 },
    { id: 'm3', order: 2 },
  ]

  test('move para baixo e para cima', () => {
    expect(reorderModuleList(modules, 'm1', 'm3')).toEqual(['m2', 'm3', 'm1'])
    expect(reorderModuleList(modules, 'm3', 'm1')).toEqual(['m3', 'm1', 'm2'])
    expect(reorderModuleList(modules, 'm2', 'm1')).toEqual(['m2', 'm1', 'm3'])
  })

  test('mesmo lugar e ids inexistentes', () => {
    expect(reorderModuleList(modules, 'm1', 'm1')).toBeNull()
    expect(reorderModuleList(modules, 'nope', 'm1')).toBeNull()
    expect(reorderModuleList(modules, 'm1', 'nope')).toBeNull()
    expect(reorderModuleList([{ id: 'm1', order: 0 }], 'm1', 'm1')).toBeNull()
  })

  test('respeita o `order`, não a ordem de entrada', () => {
    const shuffled = [modules[2]!, modules[0]!, modules[1]!]
    expect(reorderModuleList(shuffled, 'm1', 'm2')).toEqual(['m2', 'm1', 'm3'])
  })
})

describe('sequenceLessons — aulas seguem a ordem dos módulos', () => {
  test('módulo que subiu leva as aulas junto; soltas ficam por último', () => {
    const modules = [
      { id: 'm1', order: 1 },
      { id: 'm2', order: 0 },
    ]
    expect(sequenceLessons(modules, lessons)).toEqual(['c', 'd', 'a', 'b', 'e'])
  })

  test('solta no meio da numeração vai para o fim', () => {
    const modules = [{ id: 'm1', order: 0 }]
    const odd = [l('x', 0, null), l('a', 1, 'm1')]
    expect(sequenceLessons(modules, odd)).toEqual(['a', 'x'])
  })
})
