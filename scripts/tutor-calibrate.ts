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
import { COVERED, OFF } from './helpers/tutor-calibration-questions'

import type { TutorScope } from '../src/server/tutor/scope'

const courseId = process.argv[2] ?? 'curso-aquisicao'
const scope = { courseId, userId: 'calibragem' } as TutorScope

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
