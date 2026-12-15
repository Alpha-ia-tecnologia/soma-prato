import { z } from 'zod'
import { pontosPorMm } from './rotulo/zpl.ts'

/** Impressora térmica cadastrada (RF-57, RF-62). */
export const ImpressoraZ = z.object({
  id: z.string().min(1).max(60),
  nome: z.string().trim().min(1).max(80),
  unidadeId: z.string().max(60).nullable(),
  marca: z.string().trim().max(60),
  modelo: z.string().trim().max(60),
  /** rede: ZPL direto na porta 9100, com estado. sistema: fila do sistema operacional (USB, outras marcas). */
  conexao: z.enum(['rede', 'sistema']),
  /** IP:porta na rede, ou o nome da fila no sistema. */
  endereco: z.string().trim().max(120),
  agenteId: z.string().max(60).nullable(),
  dpi: z.union([z.literal(203), z.literal(300)]),
  metodo: z.enum(['termica', 'ribbon']),
  larguraMm: z.number().min(20).max(220),
  alturaMm: z.number().min(10).max(400),
  espacoMm: z.number().min(0).max(20),
  /** 0 a 30, como no ~SD da Zebra. */
  escuridao: z.number().int().min(0).max(30),
  deslocamentoXMm: z.number().min(-20).max(20),
  deslocamentoYMm: z.number().min(-20).max(20),
  /** Modelos de etiqueta em que esta é a impressora padrão. */
  modelosPadrao: z.array(z.string().max(60)).max(50),
  ativa: z.boolean(),
})
export type Impressora = z.infer<typeof ImpressoraZ>

export const novaImpressora = (id: string): Impressora => ({
  id, nome: 'Nova impressora', unidadeId: null, marca: 'Zebra', modelo: '', conexao: 'rede', endereco: '', agenteId: null, dpi: 203,
  metodo: 'termica', larguraMm: 100, alturaMm: 80, espacoMm: 3, escuridao: 15, deslocamentoXMm: 0, deslocamentoYMm: 0, modelosPadrao: [], ativa: true,
})

/** Estado lido da impressora pelo ~HS (Zebra Programming Guide, "Host Status Return"). */
export type EstadoZebra = {
  semEtiqueta: boolean
  pausada: boolean
  tampaAberta: boolean
  semRibbon: boolean
  /** Formatos ainda no buffer e etiquetas que faltam sair do lote atual. */
  pendentes: number
  restantes: number
  temperatura: boolean
}

/**
 * Lê as três linhas do ~HS. Linha 1: aaa,b(sem papel),c(pausa),dddd,eee(formatos no buffer),f,g,h,iii,j,k(temp. baixa),l(temp. alta).
 * Linha 2: mmm,n,o(cabeça aberta),p(sem ribbon),q,r,s,t,uuuuuuuu(etiquetas restantes),v,www. `null` se a resposta não tiver o formato.
 */
export function lerHS(resposta: string): EstadoZebra | null {
  const linhas = [...resposta.matchAll(/\x02([^\x03]*)\x03/g)].map((m) => m[1]!.split(','))
  if (linhas.length < 2 || linhas[0]!.length < 12 || linhas[1]!.length < 11) return null
  const [a, b] = linhas as [string[], string[]]
  const um = (s: string | undefined): boolean => s?.trim() === '1'
  return {
    semEtiqueta: um(a[1]), pausada: um(a[2]), pendentes: Number(a[4]) || 0,
    temperatura: um(a[10]) || um(a[11]),
    tampaAberta: um(b[2]), semRibbon: um(b[3]), restantes: Number(b[8]) || 0,
  }
}

/** Estado ao vivo de uma impressora cadastrada, como o servidor monta para a tela. */
export type EstadoImpressora = { situacao: Situacao; detalhe: string | null; em: string | null; agenteOnline: boolean; estado: EstadoZebra | null }

export type Situacao = 'pronta' | 'sem-etiqueta' | 'tampa-aberta' | 'sem-ribbon' | 'pausada' | 'temperatura' | 'desconectada' | 'enviado'

/** O problema mais urgente, para avisar o operador (RF-61). */
export function situacaoZebra(e: EstadoZebra | null, metodo: Impressora['metodo']): Situacao {
  if (!e) return 'desconectada'
  if (e.tampaAberta) return 'tampa-aberta'
  if (e.semEtiqueta) return 'sem-etiqueta'
  if (e.semRibbon && metodo === 'ribbon') return 'sem-ribbon'
  if (e.temperatura) return 'temperatura'
  if (e.pausada) return 'pausada'
  return 'pronta'
}

export const NOME_SITUACAO: Record<Situacao, string> = {
  pronta: 'Pronta', 'sem-etiqueta': 'Sem etiqueta', 'tampa-aberta': 'Tampa aberta', 'sem-ribbon': 'Sem ribbon', pausada: 'Pausada',
  temperatura: 'Cabeça fora da temperatura', desconectada: 'Desconectada', enviado: 'Recebe pela fila do sistema',
}

/** Configuração da impressora antes do formato: escuridão, método e deslocamento (RF-59). */
export function ajustarZpl(zpl: string, imp: Impressora): string {
  const k = pontosPorMm(imp.dpi)
  const x = Math.round(imp.deslocamentoXMm * k)
  const y = Math.round(imp.deslocamentoYMm * k)
  const sd = `~SD${String(imp.escuridao).padStart(2, '0')}\n`
  const comLH = /\^LH-?\d+,-?\d+/.test(zpl) ? zpl.replace(/\^LH-?\d+,-?\d+/g, `^LH${x},${y}`) : zpl.replace('^XA', `^XA\n^LH${x},${y}`)
  return sd + comLH.replace('^XA', `^XA\n^MT${imp.metodo === 'ribbon' ? 'T' : 'D'}\n^MNY`)
}

/** Etiqueta de teste: moldura na borda, cruz no centro e os ajustes atuais, com as fontes internas da Zebra. */
export function zplTeste(imp: Impressora): string {
  const k = pontosPorMm(imp.dpi)
  const w = Math.round(imp.larguraMm * k)
  const h = Math.round(imp.alturaMm * k)
  const m = Math.round(1 * k)
  const fonte = Math.max(18, Math.round(3 * k))
  const cx = Math.round(w / 2)
  const cy = Math.round(h / 2)
  const linhas = [
    `${imp.nome}`.slice(0, 30),
    `${imp.larguraMm} x ${imp.alturaMm} mm, ${imp.dpi} dpi`,
    `Escuridao ${imp.escuridao}, desloc. ${imp.deslocamentoXMm}/${imp.deslocamentoYMm} mm`,
  ].map((t) => t.normalize('NFD').replace(/[̀-ͯ]/g, ''))
  const textos = linhas.map((t, i) => `^FO${m * 3},${m * 3 + i * Math.round(fonte * 1.3)}^A0N,${fonte},${fonte}^FD${t}^FS`).join('\n')
  const zpl = `^XA\n^PW${w}\n^LL${h}\n^LH0,0\n^FO${m},${m}^GB${w - 2 * m},${h - 2 * m},${Math.max(2, Math.round(k / 3))}^FS\n^FO${cx - m * 4},${cy}^GB${m * 8},2,2^FS\n^FO${cx},${cy - m * 4}^GB2,${m * 8},2^FS\n${textos}\n^PQ1\n^XZ\n`
  return ajustarZpl(zpl, imp)
}

/** Recalibra o sensor de etiqueta (Zebra ~JC). */
export const ZPL_CALIBRAR = '~JC\n'
