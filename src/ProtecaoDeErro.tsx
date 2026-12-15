import { Component, type ReactNode } from 'react'

/** Se uma tela quebrar, mostra o motivo em vez de deixar a tela em branco. */
export class ProtecaoDeErro extends Component<{ children: ReactNode }, { erro: Error | null }> {
  state = { erro: null as Error | null }

  static getDerivedStateFromError(erro: Error): { erro: Error } {
    return { erro }
  }

  componentDidCatch(erro: Error): void {
    console.error('Tela quebrou:', erro)
  }

  render(): ReactNode {
    const { erro } = this.state
    if (!erro) return this.props.children
    return (
      <div role="alert" style={{ padding: '24px', maxWidth: '32rem', margin: '0 auto', fontFamily: 'system-ui, sans-serif' }}>
        <h2 style={{ margin: '0 0 8px' }}>Algo deu errado nesta tela</h2>
        <p style={{ margin: '0 0 12px' }}>Seus dados salvos estão a salvo. Recarregue para continuar.</p>
        <pre style={{ whiteSpace: 'pre-wrap', fontSize: '0.8rem', opacity: 0.7, margin: '0 0 16px' }}>{erro.message}</pre>
        <button onClick={() => window.location.reload()} style={{ padding: '10px 18px', fontSize: '1rem' }}>Recarregar</button>
      </div>
    )
  }
}
