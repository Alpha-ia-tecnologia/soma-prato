export type GrupoIa = 'claude' | 'transcricao' | 'ilustracao'
export type Limites = Record<GrupoIa, number>

/** Chamadas de IA por mês em cada plano. Ficam aqui até os preços existirem. */
export const PLANOS: Record<string, Limites> = {
  teste: { claude: 60, transcricao: 60, ilustracao: 10 },
  interno: { claude: Infinity, transcricao: Infinity, ilustracao: Infinity },
}

/** Plano desconhecido fica com os limites do teste: na dúvida, bloqueia. */
export const limites = (plano: string): Limites => PLANOS[plano] ?? PLANOS.teste!
