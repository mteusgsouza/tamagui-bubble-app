#!/usr/bin/env bun

/**
 * @description Gera o tráfego para conferir a invariante 12 no tutor: número **constante**
 * de queries por mensagem, qualquer que seja o tamanho da thread. Com o `bun dev` subido
 * com `DB_LOG=1` (`scripts/helpers/dev-restart.sh 1`), conte as linhas do log entre os
 * marcadores `QC-n` que este script usa como perguntas.
 *
 *   bun run:dev scripts/tutor-querycount.ts
 *
 * Matricula o Assinante de teste em `curso-aquisicao` (grant) se ainda não estiver.
 */

import { sql } from 'drizzle-orm'

import { getDb } from '../src/database'

const BASE = 'http://localhost:8081'
const db = getDb()
const COURSE = 'curso-aquisicao'

const uid = ((await db.execute(sql`SELECT "id" FROM "user" WHERE "email" = 'assinante@bubble.local'`)).rows[0] as { id: string }).id
await db.execute(sql`
  INSERT INTO "enrollment" ("id","userId","courseId","source","grantedBy")
  VALUES (${`enr-qc-${Date.now()}`}, ${uid}, ${COURSE}, 'grant', 'demo-user-id')
  ON CONFLICT ("userId","courseId") DO UPDATE SET "revokedAt" = NULL`)

const login = await fetch(`${BASE}/api/auth/sign-in/email`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Origin: BASE },
  body: JSON.stringify({ email: 'assinante@bubble.local', password: 'assinante123' }),
})
const cookie = login.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ')

let threadId: string | undefined
const send = async (message: string) => {
  const res = await fetch(`${BASE}/api/tutor/${COURSE}/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie, Origin: BASE },
    body: JSON.stringify({ mode: 'chat', message, threadId }),
  })
  const text = await res.text()
  threadId ??= /"threadId":"([^"]+)"/.exec(text)?.[1]
  console.log(res.status, message.slice(0, 40), text.includes('"noAnswer":true') ? '(sem LLM)' : '')
}

const covered = (n: number) => `QC-${n} Como qualifico um lead antes de falar o preço?`
const off = (n: number) => `QC-${n} Qual é a capital da França?`
await send(covered(1))
await send(covered(2))
for (let i = 3; i <= 7; i++) await send(off(i))
await send(covered(8))
console.log('thread', threadId)
process.exit(0)
