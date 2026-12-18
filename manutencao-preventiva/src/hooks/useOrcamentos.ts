import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../lib/supabase'
import type {
  MaterialImpressao,
  MaterialImpressaoInsert,
  MaterialImpressaoUpdate,
  ParametrosOrcamento,
  ParametrosOrcamentoUpdate,
  SolicitacaoServico,
  SolicitacaoServicoUpdate,
  Orcamento,
  OrcamentoInsert,
  OrcamentoUpdate,
  OrcamentoItem,
  OrcamentoItemInsert,
} from '../lib/database.types'
import { DEFAULT_PARAMETROS } from '../utils/orcamento3d'
import toast from 'react-hot-toast'

function isMissingTableError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false
  return (
    error.code === '42P01' ||
    error.code === 'PGRST205' ||
    Boolean(error.message && error.message.includes('does not exist')) ||
    Boolean(error.message && error.message.includes('Could not find the table'))
  )
}

export interface OrcamentoComItens extends Orcamento {
  orcamento_itens: OrcamentoItem[]
}

// ==================== MATERIAIS ====================

export function useMateriaisImpressao() {
  return useQuery({
    queryKey: ['materiais_impressao'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('materiais_impressao')
        .select('*')
        .order('eh_material_cliente', { ascending: true })
        .order('nome', { ascending: true })

      if (error) {
        if (isMissingTableError(error)) return [] as MaterialImpressao[]
        throw error
      }
      return (data ?? []) as MaterialImpressao[]
    },
  })
}

export function useCreateMaterial() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (mat: MaterialImpressaoInsert) => {
      const { data, error } = await supabase
        .from('materiais_impressao')
        .insert(mat as Record<string, unknown>)
        .select()
        .single()
      if (error) throw error
      return data as MaterialImpressao
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['materiais_impressao'] })
      toast.success('Material cadastrado com sucesso!')
    },
    onError: (err: Error) => {
      console.error(err)
      toast.error('Erro ao cadastrar material.')
    },
  })
}

export function useUpdateMaterial() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, ...updates }: { id: string } & MaterialImpressaoUpdate) => {
      const { error } = await supabase
        .from('materiais_impressao')
        .update({ ...updates, updated_at: new Date().toISOString() })
        .eq('id', id)
      if (error) throw error
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['materiais_impressao'] })
      toast.success('Material atualizado!')
    },
    onError: () => toast.error('Erro ao atualizar material.'),
  })
}

export function useDeleteMaterial() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('materiais_impressao').delete().eq('id', id)
      if (error) throw error
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['materiais_impressao'] })
      toast.success('Material removido.')
    },
    onError: () => toast.error('Erro ao remover material.'),
  })
}

// ==================== PARÂMETROS GLOBAIS ====================

export function useParametrosOrcamento() {
  return useQuery({
    queryKey: ['parametros_orcamento'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('parametros_orcamento')
        .select('*')
        .eq('id', 1)
        .maybeSingle()

      if (error) {
        if (isMissingTableError(error)) {
          return {
            schemaReady: false,
            parametros: {
              id: 1,
              ...DEFAULT_PARAMETROS,
              webhook_token: '',
              updated_at: new Date().toISOString(),
            } as ParametrosOrcamento,
          }
        }
        throw error
      }

      return {
        schemaReady: true,
        parametros: (data ?? {
          id: 1,
          ...DEFAULT_PARAMETROS,
          webhook_token: '',
          updated_at: new Date().toISOString(),
        }) as ParametrosOrcamento,
      }
    },
  })
}

export function useUpdateParametrosOrcamento() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (updates: ParametrosOrcamentoUpdate) => {
      const { error } = await supabase
        .from('parametros_orcamento')
        .update({ ...updates, updated_at: new Date().toISOString() })
        .eq('id', 1)
      if (error) throw error
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['parametros_orcamento'] })
      toast.success('Parâmetros salvos com sucesso!')
    },
    onError: () => toast.error('Erro ao salvar parâmetros.'),
  })
}

export function useUpdateEquipamentoPotencia() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, potencia_watts }: { id: string; potencia_watts: number | null }) => {
      const { error } = await supabase
        .from('equipamentos')
        .update({ potencia_watts })
        .eq('id', id)
      if (error) throw error
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['equipamentos'] })
      toast.success('Potência da máquina atualizada!')
    },
    onError: () => toast.error('Erro ao atualizar potência da máquina.'),
  })
}

// ==================== SOLICITAÇÕES DE SERVIÇO ====================

export function useSolicitacoesServico() {
  return useQuery({
    queryKey: ['solicitacoes_servico'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('solicitacoes_servico')
        .select('*')
        .order('data_solicitacao', { ascending: false })

      if (error) {
        if (isMissingTableError(error)) return [] as SolicitacaoServico[]
        throw error
      }
      return (data ?? []) as SolicitacaoServico[]
    },
  })
}

export function useUpdateSolicitacao() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, ...updates }: { id: string } & SolicitacaoServicoUpdate) => {
      const { error } = await supabase
        .from('solicitacoes_servico')
        .update({ ...updates, updated_at: new Date().toISOString() })
        .eq('id', id)
      if (error) throw error
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['solicitacoes_servico'] })
      toast.success('Solicitação atualizada!')
    },
    onError: () => toast.error('Erro ao atualizar solicitação.'),
  })
}

// ==================== ORÇAMENTOS ====================

export function useOrcamentos() {
  return useQuery({
    queryKey: ['orcamentos'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('orcamentos')
        .select('*, orcamento_itens(*)')
        .order('created_at', { ascending: false })

      if (error) {
        if (isMissingTableError(error)) return [] as OrcamentoComItens[]
        throw error
      }
      return (data ?? []) as OrcamentoComItens[]
    },
  })
}

export function useSaveOrcamento() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({
      id,
      orcamento,
      itens,
      novoStatusSolicitacao,
    }: {
      id?: string
      orcamento: OrcamentoInsert | OrcamentoUpdate
      itens: Omit<OrcamentoItemInsert, 'orcamento_id'>[]
      novoStatusSolicitacao?: SolicitacaoServico['status']
    }) => {
      let orcamentoSalvo: Orcamento

      if (id) {
        const { data, error } = await supabase
          .from('orcamentos')
          .update({ ...(orcamento as OrcamentoUpdate), updated_at: new Date().toISOString() })
          .eq('id', id)
          .select()
          .single()
        if (error) throw error
        orcamentoSalvo = data as Orcamento

        const { error: delErr } = await supabase
          .from('orcamento_itens')
          .delete()
          .eq('orcamento_id', id)
        if (delErr) throw delErr
      } else {
        const { data, error } = await supabase
          .from('orcamentos')
          .insert(orcamento as Record<string, unknown>)
          .select()
          .single()
        if (error) throw error
        orcamentoSalvo = data as Orcamento
      }

      if (itens.length > 0) {
        const rows = itens.map((it, idx) => ({
          ...it,
          orcamento_id: orcamentoSalvo.id,
          ordem: idx,
        }))
        const { error: itemsErr } = await supabase
          .from('orcamento_itens')
          .insert(rows as Record<string, unknown>[])
        if (itemsErr) throw itemsErr
      }

      if (orcamentoSalvo.solicitacao_id && (novoStatusSolicitacao || orcamentoSalvo.tecnico_responsavel)) {
        const solPatch: Record<string, unknown> = { updated_at: new Date().toISOString() }
        if (novoStatusSolicitacao) solPatch.status = novoStatusSolicitacao
        if (orcamentoSalvo.tecnico_responsavel) solPatch.tecnico_responsavel = orcamentoSalvo.tecnico_responsavel
        await supabase
          .from('solicitacoes_servico')
          .update(solPatch)
          .eq('id', orcamentoSalvo.solicitacao_id)
      }

      return orcamentoSalvo
    },
    onSuccess: (_, vars) => {
      qc.invalidateQueries({ queryKey: ['orcamentos'] })
      qc.invalidateQueries({ queryKey: ['solicitacoes_servico'] })
      toast.success(vars.id ? 'Orçamento atualizado com sucesso!' : 'Orçamento salvo com sucesso!')
    },
    onError: (err: Error) => {
      console.error(err)
      toast.error('Erro ao salvar orçamento. Verifique se o SQL foi aplicado no Supabase.')
    },
  })
}

export function useUpdateOrcamentoStatus() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({
      id,
      status,
      solicitacaoId,
    }: {
      id: string
      status: Orcamento['status']
      solicitacaoId?: string | null
    }) => {
      const { error } = await supabase
        .from('orcamentos')
        .update({ status, updated_at: new Date().toISOString() })
        .eq('id', id)
      if (error) throw error

      if (solicitacaoId) {
        const mapStatus: Partial<Record<Orcamento['status'], SolicitacaoServico['status']>> = {
          enviado: 'aguardando_aprovacao',
          aprovado: 'aprovado',
          concluido: 'concluido',
        }
        const mapped = mapStatus[status]
        if (mapped) {
          await supabase
            .from('solicitacoes_servico')
            .update({ status: mapped, updated_at: new Date().toISOString() })
            .eq('id', solicitacaoId)
        }
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['orcamentos'] })
      qc.invalidateQueries({ queryKey: ['solicitacoes_servico'] })
      toast.success('Status atualizado!')
    },
    onError: () => toast.error('Erro ao atualizar status.'),
  })
}

export function useDeleteOrcamento() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('orcamentos').delete().eq('id', id)
      if (error) throw error
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['orcamentos'] })
      toast.success('Orçamento excluído.')
    },
    onError: () => toast.error('Erro ao excluir orçamento.'),
  })
}
