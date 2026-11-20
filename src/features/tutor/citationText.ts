// O texto do tutor com os `[n]` separados do resto — **puro**.
//
// A tela troca cada `[n]` por um marcador tocável. Só vira marcador o número que tem fonte
// na lista (`known`): o modelo pequeno inventa `[9]` com 5 fontes, e marcador que não abre
// nada é pior que o texto cru.

export type TextSegment =
  | { type: 'text'; text: string }
  | { type: 'cite'; n: number; raw: string }

/** `[1]`, `[1, 3]` e `[1][2]` → um marcador por número conhecido. */
export function splitCitations(text: string, known: ReadonlySet<number>): TextSegment[] {
  const out: TextSegment[] = []
  let last = 0
  for (const match of text.matchAll(/\[(\d{1,3}(?:\s*[,;]\s*\d{1,3})*)\]/g)) {
    const numbers = match[1]!.split(/[,;]/).map((part) => Number(part.trim()))
    if (!numbers.some((n) => known.has(n))) continue // nenhum existe: fica como texto

    const at = match.index ?? 0
    if (at > last) out.push({ type: 'text', text: text.slice(last, at) })
    for (const n of numbers) {
      if (known.has(n)) out.push({ type: 'cite', n, raw: `[${n}]` })
    }
    last = at + match[0].length
  }
  if (last < text.length) out.push({ type: 'text', text: text.slice(last) })
  return out
}
