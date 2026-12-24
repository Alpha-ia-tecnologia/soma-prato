import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { precoParaCmv } from '../../shared/preco.ts'
import { lerNumero } from '../../shared/arredondar.ts'
import { brl } from '../ui.tsx'
import { Icone } from '../icones.tsx'
import prato from './apresentacao/prato.webp'
import './apresentacao/apresentacao.css'
import { custoExemplo, custoInicial, ingredientes, metaExemplo, nutrientes, porcao, precoExemplo } from './apresentacao/exemplo.ts'
import { Cozinha, TelasDoApp, useNumeroAnimado, useVisivel } from './apresentacao/Telas.tsx'

const links = [
  ['como-funciona', 'Como funciona'],
  ['telas', 'Telas do app'],
  ['recursos', 'Demonstração'],
  ['simulador', 'Simulador'],
  ['duvidas', 'Dúvidas'],
]

const tracos = {
  avancar: 'M3 12h17m-7-7 7 7-7 7',
  preco: 'M2 19 10 9l4 4 8-10m-6 0h6v6',
  garfo: 'M6 2v7a5 5 0 0 0 10 0V2M11 2v7m0 5v8',
  ficha: 'M8 3H5a2 2 0 0 0-2 2v15a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2h-3M8 2h8v4H8zM7.5 11h.1m3.4 0h5M7.5 16h.1m3.4 0h5',
  custos: 'M21 5c0 4-13 4-13 0s13-4 13 0Zm-13 0v3m13-3v8c0 1.3-2 2.5-5 2.8M21 9c0 1.3-2 2.5-5 2.8M14 14c0 4-12 4-12 0s12-4 12 0Zm0 0v5c0 4-12 4-12 0v-5',
  folha: 'M6 18c-6-9 3-14 15-15 0 11-4 19-13 16m-5 3c2-6 6-10 12-14',
  servir: 'M3 17a9 9 0 0 1 18 0M2 17h20v3H2zM12 8V4m-2 0h4M7 14a6 6 0 0 1 3-3',
  menu: 'M3 6h18M3 12h18M3 18h18',
  fechar: 'M5 5l14 14M5 19 19 5',
}

function Simbolo({ nome }: { nome: keyof typeof tracos }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={tracos[nome]} />
    </svg>
  )
}

const etapas = [
  { icone: 'ficha', titulo: 'Ficha técnica', resumo: 'Informe os ingredientes e o rendimento.', texto: 'Digite a receita ou importe uma planilha. Com a IA ativada, você também pode enviar uma foto, um documento ou um áudio e conferir cada ingrediente.' },
  { icone: 'custos', titulo: 'Custos e preço', resumo: 'Calcule quanto custa cada porção.', texto: 'O SomaPrato soma os ingredientes e os outros custos, como a embalagem. Você escolhe a meta de CMV e confere o preço sugerido antes de validar a venda.' },
  { icone: 'folha', titulo: 'Tabela nutricional', resumo: 'Revise a tabela e imprima a etiqueta.', texto: 'Confira os valores por porção e por 100 g, os alergênicos e as advertências. Depois da aprovação da nutricionista responsável, gere a etiqueta em PDF ou imprima na cozinha.' },
  { icone: 'servir', titulo: 'Cardápio', resumo: 'Publique os pratos com preço validado.', texto: 'Escolha os pratos aprovados e personalize as cores, as fotos e a marca. Compartilhe o cardápio por link ou QR code e prepare versões para impressão, TV, Instagram e delivery.' },
] as const
type Etapa = typeof etapas[number]['icone']

const perguntas = [
  ['Como funciona o período de teste?', 'Você tem 14 dias para testar o SomaPrato. Ao criar a conta, pode começar com três pratos de exemplo ou cadastrar suas próprias receitas. Ao fim do teste, sem uma assinatura ativa, os dados continuam disponíveis para consulta.'],
  ['Posso importar receitas de uma planilha ou foto?', 'Sim. Importe uma planilha XLSX ou CSV. Com os recursos de IA habilitados, você também pode enviar fotos, documentos e áudios. Você confere a leitura antes de salvar. O uso de IA tem limites mensais por plano.'],
  ['De onde vêm os dados nutricionais?', 'O SomaPrato usa a Tabela Brasileira de Composição de Alimentos (TACO) e os dados que você cadastra a partir dos rótulos dos fornecedores. A nutricionista responsável técnica revisa e aprova a tabela de cada prato.'],
  ['Preciso de uma impressora térmica?', 'Você pode baixar a etiqueta em PDF. Para imprimir diretamente na cozinha, configure uma impressora compatível e instale o agente de impressão no computador ligado a ela.'],
  ['Posso usar no celular e no computador?', 'Sim. Acesse com a mesma conta nos dois aparelhos. Os dados ficam no servidor, então você precisa de uma conexão para consultar e salvar as fichas.'],
  ['Posso cadastrar minha equipe e mais de um restaurante?', 'Sim. Você pode alternar entre restaurantes com o mesmo login. Em cada um, defina quem administra a conta, aprova as fichas, valida os preços ou imprime as etiquetas.'],
]

function Logo() {
  return <a className="ap-marca" href="#topo" aria-label="SomaPrato, voltar ao topo"><img src="/somaprato.png" width="640" height="153" alt="SomaPrato" /></a>
}

function Cabecalho() {
  const [aberto, setAberto] = useState(false)
  const menu = useRef<HTMLButtonElement>(null)
  const topo = useRef<HTMLElement>(null)
  useEffect(() => {
    if (!aberto) return
    const fora = (ev: Event) => { if (!topo.current?.contains(ev.target as Node)) setAberto(false) }
    const tecla = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') { setAberto(false); menu.current?.focus() }
    }
    document.addEventListener('pointerdown', fora)
    document.addEventListener('focusin', fora)
    document.addEventListener('keydown', tecla)
    return () => {
      document.removeEventListener('pointerdown', fora)
      document.removeEventListener('focusin', fora)
      document.removeEventListener('keydown', tecla)
    }
  }, [aberto])
  return (
    <header className="ap-topo ap-limite" ref={topo} onClick={(ev) => { if ((ev.target as Element).closest('a')) setAberto(false) }}>
      <Logo />
      <button type="button" className="ap-menu" ref={menu} aria-expanded={aberto} aria-controls="navegacao" aria-label={aberto ? 'Fechar menu' : 'Abrir menu'} onClick={() => setAberto(!aberto)}>
        <Simbolo nome={aberto ? 'fechar' : 'menu'} />
      </button>
      <nav id="navegacao" aria-label="Página inicial" className={aberto ? 'ap-aberto' : ''}>
        {links.map(([id, nome]) => <a key={id} href={`#${id}`}>{nome}</a>)}
      </nav>
      <a className="ap-entrar" href="#/entrar">Entrar</a>
      <a className="ap-acao" href="#/cadastro">Criar conta</a>
    </header>
  )
}

function Abertura() {
  return (
    <section className="ap-abertura" aria-labelledby="chamada">
      <div className="ap-limite">
        <h1 id="chamada">Da ficha técnica <span>ao preço<br /> de venda.</span></h1>
        <p>Calcule custos, gere tabelas nutricionais e crie o cardápio do seu restaurante em um só lugar.</p>
        <div className="ap-acoes">
          <a className="ap-acao ap-ver" href="#telas">Ver demonstração <Simbolo nome="avancar" /></a>
          <a className="ap-secundaria" href="#/cadastro">Criar conta</a>
        </div>
      </div>
      <figure className="ap-prato" aria-label="Exemplo de preço e valor energético para uma porção">
        <img src={prato} width="1774" height="887" alt="Bowl de frango grelhado com arroz, abacate, tomate e folhas" fetchPriority="high" />
        <figcaption>
          <span className="ap-dado ap-preco">
            <svg className="ap-traco" viewBox="0 0 116 112" aria-hidden="true"><path d="M2 2Q18 77 105 100" pathLength={1} /><circle cx="105" cy="100" r="9" /></svg>
            <Simbolo nome="preco" />
            <span>Preço sugerido<strong>{brl(precoExemplo)}</strong></span>
          </span>
          <span className="ap-dado ap-energia">
            <svg className="ap-traco" viewBox="0 0 214 60" aria-hidden="true"><path d="M212 27C156 0 86 78 12 18" pathLength={1} /><circle cx="12" cy="18" r="9" /></svg>
            <Simbolo nome="garfo" />
            <span>Por porção<strong>452 kcal</strong></span>
          </span>
        </figcaption>
      </figure>
    </section>
  )
}

function Fluxo({ escolher }: { escolher: (etapa: Etapa) => void }) {
  const [ref, visto] = useVisivel<HTMLElement>(true)
  return (
    <section id="como-funciona" ref={ref} className={`ap-fluxo ap-anima${visto ? ' ap-visto' : ''}`}>
      <div className="ap-limite">
        <div>
          <h2>Como funciona</h2>
          <p>Cadastre a receita uma vez e use os mesmos dados em cada etapa.</p>
        </div>
        <ol>
          {etapas.map((item, i) => (
            <li key={item.icone} className="ap-fluxo-etapa" style={{ '--i': i } as CSSProperties}>
              <a href="#recursos" onClick={() => escolher(item.icone)}>
                <span><Simbolo nome={item.icone} /></span>
                <h3>{item.titulo}</h3>
              </a>
              {i < etapas.length - 1 && <Simbolo nome="avancar" />}
              <p>{item.resumo}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  )
}

function Amostra({ etapa, precoMenu }: { etapa: Etapa; precoMenu: number | null }) {
  const [quantidade, setQuantidade] = useState(1)
  const lote = etapa === 'ficha' || etapa === 'custos'
  const porcoes = lote ? quantidade : 1
  return (
    <div className={`ap-amostra ap-${etapa}`}>
      <div className="ap-folha-exemplo">
        <div className="ap-resumo">
          <img src={prato} alt="" width="80" height="80" loading="lazy" />
          <div>
            <h3>Bowl de frango grelhado</h3>
            <p>{porcoes} {porcoes === 1 ? 'porção' : 'porções'} de {porcao} g</p>
          </div>
        </div>
        {lote && (
          <div className="ap-porcoes">
            <span>Porções</span>
            <button type="button" disabled={quantidade === 1} aria-label="Diminuir porções" onClick={() => setQuantidade(quantidade - 1)}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
            </button>
            <output aria-label="Porções">{quantidade}</output>
            <button type="button" disabled={quantidade === 99} aria-label="Aumentar porções" onClick={() => setQuantidade(quantidade + 1)}><Icone nome="mais_sinal" /></button>
          </div>
        )}
        {lote && (
          <table>
            <thead><tr><th>Ingrediente</th><th>{etapa === 'ficha' ? 'Quantidade' : 'Custo'}</th></tr></thead>
            <tbody>
              {ingredientes.map(([nome, gramas, centavos]) => (
                <tr key={nome}><td>{nome}</td><td>{etapa === 'ficha' ? `${(gramas * quantidade).toLocaleString('pt-BR')} g` : brl(centavos * quantidade / 100)}</td></tr>
              ))}
            </tbody>
            {etapa === 'custos' && <tfoot><tr><th>Custo total</th><td>{brl(custoExemplo * quantidade)}</td></tr></tfoot>}
          </table>
        )}
        {etapa === 'folha' && (
          <table>
            <thead><tr><th>Informação nutricional</th><th>100 g</th><th>{porcao} g</th></tr></thead>
            <tbody>{nutrientes.map(([nome, cem, total]) => <tr key={nome}><td>{nome}</td><td>{cem}</td><td>{total}</td></tr>)}</tbody>
          </table>
        )}
        {etapa === 'servir' && <p>Frango grelhado sobre arroz integral com abacate, tomate-cereja, repolho-roxo e rúcula.</p>}
        {etapa === 'custos' && <div className="ap-total"><span>Preço por porção a {metaExemplo}% de CMV</span> {brl(precoExemplo)}</div>}
        {etapa === 'servir' && <div className="ap-total"><span>{precoMenu === null ? 'Preço no cardápio' : 'Preço simulado'}</span> {brl(precoMenu ?? precoExemplo)}</div>}
        {(etapa === 'custos' || etapa === 'servir') && <a className="ap-simular" href="#simulador">Simular outro preço <Simbolo nome="avancar" /></a>}
      </div>
      <small>{etapa === 'folha' ? 'Trecho de uma tabela ilustrativa' : 'Exemplo com dados ilustrativos'}</small>
    </div>
  )
}

function Demonstracao() {
  const [ativa, setAtiva] = useState<Etapa>('ficha')
  const [precoMenu, setPrecoMenu] = useState<number | null>(null)
  return (
    <>
      <Fluxo escolher={setAtiva} />
      <TelasDoApp />
      <Cozinha />
      <section className="ap-demo ap-limite" id="recursos" aria-label="Demonstração dos recursos">
        <div>
          <h2>Veja o SomaPrato em ação</h2>
          <div className="ap-escolha">
            {etapas.map(({ icone, titulo, texto }) => (
              <div key={icone}>
                <button type="button" aria-expanded={ativa === icone} aria-disabled={ativa === icone} aria-controls={`recurso-${icone} amostra`} onClick={() => setAtiva(icone)}>
                  <Simbolo nome={icone} />{titulo}<Icone nome="seta" />
                </button>
                <div id={`recurso-${icone}`} hidden={ativa !== icone}><p>{texto}</p></div>
              </div>
            ))}
          </div>
        </div>
        <div id="amostra"><Amostra etapa={ativa} precoMenu={precoMenu} /></div>
      </section>
      <Simulador mostrar={(preco) => {
        setPrecoMenu(preco)
        if (preco !== null) setAtiva('servir')
      }} />
    </>
  )
}

function Simulador({ mostrar }: { mostrar: (preco: number | null) => void }) {
  const [custo, setCusto] = useState(custoInicial)
  const [meta, setMeta] = useState(metaExemplo)
  // Aceita tanto a vírgula brasileira quanto o ponto decimal do teclado do celular.
  const entrada = custo.trim().replace(/^(\d{1,3})\.(\d{3})(?=,|$)/, '$1$2')
  const valor = /^\d+([,.]\d{0,2})?$/.test(entrada) ? lerNumero(entrada) : null
  const valido = valor != null && valor >= 0.01 && valor < 1000000
  const preco = valido ? precoParaCmv(valor, meta / 100) : null
  const precoMostrado = useNumeroAnimado(preco)
  return (
    <section id="simulador" className="ap-simulador">
      <div className="ap-limite">
        <div>
          <h2>Quanto cobrar pelo seu prato?</h2>
          <p>O custo da mercadoria vendida (CMV) indica quanto do preço de venda vai para os ingredientes e outros custos do prato. Informe o custo por porção e ajuste essa porcentagem para ver o preço sugerido.</p>
          <button type="button" onClick={() => { setCusto(custoInicial); setMeta(metaExemplo); mostrar(null) }}><Icone nome="historico" /> Restaurar exemplo</button>
        </div>
        <div className="ap-calculo">
          <label htmlFor="custo">Custo por porção</label>
          <div className="ap-moeda"><span>R$</span><input id="custo" inputMode="decimal" value={custo} maxLength={10} onChange={(ev) => setCusto(ev.target.value)} aria-invalid={!valido} aria-describedby={valido ? undefined : 'erro-custo'} /></div>
          {!valido && <p id="erro-custo" role="alert">Digite um valor de 0,01 a 999.999,99, como 11,20.</p>}
          <label htmlFor="meta">Meta de CMV <span>{meta}%</span></label>
          <input type="range" min="20" max="50" id="meta" value={meta} aria-valuetext={`${meta}%`} onChange={(ev) => setMeta(Number(ev.target.value))} />
          <output htmlFor="custo meta">
            <span>Preço sugerido</span>
            <strong><span aria-hidden="true">{brl(preco === null ? null : precoMostrado)}</span><span className="sr">{brl(preco)}</span></strong>
            {preco !== null && valido && <small>Sobram {brl(preco - valor)} para as demais despesas e o lucro.</small>}
          </output>
          {preco !== null && <a className="ap-simular" href="#amostra" onClick={() => mostrar(preco)}>Ver preço no cardápio <Simbolo nome="avancar" /></a>}
        </div>
      </div>
    </section>
  )
}

function Duvidas() {
  return (
    <section className="ap-duvidas ap-limite" id="duvidas">
      <h2>Dúvidas frequentes</h2>
      <div>
        {perguntas.map(([pergunta, resposta]) => (
          <details key={pergunta}>
            <summary>{pergunta}<Icone nome="mais_sinal" /></summary>
            <p>{resposta}</p>
          </details>
        ))}
      </div>
    </section>
  )
}

export function Apresentacao() {
  useEffect(() => {
    document.title = 'SomaPrato | Ficha técnica, tabela nutricional e preço de venda'
    // No acesso direto, o carregamento das fontes pode mudar a altura das seções anteriores.
    const ancora = location.hash
    if (ancora) void document.fonts.ready.then(() => {
      if (location.hash === ancora) document.getElementById(ancora.slice(1))?.scrollIntoView()
    })
    return () => { document.title = 'SomaPrato' }
  }, [])
  return (
    <div className="apresentacao" id="topo">
      <Cabecalho />
      <main>
        <Abertura />
        <Demonstracao />
        <Duvidas />
        <section className="ap-convite">
          <div className="ap-limite">
            <div>
              <h2>Comece com a sua primeira receita.</h2>
              <p>Teste o SomaPrato por 14 dias com seus pratos ou com os três exemplos do cadastro.</p>
            </div>
            <a className="ap-acao" href="#/cadastro">Criar conta <Simbolo nome="avancar" /></a>
          </div>
        </section>
      </main>
      <footer className="ap-limite">
        <Logo />
        <nav aria-label="Rodapé">{links.map(([id, nome]) => <a key={id} href={`#${id}`}>{nome}</a>)}</nav>
        <a className="ap-entrar" href="#/entrar">Entrar</a>
      </footer>
    </div>
  )
}
