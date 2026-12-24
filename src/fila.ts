/** `nao-salvo` só acaba quando o servidor confirma: a tela nunca diz que salvou por conta própria. */
export type SituacaoFila = 'salvo' | 'salvando' | 'nao-salvo'

type Item<T> = { dados: T; timer: ReturnType<typeof setTimeout> | null; envio: Promise<boolean> | null; falhas: number }

type Opcoes<T> = {
  /** Milissegundos sem digitar antes de enviar. */
  espera: number
  /** Milissegundos até cada nova tentativa; a última se repete. */
  tentativas: number[]
  enviar: (id: string, dados: T) => Promise<void>
  /** Erro passageiro (rede, servidor fora do ar): a edição continua na fila. */
  repetir: (erro: unknown) => boolean
  /** Erro que não adianta repetir: a edição já saiu da fila. */
  desistiu: (id: string, erro: unknown) => void
  mudou: (s: SituacaoFila) => void
}

/** Edições esperando para ir ao servidor, uma por ficha, ingrediente ou cardápio, sempre com a versão mais nova. */
export class FilaDeSalvar<T> {
  #itens = new Map<string, Item<T>>()
  #o: Opcoes<T>
  #vista: SituacaoFila = 'salvo'

  constructor(o: Opcoes<T>) { this.#o = o }

  get tamanho(): number { return this.#itens.size }

  get situacao(): SituacaoFila {
    if (!this.#itens.size) return 'salvo'
    return [...this.#itens.values()].some((i) => i.falhas > 0) ? 'nao-salvo' : 'salvando'
  }

  pendente(id: string): T | undefined { return this.#itens.get(id)?.dados }

  agendar(id: string, dados: T): void {
    const i = this.#itens.get(id) ?? { dados, timer: null, envio: null, falhas: 0 }
    i.dados = dados
    this.#itens.set(id, i)
    this.#marcar(id, i, this.#o.espera)
    this.#avisar()
  }

  /** Envia tudo já. Devolve se tudo o que estava na fila foi salvo dentro do prazo. */
  async tentarAgora(prazo = 10_000): Promise<boolean> {
    let timer: ReturnType<typeof setTimeout> | undefined
    const fim = new Promise<boolean>((ok) => { timer = setTimeout(() => ok(false), prazo) })
    const envios = Promise.all([...this.#itens.keys()].map((id) => this.#mandar(id))).then((r) => r.every(Boolean))
    try {
      return await Promise.race([envios, fim])
    } finally {
      clearTimeout(timer)
    }
  }

  /** Esvazia a fila sem enviar (a tela que cuidava dela saiu). */
  parar(): void {
    for (const i of this.#itens.values()) if (i.timer) clearTimeout(i.timer)
    this.#itens.clear()
  }

  #marcar(id: string, i: Item<T>, ms: number): void {
    if (i.timer) clearTimeout(i.timer)
    i.timer = setTimeout(() => void this.#mandar(id), ms)
  }

  #avisar(): void {
    if (this.situacao === this.#vista) return
    this.#vista = this.situacao
    this.#o.mudou(this.#vista)
  }

  #mandar(id: string): Promise<boolean> {
    const i = this.#itens.get(id)
    if (!i) return Promise.resolve(true)
    if (i.timer) { clearTimeout(i.timer); i.timer = null }
    i.envio ??= this.#enviar(id, i).finally(() => { i.envio = null })
    return i.envio
  }

  async #enviar(id: string, i: Item<T>): Promise<boolean> {
    for (;;) {
      const dados = i.dados
      try {
        await this.#o.enviar(id, dados)
      } catch (erro) {
        if (this.#itens.get(id) !== i) return false
        if (this.#o.repetir(erro)) {
          const t = this.#o.tentativas
          this.#marcar(id, i, t[Math.min(i.falhas, t.length - 1)]!)
          i.falhas++
        } else {
          this.#tirar(id, i)
          this.#o.desistiu(id, erro)
        }
        this.#avisar()
        return false
      }
      if (this.#itens.get(id) !== i) return false
      i.falhas = 0
      // O que foi digitado durante o envio vai em seguida.
      if (i.dados === dados) {
        this.#tirar(id, i)
        this.#avisar()
        return true
      }
    }
  }

  #tirar(id: string, i: Item<T>): void {
    if (i.timer) clearTimeout(i.timer)
    this.#itens.delete(id)
  }
}

/** Compara dois documentos sem olhar a ordem das chaves, as que estão como `undefined` nem os espaços nas pontas, que o servidor apara. */
export function mesmoConteudo(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true
  if (typeof a === 'string' && typeof b === 'string') return a.trim() === b.trim()
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null || Array.isArray(a) !== Array.isArray(b)) return false
  const x = a as Record<string, unknown>
  const y = b as Record<string, unknown>
  return [...new Set([...Object.keys(x), ...Object.keys(y)])].every((k) => mesmoConteudo(x[k], y[k]))
}

/** Lista nova do servidor, com o que ainda não foi salvo aqui no lugar da versão dele (inclusive a revisão, para o servidor notar conflito). */
export function manterPendentes<D extends { dados: { id: string } }>(servidor: D[], daqui: D[], pendente: (id: string) => boolean): D[] {
  const meus = new Map(daqui.filter((d) => pendente(d.dados.id)).map((d) => [d.dados.id, d]))
  const ids = new Set(servidor.map((d) => d.dados.id))
  return [...servidor.map((d) => meus.get(d.dados.id) ?? d), ...[...meus.values()].filter((d) => !ids.has(d.dados.id))]
}
