import { useEffect, useState } from 'react'
import { NOME_LUPA } from '../../shared/advertencias.ts'
import { precoAtual } from '../../shared/calculo.ts'
import { formatar, type BlocoRelatorio, type Relatorio } from '../../shared/relatorio.ts'
import type { Prato } from '../../shared/tipos.ts'
import { api } from '../api.ts'
import { useApp } from '../estado.tsx'
import { BotoesRelatorio } from '../exportar.tsx'
import { data } from '../ui.tsx'

const ABAS = [
  ['cmv', 'CMV acima da meta'],
  ['lupa', 'Pratos com lupa'],
  ['precos', 'Preços desatualizados'],
  ['etiquetas', 'Etiquetas impressas'],
] as const
type Aba = (typeof ABAS)[number][0]

const DIA = 86_400_000
const hojeISO = (): string => new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10)
const diasDesde = (iso: string): number => Math.floor((Date.now() - new Date(`${iso}T12:00`).getTime()) / DIA)

/** Relatório com links na primeira coluna de cada tabela (só na tela). */
type Tela = { relatorio: Relatorio; links: (string | null)[][] }

export function TelaRelatorios({ aba }: { aba?: string }) {
  const atual: Aba = ABAS.some((a) => a[0] === aba) ? (aba as Aba) : 'cmv'
  return (
    <div className="pagina">
      <a className="voltar so-celular" href="#/mais">Mais</a>
      <div className="cabecalho"><h1>Relatórios</h1></div>
      <nav className="abas" aria-label="Relatórios">
        {ABAS.map(([id, nome]) => <a key={id} href={`#/relatorios/${id}`} aria-current={atual === id ? 'page' : undefined}>{nome}</a>)}
      </nav>
      {atual === 'cmv' && <Cmv />}
      {atual === 'lupa' && <Lupa />}
      {atual === 'precos' && <Precos />}
      {atual === 'etiquetas' && <Etiquetas />}
    </div>
  )
}

function usePratos(): Prato[] {
  const { e } = useApp()
  return e.pratos.map((d) => d.dados).filter((p) => !p.arquivado && p.tipo === 'prato').sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))
}

function Mostrar({ t, vazio }: { t: Tela; vazio: string }) {
  return (
    <section className="bloco relatorio">
      <div className="cabecalho-bloco">
        <div>
          <h2>{t.relatorio.titulo}</h2>
          {t.relatorio.subtitulo && <p className="explica">{t.relatorio.subtitulo}</p>}
        </div>
        <BotoesRelatorio relatorio={() => t.relatorio} />
      </div>
      {t.relatorio.blocos.map((b, i) => <Bloco key={i} b={b} links={t.links[i] ?? []} vazio={vazio} />)}
    </section>
  )
}

function Bloco({ b, links, vazio }: { b: BlocoRelatorio; links: (string | null)[]; vazio: string }) {
  if (b.tipo === 'texto') return <p>{b.texto}</p>
  if (b.tipo === 'pares') return (
    <dl className="pares">{b.pares.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
  )
  return (
    <>
      {b.titulo && <h3>{b.titulo}</h3>}
      {!b.linhas.length ? <p className="vazio-curto">{vazio}</p> : (
        <div className="rolagem">
          <table className="tabela-relatorio pilha-celular">
            <thead><tr>{b.colunas.map((c) => <th key={c.titulo} scope="col" className={c.formato ? 'num' : ''}>{c.titulo}</th>)}</tr></thead>
            <tbody>
              {b.linhas.map((l, i) => (
                <tr key={i} className={b.negrito?.includes(i) ? 'total' : ''}>
                  {l.map((v, j) => {
                    const c = b.colunas[j]!
                    const txt = formatar(v, c)
                    return j === 0
                      ? <th key={j} scope="row">{links[i] ? <a href={links[i]!}>{txt}</a> : txt}</th>
                      : <td key={j} className={c.formato ? 'num' : ''} data-rotulo={c.titulo}>{txt}</td>
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}

function Cmv() {
  const { info } = useApp()
  const pratos = usePratos().map((p) => ({ p, c: info(p.id)!.analise.custo })).filter((x) => x.c.acimaDaMeta)
    .sort((a, b) => (b.c.cmvPraticado! - b.c.cmvAlvo) - (a.c.cmvPraticado! - a.c.cmvAlvo))
  const t: Tela = {
    relatorio: {
      titulo: 'Pratos com CMV acima da meta',
      subtitulo: 'CMV = custo de cada unidade vendida ÷ preço praticado. Os custos usam o preço de compra mais recente de cada ingrediente.',
      blocos: [{
        tipo: 'tabela',
        colunas: [{ titulo: 'Prato', peso: 3 }, { titulo: 'Custo', formato: 'moeda' }, { titulo: 'Preço praticado', formato: 'moeda' }, { titulo: 'CMV', formato: 'pct' }, { titulo: 'Meta', formato: 'pct' }, { titulo: 'Preço para a meta', formato: 'moeda' }],
        linhas: pratos.map(({ p, c }) => [p.nome, c.total, c.praticado, c.cmvPraticado! * 100, c.cmvAlvo * 100, c.sugerido]),
      }],
    },
    links: [pratos.map(({ p }) => `#/prato/${p.id}/preco`)],
  }
  return <Mostrar t={t} vazio="Nenhum prato acima da meta. Pratos sem preço praticado não entram aqui." />
}

function Lupa() {
  const { info } = useApp()
  const pratos = usePratos().map((p) => ({ p, i: info(p.id)! })).filter((x) => x.i.analise.lupas.length)
  const t: Tela = {
    relatorio: {
      titulo: 'Pratos com lupa',
      subtitulo: 'Levam a lupa ALTO EM na frente da embalagem (RDC 429/2020).',
      blocos: [{
        tipo: 'tabela',
        colunas: [{ titulo: 'Prato', peso: 3 }, { titulo: 'Alto em', peso: 3 }, { titulo: 'Situação', peso: 2 }],
        linhas: pratos.map(({ p, i }) => [p.nome, i.analise.lupas.map((k) => NOME_LUPA[k].toLowerCase()).join(', '), i.situacao === 'imprimir' ? `aprovado (versão ${i.aprovacao!.numero})` : i.situacao === 'aprovar' ? 'esperando aprovação' : 'incompleto']),
      }],
    },
    links: [pratos.map(({ p }) => `#/prato/${p.id}/tabela`)],
  }
  return <Mostrar t={t} vazio="Nenhum prato leva lupa." />
}

function Precos() {
  const { e, ctx } = useApp()
  // Ingredientes usados em algum prato ou preparação, direto.
  const usos = new Map<string, string[]>()
  for (const p of e.pratos.map((d) => d.dados).filter((x) => !x.arquivado))
    for (const i of p.itens) if (i.ref.tipo === 'ingrediente') usos.set(i.ref.id, [...(usos.get(i.ref.id) ?? []), p.nome])
  const linhas = [...ctx.ingredientes.values()].filter((i) => !i.arquivado && usos.has(i.id)).map((i) => ({ i, preco: precoAtual(i) }))
    .filter(({ preco }) => !preco || diasDesde(preco.data) > 30)
    .sort((a, b) => (a.preco?.data ?? '').localeCompare(b.preco?.data ?? ''))
  const t: Tela = {
    relatorio: {
      titulo: 'Ingredientes com preço sem atualização há mais de 30 dias',
      subtitulo: `Só ingredientes usados em pratos. Referência: ${data(hojeISO())}.`,
      blocos: [{
        tipo: 'tabela',
        colunas: [{ titulo: 'Ingrediente', peso: 2.5 }, { titulo: 'Último preço', formato: 'moeda' }, { titulo: 'Por' }, { titulo: 'Data' }, { titulo: 'Dias', formato: 'num', casas: 0 }, { titulo: 'Fornecedor', peso: 1.5 }, { titulo: 'Usado em', peso: 3 }],
        linhas: linhas.map(({ i, preco }) => [i.nome, preco?.valor ?? null, preco ? `${preco.tamanho} ${preco.unidade}` : 'sem preço', preco ? data(preco.data) : '—', preco ? diasDesde(preco.data) : null, preco?.fornecedor || '—', usos.get(i.id)!.join(', ')]),
      }],
    },
    links: [linhas.map(({ i }) => `#/ingrediente/${i.id}`)],
  }
  return <Mostrar t={t} vazio="Todos os preços foram atualizados nos últimos 30 dias." />
}

type Impressao = { id: string; em: string; usuario: string; unidadeId: string | null; pratoId: string; prato: string; versao: number; copias: number; situacao: string; lote: string; validade: string; formato: string }

function Etiquetas() {
  const { e, avisar } = useApp()
  const [de, setDe] = useState(() => new Date(Date.now() - 30 * DIA).toISOString().slice(0, 10))
  const [ate, setAte] = useState(hojeISO)
  const [lista, setLista] = useState<Impressao[] | null>(null)
  useEffect(() => {
    if (!de || !ate) return
    setLista(null)
    api<Impressao[]>('GET', `/api/relatorios/impressoes?de=${de}&ate=${ate}`).then(setLista, (err: Error) => avisar(err.message, 'erro'))
  }, [de, ate, avisar])
  const unidade = (id: string | null): string => e.unidades.find((u) => u.id === id)?.nome ?? '—'
  const porPrato = new Map<string, { nome: string; vezes: number; etiquetas: number }>()
  for (const i of lista ?? []) {
    const x = porPrato.get(i.pratoId) ?? { nome: i.prato, vezes: 0, etiquetas: 0 }
    x.vezes++
    x.etiquetas += i.copias
    porPrato.set(i.pratoId, x)
  }
  const resumo = [...porPrato.entries()].sort((a, b) => b[1].etiquetas - a[1].etiquetas)
  const total = resumo.reduce((s, [, x]) => s + x.etiquetas, 0)
  const t: Tela = {
    relatorio: {
      titulo: 'Etiquetas impressas por período',
      subtitulo: `De ${data(de)} a ${data(ate)}. Não conta impressões que falharam ou foram canceladas.`,
      blocos: [
        { tipo: 'tabela', titulo: 'Por prato', colunas: [{ titulo: 'Prato', peso: 3 }, { titulo: 'Impressões', formato: 'num', casas: 0 }, { titulo: 'Etiquetas', formato: 'num', casas: 0 }],
          linhas: [...resumo.map(([, x]) => [x.nome, x.vezes, x.etiquetas]), ['Total', lista?.length ?? 0, total]], negrito: [resumo.length] },
        { tipo: 'tabela', titulo: 'Cada impressão', colunas: [{ titulo: 'Data', peso: 1.4 }, { titulo: 'Prato', peso: 2.6 }, { titulo: 'Versão', formato: 'num', casas: 0 }, { titulo: 'Etiquetas', formato: 'num', casas: 0 }, { titulo: 'Lote' }, { titulo: 'Validade' }, { titulo: 'Quem', peso: 1.3 }, { titulo: 'Unidade', peso: 1.3 }],
          linhas: (lista ?? []).map((i) => [new Date(i.em).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }), i.prato, i.versao, i.copias, i.lote || '—', i.validade ? data(i.validade) : '—', i.usuario, unidade(i.unidadeId)]) },
      ],
    },
    links: [resumo.map(([id]) => `#/prato/${id}`), (lista ?? []).map(() => null)],
  }
  return (
    <>
      <div className="campos-linha periodo">
        <label>De <input type="date" value={de} max={ate} onChange={(ev) => setDe(ev.target.value)} /></label>
        <label>Até <input type="date" value={ate} min={de} onChange={(ev) => setAte(ev.target.value)} /></label>
      </div>
      {lista === null ? <p>Carregando…</p> : <Mostrar t={t} vazio="Nenhuma etiqueta impressa no período." />}
    </>
  )
}
