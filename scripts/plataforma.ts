// Comandos da plataforma (restaurantes e planos).
//   npm run plataforma -- lista
//   npm run plataforma -- situacao <apelido> <teste|ativa|suspensa>   (teste abre mais 14 dias)
//   npm run plataforma -- plano <apelido> <plano>
import { abrirPool, bancoDoEsquema } from '../server/pg/banco.ts'
import { criarEsquemaPlataforma, PLATAFORMA } from '../server/pg/esquema.ts'
import { PLANOS } from '../server/plataforma/planos.ts'

const SITUACOES = ['teste', 'ativa', 'suspensa']
const [comando, apelido, valor] = process.argv.slice(2)
const USO = 'Uso: npm run plataforma -- lista | situacao <apelido> <teste|ativa|suspensa> | plano <apelido> <plano>'

const url = process.env.BANCO_URL
if (!url) {
  console.error('Preencha BANCO_URL com o endereço do Postgres.')
  process.exit(1)
}
if (comando !== 'lista' && !(comando === 'situacao' || comando === 'plano') ) {
  console.error(USO)
  process.exit(1)
}
if (comando !== 'lista' && (!apelido || !valor)) {
  console.error(USO)
  process.exit(1)
}
if (comando === 'situacao' && !SITUACOES.includes(valor!)) {
  console.error(`Situação inválida. Use: ${SITUACOES.join(', ')}.`)
  process.exit(1)
}
if (comando === 'plano' && !PLANOS[valor!]) console.warn(`Atenção: o plano ${valor} não está em planos.ts e fica com os limites do teste. Conhecidos: ${Object.keys(PLANOS).join(', ')}.`)

const pool = abrirPool(url, 2)
try {
  await criarEsquemaPlataforma(pool)
  const p = bancoDoEsquema(pool, PLATAFORMA)
  if (comando === 'lista') {
    const e = await p.todos<{ apelido: string; nome: string; situacao: string; plano: string; teste_ate: string | null; pessoas: number }>(
      'SELECT e.apelido, e.nome, e.situacao, e.plano, e.teste_ate, (SELECT COUNT(*) FROM vinculos v WHERE v.empresa_id = e.id AND v.ativo = 1) AS pessoas FROM empresas e ORDER BY e.criada')
    if (!e.length) console.log('Nenhum restaurante ainda.')
    for (const r of e) console.log(`${r.apelido.padEnd(28)} ${r.situacao.padEnd(9)} ${r.plano.padEnd(10)} ${String(r.pessoas).padStart(3)} pessoas  ${r.nome}${r.situacao === 'teste' && r.teste_ate ? `  (teste até ${r.teste_ate.slice(0, 10)})` : ''}`)
  } else {
    const coluna = comando === 'situacao' ? 'situacao' : 'plano'
    // Voltar para "teste" abre mais 14 dias, o mesmo prazo do cadastro.
    const teste = comando === 'situacao' && valor === 'teste'
    const { changes } = teste
      ? await p.rodar('UPDATE empresas SET situacao = ?, teste_ate = ? WHERE apelido = ?', valor, new Date(Date.now() + 14 * 864e5).toISOString(), apelido)
      : await p.rodar(`UPDATE empresas SET ${coluna} = ? WHERE apelido = ?`, valor, apelido)
    if (!changes) {
      console.error(`Não existe restaurante com o apelido ${apelido}.`)
      process.exitCode = 1
    } else console.log(`${apelido}: ${coluna} agora é ${valor}.`)
  }
} catch (e) {
  console.error(e instanceof Error ? e.message : String(e))
  process.exitCode = 1
} finally {
  await pool.end()
}
