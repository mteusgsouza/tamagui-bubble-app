#!/usr/bin/env bun

/**
 * @description Mede o cosseno do melhor trecho para perguntas **cobertas** e **fora do
 * material**, para calibrar `TUTOR_MIN_SCORE` (Fase 25). Só lê; não grava nada.
 *
 *   bun run:dev scripts/tutor-calibrate.ts [courseId]
 *
 * Passa por `searchChunks` de verdade, com o limiar zerado por `TUTOR_MIN_SCORE=0.01`
 * implícito na leitura de `topCosine` (o número que interessa é o `topCosine`, não os hits).
 */

import { searchChunks } from '../src/server/tutor/retrieve'

import type { TutorScope } from '../src/server/tutor/scope'

const courseId = process.argv[2] ?? 'curso-aquisicao'
const scope = { courseId, userId: 'calibragem' } as TutorScope

const COVERED = [
  'Como eu qualifico um lead antes de falar o preço?',
  'O que é a objeção real do cliente?',
  'Por que dar desconto é ruim?',
  'Como deve ser uma boa oferta?',
  'O que a página de vendas deveria perguntar ao visitante?',
  'Qual é o marcador novo da aula de retenção?',
  'O que fazer quando o lead diz que ainda está pesquisando?',
  'Qual a diferença entre objeção declarada e objeção real?',
  'Como funciona a ancoragem de preço?',
  'De que depende a retenção?',
  'Quantas perguntas qualificam o lead por faixa de orçamento?',
  'oferta que se explica sozinha',
]
const OFF = [
  'Qual é a capital da França?',
  'Quem escreveu Dom Casmurro?',
  'Como faço um bolo de cenoura?',
  'Explique o teorema de Pitágoras.',
  'Qual a melhor linguagem de programação?',
  'Como funciona a fotossíntese?',
  'Quem ganhou a Copa do Mundo de 2002?',
  'Como trocar o pneu de um carro?',
  'Qual o sentido da vida?',
  'Receita de pão de queijo',
  'Como treinar um cachorro para sentar?',
  'Quanto é 17 vezes 23?',
]

const run = async (label: string, list: string[]) => {
  const out: number[] = []
  for (const q of list) {
    const r = await searchChunks(scope, { question: q })
    const cos = r.topCosine
    if (cos !== null) out.push(cos)
    console.log(`${label} ${cos?.toFixed(3) ?? '  - '}  hits=${r.hits.length}  ${q}`)
  }
  return out
}

const on = await run('COBERTA', COVERED)
const off = await run('FORA   ', OFF)
console.log(
  `\ncobertas: min ${Math.min(...on).toFixed(3)}  max ${Math.max(...on).toFixed(3)}\nfora:     min ${Math.min(...off).toFixed(3)}  max ${Math.max(...off).toFixed(3)}`,
)
process.exit(0)
