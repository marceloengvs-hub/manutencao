import { useState, useMemo, useEffect } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import {
  BarChart3,
  Box,
  Calculator,
  CheckCircle2,
  Clock,
  FolderOpen,
  Inbox,
  Mail,
  Receipt,
  Settings2,
  Plus,
  Search,
  ExternalLink,
  GraduationCap,
  FileText,
  Edit3,
  Trash2,
  Copy,
  Eye,
  EyeOff,
  Check,
  AlertTriangle,
  Wallet,
  Zap,
  Package,
  Save,
  X,
} from 'lucide-react'
import { format } from 'date-fns'
import { ptBR } from 'date-fns/locale'
import toast from 'react-hot-toast'
import { useAuth } from '../contexts/AuthContext'
import { useEquipamentos } from '../hooks/useEquipamentos'
import { useProjetos } from '../hooks/useProjetos'
import {
  useMateriaisImpressao,
  useCreateMaterial,
  useUpdateMaterial,
  useDeleteMaterial,
  useParametrosOrcamento,
  useUpdateParametrosOrcamento,
  useUpdateEquipamentoPotencia,
  useSolicitacoesServico,
  useUpdateSolicitacao,
  useOrcamentos,
  useSaveOrcamento,
  useUpdateOrcamentoStatus,
  useDeleteOrcamento,
  type OrcamentoComItens,
} from '../hooks/useOrcamentos'
import type { SolicitacaoServico, Orcamento, MaterialImpressao } from '../lib/database.types'
import {
  calcularOrcamento3D,
  formatBRL,
  formatHorasMinutos,
  gerarPdfOrcamento3D,
  inferirPotenciaWatts,
  normalizarLinkDrive,
} from '../utils/orcamento3d'
import { calcularPrazoPrevisto, calcularContadorPrazo } from '../utils/prazoUtil'
import CalculadoraOrcamentoModal from '../components/orcamentos/CalculadoraOrcamentoModal'
import EmptyState from '../components/EmptyState'

type TabType = 'solicitacoes' | 'orcamentos' | 'parametros'

const SOLICITACAO_STATUS: Record<SolicitacaoServico['status'], { label: string; cls: string }> = {
  nova: {
    label: 'Nova',
    cls: 'bg-[#693B1B] text-[#E7A77E] border-transparent',
  },
  em_orcamento: {
    label: 'Em Orçamento',
    cls: 'bg-[#00A2E2] text-[#00344C] border-transparent',
  },
  aguardando_aprovacao: {
    label: 'Aguardando Aprovação',
    cls: 'bg-[#E87A24]/25 text-[#FFB689] border-[#E87A24]/40',
  },
  aprovado: {
    label: 'Aprovado',
    cls: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30',
  },
  em_producao: {
    label: 'Em Produção',
    cls: 'bg-purple-500/20 text-purple-200 border-purple-500/30',
  },
  concluido: {
    label: 'Concluído',
    cls: 'bg-[#3E322B] text-[#F3DFD4] border-[#564337]',
  },
  cancelado: {
    label: 'Cancelado',
    cls: 'bg-[#93000A]/60 text-[#FFDAD6] border-[#FFB4AB]/30',
  },
}

const ORCAMENTO_STATUS: Record<Orcamento['status'], { label: string; cls: string }> = {
  rascunho: {
    label: 'Rascunho',
    cls: 'bg-[#3E322B] text-[#DDC1B1] border-[#564337]',
  },
  enviado: {
    label: 'Enviado',
    cls: 'bg-[#693B1B] text-[#E7A77E] border-transparent',
  },
  aprovado: {
    label: 'Aprovado',
    cls: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30',
  },
  recusado: {
    label: 'Recusado',
    cls: 'bg-[#93000A] text-[#FFDAD6] border-transparent',
  },
  concluido: {
    label: 'Concluído',
    cls: 'bg-[#00A2E2] text-[#00344C] border-transparent',
  },
}

const ORIGEM_LABELS: Record<Orcamento['origem'], string> = {
  formulario: 'Formulário',
  presencial: 'Presencial',
  whatsapp: 'WhatsApp',
  email: 'E-mail',
  outro: 'Outro',
}

function extrairTecnico(tecnico: string | null | undefined, obs?: string | null): string {
  if (tecnico && tecnico.trim()) return tecnico.trim().toUpperCase()
  if (obs) {
    const m = /T[ée]cnico:\s*([^|\n]+)/i.exec(obs)
    if (m && m[1].trim()) return m[1].trim().toUpperCase()
  }
  return ''
}

export default function Orcamentos() {
  const navigate = useNavigate()
  const { user } = useAuth()
  const [activeTab, setActiveTab] = useState<TabType>('solicitacoes')
  const [ocultarReceita, setOcultarReceita] = useState<boolean>(() => {
    try {
      return localStorage.getItem('ipelab_ocultar_receita') === 'true'
    } catch {
      return false
    }
  })

  const toggleOcultarReceita = () => {
    setOcultarReceita((prev) => {
      const next = !prev
      try {
        localStorage.setItem('ipelab_ocultar_receita', String(next))
      } catch {
        // ignore storage errors
      }
      return next
    })
  }

  const { data: equipamentos = [] } = useEquipamentos()
  const { data: projetos = [] } = useProjetos()
  const { data: materiais = [] } = useMateriaisImpressao()
  const { data: paramResp } = useParametrosOrcamento()
  const { data: solicitacoes = [], isLoading: loadingSol } = useSolicitacoesServico()
  const { data: orcamentos = [], isLoading: loadingOrc } = useOrcamentos()

  const saveOrcamento = useSaveOrcamento()
  const updateOrcStatus = useUpdateOrcamentoStatus()
  const deleteOrcamento = useDeleteOrcamento()
  const updateSolicitacao = useUpdateSolicitacao()
  const updateParametros = useUpdateParametrosOrcamento()
  const updateEquipPotencia = useUpdateEquipamentoPotencia()
  const createMaterial = useCreateMaterial()
  const updateMaterial = useUpdateMaterial()
  const deleteMaterial = useDeleteMaterial()

  const schemaReady = paramResp?.schemaReady ?? true
  const parametros = paramResp?.parametros

  // Filtros Solicitações
  const [solSearch, setSolSearch] = useState('')
  const [solUnidade, setSolUnidade] = useState('')
  const [solStatus, setSolStatus] = useState('')
  const [solTecnico, setSolTecnico] = useState('')
  const [solDataDe, setSolDataDe] = useState('')
  const [solDataAte, setSolDataAte] = useState('')
  const [solDetalhe, setSolDetalhe] = useState<SolicitacaoServico | null>(null)

  // Filtros Orçamentos
  const [orcSearch, setOrcSearch] = useState('')
  const [orcStatus, setOrcStatus] = useState('')
  const [orcTecnico, setOrcTecnico] = useState('')
  const [orcDataDe, setOrcDataDe] = useState('')
  const [orcDataAte, setOrcDataAte] = useState('')

  // Modal Calculadora
  const [calcOpen, setCalcOpen] = useState(false)
  const [solOrigem, setSolOrigem] = useState<SolicitacaoServico | null>(null)
  const [orcEdicao, setOrcEdicao] = useState<OrcamentoComItens | null>(null)

  // Estado local da aba Parâmetros
  const [paramForm, setParamForm] = useState({
    valor_maquina_padrao: '6000',
    preco_kwh: '0.954',
    consumo_watts_padrao: '220',
    vida_util_anos: '1',
    taxa_falhas: '10',
    taxa_manutencao: '10',
    custo_diaria_admin: '3',
    payback_meses: '12',
    payback_horas_dia: '8',
    payback_dias_mes: '20',
    margem_lucro: '100',
    desconto_pesquisa: '50',
  })
  const [tokenCopied, setTokenCopied] = useState(false)
  const [potenciasDraft, setPotenciasDraft] = useState<Record<string, string>>({})

  // Novo material inline
  const [novoMatNome, setNovoMatNome] = useState('')
  const [novoMatValor, setNovoMatValor] = useState('110')
  const [novoMatDens, setNovoMatDens] = useState('1.24')
  const [novoMatDiam, setNovoMatDiam] = useState('1.75')
  const [editMatId, setEditMatId] = useState<string | null>(null)
  const [editMatDraft, setEditMatDraft] = useState({ nome: '', valor_unitario: '', densidade_g_cm3: '', diametro_mm: '' })

  useEffect(() => {
    if (!parametros) return
    setParamForm({
      valor_maquina_padrao: String(parametros.valor_maquina_padrao),
      preco_kwh: String(parametros.preco_kwh),
      consumo_watts_padrao: String(parametros.consumo_watts_padrao),
      vida_util_anos: String(parametros.vida_util_anos),
      taxa_falhas: String(Math.round(Number(parametros.taxa_falhas) * 10000) / 100),
      taxa_manutencao: String(Math.round(Number(parametros.taxa_manutencao) * 10000) / 100),
      custo_diaria_admin: String(parametros.custo_diaria_admin),
      payback_meses: String(parametros.payback_meses),
      payback_horas_dia: String(parametros.payback_horas_dia),
      payback_dias_mes: String(parametros.payback_dias_mes),
      margem_lucro: String(Math.round(Number(parametros.margem_lucro) * 10000) / 100),
      desconto_pesquisa: String(Math.round(Number(parametros.desconto_pesquisa) * 10000) / 100),
    })
  }, [parametros])

  const unidadesUnicas = useMemo(() => {
    const set = new Set<string>()
    solicitacoes.forEach((s) => {
      if (s.unidade?.trim()) set.add(s.unidade.trim())
    })
    return Array.from(set).sort()
  }, [solicitacoes])

  const tecnicosUnicos = useMemo(() => {
    const set = new Set<string>()
    solicitacoes.forEach((s) => {
      const t = extrairTecnico(s.tecnico_responsavel, s.observacoes_internas)
      if (t) set.add(t)
    })
    orcamentos.forEach((o) => {
      const t = extrairTecnico(o.tecnico_responsavel, o.observacoes)
      if (t) set.add(t)
    })
    return Array.from(set).sort()
  }, [solicitacoes, orcamentos])

  const solicitacoesFiltradas = useMemo(() => {
    const q = solSearch.toLowerCase().trim()
    return solicitacoes.filter((s) => {
      if (solUnidade && s.unidade !== solUnidade) return false
      if (solStatus && s.status !== solStatus) return false
      const tec = extrairTecnico(s.tecnico_responsavel, s.observacoes_internas)
      if (solTecnico === '__sem_tecnico__' && tec) return false
      if (solTecnico && solTecnico !== '__sem_tecnico__' && tec !== solTecnico) return false
      const dataIso = (s.data_solicitacao || '').slice(0, 10)
      if (solDataDe && dataIso < solDataDe) return false
      if (solDataAte && dataIso > solDataAte) return false
      if (!q) return true
      return (
        s.autor.toLowerCase().includes(q) ||
        s.nome_projeto.toLowerCase().includes(q) ||
        s.email.toLowerCase().includes(q) ||
        tec.toLowerCase().includes(q) ||
        (s.material_solicitado || '').toLowerCase().includes(q)
      )
    })
  }, [solicitacoes, solSearch, solUnidade, solStatus, solTecnico, solDataDe, solDataAte])

  const orcamentosFiltrados = useMemo(() => {
    const q = orcSearch.toLowerCase().trim()
    return orcamentos.filter((o) => {
      if (orcStatus && o.status !== orcStatus) return false
      const tec = extrairTecnico(o.tecnico_responsavel, o.observacoes)
      if (orcTecnico === '__sem_tecnico__' && tec) return false
      if (orcTecnico && orcTecnico !== '__sem_tecnico__' && tec !== orcTecnico) return false
      const dataIso = (o.data_solicitacao || o.created_at || '').slice(0, 10)
      if (orcDataDe && dataIso < orcDataDe) return false
      if (orcDataAte && dataIso > orcDataAte) return false
      if (!q) return true
      return (
        o.numero_orcamento.toLowerCase().includes(q) ||
        o.solicitante_nome.toLowerCase().includes(q) ||
        o.nome_projeto.toLowerCase().includes(q) ||
        tec.toLowerCase().includes(q)
      )
    })
  }, [orcamentos, orcSearch, orcStatus, orcTecnico, orcDataDe, orcDataAte])

  // KPIs dinâmicos conforme filtros ativos na aba atual
  const temFiltroAtivo =
    activeTab === 'solicitacoes'
      ? Boolean(solSearch || solUnidade || solStatus || solTecnico || solDataDe || solDataAte)
      : activeTab === 'orcamentos'
      ? Boolean(orcSearch || orcStatus || orcTecnico || orcDataDe || orcDataAte)
      : false

  const kpis = useMemo(() => {
    const solBase = activeTab === 'solicitacoes' ? solicitacoesFiltradas : solicitacoes
    const novas = solBase.filter((s) => s.status === 'nova').length
    const emAndamento = solBase.filter((s) =>
      ['em_orcamento', 'aguardando_aprovacao', 'aprovado', 'em_producao'].includes(s.status)
    ).length

    let orcBase = orcamentos
    if (activeTab === 'orcamentos') {
      orcBase = orcamentosFiltrados
    } else if (activeTab === 'solicitacoes' && temFiltroAtivo) {
      const idsSolFiltradas = new Set(solicitacoesFiltradas.map((s) => s.id))
      orcBase = orcamentos.filter((o) => {
        if (o.solicitacao_id && idsSolFiltradas.has(o.solicitacao_id)) return true
        // Para orçamentos avulsos sem solicitacao_id, aplica os mesmos filtros de técnico/data/busca se não houver filtro de unidade
        if (!o.solicitacao_id && !solUnidade) {
          const tec = extrairTecnico(o.tecnico_responsavel, o.observacoes)
          if (solTecnico === '__sem_tecnico__' && tec) return false
          if (solTecnico && solTecnico !== '__sem_tecnico__' && tec !== solTecnico) return false
          const dataIso = (o.data_solicitacao || o.created_at || '').slice(0, 10)
          if (solDataDe && dataIso < solDataDe) return false
          if (solDataAte && dataIso > solDataAte) return false
          if (solSearch.trim()) {
            const q = solSearch.toLowerCase().trim()
            return (
              o.solicitante_nome.toLowerCase().includes(q) ||
              o.nome_projeto.toLowerCase().includes(q) ||
              tec.toLowerCase().includes(q)
            )
          }
          if (!solStatus) return true
        }
        return false
      })
    }

    const totalOrcs = orcBase.length
    const receitaEntregue = orcBase
      .filter((o) => o.status === 'concluido')
      .reduce((acc, o) => acc + Number(o.valor_final || 0), 0)
    return { novas, emAndamento, totalOrcs, receitaEntregue }
  }, [
    activeTab,
    temFiltroAtivo,
    solicitacoes,
    solicitacoesFiltradas,
    orcamentos,
    orcamentosFiltrados,
    solUnidade,
    solTecnico,
    solDataDe,
    solDataAte,
    solSearch,
    solStatus,
  ])

  const abrirNovaCalculadora = () => {
    setSolOrigem(null)
    setOrcEdicao(null)
    setCalcOpen(true)
  }

  const abrirCalculadoraDeSolicitacao = (sol: SolicitacaoServico) => {
    setSolOrigem(sol)
    setOrcEdicao(null)
    setCalcOpen(true)
  }

  const abrirEdicaoOrcamento = (orc: OrcamentoComItens) => {
    setSolOrigem(null)
    setOrcEdicao(orc)
    setCalcOpen(true)
  }

  const handleBaixarPdfOrcamento = async (orc: OrcamentoComItens) => {
    if (!parametros) return
    const itensEntrada = (orc.orcamento_itens || [])
      .slice()
      .sort((a, b) => a.ordem - b.ordem)
      .map((it) => {
        const mat = materiais.find((m) => m.id === it.material_id)
        const qty = Math.max(Number(it.quantidade) || 1, 1)
        const mult = Boolean(it.multiplicar_por_qtd)
        return {
          nomePeca: it.nome_peca,
          equipamentoId: it.equipamento_id,
          impressoraNome: it.impressora_nome,
          potenciaWatts: Number(it.potencia_watts) || 220,
          materialId: it.material_id,
          materialNome: it.material_nome,
          material: mat || null,
          clienteForneceMaterial: it.cliente_fornece_material,
          comprimentoValor: (Number(it.comprimento_mm) || 0) / (mult ? qty : 1),
          comprimentoUnidade: 'mm' as const,
          tempoHoras: it.tempo_horas,
          tempoMinutos: it.tempo_minutos,
          preenchimentoPct: it.preenchimento_pct,
          quantidade: qty,
          multiplicarPorQtd: mult,
        }
      })

    const resultado = calcularOrcamento3D(itensEntrada, parametros, {
      aplicarSubsidioPesquisa: orc.aplicar_subsidio_pesquisa,
      percentualSubsidio: Number(orc.percentual_subsidio) || 0.5,
      custoModelagem: Number(orc.custo_modelagem) || 0,
      custosExtras: Number(orc.custos_extras) || 0,
      usarPotenciaGlobal: Boolean(orc.usar_potencia_global),
    })

    const prazoPdf = calcularPrazoPrevisto(orc.data_solicitacao || orc.created_at, 5)
    await gerarPdfOrcamento3D({
      numeroOrcamento: orc.numero_orcamento,
      dataEmissao: format(new Date(orc.created_at), 'dd/MM/yyyy'),
      dataSolicitacao: format(prazoPdf.dataSolicitacao, 'dd/MM/yyyy'),
      dataPrevisaoEntrega: format(
        orc.data_previsao_entrega ? new Date(`${orc.data_previsao_entrega}T12:00:00`) : prazoPdf.dataPrevista,
        'dd/MM/yyyy'
      ),
      solicitanteNome: orc.solicitante_nome,
      solicitanteEmail: orc.solicitante_email,
      solicitanteDocumento: orc.solicitante_documento,
      nomeProjeto: orc.nome_projeto,
      unidade: orc.unidade,
      aplicarSubsidioPesquisa: orc.aplicar_subsidio_pesquisa,
      percentualSubsidio: Number(orc.percentual_subsidio) || 0.5,
      custoModelagem: Number(orc.custo_modelagem) || 0,
      custosExtras: Number(orc.custos_extras) || 0,
      observacoes: orc.observacoes,
      resultado,
    })
  }

  const handleSalvarParametros = async () => {
    await updateParametros.mutateAsync({
      valor_maquina_padrao: parseFloat(paramForm.valor_maquina_padrao.replace(',', '.')) || 6000,
      preco_kwh: parseFloat(paramForm.preco_kwh.replace(',', '.')) || 0.954,
      consumo_watts_padrao: parseFloat(paramForm.consumo_watts_padrao.replace(',', '.')) || 220,
      vida_util_anos: parseFloat(paramForm.vida_util_anos.replace(',', '.')) || 1,
      taxa_falhas: (parseFloat(paramForm.taxa_falhas.replace(',', '.')) || 0) / 100,
      taxa_manutencao: (parseFloat(paramForm.taxa_manutencao.replace(',', '.')) || 0) / 100,
      custo_diaria_admin: parseFloat(paramForm.custo_diaria_admin.replace(',', '.')) || 3,
      payback_meses: parseFloat(paramForm.payback_meses.replace(',', '.')) || 12,
      payback_horas_dia: parseFloat(paramForm.payback_horas_dia.replace(',', '.')) || 8,
      payback_dias_mes: parseFloat(paramForm.payback_dias_mes.replace(',', '.')) || 20,
      margem_lucro: (parseFloat(paramForm.margem_lucro.replace(',', '.')) || 100) / 100,
      desconto_pesquisa: (parseFloat(paramForm.desconto_pesquisa.replace(',', '.')) || 50) / 100,
    })
  }

  const handleCopyToken = () => {
    if (!parametros?.webhook_token) return
    navigator.clipboard.writeText(parametros.webhook_token)
    setTokenCopied(true)
    toast.success('Token copiado para a área de transferência!')
    setTimeout(() => setTokenCopied(false), 2500)
  }

  const handleCriarMaterial = async () => {
    if (!novoMatNome.trim()) {
      toast.error('Informe o nome do filamento.')
      return
    }
    await createMaterial.mutateAsync({
      nome: novoMatNome.trim(),
      tipo_processo: 'fdm',
      unidade_preco: 'kg',
      valor_unitario: parseFloat(novoMatValor.replace(',', '.')) || 0,
      densidade_g_cm3: parseFloat(novoMatDens.replace(',', '.')) || 1.24,
      diametro_mm: parseFloat(novoMatDiam.replace(',', '.')) || 1.75,
      eh_material_cliente: false,
      ativo: true,
    })
    setNovoMatNome('')
  }

  const iniciarEdicaoMaterial = (m: MaterialImpressao) => {
    setEditMatId(m.id)
    setEditMatDraft({
      nome: m.nome,
      valor_unitario: String(m.valor_unitario),
      densidade_g_cm3: String(m.densidade_g_cm3),
      diametro_mm: String(m.diametro_mm),
    })
  }

  const salvarEdicaoMaterial = async (id: string) => {
    await updateMaterial.mutateAsync({
      id,
      nome: editMatDraft.nome.trim(),
      valor_unitario: parseFloat(editMatDraft.valor_unitario.replace(',', '.')) || 0,
      densidade_g_cm3: parseFloat(editMatDraft.densidade_g_cm3.replace(',', '.')) || 0,
      diametro_mm: parseFloat(editMatDraft.diametro_mm.replace(',', '.')) || 1.75,
    })
    setEditMatId(null)
  }

  const inputBaseCls =
    'rounded-lg bg-[#150C07] border border-[#564337] text-[#F3DFD4] placeholder:text-[#A58C7E] focus:border-[#FFB689] focus-visible:ring-2 focus-visible:ring-[#FFB689] focus:outline-none transition-colors'
  const secondaryBtnCls =
    'inline-flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-10 rounded-lg bg-[#332821] text-[#F3DFD4] border border-[#564337] hover:bg-[#3E322B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB689] transition-colors cursor-pointer text-xs font-semibold'
  const primaryBtnCls =
    'inline-flex items-center justify-center gap-1.5 px-4 py-2 min-h-10 rounded-lg bg-[#FFB689] text-[#512400] hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB689] transition-all cursor-pointer text-xs font-semibold'

  return (
    <div className="font-stitch-body bg-[#1B110B] text-[#F3DFD4] rounded-2xl border border-[#564337]/60 overflow-hidden animate-fade-in">
      {/* Top Header */}
      <header className="border-b border-[#564337] bg-[#241913]">
        <div className="px-6 py-4 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-2.5">
              <Box size={24} className="text-[#FFB689] shrink-0" />
              <h1 className="font-stitch-display text-2xl font-bold tracking-tight text-[#F3DFD4] text-balance">
                Orçamentos &amp; Solicitações 3D
              </h1>
            </div>
            <p className="text-xs text-[#DDC1B1] text-pretty">
              Fila integrada ao Google Forms do IPElab, calculadora automática de impressão 3D FDM e emissão de PDF.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => navigate('/orcamentos/indicadores')}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 min-h-10 shrink-0 rounded-lg bg-[#332821] text-[#F3DFD4] border border-[#564337] hover:bg-[#3E322B] hover:border-[#FFB689] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB689] transition-all cursor-pointer text-sm font-semibold"
            >
              <BarChart3 size={17} className="text-[#FFB689]" />
              <span>Indicadores (BI)</span>
            </button>

            <button
              type="button"
              onClick={abrirNovaCalculadora}
              className="inline-flex items-center justify-center gap-2 px-6 py-2 min-h-10 shrink-0 rounded-lg bg-[#FFB689] text-[#512400] hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB689] transition-all cursor-pointer text-sm font-semibold"
            >
              <Plus size={18} />
              <span>Novo Orçamento (Presencial / WhatsApp)</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <div className="p-6 flex flex-col gap-6">
        {/* Aviso se SQL ainda não foi aplicado */}
        {!schemaReady && (
          <div className="p-4 rounded-xl border flex items-start gap-3 bg-[#93000A]/30 border-[#FFB4AB]/40 text-[#FFDAD6]">
            <AlertTriangle size={20} className="shrink-0 mt-0.5 text-[#FFB4AB]" />
            <div className="text-sm">
              <strong className="block mb-0.5">Tabelas de Orçamentos ainda não criadas no Supabase</strong>
              Execute o arquivo <code className="px-1.5 py-0.5 rounded bg-black/30 font-stitch-mono text-xs">supabase/orcamentos_schema.sql</code> no
              SQL Editor do Supabase para ativar o salvamento, os 18 materiais pré-cadastrados e a integração com o Google Forms.
            </div>
          </div>
        )}

        {/* KPI Metric Cards */}
        <section aria-label="Resumo da fila" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 items-stretch">
          {[
            {
              label: 'Solicitações Novas',
              value: String(kpis.novas),
              accent: 'text-[#FFB689]',
              icon: Mail,
            },
            {
              label: 'Em Andamento',
              value: String(kpis.emAndamento),
              accent: 'text-[#85CFFF]',
              icon: Clock,
            },
            {
              label: 'Orçamentos Salvos',
              value: String(kpis.totalOrcs),
              accent: 'text-[#F3DFD4]',
              icon: Receipt,
            },
            {
              label: 'Entregues (Valor Total)',
              value: ocultarReceita ? 'R$ ••••••' : formatBRL(kpis.receitaEntregue),
              accent: 'text-[#FBB88E]',
              icon: Wallet,
              canHide: true,
            },
          ].map((kpi) => {
            const KpiIcon = kpi.icon
            return (
              <article
                key={kpi.label}
                className="h-full rounded-xl bg-[#241913] border border-[#564337] p-4 flex flex-col justify-between gap-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-xs font-semibold text-[#DDC1B1] truncate">{kpi.label}</span>
                    {temFiltroAtivo && (
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[#693B1B] text-[#E7A77E] shrink-0">
                        filtrado
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {'canHide' in kpi && kpi.canHide && (
                      <button
                        type="button"
                        onClick={toggleOcultarReceita}
                        className="p-1 rounded-md text-[#DDC1B1] hover:text-[#FBB88E] hover:bg-[#332821] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB689]"
                        title={ocultarReceita ? 'Mostrar valor total' : 'Ocultar valor total'}
                        aria-label={ocultarReceita ? 'Mostrar valor total' : 'Ocultar valor total'}
                      >
                        {ocultarReceita ? <EyeOff size={16} /> : <Eye size={16} />}
                      </button>
                    )}
                    <KpiIcon size={18} className={`${kpi.accent} shrink-0`} />
                  </div>
                </div>
                <span className={`font-stitch-display text-[32px] leading-10 font-bold tracking-tight tabular-nums ${kpi.accent}`}>
                  {kpi.value}
                </span>
              </article>
            )
          })}
        </section>

        {/* Unified Tabs & Filters Panel */}
        <section className="rounded-xl bg-[#241913] border border-[#564337] p-4 flex flex-col gap-4">
          <nav aria-label="Visualizações da fila" className="flex flex-wrap items-center gap-2 border-b border-[#564337] pb-3">
            {[
              { id: 'solicitacoes' as TabType, label: 'Solicitações', count: solicitacoes.length, icon: Inbox },
              { id: 'orcamentos' as TabType, label: 'Orçamentos', count: orcamentos.length, icon: Calculator },
              { id: 'parametros' as TabType, label: 'Parâmetros & Materiais', count: null, icon: Settings2 },
            ].map(({ id, label, count, icon: Icon }) => {
              const active = activeTab === id
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setActiveTab(id)}
                  className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB689] ${
                    active
                      ? 'bg-[#693B1B] text-[#E7A77E]'
                      : 'text-[#DDC1B1] hover:bg-[#332821]'
                  }`}
                >
                  <Icon size={16} />
                  <span>{label}</span>
                  {count !== null && (
                    <span
                      className={`text-[11px] font-semibold px-2 py-0.5 rounded-full tabular-nums ${
                        active
                          ? 'bg-[#150C07] text-[#F3DFD4]'
                          : 'bg-[#332821] text-[#DDC1B1]'
                      }`}
                    >
                      {count}
                    </span>
                  )}
                </button>
              )
            })}
          </nav>

          {/* Filtros Aba Solicitações */}
          {activeTab === 'solicitacoes' && (
            <>
              <div className="grid grid-cols-1 md:grid-cols-12 gap-2 items-center">
                <div className="md:col-span-5 relative flex items-center">
                  <Search size={16} className="text-[#DDC1B1] absolute left-3 pointer-events-none" />
                  <input
                    type="search"
                    value={solSearch}
                    onChange={(e) => setSolSearch(e.target.value)}
                    placeholder="Buscar por solicitante, projeto, técnico ou material..."
                    aria-label="Buscar na fila de solicitações"
                    className={`w-full pl-10 pr-4 py-2 text-sm ${inputBaseCls}`}
                  />
                </div>
                <select
                  value={solUnidade}
                  onChange={(e) => setSolUnidade(e.target.value)}
                  aria-label="Filtrar por unidade"
                  className={`md:col-span-2 w-full px-3 py-2 text-sm ${inputBaseCls}`}
                >
                  <option value="">Todas as unidades</option>
                  {unidadesUnicas.map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </select>
                <select
                  value={solStatus}
                  onChange={(e) => setSolStatus(e.target.value)}
                  aria-label="Filtrar por status"
                  className={`md:col-span-2 w-full px-3 py-2 text-sm ${inputBaseCls}`}
                >
                  <option value="">Todos os status</option>
                  {Object.entries(SOLICITACAO_STATUS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v.label}
                    </option>
                  ))}
                </select>
                <select
                  value={solTecnico}
                  onChange={(e) => setSolTecnico(e.target.value)}
                  aria-label="Filtrar por técnico"
                  className={`md:col-span-3 w-full px-3 py-2 text-sm ${inputBaseCls}`}
                >
                  <option value="">Todos os técnicos</option>
                  <option value="__sem_tecnico__">Sem técnico atribuído</option>
                  {tecnicosUnicos.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex flex-wrap items-center gap-4">
                  <label className="inline-flex items-center gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-[#DDC1B1]">De</span>
                    <input
                      type="date"
                      value={solDataDe}
                      onChange={(e) => setSolDataDe(e.target.value)}
                      onClick={(e) => e.currentTarget.showPicker?.()}
                      title="Data inicial"
                      style={{ colorScheme: 'dark' }}
                      className={`w-38 px-2.5 py-1.5 text-xs font-stitch-mono tabular-nums cursor-pointer ${inputBaseCls}`}
                    />
                  </label>
                  <label className="inline-flex items-center gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-[#DDC1B1]">Até</span>
                    <input
                      type="date"
                      value={solDataAte}
                      onChange={(e) => setSolDataAte(e.target.value)}
                      onClick={(e) => e.currentTarget.showPicker?.()}
                      title="Data final"
                      style={{ colorScheme: 'dark' }}
                      className={`w-38 px-2.5 py-1.5 text-xs font-stitch-mono tabular-nums cursor-pointer ${inputBaseCls}`}
                    />
                  </label>
                </div>

                {(solSearch || solUnidade || solStatus || solTecnico || solDataDe || solDataAte) && (
                  <div className="flex items-center gap-3 text-xs text-[#DDC1B1]">
                    <span>
                      Mostrando <strong className="text-[#F3DFD4]">{solicitacoesFiltradas.length}</strong> de {solicitacoes.length} solicitações
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setSolSearch('')
                        setSolUnidade('')
                        setSolStatus('')
                        setSolTecnico('')
                        setSolDataDe('')
                        setSolDataAte('')
                      }}
                      className="text-[#FFB689] underline hover:opacity-80 cursor-pointer font-semibold"
                    >
                      Limpar filtros
                    </button>
                  </div>
                )}
              </div>
            </>
          )}

          {/* Filtros Aba Orçamentos */}
          {activeTab === 'orcamentos' && (
            <>
              <div className="grid grid-cols-1 md:grid-cols-12 gap-2 items-center">
                <div className="md:col-span-6 relative flex items-center">
                  <Search size={16} className="text-[#DDC1B1] absolute left-3 pointer-events-none" />
                  <input
                    type="search"
                    value={orcSearch}
                    onChange={(e) => setOrcSearch(e.target.value)}
                    placeholder="Buscar por número (ORC-...), solicitante, projeto ou técnico..."
                    aria-label="Buscar na lista de orçamentos"
                    className={`w-full pl-10 pr-4 py-2 text-sm ${inputBaseCls}`}
                  />
                </div>
                <select
                  value={orcStatus}
                  onChange={(e) => setOrcStatus(e.target.value)}
                  aria-label="Filtrar orçamentos por status"
                  className={`md:col-span-3 w-full px-3 py-2 text-sm ${inputBaseCls}`}
                >
                  <option value="">Todos os status</option>
                  {Object.entries(ORCAMENTO_STATUS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v.label}
                    </option>
                  ))}
                </select>
                <select
                  value={orcTecnico}
                  onChange={(e) => setOrcTecnico(e.target.value)}
                  aria-label="Filtrar orçamentos por técnico"
                  className={`md:col-span-3 w-full px-3 py-2 text-sm ${inputBaseCls}`}
                >
                  <option value="">Todos os técnicos</option>
                  <option value="__sem_tecnico__">Sem técnico atribuído</option>
                  {tecnicosUnicos.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex flex-wrap items-center gap-4">
                  <label className="inline-flex items-center gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-[#DDC1B1]">De</span>
                    <input
                      type="date"
                      value={orcDataDe}
                      onChange={(e) => setOrcDataDe(e.target.value)}
                      onClick={(e) => e.currentTarget.showPicker?.()}
                      title="Data inicial"
                      style={{ colorScheme: 'dark' }}
                      className={`w-38 px-2.5 py-1.5 text-xs font-stitch-mono tabular-nums cursor-pointer ${inputBaseCls}`}
                    />
                  </label>
                  <label className="inline-flex items-center gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-[#DDC1B1]">Até</span>
                    <input
                      type="date"
                      value={orcDataAte}
                      onChange={(e) => setOrcDataAte(e.target.value)}
                      onClick={(e) => e.currentTarget.showPicker?.()}
                      title="Data final"
                      style={{ colorScheme: 'dark' }}
                      className={`w-38 px-2.5 py-1.5 text-xs font-stitch-mono tabular-nums cursor-pointer ${inputBaseCls}`}
                    />
                  </label>
                </div>

                {(orcSearch || orcStatus || orcTecnico || orcDataDe || orcDataAte) && (
                  <div className="flex items-center gap-3 text-xs text-[#DDC1B1]">
                    <span>
                      Mostrando <strong className="text-[#F3DFD4]">{orcamentosFiltrados.length}</strong> de {orcamentos.length} orçamentos
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setOrcSearch('')
                        setOrcStatus('')
                        setOrcTecnico('')
                        setOrcDataDe('')
                        setOrcDataAte('')
                      }}
                      className="text-[#FFB689] underline hover:opacity-80 cursor-pointer font-semibold"
                    >
                      Limpar filtros
                    </button>
                  </div>
                )}
              </div>
            </>
          )}
        </section>

        {/* ================= ABA 1: SOLICITAÇÕES ================= */}
        {activeTab === 'solicitacoes' && (
          <section aria-label="Lista de solicitações" className="flex flex-col gap-4">
            {loadingSol ? (
              <div className="py-12 text-center text-sm text-[#DDC1B1]">
                Carregando solicitações...
              </div>
            ) : solicitacoesFiltradas.length === 0 ? (
              <EmptyState
                icon={<Inbox size={28} />}
                title="Nenhuma solicitação encontrada"
                description="Assim que o Google Apps Script sincronizar a planilha de respostas do Forms, os pedidos aparecerão aqui automaticamente."
              />
            ) : (
              solicitacoesFiltradas.map((sol) => {
                const st = SOLICITACAO_STATUS[sol.status] || SOLICITACAO_STATUS.nova
                const orcsVinculados = orcamentos.filter((o) => o.solicitacao_id === sol.id)
                const prazoSol = calcularPrazoPrevisto(sol.data_solicitacao, 5)
                const contadorSol = calcularContadorPrazo(prazoSol.dataPrevista, sol.status)
                const atrasado = !contadorSol.encerrado && contadorSol.diasRestantes < 0
                const tecSol = extrairTecnico(sol.tecnico_responsavel, sol.observacoes_internas)

                return (
                  <article
                    key={sol.id}
                    className={`rounded-xl bg-[#241913] border p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 transition-colors ${
                      atrasado
                        ? 'border-[#FFB4AB]'
                        : 'border-[#564337] hover:border-[#FFB689]'
                    }`}
                  >
                    <div className="flex flex-col gap-2 min-w-0 flex-1">
                      {/* Top Metadata Strip */}
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full border ${st.cls}`}>
                          {st.label}
                        </span>

                        <span
                          className={`text-[11px] font-semibold inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full tabular-nums ${
                            atrasado
                              ? 'bg-[#93000A] text-[#FFDAD6]'
                              : contadorSol.encerrado
                              ? 'bg-[#332821] text-[#DDC1B1]'
                              : 'bg-[#332821] text-[#85CFFF]'
                          }`}
                          title={`Previsão (+5 dias úteis/próx. dia útil): ${format(prazoSol.dataPrevista, 'dd/MM/yyyy')}${prazoSol.motivoAjuste ? ` — ${prazoSol.motivoAjuste}` : ''}`}
                        >
                          {atrasado ? (
                            <AlertTriangle size={12} />
                          ) : contadorSol.encerrado ? (
                            <CheckCircle2 size={12} />
                          ) : (
                            <Clock size={12} />
                          )}
                          <span>
                            {contadorSol.label} • Prev. {format(prazoSol.dataPrevista, 'dd/MM')}
                          </span>
                        </span>

                        {orcsVinculados.length > 0 && (
                          <>
                            <span className="font-stitch-mono text-[13px] font-medium text-[#FFB689] tabular-nums">
                              {orcsVinculados[0].numero_orcamento}
                            </span>
                            <span className="text-sm font-semibold text-[#F3DFD4] tabular-nums">
                              {formatBRL(orcsVinculados[0].valor_final)}
                            </span>
                          </>
                        )}

                        {tecSol && (
                          <span className="text-[11px] font-semibold text-[#85CFFF]">
                            Téc. {tecSol}
                          </span>
                        )}

                        {sol.vinculo_pesquisa && (
                          <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 inline-flex items-center gap-1">
                            <GraduationCap size={12} /> Pesquisa (-50%)
                          </span>
                        )}

                        {sol.cliente_fornece_material && (
                          <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-[#332821] text-[#85CFFF] border border-[#564337]">
                            Material Próprio
                          </span>
                        )}

                        <span className="text-xs text-[#DDC1B1] tabular-nums">
                          {format(new Date(sol.data_solicitacao), "dd/MM/yyyy 'às' HH:mm", { locale: ptBR })}
                        </span>
                      </div>

                      {/* Title */}
                      <h2 className="font-stitch-display text-base font-semibold text-[#F3DFD4] text-balance">
                        {sol.nome_projeto || 'Sem título'}
                      </h2>

                      {/* Details Strip */}
                      <div className="flex flex-wrap items-center gap-x-6 gap-y-1 text-xs text-[#DDC1B1]">
                        <span>
                          Solicitante: <strong className="text-[#F3DFD4] font-semibold">{sol.autor}</strong>
                          {sol.email ? ` (${sol.email})` : ''}
                        </span>
                        {sol.unidade && (
                          <span>
                            Unidade: <strong className="text-[#F3DFD4] font-semibold">{sol.unidade}</strong>
                          </span>
                        )}
                        {sol.material_solicitado && (
                          <span>
                            Material: <strong className="text-[#F3DFD4] font-semibold">{sol.material_solicitado}</strong>
                          </span>
                        )}
                        {sol.quantidade_pecas && (
                          <span className="tabular-nums">
                            Qtd: <strong className="text-[#F3DFD4] font-semibold">{sol.quantidade_pecas}</strong>
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Row Actions */}
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <select
                        value={sol.status}
                        aria-label={`Status de ${sol.nome_projeto || 'solicitação'}`}
                        onChange={(e) =>
                          updateSolicitacao.mutate({
                            id: sol.id,
                            status: e.target.value as SolicitacaoServico['status'],
                          })
                        }
                        className={`px-3 py-2 min-h-10 text-xs ${inputBaseCls}`}
                      >
                        {Object.entries(SOLICITACAO_STATUS).map(([k, v]) => (
                          <option key={k} value={k}>
                            {v.label}
                          </option>
                        ))}
                      </select>

                      {sol.link_arquivos && (
                        <a
                          href={normalizarLinkDrive(sol.link_arquivos)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={secondaryBtnCls}
                        >
                          <FolderOpen size={15} />
                          <span>Arquivos</span>
                        </a>
                      )}

                      <button
                        type="button"
                        onClick={() => setSolDetalhe(sol)}
                        className="inline-flex items-center justify-center p-2 min-h-10 min-w-10 rounded-lg bg-[#332821] text-[#DDC1B1] border border-[#564337] hover:bg-[#3E322B] hover:text-[#F3DFD4] transition-colors cursor-pointer"
                        title="Ver detalhes completos"
                      >
                        <Eye size={16} />
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          orcsVinculados.length > 0
                            ? abrirEdicaoOrcamento(orcsVinculados[0])
                            : abrirCalculadoraDeSolicitacao(sol)
                        }
                        className={primaryBtnCls}
                      >
                        <span>{orcsVinculados.length > 0 ? 'Abrir Orçamento' : 'Orçar'}</span>
                      </button>
                    </div>
                  </article>
                )
              })
            )}
          </section>
        )}

        {/* ================= ABA 2: ORÇAMENTOS ================= */}
        {activeTab === 'orcamentos' && (
          <section aria-label="Lista de orçamentos" className="flex flex-col gap-4">
            {loadingOrc ? (
              <div className="py-12 text-center text-sm text-[#DDC1B1]">
                Carregando orçamentos...
              </div>
            ) : orcamentosFiltrados.length === 0 ? (
              <EmptyState
                icon={<Calculator size={28} />}
                title="Nenhum orçamento salvo ainda"
                description="Clique em 'Novo Orçamento (Presencial / WhatsApp)' ou selecione uma solicitação na aba anterior para gerar o primeiro orçamento."
              />
            ) : (
              orcamentosFiltrados.map((orc) => {
                const st = ORCAMENTO_STATUS[orc.status] || ORCAMENTO_STATUS.rascunho
                const prazoOrc = calcularPrazoPrevisto(orc.data_solicitacao || orc.created_at, 5)
                const dataPrevOrc = orc.data_previsao_entrega || prazoOrc.dataPrevistaISO
                const contadorOrc = calcularContadorPrazo(dataPrevOrc, orc.status)
                const atrasado = !contadorOrc.encerrado && contadorOrc.diasRestantes < 0
                const tecOrc = extrairTecnico(orc.tecnico_responsavel, orc.observacoes)

                return (
                  <article
                    key={orc.id}
                    className={`rounded-xl bg-[#241913] border p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 transition-colors ${
                      atrasado
                        ? 'border-[#FFB4AB]'
                        : 'border-[#564337] hover:border-[#FFB689]'
                    }`}
                  >
                    <div className="flex flex-col gap-2 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full border ${st.cls}`}>
                          {st.label}
                        </span>
                        <span
                          className={`text-[11px] font-semibold inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full tabular-nums ${
                            atrasado
                              ? 'bg-[#93000A] text-[#FFDAD6]'
                              : contadorOrc.encerrado
                              ? 'bg-[#332821] text-[#DDC1B1]'
                              : 'bg-[#332821] text-[#85CFFF]'
                          }`}
                          title={`Solicitação: ${format(prazoOrc.dataSolicitacao, 'dd/MM/yyyy')} • Previsão: ${format(prazoOrc.dataPrevista, 'dd/MM/yyyy')}`}
                        >
                          {atrasado ? (
                            <AlertTriangle size={12} />
                          ) : contadorOrc.encerrado ? (
                            <CheckCircle2 size={12} />
                          ) : (
                            <Clock size={12} />
                          )}
                          <span>
                            {contadorOrc.label} • Prev. {format(prazoOrc.dataPrevista, 'dd/MM')}
                          </span>
                        </span>
                        <span className="font-stitch-mono text-[13px] font-medium text-[#FFB689] tabular-nums">
                          {orc.numero_orcamento}
                        </span>
                        {orc.origem && (
                          <span className="text-[11px] font-medium px-2.5 py-0.5 rounded-full bg-[#332821] text-[#DDC1B1] border border-[#564337]">
                            {ORIGEM_LABELS[orc.origem] || orc.origem}
                          </span>
                        )}
                        {orc.aplicar_subsidio_pesquisa && (
                          <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 inline-flex items-center gap-1">
                            <GraduationCap size={12} /> Subsídio -50%
                          </span>
                        )}
                        {tecOrc && (
                          <span className="text-[11px] font-semibold text-[#85CFFF]">
                            Téc. {tecOrc}
                          </span>
                        )}
                        <span className="text-xs text-[#DDC1B1] tabular-nums">
                          {format(new Date(orc.created_at), 'dd/MM/yyyy', { locale: ptBR })}
                        </span>
                      </div>

                      <h2 className="font-stitch-display text-base font-semibold text-[#F3DFD4] text-balance">
                        {orc.nome_projeto}
                      </h2>

                      <div className="flex flex-wrap items-center gap-x-6 gap-y-1 text-xs text-[#DDC1B1]">
                        <span>
                          Solicitante: <strong className="text-[#F3DFD4] font-semibold">{orc.solicitante_nome}</strong>
                        </span>
                        <span className="tabular-nums">
                          Peças: <strong className="text-[#F3DFD4] font-semibold">{orc.orcamento_itens?.length || 0}</strong>
                        </span>
                        <span className="tabular-nums">
                          Tempo: <strong className="text-[#F3DFD4] font-semibold">{formatHorasMinutos(Number(orc.tempo_total_horas) || 0)}</strong>
                        </span>
                        <span className="tabular-nums">
                          Peso: <strong className="text-[#F3DFD4] font-semibold">{Number(orc.peso_total_g || 0).toFixed(1)} g</strong>
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <div className="text-right mr-2">
                        {orc.aplicar_subsidio_pesquisa && (
                          <div className="text-[11px] font-stitch-mono line-through text-[#A58C7E] tabular-nums">
                            {formatBRL(orc.valor_venda)}
                          </div>
                        )}
                        <div className="font-stitch-display text-lg font-bold text-[#FFB689] tabular-nums">
                          {formatBRL(orc.valor_final)}
                        </div>
                      </div>

                      <select
                        value={orc.status}
                        aria-label={`Status do orçamento ${orc.numero_orcamento}`}
                        onChange={(e) =>
                          updateOrcStatus.mutate({
                            id: orc.id,
                            status: e.target.value as Orcamento['status'],
                            solicitacaoId: orc.solicitacao_id,
                          })
                        }
                        className={`px-3 py-2 min-h-10 text-xs ${inputBaseCls}`}
                      >
                        {Object.entries(ORCAMENTO_STATUS).map(([k, v]) => (
                          <option key={k} value={k}>
                            {v.label}
                          </option>
                        ))}
                      </select>

                      {orc.link_arquivos && (
                        <a
                          href={normalizarLinkDrive(orc.link_arquivos)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={secondaryBtnCls}
                          title="Abrir arquivos no Drive"
                        >
                          <FolderOpen size={15} />
                          <span>Arquivos</span>
                        </a>
                      )}

                      <button
                        type="button"
                        onClick={() => handleBaixarPdfOrcamento(orc)}
                        className={secondaryBtnCls}
                        title="Baixar PDF"
                      >
                        <FileText size={15} />
                        <span>PDF</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => abrirEdicaoOrcamento(orc)}
                        className={primaryBtnCls}
                        title="Editar orçamento"
                      >
                        <Edit3 size={14} />
                        <span>Editar</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          if (confirm(`Excluir o orçamento ${orc.numero_orcamento}?`)) {
                            deleteOrcamento.mutate(orc.id)
                          }
                        }}
                        className="inline-flex items-center justify-center p-2 min-h-10 min-w-10 rounded-lg bg-[#93000A]/30 border border-[#FFB4AB]/30 text-[#FFB4AB] hover:bg-[#93000A]/60 transition-colors cursor-pointer"
                        title="Excluir"
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </article>
                )
              })
            )}
          </section>
        )}

        {/* ================= ABA 3: PARÂMETROS & MATERIAIS ================= */}
        {activeTab === 'parametros' && (
          <div className="flex flex-col gap-6">
            {/* Parâmetros Globais */}
            <div className="p-5 rounded-xl bg-[#241913] border border-[#564337] flex flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-stitch-display text-base font-bold text-[#F3DFD4]">
                    Parâmetros Globais de Cálculo (Impressão 3D FDM)
                  </h2>
                  <p className="text-xs text-[#DDC1B1]">
                    Valores oficiais da planilha. Alterações passam a valer para novos orçamentos.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleSalvarParametros}
                  disabled={updateParametros.isPending}
                  className={primaryBtnCls}
                >
                  <Save size={15} />
                  <span>{updateParametros.isPending ? 'Salvando...' : 'Salvar Parâmetros'}</span>
                </button>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                {[
                  { key: 'valor_maquina_padrao', label: 'Valor Padrão Máquina (R$)' },
                  { key: 'preco_kwh', label: 'Tarifa Energia (R$/kWh)' },
                  { key: 'consumo_watts_padrao', label: 'Potência Global Padrão (W)' },
                  { key: 'vida_util_anos', label: 'Vida Útil (anos)' },
                  { key: 'taxa_falhas', label: 'Média de Falhas (%)' },
                  { key: 'taxa_manutencao', label: 'Manutenção (%)' },
                  { key: 'custo_diaria_admin', label: 'Diária Admin +20% (R$)' },
                  { key: 'payback_meses', label: 'Payback (meses)' },
                  { key: 'payback_horas_dia', label: 'Uso/Dia (horas)' },
                  { key: 'payback_dias_mes', label: 'Uso/Mês (dias)' },
                  { key: 'margem_lucro', label: 'Margem de Venda (%)' },
                  { key: 'desconto_pesquisa', label: 'Subsídio Pesquisa (%)' },
                ].map((f) => (
                  <div key={f.key}>
                    <label className="block text-[11px] font-semibold text-[#DDC1B1] mb-1">
                      {f.label}
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={paramForm[f.key as keyof typeof paramForm]}
                      onChange={(e) => setParamForm((prev) => ({ ...prev, [f.key]: e.target.value }))}
                      className={`w-full px-3 py-2 text-sm font-stitch-mono tabular-nums ${inputBaseCls}`}
                    />
                  </div>
                ))}
              </div>

              {/* Token Webhook Google Forms */}
              {parametros?.webhook_token && (
                <div className="p-3.5 rounded-lg bg-[#150C07] border border-[#564337] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[#F3DFD4]">
                      Token de Integração Google Forms (Apps Script)
                    </div>
                    <div className="text-[11px] font-stitch-mono truncate mt-0.5 text-[#DDC1B1]">
                      {parametros.webhook_token}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleCopyToken}
                    className={`${secondaryBtnCls} shrink-0`}
                  >
                    {tokenCopied ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
                    <span>{tokenCopied ? 'Copiado!' : 'Copiar Token'}</span>
                  </button>
                </div>
              )}
            </div>

            {/* Potência por Impressora */}
            <div className="p-5 rounded-xl bg-[#241913] border border-[#564337] flex flex-col gap-3">
              <h2 className="font-stitch-display text-base font-bold flex items-center gap-2 text-[#F3DFD4]">
                <Zap size={18} className="text-[#FFB689]" />
                Potência Elétrica por Equipamento (Watts)
              </h2>
              <p className="text-xs text-[#DDC1B1]">
                Se não preenchido manualmente, o portal infere automaticamente pelo modelo (Ender 3: 270W, K1/S1: 350W, Ender 5 Plus: 500W, AD5X: 650W, K1 Max: 1000W, Ender 5 Max: 1250W).
              </p>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[#564337] text-left text-[#DDC1B1]">
                      <th className="py-2.5 pr-3 font-semibold">Equipamento</th>
                      <th className="py-2.5 pr-3 font-semibold">Modelo</th>
                      <th className="py-2.5 pr-3 font-semibold">Potência Efetiva (W)</th>
                      <th className="py-2.5 text-right font-semibold">Ação</th>
                    </tr>
                  </thead>
                  <tbody>
                    {equipamentos.map((eq) => {
                      const inferred = inferirPotenciaWatts(eq, Number(parametros?.consumo_watts_padrao) || 220)
                      const draftVal = potenciasDraft[eq.id] ?? (eq.potencia_watts != null ? String(eq.potencia_watts) : String(inferred))
                      return (
                        <tr key={eq.id} className="border-b border-[#564337]/40">
                          <td className="py-2.5 pr-3 font-medium text-[#F3DFD4]">
                            {eq.nome}
                          </td>
                          <td className="py-2.5 pr-3 text-[#DDC1B1]">
                            {eq.modelo || '-'}
                          </td>
                          <td className="py-2.5 pr-3">
                            <input
                              type="number"
                              min={0}
                              value={draftVal}
                              onChange={(e) => setPotenciasDraft((p) => ({ ...p, [eq.id]: e.target.value }))}
                              className={`w-24 px-2.5 py-1.5 font-stitch-mono tabular-nums ${inputBaseCls}`}
                            />
                          </td>
                          <td className="py-2.5 text-right">
                            <button
                              type="button"
                              onClick={() =>
                                updateEquipPotencia.mutate({
                                  id: eq.id,
                                  potencia_watts: Number(draftVal) || null,
                                })
                              }
                              className="px-3 py-1.5 rounded-lg text-[11px] font-semibold bg-[#693B1B] text-[#E7A77E] hover:opacity-90 cursor-pointer"
                            >
                              Salvar W
                            </button>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Tabela de Materiais / Filamentos */}
            <div className="p-5 rounded-xl bg-[#241913] border border-[#564337] flex flex-col gap-4">
              <h2 className="font-stitch-display text-base font-bold flex items-center gap-2 text-[#F3DFD4]">
                <Package size={18} className="text-[#FFB689]" />
                Catálogo de Filamentos ({materiais.length})
              </h2>

              {/* Adicionar novo filamento */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                <input
                  type="text"
                  value={novoMatNome}
                  onChange={(e) => setNovoMatNome(e.target.value)}
                  placeholder="Nome (ex: PLA Silk)"
                  className={`col-span-2 sm:col-span-1 px-3 py-2 text-xs ${inputBaseCls}`}
                />
                <input
                  type="text"
                  value={novoMatValor}
                  onChange={(e) => setNovoMatValor(e.target.value)}
                  placeholder="R$/kg"
                  className={`px-3 py-2 text-xs font-stitch-mono ${inputBaseCls}`}
                />
                <input
                  type="text"
                  value={novoMatDens}
                  onChange={(e) => setNovoMatDens(e.target.value)}
                  placeholder="Dens. g/cm³"
                  className={`px-3 py-2 text-xs font-stitch-mono ${inputBaseCls}`}
                />
                <input
                  type="text"
                  value={novoMatDiam}
                  onChange={(e) => setNovoMatDiam(e.target.value)}
                  placeholder="Diâm. mm"
                  className={`px-3 py-2 text-xs font-stitch-mono ${inputBaseCls}`}
                />
                <button
                  type="button"
                  onClick={handleCriarMaterial}
                  className={primaryBtnCls}
                >
                  <Plus size={14} />
                  <span>Adicionar</span>
                </button>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[#564337] text-left text-[#DDC1B1]">
                      <th className="py-2.5 pr-3 font-semibold">Material</th>
                      <th className="py-2.5 pr-3 font-semibold">Valor + Frete (R$/kg)</th>
                      <th className="py-2.5 pr-3 font-semibold">Densidade (g/cm³)</th>
                      <th className="py-2.5 pr-3 font-semibold">Diâmetro (mm)</th>
                      <th className="py-2.5 text-right font-semibold">Ações</th>
                    </tr>
                  </thead>
                  <tbody>
                    {materiais.map((m) => {
                      const isEditing = editMatId === m.id
                      return (
                        <tr key={m.id} className="border-b border-[#564337]/40">
                          <td className="py-2.5 pr-3 font-medium text-[#F3DFD4]">
                            {isEditing ? (
                              <input
                                value={editMatDraft.nome}
                                onChange={(e) => setEditMatDraft((d) => ({ ...d, nome: e.target.value }))}
                                className={`px-2.5 py-1.5 w-full ${inputBaseCls}`}
                              />
                            ) : (
                              m.nome
                            )}
                          </td>
                          <td className="py-2.5 pr-3 font-stitch-mono tabular-nums text-[#F3DFD4]">
                            {isEditing ? (
                              <input
                                value={editMatDraft.valor_unitario}
                                onChange={(e) => setEditMatDraft((d) => ({ ...d, valor_unitario: e.target.value }))}
                                className={`px-2.5 py-1.5 w-24 ${inputBaseCls}`}
                              />
                            ) : (
                              formatBRL(m.valor_unitario)
                            )}
                          </td>
                          <td className="py-2.5 pr-3 font-stitch-mono tabular-nums text-[#DDC1B1]">
                            {isEditing ? (
                              <input
                                value={editMatDraft.densidade_g_cm3}
                                onChange={(e) => setEditMatDraft((d) => ({ ...d, densidade_g_cm3: e.target.value }))}
                                className={`px-2.5 py-1.5 w-20 ${inputBaseCls}`}
                              />
                            ) : (
                              Number(m.densidade_g_cm3).toFixed(2)
                            )}
                          </td>
                          <td className="py-2.5 pr-3 font-stitch-mono tabular-nums text-[#DDC1B1]">
                            {isEditing ? (
                              <input
                                value={editMatDraft.diametro_mm}
                                onChange={(e) => setEditMatDraft((d) => ({ ...d, diametro_mm: e.target.value }))}
                                className={`px-2.5 py-1.5 w-20 ${inputBaseCls}`}
                              />
                            ) : (
                              Number(m.diametro_mm).toFixed(2)
                            )}
                          </td>
                          <td className="py-2.5 text-right space-x-2">
                            {isEditing ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => salvarEdicaoMaterial(m.id)}
                                  className="px-2.5 py-1 rounded-lg bg-[#FFB689] text-[#512400] font-semibold cursor-pointer"
                                >
                                  Salvar
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditMatId(null)}
                                  className="px-2.5 py-1 rounded-lg bg-[#332821] text-[#DDC1B1] cursor-pointer"
                                >
                                  Cancelar
                                </button>
                              </>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={() => iniciarEdicaoMaterial(m)}
                                  className="p-1.5 rounded-lg hover:bg-[#332821] text-[#DDC1B1] hover:text-[#F3DFD4] cursor-pointer"
                                  title="Editar"
                                >
                                  <Edit3 size={14} />
                                </button>
                                {!m.eh_material_cliente && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (confirm(`Remover material "${m.nome}"?`)) deleteMaterial.mutate(m.id)
                                    }}
                                    className="p-1.5 rounded-lg hover:bg-[#93000A]/40 text-[#FFB4AB] cursor-pointer"
                                    title="Remover"
                                  >
                                    <Trash2 size={14} />
                                  </button>
                                )}
                              </>
                            )}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Modal Detalhes da Solicitação */}
      {solDetalhe &&
        createPortal(
          <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 font-stitch-body">
            <div className="w-full max-w-2xl rounded-xl overflow-hidden max-h-[88vh] flex flex-col bg-[#241913] border border-[#564337] text-[#F3DFD4]">
              <div className="flex items-center justify-between px-5 py-4 border-b border-[#564337]">
                <h3 className="font-stitch-display font-bold text-base text-[#F3DFD4]">
                  Detalhes da Solicitação
                </h3>
                <button
                  type="button"
                  onClick={() => setSolDetalhe(null)}
                  className="p-1.5 rounded-lg hover:bg-[#332821] text-[#DDC1B1] cursor-pointer"
                >
                  <X size={18} />
                </button>
              </div>
              <div className="p-5 overflow-y-auto space-y-4 text-sm">
                <div>
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[#DDC1B1]">Projeto</span>
                  <div className="font-stitch-display font-bold text-base text-[#F3DFD4] mt-0.5">{solDetalhe.nome_projeto}</div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs text-[#DDC1B1]">
                  <div><strong className="text-[#F3DFD4]">Solicitante:</strong> {solDetalhe.autor}</div>
                  <div><strong className="text-[#F3DFD4]">E-mail:</strong> {solDetalhe.email}</div>
                  <div><strong className="text-[#F3DFD4]">Documento:</strong> {solDetalhe.tipo_documento} {solDetalhe.documento || '-'}</div>
                  <div><strong className="text-[#F3DFD4]">Unidade:</strong> {solDetalhe.unidade || '-'}</div>
                  <div><strong className="text-[#F3DFD4]">Vínculo:</strong> {solDetalhe.vinculo_instituicao || '-'} {solDetalhe.vinculo_ufg ? `(${solDetalhe.vinculo_ufg})` : ''}</div>
                  <div><strong className="text-[#F3DFD4]">Unidade Acadêmica:</strong> {solDetalhe.unidade_academica || '-'}</div>
                  <div><strong className="text-[#F3DFD4]">Vínculo Pesquisa:</strong> {solDetalhe.vinculo_pesquisa ? 'SIM (Subsídio 50%)' : 'NÃO'}</div>
                  <div><strong className="text-[#F3DFD4]">Declaração Pesquisa:</strong> {solDetalhe.declaracao_pesquisa ? 'Sim' : 'Não'}</div>
                  {solDetalhe.orientador && <div><strong className="text-[#F3DFD4]">Orientador:</strong> {solDetalhe.orientador}</div>}
                  {solDetalhe.codigo_pesquisa && <div><strong className="text-[#F3DFD4]">Código SIGAA:</strong> {solDetalhe.codigo_pesquisa}</div>}
                  {solDetalhe.laboratorio_vinculado && <div><strong className="text-[#F3DFD4]">Laboratório:</strong> {solDetalhe.laboratorio_vinculado}</div>}
                  <div><strong className="text-[#F3DFD4]">Material:</strong> {solDetalhe.material_solicitado || '-'}</div>
                  <div><strong className="text-[#F3DFD4]">Quantidade:</strong> {solDetalhe.quantidade_pecas || '-'}</div>
                </div>
                {solDetalhe.dimensoes_consideracoes && (
                  <div>
                    <div className="text-xs font-semibold mb-1.5 text-[#DDC1B1]">Dimensões e Considerações</div>
                    <p className="text-xs whitespace-pre-wrap p-3 rounded-lg bg-[#150C07] border border-[#564337]/60 text-[#F3DFD4]">
                      {solDetalhe.dimensoes_consideracoes}
                    </p>
                  </div>
                )}
                {solDetalhe.descricao && (
                  <div>
                    <div className="text-xs font-semibold mb-1.5 text-[#DDC1B1]">Descrição do Projeto</div>
                    <p className="text-xs whitespace-pre-wrap p-3 rounded-lg bg-[#150C07] border border-[#564337]/60 text-[#F3DFD4]">
                      {solDetalhe.descricao}
                    </p>
                  </div>
                )}
              </div>
              <div className="px-5 py-3 border-t border-[#564337] flex justify-end gap-2">
                {solDetalhe.link_arquivos && (
                  <a
                    href={normalizarLinkDrive(solDetalhe.link_arquivos)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={secondaryBtnCls}
                  >
                    <ExternalLink size={14} />
                    <span>Abrir Arquivos</span>
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => {
                    const s = solDetalhe
                    const orcExistente = orcamentos.find((o) => o.solicitacao_id === s.id)
                    setSolDetalhe(null)
                    if (orcExistente) {
                      abrirEdicaoOrcamento(orcExistente)
                    } else {
                      abrirCalculadoraDeSolicitacao(s)
                    }
                  }}
                  className={primaryBtnCls}
                >
                  <Calculator size={14} />
                  <span>
                    {orcamentos.some((o) => o.solicitacao_id === solDetalhe.id)
                      ? 'Abrir Orçamento'
                      : 'Gerar Orçamento'}
                  </span>
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Modal Calculadora */}
      {parametros && (
        <CalculadoraOrcamentoModal
          isOpen={calcOpen}
          onClose={() => setCalcOpen(false)}
          equipamentos={equipamentos}
          materiais={materiais}
          projetos={projetos}
          parametros={parametros}
          solicitacaoOrigem={solOrigem}
          orcamentoEdicao={orcEdicao}
          userId={user?.id}
          isSaving={saveOrcamento.isPending}
          onSave={async (payload) => {
            await saveOrcamento.mutateAsync(payload as Parameters<typeof saveOrcamento.mutateAsync>[0])
          }}
        />
      )}
    </div>
  )
}
