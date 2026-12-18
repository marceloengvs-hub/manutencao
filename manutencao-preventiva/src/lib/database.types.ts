export interface Database {
  public: {
    Tables: {
      profiles: {
        Row: {
          id: string
          nome: string
          email: string
          avatar_url: string | null
          created_at: string
        }
        Insert: {
          id: string
          nome: string
          email: string
          avatar_url?: string | null
        }
        Update: {
          nome?: string
          avatar_url?: string | null
        }
      }
      categorias: {
        Row: {
          id: string
          nome: string
          created_at: string
        }
        Insert: {
          nome: string
        }
        Update: {
          nome?: string
        }
      }
      equipamentos: {
        Row: {
          id: string
          nome: string
          modelo: string
          categoria_id: string | null
          patrimonio: string
          descricao: string | null
          foto_url: string | null
          potencia_watts: number | null
          status: 'ativo' | 'inativo' | 'manutencao'
          created_at: string
          user_id: string
        }
        Insert: {
          nome: string
          modelo: string
          categoria_id?: string | null
          patrimonio: string
          descricao?: string | null
          foto_url?: string | null
          potencia_watts?: number | null
          status?: 'ativo' | 'inativo' | 'manutencao'
          user_id: string
        }
        Update: {
          nome?: string
          modelo?: string
          categoria_id?: string | null
          patrimonio?: string
          descricao?: string | null
          foto_url?: string | null
          potencia_watts?: number | null
          status?: 'ativo' | 'inativo' | 'manutencao'
        }
      }
      protocolos: {
        Row: {
          id: string
          titulo: string
          categoria_id: string | null
          equipamento_id: string | null
          periodicidade: 'diaria' | 'semanal' | 'mensal'
          status: 'ativo' | 'inativo'
          data_inicio: string
          created_at: string
          user_id: string
        }
        Insert: {
          titulo: string
          categoria_id?: string | null
          equipamento_id?: string | null
          periodicidade: 'diaria' | 'semanal' | 'mensal'
          status?: 'ativo' | 'inativo'
          data_inicio: string
          user_id: string
        }
        Update: {
          titulo?: string
          categoria_id?: string | null
          equipamento_id?: string | null
          periodicidade?: 'diaria' | 'semanal' | 'mensal'
          status?: 'ativo' | 'inativo'
          data_inicio?: string
        }
      }
      tarefas_protocolo: {
        Row: {
          id: string
          protocolo_id: string
          descricao: string
          ordem: number
        }
        Insert: {
          protocolo_id: string
          descricao: string
          ordem: number
        }
        Update: {
          descricao?: string
          ordem?: number
        }
      }
      manutencoes: {
        Row: {
          id: string
          equipamento_id: string
          protocolo_id: string | null
          tipo: 'preventiva' | 'corretiva'
          titulo: string
          status: 'pendente' | 'em_andamento' | 'concluida' | 'cancelada'
          tecnico_id: string
          checklist_json: Record<string, boolean | { concluida: boolean; descricao: string }> | null
          observacoes: string | null
          created_at: string
          completed_at: string | null
        }
        Insert: {
          equipamento_id: string
          protocolo_id?: string | null
          tipo: 'preventiva' | 'corretiva'
          titulo: string
          status?: 'pendente' | 'em_andamento' | 'concluida' | 'cancelada'
          tecnico_id: string
          checklist_json?: Record<string, boolean | { concluida: boolean; descricao: string }> | null
          observacoes?: string | null
          created_at?: string | null
          completed_at?: string | null
        }
        Update: {
          status?: 'pendente' | 'em_andamento' | 'concluida' | 'cancelada'
          checklist_json?: Record<string, boolean | { concluida: boolean; descricao: string }> | null
          observacoes?: string | null
          created_at?: string | null
          completed_at?: string | null
        }
      }
      evidencias: {
        Row: {
          id: string
          manutencao_id: string
          foto_url: string
          created_at: string
        }
        Insert: {
          manutencao_id: string
          foto_url: string
        }
        Update: Record<string, never>
      }
      projetos: {
        Row: {
          id: string
          titulo: string
          numero_sei: string | null
          interessado: string
          orientador: string | null
          participantes: string[]
          area_atuacao: string
          data_inicio: string
          data_termino: string | null
          duracao_horas: number
          duracao_dias: number
          recursos_utilizados: string[]
          descricao: string | null
          status: 'em_andamento' | 'concluido' | 'planejamento' | 'suspenso'
          autoriza_divulgacao: boolean
          fotos_objeto: string[]
          fotos_apresentacao: string[]
          created_at: string
          updated_at: string
          user_id: string
        }
        Insert: {
          id?: string
          titulo: string
          numero_sei?: string | null
          interessado: string
          orientador?: string | null
          participantes?: string[]
          area_atuacao?: string
          data_inicio?: string
          data_termino?: string | null
          duracao_horas?: number
          duracao_dias?: number
          recursos_utilizados?: string[]
          descricao?: string | null
          status?: 'em_andamento' | 'concluido' | 'planejamento' | 'suspenso'
          autoriza_divulgacao?: boolean
          fotos_objeto?: string[]
          fotos_apresentacao?: string[]
          created_at?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          titulo?: string
          numero_sei?: string | null
          interessado?: string
          orientador?: string | null
          participantes?: string[]
          area_atuacao?: string
          data_inicio?: string
          data_termino?: string | null
          duracao_horas?: number
          duracao_dias?: number
          recursos_utilizados?: string[]
          descricao?: string | null
          status?: 'em_andamento' | 'concluido' | 'planejamento' | 'suspenso'
          autoriza_divulgacao?: boolean
          fotos_objeto?: string[]
          fotos_apresentacao?: string[]
          updated_at?: string
        }
      }
      materiais_impressao: {
        Row: {
          id: string
          nome: string
          tipo_processo: 'fdm' | 'resina'
          unidade_preco: 'kg' | 'litro'
          valor_unitario: number
          densidade_g_cm3: number
          diametro_mm: number
          eh_material_cliente: boolean
          ativo: boolean
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          nome: string
          tipo_processo?: 'fdm' | 'resina'
          unidade_preco?: 'kg' | 'litro'
          valor_unitario: number
          densidade_g_cm3?: number
          diametro_mm?: number
          eh_material_cliente?: boolean
          ativo?: boolean
        }
        Update: {
          nome?: string
          tipo_processo?: 'fdm' | 'resina'
          unidade_preco?: 'kg' | 'litro'
          valor_unitario?: number
          densidade_g_cm3?: number
          diametro_mm?: number
          eh_material_cliente?: boolean
          ativo?: boolean
          updated_at?: string
        }
      }
      parametros_orcamento: {
        Row: {
          id: number
          valor_maquina_padrao: number
          preco_kwh: number
          consumo_watts_padrao: number
          vida_util_anos: number
          taxa_falhas: number
          taxa_manutencao: number
          taxa_acabamento: number
          taxa_servico_tecnico: number
          custo_diaria_admin: number
          payback_meses: number
          payback_horas_dia: number
          payback_dias_mes: number
          margem_lucro: number
          desconto_pesquisa: number
          webhook_token: string
          updated_at: string
        }
        Update: {
          valor_maquina_padrao?: number
          preco_kwh?: number
          consumo_watts_padrao?: number
          vida_util_anos?: number
          taxa_falhas?: number
          taxa_manutencao?: number
          taxa_acabamento?: number
          taxa_servico_tecnico?: number
          custo_diaria_admin?: number
          payback_meses?: number
          payback_horas_dia?: number
          payback_dias_mes?: number
          margem_lucro?: number
          desconto_pesquisa?: number
          updated_at?: string
        }
      }
      solicitacoes_servico: {
        Row: {
          id: string
          origem_chave: string | null
          tipo_servico: 'impressao_3d' | 'corte_laser' | 'pci' | 'fresagem' | 'escaneamento' | 'outros'
          data_solicitacao: string
          email: string
          nome_projeto: string
          autor: string
          tipo_documento: string | null
          documento: string | null
          nome_empresa: string | null
          unidade: string
          vinculo_instituicao: string | null
          vinculo_ufg: string | null
          unidade_academica: string | null
          vinculo_pesquisa: boolean
          orientador: string | null
          laboratorio_vinculado: string | null
          codigo_pesquisa: string | null
          declaracao_pesquisa: boolean
          cidade: string | null
          tipo_organizacao: string | null
          descricao: string | null
          material_solicitado: string | null
          cliente_fornece_material: boolean
          link_arquivos: string | null
          dimensoes_consideracoes: string | null
          quantidade_pecas: string | null
          licenca: string | null
          autoriza_divulgacao: string | null
          status: 'nova' | 'em_orcamento' | 'aguardando_aprovacao' | 'aprovado' | 'em_producao' | 'concluido' | 'cancelado'
          tecnico_responsavel: string | null
          observacoes_internas: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          origem_chave?: string | null
          tipo_servico?: 'impressao_3d' | 'corte_laser' | 'pci' | 'fresagem' | 'escaneamento' | 'outros'
          data_solicitacao?: string
          email: string
          nome_projeto: string
          autor: string
          tipo_documento?: string | null
          documento?: string | null
          nome_empresa?: string | null
          unidade?: string
          vinculo_instituicao?: string | null
          vinculo_ufg?: string | null
          unidade_academica?: string | null
          vinculo_pesquisa?: boolean
          orientador?: string | null
          laboratorio_vinculado?: string | null
          codigo_pesquisa?: string | null
          declaracao_pesquisa?: boolean
          cidade?: string | null
          tipo_organizacao?: string | null
          descricao?: string | null
          material_solicitado?: string | null
          cliente_fornece_material?: boolean
          link_arquivos?: string | null
          dimensoes_consideracoes?: string | null
          quantidade_pecas?: string | null
          licenca?: string | null
          autoriza_divulgacao?: string | null
          status?: 'nova' | 'em_orcamento' | 'aguardando_aprovacao' | 'aprovado' | 'em_producao' | 'concluido' | 'cancelado'
          tecnico_responsavel?: string | null
          observacoes_internas?: string | null
        }
        Update: {
          status?: 'nova' | 'em_orcamento' | 'aguardando_aprovacao' | 'aprovado' | 'em_producao' | 'concluido' | 'cancelado'
          tecnico_responsavel?: string | null
          observacoes_internas?: string | null
          vinculo_pesquisa?: boolean
          declaracao_pesquisa?: boolean
          cliente_fornece_material?: boolean
          updated_at?: string
        }
      }
      orcamentos: {
        Row: {
          id: string
          numero_orcamento: string
          tipo_processo: 'fdm' | 'resina'
          solicitacao_id: string | null
          projeto_id: string | null
          solicitante_nome: string
          solicitante_email: string | null
          solicitante_telefone: string | null
          solicitante_documento: string | null
          origem: 'formulario' | 'presencial' | 'whatsapp' | 'email' | 'outro'
          nome_projeto: string
          unidade: string | null
          link_arquivos: string | null
          data_solicitacao: string
          data_previsao_entrega: string | null
          aplicar_subsidio_pesquisa: boolean
          percentual_subsidio: number
          custo_modelagem: number
          custos_extras: number
          usar_potencia_global: boolean
          parametros_snapshot: Record<string, unknown>
          peso_total_g: number
          tempo_total_horas: number
          valor_producao: number
          valor_venda: number
          valor_desconto: number
          valor_final: number
          status: 'rascunho' | 'enviado' | 'aprovado' | 'recusado' | 'concluido'
          tecnico_responsavel: string | null
          observacoes: string | null
          created_at: string
          updated_at: string
          user_id: string | null
        }
        Insert: {
          id?: string
          numero_orcamento?: string
          tipo_processo?: 'fdm' | 'resina'
          solicitacao_id?: string | null
          projeto_id?: string | null
          solicitante_nome: string
          solicitante_email?: string | null
          solicitante_telefone?: string | null
          solicitante_documento?: string | null
          origem?: 'formulario' | 'presencial' | 'whatsapp' | 'email' | 'outro'
          nome_projeto: string
          unidade?: string | null
          link_arquivos?: string | null
          data_solicitacao?: string
          data_previsao_entrega?: string | null
          aplicar_subsidio_pesquisa?: boolean
          percentual_subsidio?: number
          custo_modelagem?: number
          custos_extras?: number
          usar_potencia_global?: boolean
          parametros_snapshot?: Record<string, unknown>
          peso_total_g: number
          tempo_total_horas: number
          valor_producao: number
          valor_venda: number
          valor_desconto: number
          valor_final: number
          status?: 'rascunho' | 'enviado' | 'aprovado' | 'recusado' | 'concluido'
          tecnico_responsavel?: string | null
          observacoes?: string | null
          user_id?: string | null
        }
        Update: {
          solicitacao_id?: string | null
          projeto_id?: string | null
          solicitante_nome?: string
          solicitante_email?: string | null
          solicitante_telefone?: string | null
          solicitante_documento?: string | null
          origem?: 'formulario' | 'presencial' | 'whatsapp' | 'email' | 'outro'
          nome_projeto?: string
          unidade?: string | null
          link_arquivos?: string | null
          data_solicitacao?: string
          data_previsao_entrega?: string | null
          aplicar_subsidio_pesquisa?: boolean
          percentual_subsidio?: number
          custo_modelagem?: number
          custos_extras?: number
          usar_potencia_global?: boolean
          parametros_snapshot?: Record<string, unknown>
          peso_total_g?: number
          tempo_total_horas?: number
          valor_producao?: number
          valor_venda?: number
          valor_desconto?: number
          valor_final?: number
          status?: 'rascunho' | 'enviado' | 'aprovado' | 'recusado' | 'concluido'
          tecnico_responsavel?: string | null
          observacoes?: string | null
          updated_at?: string
        }
      }
      orcamento_itens: {
        Row: {
          id: string
          orcamento_id: string
          nome_peca: string
          equipamento_id: string | null
          impressora_nome: string
          potencia_watts: number
          material_id: string | null
          material_nome: string
          cliente_fornece_material: boolean
          comprimento_mm: number
          volume_ml: number | null
          tempo_horas: number
          tempo_minutos: number
          preenchimento_pct: number | null
          quantidade: number
          multiplicar_por_qtd: boolean
          peso_estimado_g: number
          custo_material: number
          custo_energia: number
          custo_manutencao: number
          custo_falhas: number
          custo_payback: number
          ordem: number
        }
        Insert: {
          orcamento_id: string
          nome_peca: string
          equipamento_id?: string | null
          impressora_nome: string
          potencia_watts: number
          material_id?: string | null
          material_nome: string
          cliente_fornece_material?: boolean
          comprimento_mm: number
          volume_ml?: number | null
          tempo_horas: number
          tempo_minutos: number
          preenchimento_pct?: number | null
          quantidade?: number
          multiplicar_por_qtd?: boolean
          peso_estimado_g: number
          custo_material: number
          custo_energia: number
          custo_manutencao: number
          custo_falhas: number
          custo_payback: number
          ordem?: number
        }
        Update: Partial<Database['public']['Tables']['orcamento_itens']['Insert']>
      }
    }
  }
}

export type Profile = Database['public']['Tables']['profiles']['Row']
export type Categoria = Database['public']['Tables']['categorias']['Row']
export type Equipamento = Database['public']['Tables']['equipamentos']['Row']
export type EquipamentoInsert = Database['public']['Tables']['equipamentos']['Insert']
export type Protocolo = Database['public']['Tables']['protocolos']['Row']
export type ProtocoloInsert = Database['public']['Tables']['protocolos']['Insert']
export type TarefaProtocolo = Database['public']['Tables']['tarefas_protocolo']['Row']
export type TarefaProtocoloInsert = Database['public']['Tables']['tarefas_protocolo']['Insert']
export type Manutencao = Database['public']['Tables']['manutencoes']['Row']
export type ManutencaoInsert = Database['public']['Tables']['manutencoes']['Insert']
export type Evidencia = Database['public']['Tables']['evidencias']['Row']
export type Projeto = Database['public']['Tables']['projetos']['Row']
export type ProjetoInsert = Database['public']['Tables']['projetos']['Insert']
export type ProjetoUpdate = Database['public']['Tables']['projetos']['Update']
export type MaterialImpressao = Database['public']['Tables']['materiais_impressao']['Row']
export type MaterialImpressaoInsert = Database['public']['Tables']['materiais_impressao']['Insert']
export type MaterialImpressaoUpdate = Database['public']['Tables']['materiais_impressao']['Update']
export type ParametrosOrcamento = Database['public']['Tables']['parametros_orcamento']['Row']
export type ParametrosOrcamentoUpdate = Database['public']['Tables']['parametros_orcamento']['Update']
export type SolicitacaoServico = Database['public']['Tables']['solicitacoes_servico']['Row']
export type SolicitacaoServicoUpdate = Database['public']['Tables']['solicitacoes_servico']['Update']
export type Orcamento = Database['public']['Tables']['orcamentos']['Row']
export type OrcamentoInsert = Database['public']['Tables']['orcamentos']['Insert']
export type OrcamentoUpdate = Database['public']['Tables']['orcamentos']['Update']
export type OrcamentoItem = Database['public']['Tables']['orcamento_itens']['Row']
export type OrcamentoItemInsert = Database['public']['Tables']['orcamento_itens']['Insert']

