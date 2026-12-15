/**
 * Busca aproximada de ingredientes pelo nome: tolera erro de grafia ("cochão" acha "coxão"), plural e ordem das palavras.
 * Serve para associar o que a IA leu, ou o que veio de uma planilha, à base de ingredientes (RF-16).
 */
const VAZIAS = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'a', 'o', 'em', 'para', 'tipo'])
/** "com" e "sem" mudam o alimento (com pele, sem pele): contam, e o oposto conta contra. */
const OPOSTO: Record<string, string> = { com: 'sem', sem: 'com' }

export const normalizar = (s: string): string =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

const singular = (t: string): string => (t.length > 3 && t.endsWith('s') && !t.endsWith('ss') ? t.slice(0, -1) : t)
export const palavras = (s: string): string[] => normalizar(s.replace(/\b([sc])\s*\//gi, (_, l: string) => (l.toLowerCase() === 's' ? 'sem ' : 'com '))).split(' ').filter((t) => t.length > 1 && !VAZIAS.has(t)).map(singular)

function trigramas(t: string): Set<string> {
  const p = `  ${t} `
  const r = new Set<string>()
  for (let i = 0; i < p.length - 2; i++) r.add(p.slice(i, i + 3))
  return r
}
function dice(a: string, b: string): number {
  const x = trigramas(a)
  const y = trigramas(b)
  let comum = 0
  for (const g of x) if (y.has(g)) comum++
  return (2 * comum) / (x.size + y.size)
}

/** 0 a 1: quanto o nome atende a consulta. */
export function pontuar(consulta: string, nome: string): number {
  const todas = palavras(consulta)
  const nomeTodas = palavras(nome)
  const q = todas.filter((t) => !OPOSTO[t])
  const n = nomeTodas.filter((t) => !OPOSTO[t])
  if (!q.length || !n.length) return 0
  let soma = 0
  // "sem pele" contra "com pele": a palavra seguinte casa, mas o alimento é outro.
  let contra = 0
  let favor = 0
  for (let i = 0; i < todas.length - 1; i++) {
    const t = todas[i]!
    if (!OPOSTO[t]) continue
    const seguinte = todas[i + 1]!
    for (let j = 0; j < nomeTodas.length - 1; j++) {
      if (nomeTodas[j + 1] !== seguinte) continue
      if (nomeTodas[j] === t) favor = 0.05
      else if (nomeTodas[j] === OPOSTO[t]) contra += 0.25
    }
  }
  for (const t of q) {
    let melhor = 0
    for (const u of n) {
      const v = t === u ? 1 : u.startsWith(t) || t.startsWith(u) ? 0.85 : dice(t, u)
      if (v > melhor) melhor = v
    }
    soma += melhor >= 0.45 ? melhor : 0
  }
  const cobertura = soma / q.length
  // Prefere nomes sem palavras sobrando e que começam pela primeira palavra da consulta.
  const sobra = Math.max(0, n.length - q.length) * 0.03
  const comeca = n[0] === q[0] || dice(n[0]!, q[0]!) > 0.6 ? 0.05 : 0
  return Math.max(0, Math.min(1, cobertura - sobra + comeca + favor - contra))
}

export type Candidato = { tipo: 'ingrediente' | 'preparo' | 'taco'; id: string; nome: string }
export type Sugestao = Candidato & { pontos: number }

/** As n melhores sugestões para as consultas (o nome lido e o nome normalizado pela IA). */
export function sugerir(consultas: string[], candidatos: Candidato[], n = 3): Sugestao[] {
  const r: (Sugestao & { ordem: number })[] = []
  for (const c of candidatos) {
    const p = Math.max(...consultas.filter(Boolean).map((q) => pontuar(q, c.nome)), 0)
    // Um ingrediente já cadastrado vale um pouco mais que o mesmo alimento ainda na TACO.
    if (p >= 0.4) r.push({ ...c, pontos: p, ordem: p + (c.tipo === 'taco' ? 0 : 0.04) })
  }
  return r.sort((a, b) => b.ordem - a.ordem || a.nome.length - b.nome.length).slice(0, n).map(({ ordem: _, ...s }) => s)
}
