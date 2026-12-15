import { rmSync } from 'node:fs'
import { join } from 'node:path'
import type { Banco } from '../pg/banco.ts'
import { esquemaDaEmpresa } from '../pg/esquema.ts'

/**
 * Apaga só o restaurante do apelido dado (a demonstração): schema, linha, vínculos, contas que só tinham esse vínculo,
 * códigos, agentes e arquivos. Recusa, sem apagar nada, se alguma conta ligada a ele não for do tipo login@<apelido>.
 */
export async function apagarDemo(p: Banco, o: { arquivos: string; apelido: string; ip: string }): Promise<void> {
  const e = await p.um<{ id: string; esquema: string }>('SELECT id, esquema FROM empresas WHERE apelido = ?', o.apelido)
  if (e) {
    const estranhas = await p.todos<{ login: string }>('SELECT c.login FROM vinculos v JOIN contas c ON c.id = v.conta_id WHERE v.empresa_id = ? AND c.login NOT LIKE ? ORDER BY c.login', e.id, `%@${o.apelido}`)
    if (estranhas.length) throw new Error(`O restaurante "${o.apelido}" tem contas que não são da demonstração (${estranhas.map((c) => c.login).join(', ')}). Nada foi apagado.`)
  }
  await p.transacao(async () => {
    if (e) {
      const sos = await p.todos<{ conta_id: string }>('SELECT v.conta_id FROM vinculos v WHERE v.empresa_id = ? AND NOT EXISTS (SELECT 1 FROM vinculos o WHERE o.conta_id = v.conta_id AND o.empresa_id != v.empresa_id)', e.id)
      await p.rodar('DELETE FROM sessoes WHERE empresa_id = ?', e.id)
      for (const t of ['uso_ia', 'codigos_publicos', 'agentes_indice', 'vinculos']) await p.rodar(`DELETE FROM ${t} WHERE empresa_id = ?`, e.id)
      for (const { conta_id } of sos) {
        await p.rodar('DELETE FROM sessoes WHERE conta_id = ?', conta_id)
        await p.rodar('DELETE FROM contas WHERE id = ?', conta_id)
      }
      await p.rodar('DELETE FROM empresas WHERE id = ?', e.id)
    }
    await p.exec(`DROP SCHEMA IF EXISTS "${esquemaDaEmpresa(o.apelido)}" CASCADE`)
    await p.rodar('DELETE FROM tentativas WHERE chave LIKE ?', `%|${o.ip}`)
  })
  if (e) rmSync(join(o.arquivos, e.id), { recursive: true, force: true })
}
