// Roda dentro do `docker build` (ver Dockerfile): devolve o `:` aos nomes de arquivo do build.
//
// 🔴 O build roda na WSL sobre um disco do Windows. O NTFS não aceita `:`, então a WSL grava
// U+F03A no lugar (e o mostra como `:` para ela mesma). O Docker do Windows copia o
// caractere trocado para a imagem, o One procura `/home/courses/:courseSlug/index.html`,
// não acha, e **toda rota com parâmetro dá 404 no carregamento direto** (F5, link
// compartilhado). Navegando por dentro do app funciona, e num build servido pela própria
// WSL também: foi por isso que passou despercebido.
//
// Em build feito num sistema de arquivos Linux não há o que renomear: o script não faz nada.

import { cpSync, readdirSync, renameSync, rmSync } from 'node:fs'
import { join } from 'node:path'

const NTFS_COLON = '\uF03A'
let renamed = 0

function walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    // primeiro o conteúdo: renomear a pasta antes invalidaria os caminhos de dentro
    if (entry.isDirectory()) walk(path)
    if (entry.name.includes(NTFS_COLON)) {
      const target = join(dir, entry.name.replaceAll(NTFS_COLON, ':'))
      if (entry.isDirectory()) {
        // o overlayfs do Docker recusa renomear pasta de camada anterior (EXDEV): copia e
        // só então apaga a antiga. Se a cópia falhar, lança antes de apagar
        cpSync(path, target, { recursive: true, errorOnExist: true, force: false })
        rmSync(path, { recursive: true })
      } else {
        renameSync(path, target)
      }
      renamed++
    }
  }
}

walk(process.argv[2] ?? 'dist')
console.log(`restore-ntfs-names: ${renamed} nome(s) restaurado(s)`)
