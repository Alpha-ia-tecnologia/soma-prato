export class ErroApi extends Error {
  status: number
  extra: unknown
  constructor(status: number, msg: string, extra?: unknown) {
    super(msg)
    this.status = status
    this.extra = extra
  }
}

/** Restaurante desta aba. Vai em todo pedido para o servidor recusar se a sessão trocou de restaurante em outra aba. */
let empresaDaAba = ''
export const definirEmpresaDaAba = (id: string): void => { empresaDaAba = id }
const cabecalhoEmpresa = (id = empresaDaAba): Record<string, string> => (id ? { 'x-empresa': id } : {})
export const ABA_ANTIGA = 'Você trocou de restaurante em outra aba. Recarregue a página.'

export async function api<T>(metodo: string, url: string, corpo?: unknown, empresaId?: string): Promise<T> {
  let r: Response
  try {
    r = await fetch(url, { method: metodo, headers: corpo === undefined ? cabecalhoEmpresa(empresaId) : { 'content-type': 'application/json', ...cabecalhoEmpresa(empresaId) }, body: corpo === undefined ? undefined : JSON.stringify(corpo) })
  } catch {
    throw new ErroApi(0, 'Sem conexão com o servidor. Confira a internet e tente de novo.')
  }
  const dados = (await r.json().catch(() => ({}))) as { erro?: string; extra?: unknown }
  if (!r.ok) {
    if (r.status === 401 && !url.endsWith('/entrar')) window.dispatchEvent(new Event('sessao-expirou'))
    if (r.status === 409 && dados.erro === ABA_ANTIGA) window.dispatchEvent(new Event('aba-antiga'))
    throw new ErroApi(r.status, dados.erro ?? 'Algo deu errado.', dados.extra)
  }
  return dados as T
}

export function baixar(nome: string, conteudo: BlobPart, tipo: string): void {
  const url = URL.createObjectURL(new Blob([conteudo], { type: tipo }))
  const a = document.createElement('a')
  a.href = url
  a.download = nome
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
}

export const nomeArquivo = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').toLowerCase()

export type ArquivoEnviado = { id: string; nome: string; tipo: string; tamanho: number }

/** Tipo pelo nome, porque alguns sistemas mandam o arquivo sem tipo (m4a, csv, docx). */
const TIPO_POR_EXTENSAO: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', heic: 'image/heic', pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', csv: 'text/csv', txt: 'text/plain',
  mp3: 'audio/mpeg', m4a: 'audio/mp4', mp4: 'audio/mp4', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', wav: 'audio/wav', webm: 'audio/webm', aac: 'audio/aac',
}
export const tipoDoArquivo = (f: File): string => (f.type && f.type !== 'application/octet-stream' ? f.type.split(';')[0]! : (TIPO_POR_EXTENSAO[f.name.split('.').pop()?.toLowerCase() ?? ''] ?? ''))

export async function enviarArquivo(f: File): Promise<ArquivoEnviado> {
  const form = new FormData()
  form.append('arquivo', new File([f], f.name, { type: tipoDoArquivo(f) }))
  let r: Response
  try {
    r = await fetch('/api/arquivos', { method: 'POST', body: form, headers: cabecalhoEmpresa() })
  } catch {
    throw new ErroApi(0, 'Sem conexão com o servidor. Confira a internet e tente de novo.')
  }
  const d = (await r.json().catch(() => ({}))) as ArquivoEnviado & { erro?: string }
  if (!r.ok) {
    if (r.status === 409 && d.erro === ABA_ANTIGA) window.dispatchEvent(new Event('aba-antiga'))
    throw new ErroApi(r.status, d.erro ?? 'Não deu para enviar o arquivo.')
  }
  return d
}

/** Fotos ficam com no máximo 1600 px no lado maior: lê-se bem e ocupa pouco disco. */
export async function reduzirImagem(f: File, max = 1600): Promise<File> {
  if (!tipoDoArquivo(f).startsWith('image/') || tipoDoArquivo(f) === 'image/gif') return f
  const img = await createImageBitmap(f).catch(() => null)
  if (!img) return f
  const k = Math.min(1, max / Math.max(img.width, img.height))
  if (k === 1 && f.size < 1_500_000) return f
  const c = document.createElement('canvas')
  c.width = Math.round(img.width * k)
  c.height = Math.round(img.height * k)
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
  const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, 'image/jpeg', 0.85))
  return blob ? new File([blob], f.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' }) : f
}
