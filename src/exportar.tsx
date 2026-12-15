import { abasRelatorio, relatorioPdf, type Relatorio } from '../shared/relatorio.ts'
import { escreverXlsx } from '../shared/xlsx.ts'
import { baixar, nomeArquivo } from './api.ts'

const agoraBR = (): string => new Date().toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })

/** Baixa o mesmo relatório como planilha (.xlsx) ou PDF A4. */
export function baixarRelatorio(r: Relatorio, tipo: 'xlsx' | 'pdf', nome = r.titulo): void {
  const arquivo = nomeArquivo(nome)
  if (tipo === 'xlsx') baixar(`${arquivo}.xlsx`, escreverXlsx(abasRelatorio(r)) as BlobPart, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
  else baixar(`${arquivo}.pdf`, relatorioPdf(r, `Gerado em ${agoraBR()}`) as BlobPart, 'application/pdf')
}

export function BotoesRelatorio({ relatorio, nome }: { relatorio: () => Relatorio; nome?: string }) {
  return (
    <span className="botoes">
      <button className="discreto" onClick={() => baixarRelatorio(relatorio(), 'xlsx', nome)}>Baixar planilha (.xlsx)</button>
      <button className="discreto" onClick={() => baixarRelatorio(relatorio(), 'pdf', nome)}>Baixar PDF</button>
    </span>
  )
}
