import { useState, type FormEvent } from 'react'
import { api } from '../api.ts'
import { useApp, type Inicio } from '../estado.tsx'
import { Campo } from '../ui.tsx'

export function TelaConta() {
  const { e, conta, avisar } = useApp()
  const [nome, setNome] = useState(e.usuario.nome)
  const [senhaAtual, setSenhaAtual] = useState('')
  const [senhaNova, setSenhaNova] = useState('')
  const [erro, setErro] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const enviar = async (ev: FormEvent): Promise<void> => {
    ev.preventDefault()
    setErro(null)
    setOcupado(true)
    try {
      const i = await api<Inicio>('PUT', '/api/minha-conta', { nome, senhaAtual, ...(senhaNova ? { senhaNova } : {}) })
      await conta.mudou(i)
      setSenhaAtual('')
      setSenhaNova('')
      avisar('Conta salva.')
    } catch (err) {
      setErro((err as Error).message)
    } finally {
      setOcupado(false)
    }
  }
  return (
    <div className="pagina pagina-estreita">
      <a className="voltar so-celular" href="#/mais">Mais</a>
      <h1>Minha conta</h1>
      <p className="explica">Entra com {e.usuario.login}. Vale para todos os restaurantes em que você trabalha.</p>
      <form className="bloco" onSubmit={(ev) => void enviar(ev)}>
        <Campo rotulo="Seu nome">{(id) => <input id={id} value={nome} onChange={(ev) => setNome(ev.target.value)} required maxLength={120} autoComplete="name" />}</Campo>
        <Campo rotulo="Nova senha" ajuda="Deixe vazio para manter a atual. Pelo menos 6 caracteres.">{(id) => <input id={id} type="password" value={senhaNova} onChange={(ev) => setSenhaNova(ev.target.value)} minLength={6} maxLength={200} autoComplete="new-password" />}</Campo>
        <Campo rotulo="Senha atual" ajuda="Para confirmar que é você." erro={erro}>{(id) => <input id={id} type="password" value={senhaAtual} onChange={(ev) => setSenhaAtual(ev.target.value)} required maxLength={200} autoComplete="current-password" />}</Campo>
        <button className="primario" type="submit" disabled={ocupado}>Salvar</button>
      </form>
    </div>
  )
}
