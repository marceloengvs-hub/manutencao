import { useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import {
  ArrowLeft,
  ArrowUpRight,
  ArrowDownRight,
  BarChart3,
  Calendar,
  Clock,
  Cpu,
  Download,
  Eye,
  EyeOff,
  Flame,
  GraduationCap,
  Layers,
  Minus,
  Printer,
  Search,
  Sparkles,
  Target,
  TrendingUp,
  Users,
  Wallet,
  AlertTriangle,
  X,
} from 'lucide-react'
import {
  ResponsiveContainer,
  ComposedChart,
  BarChart,
  Bar,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  PieChart,
  Pie,
  Cell,
  Legend,
  LabelList,
} from 'recharts'
import {
  endOfMonth,
  endOfWeek,
  format,
  isWithinInterval,
  startOfMonth,
  startOfWeek,
  startOfYear,
  subDays,
  subMonths,
  subWeeks,
} from 'date-fns'
import { ptBR } from 'date-fns/locale'
import { useOrcamentos, useSolicitacoesServico } from '../hooks/useOrcamentos'
import { formatBRL, formatHorasMinutos } from '../utils/orcamento3d'
import { calcularContadorPrazo, calcularPrazoPrevisto, parseDateLocal } from '../utils/prazoUtil'
import GcodeComparativoCharts from '../components/orcamentos/GcodeComparativoCharts'

type PeriodoFiltro = '30d' | '90d' | '6m' | 'ano' | 'tudo'
type MetricaFilamento = 'metros' | 'peso' | 'usos'
type MetricaImpressora = 'horas' | 'trabalhos'
type ModoTemporal = 'mensal' | 'semanal'

const PALETTE = [
  '#FFB689',
  '#85CFFF',
  '#FBB88E',
  '#34D399',
  '#C084FC',
  '#F472B6',
  '#FACC15',
  '#FB7185',
]

const STATUS_LABELS: Record<string, string> = {
  nova: 'Nova',
  em_orcamento: 'Em Orçamento',
  aguardando_aprovacao: 'Aguardando Aprovação',
  aprovado: 'Aprovado',
  em_producao: 'Em Produção',
  concluido: 'Concluído',
  cancelado: 'Cancelado',
}

const ORIGEM_LABELS: Record<string, string> = {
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

function normalizarFamiliaFilamento(raw: string | null | undefined, clienteFornece?: boolean): string {
  if (clienteFornece) return 'Material do Cliente'
  const s = String(raw || '').trim()
  if (!s) return 'Não informado'
  const upper = s.toUpperCase()
  if (upper.includes('CLIENTE')) return 'Material do Cliente'
  if (upper.includes('PETG')) return 'PETG'
  if (upper.includes('TPU') || upper.includes('FLEX')) return 'TPU / Flexível'
  if (upper.includes('ASA')) return 'ASA'
  if (upper.includes('NYLON') || upper.includes('PA12') || upper.includes('PA6')) return 'Nylon / PA'
  if (upper.includes('ABS')) return 'ABS'
  if (upper.includes('PLA')) return 'PLA'
  if (upper.includes('TRITAN')) return 'Tritan'
  if (upper.includes('HIPS')) return 'HIPS'
  if (upper.includes('PC') || upper.includes('POLICARB')) return 'Policarbonato'
  if (upper.includes('RESINA')) return 'Resina'
  return s.split('-')[0].trim().slice(0, 22) || 'Outros'
}

function normalizarImpressora(raw: string | null | undefined): string {
  const s = String(raw || '').trim()
  if (!s) return 'Não informada'
  const lower = s.toLowerCase()
  if (lower.includes('k1 max') || lower.includes('k1max')) return 'Creality K1 Max'
  if (lower.includes('k1c')) return 'Creality K1C'
  if (/\bk1\b/.test(lower)) return 'Creality K1'
  if (lower.includes('ender 5 max') || lower.includes('ender-5 max')) return 'Ender 5 Max'
  if (lower.includes('ender 5 plus') || lower.includes('ender-5 plus')) return 'Ender 5 Plus'
  if (lower.includes('ender 5 s1') || lower.includes('ender-5 s1')) return 'Ender 5 S1'
  if (lower.includes('ender 5') || lower.includes('ender-5')) return 'Ender 5'
  if (lower.includes('ender 3 s1') || lower.includes('ender-3 s1') || lower === 'ender s1') return 'Ender 3 S1'
  if (lower.includes('ender 3') || lower.includes('ender-3')) return 'Ender 3'
  if (lower.includes('ad5x') || lower.includes('flashforge')) return 'FlashForge AD5X'
  if (lower.includes('bambu')) return s
  if (lower.includes('cr-30') || lower.includes('cr30')) return 'Creality CR-30'
  if (lower.includes('cr-x') || lower.includes('crx')) return 'Creality CR-X'
  if (lower.includes('impressora 3d fdm')) return 'FDM (Não especificada)'
  return s.slice(0, 26)
}

function calcularDeltaPct(atual: number, anterior: number): number | null {
  if (anterior === 0 && atual === 0) return 0
  if (anterior === 0) return 100
  return ((atual - anterior) / anterior) * 100
}

function DeltaPill({ atual, anterior, sufixo = 'vs período ant.' }: { atual: number; anterior: number; sufixo?: string }) {
  const delta = calcularDeltaPct(atual, anterior)
  if (delta === null) return null
  const positivo = delta > 0.5
  const negativo = delta < -0.5
  return (
    <span
      className={`inline-flex items-center gap-0.5 text-[11px] font-semibold px-2 py-0.5 rounded-full tabular-nums ${
        positivo
          ? 'bg-emerald-500/15 text-emerald-300'
          : negativo
          ? 'bg-[#93000A]/70 text-[#FFDAD6]'
          : 'bg-[#332821] text-[#DDC1B1]'
      }`}
      title={`${sufixo}: ${anterior}`}
    >
      {positivo ? (
        <ArrowUpRight size={12} />
      ) : negativo ? (
        <ArrowDownRight size={12} />
      ) : (
        <Minus size={11} />
      )}
      {positivo ? '+' : ''}
      {delta.toFixed(0)}%
    </span>
  )
}

interface DrilldownItem {
  id: string
  origemTipo: 'Orçamento' | 'Solicitação'
  codigo: string
  projeto: string
  solicitante: string
  data: string
  status: string
  tecnico: string
  materialOriginal: string
  impressoraOriginal: string
  metros: number
  horas: number
  valor: number
}

interface DrilldownSelection {
  titulo: string
  subtitulo: string
  itens: DrilldownItem[]
}

export default function IndicadoresOrcamentos() {
  const navigate = useNavigate()
  const { data: solicitacoes = [], isLoading: loadingSol } = useSolicitacoesServico()
  const { data: orcamentos = [], isLoading: loadingOrc } = useOrcamentos()

  // Filtros globais do BI
  const [periodo, setPeriodo] = useState<PeriodoFiltro>('ano')
  const [unidadeFiltro, setUnidadeFiltro] = useState('')
  const [tecnicoFiltro, setTecnicoFiltro] = useState('')
  const [pesquisaFiltro, setPesquisaFiltro] = useState<'todos' | 'pesquisa' | 'padrao'>('todos')

  // Controles interativos dos gráficos
  const [modoTemporal, setModoTemporal] = useState<ModoTemporal>('mensal')
  const [metricaFilamento, setMetricaFilamento] = useState<MetricaFilamento>('metros')
  const [metricaImpressora, setMetricaImpressora] = useState<MetricaImpressora>('horas')
  const [drilldown, setDrilldown] = useState<DrilldownSelection | null>(null)
  const [drillSearch, setDrillSearch] = useState('')

  // Ocultar valores financeiros (sincronizado com Orcamentos.tsx)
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
        // ignore
      }
      return next
    })
  }

  const formatMoney = (v: number) => (ocultarReceita ? 'R$ ••••••' : formatBRL(v))

  const unidadesUnicas = useMemo(() => {
    const set = new Set<string>()
    solicitacoes.forEach((s) => s.unidade && set.add(s.unidade))
    orcamentos.forEach((o) => o.unidade && set.add(o.unidade))
    return Array.from(set).sort()
  }, [solicitacoes, orcamentos])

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

  // Data limite do filtro de período
  const dataCorte = useMemo(() => {
    const now = new Date()
    if (periodo === '30d') return subDays(now, 30)
    if (periodo === '90d') return subDays(now, 90)
    if (periodo === '6m') return subMonths(now, 6)
    if (periodo === 'ano') return startOfYear(now)
    return null
  }, [periodo])

  // Base filtrada (sem corte de data para comparações MoM/WoW)
  const solBase = useMemo(() => {
    return solicitacoes.filter((s) => {
      if (unidadeFiltro && s.unidade !== unidadeFiltro) return false
      if (tecnicoFiltro) {
        const tec = extrairTecnico(s.tecnico_responsavel, s.observacoes_internas)
        if (tec !== tecnicoFiltro) return false
      }
      if (pesquisaFiltro === 'pesquisa' && !s.vinculo_pesquisa) return false
      if (pesquisaFiltro === 'padrao' && s.vinculo_pesquisa) return false
      return true
    })
  }, [solicitacoes, unidadeFiltro, tecnicoFiltro, pesquisaFiltro])

  const orcBase = useMemo(() => {
    return orcamentos.filter((o) => {
      if (unidadeFiltro && o.unidade !== unidadeFiltro) return false
      if (tecnicoFiltro) {
        const tec = extrairTecnico(o.tecnico_responsavel, o.observacoes)
        if (tec !== tecnicoFiltro) return false
      }
      if (pesquisaFiltro === 'pesquisa' && !o.aplicar_subsidio_pesquisa) return false
      if (pesquisaFiltro === 'padrao' && o.aplicar_subsidio_pesquisa) return false
      return true
    })
  }, [orcamentos, unidadeFiltro, tecnicoFiltro, pesquisaFiltro])

  // Base com corte de período selecionado
  const solFiltradas = useMemo(() => {
    if (!dataCorte) return solBase
    return solBase.filter((s) => parseDateLocal(s.data_solicitacao) >= dataCorte)
  }, [solBase, dataCorte])

  const orcFiltrados = useMemo(() => {
    if (!dataCorte) return orcBase
    return orcBase.filter((o) => parseDateLocal(o.data_solicitacao || o.created_at) >= dataCorte)
  }, [orcBase, dataCorte])

  // ================= COMPARATIVO MÊS ATUAL vs MÊS ANTERIOR & SEMANA ATUAL vs ANTERIOR =================
  const comparativos = useMemo(() => {
    const now = new Date()
    const mesAtualInt = { start: startOfMonth(now), end: endOfMonth(now) }
    const mesAntDate = subMonths(now, 1)
    const mesAntInt = { start: startOfMonth(mesAntDate), end: endOfMonth(mesAntDate) }

    const semAtualInt = { start: startOfWeek(now, { weekStartsOn: 1 }), end: endOfWeek(now, { weekStartsOn: 1 }) }
    const semAntDate = subWeeks(now, 1)
    const semAntInt = { start: startOfWeek(semAntDate, { weekStartsOn: 1 }), end: endOfWeek(semAntDate, { weekStartsOn: 1 }) }

    const resumirIntervalo = (interval: { start: Date; end: Date }) => {
      const sols = solBase.filter((s) => isWithinInterval(parseDateLocal(s.data_solicitacao), interval))
      const orcs = orcBase.filter((o) => isWithinInterval(parseDateLocal(o.data_solicitacao || o.created_at), interval))
      const orcsEntregues = orcs.filter((o) => o.status === 'concluido')
      const receita = orcsEntregues.reduce((acc, o) => acc + (Number(o.valor_final) || 0), 0)
      const horas = orcs.reduce((acc, o) => acc + (Number(o.tempo_total_horas) || 0), 0)
      const metros = orcs.reduce(
        (acc, o) =>
          acc + (o.orcamento_itens || []).reduce((s, it) => s + (Number(it.comprimento_mm) || 0) / 1000, 0),
        0
      )
      return {
        solicitacoes: sols.length,
        orcamentos: orcs.length,
        receita,
        horas,
        metros,
      }
    }

    return {
      mesAtualLabel: format(now, 'MMM/yy', { locale: ptBR }),
      mesAntLabel: format(mesAntDate, 'MMM/yy', { locale: ptBR }),
      mesAtual: resumirIntervalo(mesAtualInt),
      mesAnterior: resumirIntervalo(mesAntInt),
      semAtual: resumirIntervalo(semAtualInt),
      semAnterior: resumirIntervalo(semAntInt),
    }
  }, [solBase, orcBase])

  // ================= KPIs PRINCIPAIS =================
  const kpis = useMemo(() => {
    const orcsEntregues = orcFiltrados.filter((o) => o.status === 'concluido')
    const orcsAprovadosOuEntregues = orcFiltrados.filter((o) => o.status === 'aprovado' || o.status === 'concluido')
    const receitaTotal = orcsEntregues.reduce((acc, o) => acc + (Number(o.valor_final) || 0), 0)
    const receitaPotencial = orcFiltrados.reduce((acc, o) => acc + (Number(o.valor_final) || 0), 0)
    const ticketMedio = orcsEntregues.length > 0 ? receitaTotal / orcsEntregues.length : 0

    const decididos = orcFiltrados.filter(
      (o) => o.status === 'aprovado' || o.status === 'concluido' || o.status === 'recusado' || o.status === 'enviado'
    )
    const taxaConversao = decididos.length > 0 ? (orcsAprovadosOuEntregues.length / decididos.length) * 100 : 0

    const horasTotais = orcFiltrados.reduce((acc, o) => acc + (Number(o.tempo_total_horas) || 0), 0)
    const mediaHorasPorOrc = orcFiltrados.length > 0 ? horasTotais / orcFiltrados.length : 0

    let metrosTotais = 0
    let pesoTotalG = 0
    let totalPecas = 0
    orcFiltrados.forEach((o) => {
      pesoTotalG += Number(o.peso_total_g) || 0
      ;(o.orcamento_itens || []).forEach((it) => {
        metrosTotais += (Number(it.comprimento_mm) || 0) / 1000
        totalPecas += Number(it.quantidade) || 1
      })
    })
    // Se peso_total_g estiver zerado em itens importados, estima via 3.0 g/m (filamento 1.75mm padrão)
    const pesoEstimadoFinalG = pesoTotalG > 0 ? pesoTotalG : metrosTotais * 3.0

    let atrasados = 0
    let noPrazoOuConcluido = 0
    solFiltradas.forEach((s) => {
      const prazo = calcularPrazoPrevisto(s.data_solicitacao, 5)
      const cont = calcularContadorPrazo(prazo.dataPrevista, s.status)
      if (!cont.encerrado && cont.diasRestantes < 0) atrasados++
      else noPrazoOuConcluido++
    })
    const slaPct = solFiltradas.length > 0 ? (noPrazoOuConcluido / solFiltradas.length) * 100 : 100

    const orcsPesquisa = orcFiltrados.filter((o) => o.aplicar_subsidio_pesquisa)
    const totalSubsidio = orcsPesquisa.reduce((acc, o) => acc + (Number(o.valor_desconto) || 0), 0)

    return {
      receitaTotal,
      receitaPotencial,
      ticketMedio,
      taxaConversao,
      horasTotais,
      mediaHorasPorOrc,
      metrosTotais,
      pesoEstimadoFinalG,
      totalPecas,
      atrasados,
      slaPct,
      totalSolicitacoes: solFiltradas.length,
      totalOrcamentos: orcFiltrados.length,
      qtdEntregues: orcsEntregues.length,
      qtdPesquisa: orcsPesquisa.length,
      totalSubsidio,
    }
  }, [orcFiltrados, solFiltradas])

  // ================= SÉRIE MENSAL (ÚLTIMOS 12 MESES) =================
  const serieMensal = useMemo(() => {
    const now = new Date()
    const buckets: {
      key: string
      label: string
      solicitacoes: number
      orcamentos: number
      receita: number
      horas: number
      metros: number
    }[] = []
    const map = new Map<string, (typeof buckets)[number]>()

    for (let i = 11; i >= 0; i--) {
      const d = subMonths(now, i)
      const key = format(d, 'yyyy-MM')
      const entry = {
        key,
        label: format(d, 'MMM/yy', { locale: ptBR }),
        solicitacoes: 0,
        orcamentos: 0,
        receita: 0,
        horas: 0,
        metros: 0,
      }
      buckets.push(entry)
      map.set(key, entry)
    }

    solBase.forEach((s) => {
      const key = format(parseDateLocal(s.data_solicitacao), 'yyyy-MM')
      const b = map.get(key)
      if (b) b.solicitacoes += 1
    })

    orcBase.forEach((o) => {
      const key = format(parseDateLocal(o.data_solicitacao || o.created_at), 'yyyy-MM')
      const b = map.get(key)
      if (b) {
        b.orcamentos += 1
        if (o.status === 'concluido') {
          b.receita = Number((b.receita + (Number(o.valor_final) || 0)).toFixed(2))
        }
        b.horas = Number((b.horas + (Number(o.tempo_total_horas) || 0)).toFixed(1))
        const m = (o.orcamento_itens || []).reduce((acc, it) => acc + (Number(it.comprimento_mm) || 0) / 1000, 0)
        b.metros = Number((b.metros + m).toFixed(1))
      }
    })

    return buckets
  }, [solBase, orcBase])

  // ================= SÉRIE SEMANAL (ÚLTIMAS 12 SEMANAS) =================
  const serieSemanal = useMemo(() => {
    const now = new Date()
    const buckets: {
      key: string
      label: string
      solicitacoes: number
      orcamentos: number
      receita: number
      horas: number
      metros: number
    }[] = []
    const map = new Map<string, (typeof buckets)[number]>()

    for (let i = 11; i >= 0; i--) {
      const start = startOfWeek(subWeeks(now, i), { weekStartsOn: 1 })
      const key = format(start, 'yyyy-MM-dd')
      const entry = {
        key,
        label: `Sem ${format(start, 'dd/MM')}`,
        solicitacoes: 0,
        orcamentos: 0,
        receita: 0,
        horas: 0,
        metros: 0,
      }
      buckets.push(entry)
      map.set(key, entry)
    }

    solBase.forEach((s) => {
      const start = startOfWeek(parseDateLocal(s.data_solicitacao), { weekStartsOn: 1 })
      const b = map.get(format(start, 'yyyy-MM-dd'))
      if (b) b.solicitacoes += 1
    })

    orcBase.forEach((o) => {
      const start = startOfWeek(parseDateLocal(o.data_solicitacao || o.created_at), { weekStartsOn: 1 })
      const b = map.get(format(start, 'yyyy-MM-dd'))
      if (b) {
        b.orcamentos += 1
        if (o.status === 'concluido') {
          b.receita = Number((b.receita + (Number(o.valor_final) || 0)).toFixed(2))
        }
        b.horas = Number((b.horas + (Number(o.tempo_total_horas) || 0)).toFixed(1))
        const m = (o.orcamento_itens || []).reduce((acc, it) => acc + (Number(it.comprimento_mm) || 0) / 1000, 0)
        b.metros = Number((b.metros + m).toFixed(1))
      }
    })

    return buckets
  }, [solBase, orcBase])

  // ================= FILAMENTOS POR TIPO =================
  const dadosFilamentos = useMemo(() => {
    const map = new Map<string, { tipo: string; metros: number; peso: number; usos: number }>()
    const add = (tipo: string, metros: number, peso: number, usos: number) => {
      const cur = map.get(tipo) || { tipo, metros: 0, peso: 0, usos: 0 }
      cur.metros += metros
      cur.peso += peso
      cur.usos += usos
      map.set(tipo, cur)
    }

    const orcsEntregues = orcFiltrados.filter((o) => o.status === 'concluido')
    orcsEntregues.forEach((o) => {
      ;(o.orcamento_itens || []).forEach((it) => {
        const tipo = normalizarFamiliaFilamento(it.material_nome, it.cliente_fornece_material)
        const metros = (Number(it.comprimento_mm) || 0) / 1000
        const pesoItem = Number(it.peso_estimado_g) || (metros > 0 ? metros * 3.0 : 0)
        add(tipo, metros, pesoItem, 1)
      })
    })

    // Complementa usos vindos de solicitações entregues sem orçamento vinculado
    const solIdsComOrc = new Set(orcsEntregues.map((o) => o.solicitacao_id).filter(Boolean))
    solFiltradas.forEach((s) => {
      if (s.status !== 'concluido') return
      if (solIdsComOrc.has(s.id)) return
      if (!s.material_solicitado && !s.cliente_fornece_material) return
      const tipo = normalizarFamiliaFilamento(s.material_solicitado, s.cliente_fornece_material)
      add(tipo, 0, 0, 1)
    })

    return Array.from(map.values())
      .map((d) => ({
        ...d,
        metros: Number(d.metros.toFixed(1)),
        peso: Number(d.peso.toFixed(0)),
      }))
      .sort((a, b) => b[metricaFilamento] - a[metricaFilamento])
      .slice(0, 8)
  }, [orcFiltrados, solFiltradas, metricaFilamento])

  // ================= IMPRESSORAS MAIS UTILIZADAS =================
  const dadosImpressoras = useMemo(() => {
    const map = new Map<string, { impressora: string; horas: number; trabalhos: number; metros: number }>()
    orcFiltrados.forEach((o) => {
      ;(o.orcamento_itens || []).forEach((it) => {
        const imp = normalizarImpressora(it.impressora_nome)
        const cur = map.get(imp) || { impressora: imp, horas: 0, trabalhos: 0, metros: 0 }
        const qty = Math.max(Number(it.quantidade) || 1, 1)
        const fator = it.multiplicar_por_qtd ? qty : 1
        const hItem = ((Number(it.tempo_horas) || 0) + (Number(it.tempo_minutos) || 0) / 60) * fator
        cur.horas += hItem
        cur.trabalhos += 1
        cur.metros += (Number(it.comprimento_mm) || 0) / 1000
        map.set(imp, cur)
      })
    })

    return Array.from(map.values())
      .map((d) => ({
        ...d,
        horas: Number(d.horas.toFixed(1)),
        metros: Number(d.metros.toFixed(1)),
      }))
      .sort((a, b) => b[metricaImpressora] - a[metricaImpressora])
      .slice(0, 8)
  }, [orcFiltrados, metricaImpressora])

  // ================= STATUS DAS SOLICITAÇÕES =================
  const dadosStatus = useMemo(() => {
    const counts = new Map<string, number>()
    solFiltradas.forEach((s) => {
      counts.set(s.status, (counts.get(s.status) || 0) + 1)
    })
    return Array.from(counts.entries())
      .map(([key, value]) => ({
        key,
        name: STATUS_LABELS[key] || key,
        value,
      }))
      .sort((a, b) => b.value - a.value)
  }, [solFiltradas])

  // ================= TÉCNICOS =================
  const dadosTecnicos = useMemo(() => {
    const map = new Map<string, { tecnico: string; servicos: number; horas: number; receita: number }>()
    orcFiltrados.forEach((o) => {
      const tec = extrairTecnico(o.tecnico_responsavel, o.observacoes) || 'NÃO ATRIBUÍDO'
      const cur = map.get(tec) || { tecnico: tec, servicos: 0, horas: 0, receita: 0 }
      cur.servicos += 1
      cur.horas += Number(o.tempo_total_horas) || 0
      if (o.status === 'concluido') {
        cur.receita += Number(o.valor_final) || 0
      }
      map.set(tec, cur)
    })
    return Array.from(map.values())
      .sort((a, b) => b.servicos - a.servicos)
      .slice(0, 8)
  }, [orcFiltrados])

  // ================= ORIGEM DOS ORÇAMENTOS =================
  const dadosOrigem = useMemo(() => {
    const counts = new Map<string, number>()
    orcFiltrados.forEach((o) => {
      const key = o.origem || 'outro'
      counts.set(key, (counts.get(key) || 0) + 1)
    })
    return Array.from(counts.entries())
      .map(([key, value]) => ({ name: ORIGEM_LABELS[key] || key, value }))
      .sort((a, b) => b.value - a.value)
  }, [orcFiltrados])

  // ================= UNIDADES =================
  const dadosUnidades = useMemo(() => {
    const counts = new Map<string, number>()
    solFiltradas.forEach((s) => {
      const u = (s.unidade || 'Não informada').replace('IPElab - ', '').trim()
      counts.set(u, (counts.get(u) || 0) + 1)
    })
    return Array.from(counts.entries())
      .map(([unidade, qtd]) => ({ unidade, qtd }))
      .sort((a, b) => b.qtd - a.qtd)
      .slice(0, 6)
  }, [solFiltradas])

  // ================= INSIGHTS AUTOMÁTICOS =================
  const insights = useMemo(() => {
    const list: { titulo: string; texto: string; tom: 'accent' | 'info' | 'warn' | 'ok' }[] = []
    if (dadosImpressoras.length > 0) {
      const topImp = dadosImpressoras[0]
      list.push({
        titulo: 'Equipamento mais demandado',
        texto: `${topImp.impressora} lidera com ${topImp.horas.toFixed(1)}h de impressão em ${topImp.trabalhos} trabalhos — priorize a manutenção preventiva deste equipamento.`,
        tom: 'accent',
      })
    }
    if (dadosFilamentos.length > 0) {
      const topFil = dadosFilamentos[0]
      list.push({
        titulo: 'Reposição prioritária de filamento',
        texto: `${topFil.tipo} é o material mais utilizado (${topFil.metros.toFixed(1)} m / ${(topFil.peso / 1000).toFixed(2)} kg estimados em ${topFil.usos} registros).`,
        tom: 'info',
      })
    }
    if (kpis.atrasados > 0) {
      list.push({
        titulo: 'Atenção ao prazo de entrega',
        texto: `Há ${kpis.atrasados} solicitação(ões) com prazo vencido no período selecionado. SLA atual: ${kpis.slaPct.toFixed(0)}%.`,
        tom: 'warn',
      })
    } else {
      list.push({
        titulo: 'SLA sob controle',
        texto: 'Nenhuma solicitação em atraso no recorte atual — 100% da fila dentro do prazo previsto.',
        tom: 'ok',
      })
    }
    if (kpis.qtdPesquisa > 0) {
      const pctPesq = kpis.totalOrcamentos > 0 ? (kpis.qtdPesquisa / kpis.totalOrcamentos) * 100 : 0
      list.push({
        titulo: 'Impacto institucional (Pesquisa UFG)',
        texto: `${pctPesq.toFixed(0)}% dos orçamentos (${kpis.qtdPesquisa}) têm vínculo de pesquisa, gerando ${formatMoney(kpis.totalSubsidio)} em subsídio direto.`,
        tom: 'ok',
      })
    }
    return list
  }, [dadosImpressoras, dadosFilamentos, kpis, ocultarReceita])

  const serieAtiva = modoTemporal === 'mensal' ? serieMensal : serieSemanal
  const inputCls =
    'rounded-lg bg-[#150C07] border border-[#564337] text-[#F3DFD4] px-3 py-2 text-xs focus:border-[#FFB689] focus:outline-none'

  // ================= DRILL-DOWN (CONFERÊNCIA DE REGISTROS) =================
  const abrirDrilldown = (titulo: string, subtitulo: string, itens: DrilldownItem[]) => {
    setDrillSearch('')
    setDrilldown({ titulo, subtitulo, itens })
  }

  const abrirDrilldownFilamento = (tipoFamilia: string) => {
    const itens: DrilldownItem[] = []
    const orcsEntregues = orcFiltrados.filter((o) => o.status === 'concluido')
    const solIdsComOrc = new Set(orcsEntregues.map((o) => o.solicitacao_id).filter(Boolean))

    orcsEntregues.forEach((o) => {
      ;(o.orcamento_itens || []).forEach((it) => {
        const fam = normalizarFamiliaFilamento(it.material_nome, it.cliente_fornece_material)
        if (fam !== tipoFamilia) return
        const qty = Math.max(Number(it.quantidade) || 1, 1)
        const fator = it.multiplicar_por_qtd ? qty : 1
        const hItem = ((Number(it.tempo_horas) || 0) + (Number(it.tempo_minutos) || 0) / 60) * fator
        itens.push({
          id: `${o.id}-${it.id}`,
          origemTipo: 'Orçamento',
          codigo: o.numero_orcamento,
          projeto: o.nome_projeto || it.nome_peca || 'Sem título',
          solicitante: o.solicitante_nome || '-',
          data: format(parseDateLocal(o.data_solicitacao || o.created_at), 'dd/MM/yyyy'),
          status: STATUS_LABELS[o.status] || o.status,
          tecnico: extrairTecnico(o.tecnico_responsavel, o.observacoes) || '-',
          materialOriginal: it.cliente_fornece_material ? `${it.material_nome || 'Cliente'} (Cliente)` : it.material_nome || '-',
          impressoraOriginal: it.impressora_nome || '-',
          metros: (Number(it.comprimento_mm) || 0) / 1000,
          horas: hItem,
          valor: Number(o.valor_final) || 0,
        })
      })
    })

    solFiltradas.forEach((s) => {
      if (s.status !== 'concluido') return
      if (solIdsComOrc.has(s.id)) return
      if (!s.material_solicitado && !s.cliente_fornece_material) return
      const fam = normalizarFamiliaFilamento(s.material_solicitado, s.cliente_fornece_material)
      if (fam !== tipoFamilia) return
      itens.push({
        id: `sol-${s.id}`,
        origemTipo: 'Solicitação',
        codigo: 'Sem orçamento',
        projeto: s.nome_projeto || 'Sem título',
        solicitante: s.autor || '-',
        data: format(parseDateLocal(s.data_solicitacao), 'dd/MM/yyyy'),
        status: STATUS_LABELS[s.status] || s.status,
        tecnico: extrairTecnico(s.tecnico_responsavel, s.observacoes_internas) || '-',
        materialOriginal: s.material_solicitado || (s.cliente_fornece_material ? 'Material do Cliente' : '-'),
        impressoraOriginal: '-',
        metros: 0,
        horas: 0,
        valor: 0,
      })
    })

    abrirDrilldown(
      `Filamento: ${tipoFamilia} (Entregues)`,
      'Registros com status Entregue que compõem esta barra (confira a coluna "Material original")',
      itens
    )
  }

  const abrirDrilldownImpressora = (impressoraNorm: string) => {
    const itens: DrilldownItem[] = []
    orcFiltrados.forEach((o) => {
      ;(o.orcamento_itens || []).forEach((it) => {
        if (normalizarImpressora(it.impressora_nome) !== impressoraNorm) return
        const qty = Math.max(Number(it.quantidade) || 1, 1)
        const fator = it.multiplicar_por_qtd ? qty : 1
        const hItem = ((Number(it.tempo_horas) || 0) + (Number(it.tempo_minutos) || 0) / 60) * fator
        itens.push({
          id: `${o.id}-${it.id}`,
          origemTipo: 'Orçamento',
          codigo: o.numero_orcamento,
          projeto: o.nome_projeto || it.nome_peca || 'Sem título',
          solicitante: o.solicitante_nome || '-',
          data: format(parseDateLocal(o.data_solicitacao || o.created_at), 'dd/MM/yyyy'),
          status: STATUS_LABELS[o.status] || o.status,
          tecnico: extrairTecnico(o.tecnico_responsavel, o.observacoes) || '-',
          materialOriginal: it.material_nome || '-',
          impressoraOriginal: it.impressora_nome || '-',
          metros: (Number(it.comprimento_mm) || 0) / 1000,
          horas: hItem,
          valor: Number(o.valor_final) || 0,
        })
      })
    })
    abrirDrilldown(
      `Impressora: ${impressoraNorm}`,
      'Trabalhos atribuídos a esta impressora (confira a coluna "Impressora original")',
      itens
    )
  }

  const abrirDrilldownPeriodo = (bucketKey: string, bucketLabel: string) => {
    const itens: DrilldownItem[] = []
    orcBase.forEach((o) => {
      const d = parseDateLocal(o.data_solicitacao || o.created_at)
      const key =
        modoTemporal === 'mensal'
          ? format(d, 'yyyy-MM')
          : format(startOfWeek(d, { weekStartsOn: 1 }), 'yyyy-MM-dd')
      if (key !== bucketKey) return
      const metros = (o.orcamento_itens || []).reduce((acc, it) => acc + (Number(it.comprimento_mm) || 0) / 1000, 0)
      const mats = Array.from(new Set((o.orcamento_itens || []).map((it) => it.material_nome).filter(Boolean))).join(', ')
      const imps = Array.from(new Set((o.orcamento_itens || []).map((it) => it.impressora_nome).filter(Boolean))).join(', ')
      itens.push({
        id: o.id,
        origemTipo: 'Orçamento',
        codigo: o.numero_orcamento,
        projeto: o.nome_projeto || 'Sem título',
        solicitante: o.solicitante_nome || '-',
        data: format(d, 'dd/MM/yyyy'),
        status: STATUS_LABELS[o.status] || o.status,
        tecnico: extrairTecnico(o.tecnico_responsavel, o.observacoes) || '-',
        materialOriginal: mats || '-',
        impressoraOriginal: imps || '-',
        metros,
        horas: Number(o.tempo_total_horas) || 0,
        valor: Number(o.valor_final) || 0,
      })
    })
    abrirDrilldown(
      `Período: ${bucketLabel}`,
      `Orçamentos registrados neste ${modoTemporal === 'mensal' ? 'mês' : 'período semanal'}`,
      itens
    )
  }

  const abrirDrilldownStatus = (statusKey: string, statusNome: string) => {
    const itens: DrilldownItem[] = solFiltradas
      .filter((s) => s.status === statusKey)
      .map((s) => ({
        id: s.id,
        origemTipo: 'Solicitação',
        codigo: 'Solicitação',
        projeto: s.nome_projeto || 'Sem título',
        solicitante: s.autor || '-',
        data: format(parseDateLocal(s.data_solicitacao), 'dd/MM/yyyy'),
        status: statusNome,
        tecnico: extrairTecnico(s.tecnico_responsavel, s.observacoes_internas) || '-',
        materialOriginal: s.material_solicitado || '-',
        impressoraOriginal: '-',
        metros: 0,
        horas: 0,
        valor: 0,
      }))
    abrirDrilldown(`Status: ${statusNome}`, 'Solicitações atualmente neste status no período filtrado', itens)
  }

  const abrirDrilldownTecnico = (tecnico: string) => {
    const itens: DrilldownItem[] = orcFiltrados
      .filter((o) => (extrairTecnico(o.tecnico_responsavel, o.observacoes) || 'NÃO ATRIBUÍDO') === tecnico)
      .map((o) => {
        const metros = (o.orcamento_itens || []).reduce((acc, it) => acc + (Number(it.comprimento_mm) || 0) / 1000, 0)
        const mats = Array.from(new Set((o.orcamento_itens || []).map((it) => it.material_nome).filter(Boolean))).join(', ')
        const imps = Array.from(new Set((o.orcamento_itens || []).map((it) => it.impressora_nome).filter(Boolean))).join(', ')
        return {
          id: o.id,
          origemTipo: 'Orçamento',
          codigo: o.numero_orcamento,
          projeto: o.nome_projeto || 'Sem título',
          solicitante: o.solicitante_nome || '-',
          data: format(parseDateLocal(o.data_solicitacao || o.created_at), 'dd/MM/yyyy'),
          status: STATUS_LABELS[o.status] || o.status,
          tecnico,
          materialOriginal: mats || '-',
          impressoraOriginal: imps || '-',
          metros,
          horas: Number(o.tempo_total_horas) || 0,
          valor: Number(o.valor_final) || 0,
        }
      })
    abrirDrilldown(`Técnico: ${tecnico}`, 'Orçamentos atribuídos a este técnico no período filtrado', itens)
  }

  const abrirDrilldownUnidade = (unidadeLabel: string) => {
    const itens: DrilldownItem[] = solFiltradas
      .filter((s) => (s.unidade || 'Não informada').replace('IPElab - ', '').trim() === unidadeLabel)
      .map((s) => ({
        id: s.id,
        origemTipo: 'Solicitação',
        codigo: 'Solicitação',
        projeto: s.nome_projeto || 'Sem título',
        solicitante: s.autor || '-',
        data: format(parseDateLocal(s.data_solicitacao), 'dd/MM/yyyy'),
        status: STATUS_LABELS[s.status] || s.status,
        tecnico: extrairTecnico(s.tecnico_responsavel, s.observacoes_internas) || '-',
        materialOriginal: s.material_solicitado || '-',
        impressoraOriginal: '-',
        metros: 0,
        horas: 0,
        valor: 0,
      }))
    abrirDrilldown(`Unidade: ${unidadeLabel}`, 'Solicitações vinculadas a esta unidade', itens)
  }

  const drilldownFiltrado = useMemo(() => {
    if (!drilldown) return []
    const q = drillSearch.trim().toLowerCase()
    if (!q) return drilldown.itens
    return drilldown.itens.filter(
      (i) =>
        i.codigo.toLowerCase().includes(q) ||
        i.projeto.toLowerCase().includes(q) ||
        i.solicitante.toLowerCase().includes(q) ||
        i.materialOriginal.toLowerCase().includes(q) ||
        i.impressoraOriginal.toLowerCase().includes(q) ||
        i.tecnico.toLowerCase().includes(q) ||
        i.status.toLowerCase().includes(q)
    )
  }, [drilldown, drillSearch])

  const exportarDrilldownCsv = () => {
    if (!drilldown) return
    const header = [
      'Tipo',
      'Código',
      'Projeto',
      'Solicitante',
      'Data',
      'Status',
      'Técnico',
      'Material Original',
      'Impressora Original',
      'Metros',
      'Horas',
      'Valor (R$)',
    ]
    const esc = (v: string | number) => `"${String(v ?? '').replace(/"/g, '""')}"`
    const rows = drilldownFiltrado.map((i) =>
      [
        i.origemTipo,
        i.codigo,
        i.projeto,
        i.solicitante,
        i.data,
        i.status,
        i.tecnico,
        i.materialOriginal,
        i.impressoraOriginal,
        i.metros.toFixed(2).replace('.', ','),
        i.horas.toFixed(2).replace('.', ','),
        i.valor.toFixed(2).replace('.', ','),
      ]
        .map(esc)
        .join(';')
    )
    const csv = '\uFEFF' + [header.map(esc).join(';'), ...rows].join('\r\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `conferencia_${drilldown.titulo.replace(/[^a-zA-Z0-9_-]+/g, '_').toLowerCase()}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  const isLoading = loadingSol || loadingOrc

  return (
    <div className="font-stitch-body bg-[#1B110B] text-[#F3DFD4] rounded-2xl border border-[#564337]/60 overflow-hidden animate-fade-in">
      {/* Header */}
      <header className="border-b border-[#564337] bg-[#241913]">
        <div className="px-6 py-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-3 flex-wrap">
              <button
                type="button"
                onClick={() => navigate('/orcamentos')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#332821] text-[#DDC1B1] border border-[#564337] hover:bg-[#3E322B] hover:text-[#F3DFD4] transition-colors cursor-pointer text-xs font-semibold"
              >
                <ArrowLeft size={14} />
                <span>Voltar</span>
              </button>
              <div className="flex items-center gap-2">
                <BarChart3 size={22} className="text-[#FFB689]" />
                <h1 className="font-stitch-display text-2xl font-bold tracking-tight text-[#F3DFD4]">
                  Indicadores &amp; BI — Impressão 3D
                </h1>
              </div>
            </div>
            <p className="text-xs text-[#DDC1B1]">
              Painel gerencial de demanda, consumo de filamentos, ocupação de impressoras, SLA e comparativos periódicos.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={toggleOcultarReceita}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-10 rounded-lg bg-[#332821] text-[#F3DFD4] border border-[#564337] hover:bg-[#3E322B] transition-colors cursor-pointer text-xs font-semibold"
              title={ocultarReceita ? 'Mostrar valores financeiros' : 'Ocultar valores financeiros'}
            >
              {ocultarReceita ? <EyeOff size={15} className="text-[#FFB689]" /> : <Eye size={15} className="text-[#FFB689]" />}
              <span>{ocultarReceita ? 'Valores Ocultos' : 'Ocultar Valores'}</span>
            </button>
          </div>
        </div>
      </header>

      <div className="p-6 flex flex-col gap-6">
        {/* Global BI Filters */}
        <section className="rounded-xl bg-[#241913] border border-[#564337] p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: '30d', label: '30 dias' },
                { id: '90d', label: '90 dias' },
                { id: '6m', label: '6 meses' },
                { id: 'ano', label: `Ano ${new Date().getFullYear()}` },
                { id: 'tudo', label: 'Todo o período' },
              ] as { id: PeriodoFiltro; label: string }[]
            ).map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setPeriodo(p.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  periodo === p.id
                    ? 'bg-[#693B1B] text-[#E7A77E]'
                    : 'text-[#DDC1B1] hover:bg-[#332821]'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={unidadeFiltro}
              onChange={(e) => setUnidadeFiltro(e.target.value)}
              aria-label="Filtrar unidade no BI"
              className={inputCls}
            >
              <option value="">Todas as unidades</option>
              {unidadesUnicas.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </select>

            <select
              value={tecnicoFiltro}
              onChange={(e) => setTecnicoFiltro(e.target.value)}
              aria-label="Filtrar técnico no BI"
              className={inputCls}
            >
              <option value="">Todos os técnicos</option>
              {tecnicosUnicos.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>

            <select
              value={pesquisaFiltro}
              onChange={(e) => setPesquisaFiltro(e.target.value as 'todos' | 'pesquisa' | 'padrao')}
              aria-label="Filtrar enquadramento no BI"
              className={inputCls}
            >
              <option value="todos">Pesquisa + Padrão</option>
              <option value="pesquisa">Somente Pesquisa (-50%)</option>
              <option value="padrao">Somente Padrão</option>
            </select>
          </div>
        </section>

        {isLoading ? (
          <div className="py-16 text-center text-sm text-[#DDC1B1]">Carregando indicadores do portal...</div>
        ) : (
          <>
            {/* Row 1: 6 Executive KPI Cards */}
            <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
              <article className="rounded-xl bg-[#241913] border border-[#564337] p-4 flex flex-col justify-between gap-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#DDC1B1]">Receita Entregue (Valor Total)</span>
                  <Wallet size={17} className="text-[#FBB88E]" />
                </div>
                <div className="flex items-end justify-between gap-2">
                  <span className="font-stitch-display text-3xl font-bold text-[#FBB88E] tabular-nums">
                    {formatMoney(kpis.receitaTotal)}
                  </span>
                  <DeltaPill
                    atual={comparativos.mesAtual.receita}
                    anterior={comparativos.mesAnterior.receita}
                    sufixo="Mês atual vs anterior"
                  />
                </div>
                <span className="text-[11px] text-[#DDC1B1] tabular-nums">
                  {kpis.qtdEntregues} entregues • Potencial total: {formatMoney(kpis.receitaPotencial)}
                </span>
              </article>

              <article className="rounded-xl bg-[#241913] border border-[#564337] p-4 flex flex-col justify-between gap-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#DDC1B1]">Ticket Médio &amp; Conversão</span>
                  <Target size={17} className="text-[#FFB689]" />
                </div>
                <div className="flex items-end justify-between gap-2">
                  <span className="font-stitch-display text-3xl font-bold text-[#FFB689] tabular-nums">
                    {formatMoney(kpis.ticketMedio)}
                  </span>
                  <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-[#693B1B] text-[#E7A77E] tabular-nums">
                    {kpis.taxaConversao.toFixed(0)}% conversão
                  </span>
                </div>
                <span className="text-[11px] text-[#DDC1B1] tabular-nums">
                  {kpis.totalSolicitacoes} solicitações • {kpis.totalOrcamentos} orçamentos emitidos
                </span>
              </article>

              <article className="rounded-xl bg-[#241913] border border-[#564337] p-4 flex flex-col justify-between gap-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#DDC1B1]">Tempo Total de Impressão</span>
                  <Clock size={17} className="text-[#85CFFF]" />
                </div>
                <div className="flex items-end justify-between gap-2">
                  <span className="font-stitch-display text-3xl font-bold text-[#85CFFF] tabular-nums">
                    {formatHorasMinutos(kpis.horasTotais)}
                  </span>
                  <DeltaPill
                    atual={comparativos.mesAtual.horas}
                    anterior={comparativos.mesAnterior.horas}
                    sufixo="Horas mês atual vs anterior"
                  />
                </div>
                <span className="text-[11px] text-[#DDC1B1] tabular-nums">
                  Média de {formatHorasMinutos(kpis.mediaHorasPorOrc)} por orçamento • {kpis.totalPecas} peças
                </span>
              </article>

              <article className="rounded-xl bg-[#241913] border border-[#564337] p-4 flex flex-col justify-between gap-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#DDC1B1]">Consumo de Filamento</span>
                  <Layers size={17} className="text-emerald-300" />
                </div>
                <div className="flex items-end justify-between gap-2">
                  <span className="font-stitch-display text-3xl font-bold text-emerald-300 tabular-nums">
                    {kpis.metrosTotais.toFixed(1)} m
                  </span>
                  <DeltaPill
                    atual={comparativos.mesAtual.metros}
                    anterior={comparativos.mesAnterior.metros}
                    sufixo="Metros mês atual vs anterior"
                  />
                </div>
                <span className="text-[11px] text-[#DDC1B1] tabular-nums">
                  Peso estimado: {(kpis.pesoEstimadoFinalG / 1000).toFixed(2)} kg (~{(kpis.pesoEstimadoFinalG / 1000).toFixed(1)} carretéis de 1kg)
                </span>
              </article>

              <article className="rounded-xl bg-[#241913] border border-[#564337] p-4 flex flex-col justify-between gap-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#DDC1B1]">Pontualidade (SLA +5 dias)</span>
                  <AlertTriangle size={17} className={kpis.atrasados > 0 ? 'text-[#FFB4AB]' : 'text-emerald-300'} />
                </div>
                <div className="flex items-end justify-between gap-2">
                  <span
                    className={`font-stitch-display text-3xl font-bold tabular-nums ${
                      kpis.slaPct >= 85 ? 'text-emerald-300' : 'text-[#FFB4AB]'
                    }`}
                  >
                    {kpis.slaPct.toFixed(0)}%
                  </span>
                  <span
                    className={`text-[11px] font-semibold px-2 py-0.5 rounded-full tabular-nums ${
                      kpis.atrasados > 0 ? 'bg-[#93000A] text-[#FFDAD6]' : 'bg-[#332821] text-[#DDC1B1]'
                    }`}
                  >
                    {kpis.atrasados} em atraso
                  </span>
                </div>
                <span className="text-[11px] text-[#DDC1B1] tabular-nums">
                  Baseado na previsão automática de +5 dias úteis
                </span>
              </article>

              <article className="rounded-xl bg-[#241913] border border-[#564337] p-4 flex flex-col justify-between gap-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#DDC1B1]">Subsídio à Pesquisa (UFG)</span>
                  <GraduationCap size={17} className="text-purple-300" />
                </div>
                <div className="flex items-end justify-between gap-2">
                  <span className="font-stitch-display text-3xl font-bold text-purple-300 tabular-nums">
                    {formatMoney(kpis.totalSubsidio)}
                  </span>
                  <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-purple-500/20 text-purple-200 tabular-nums">
                    {kpis.qtdPesquisa} proj.
                  </span>
                </div>
                <span className="text-[11px] text-[#DDC1B1] tabular-nums">
                  {kpis.totalOrcamentos > 0
                    ? `${((kpis.qtdPesquisa / kpis.totalOrcamentos) * 100).toFixed(0)}% dos orçamentos com desconto de pesquisa`
                    : 'Sem orçamentos no período'}
                </span>
              </article>
            </section>

            {/* Row 2: Comparativo Rápido Mês a Mês e Semana a Semana */}
            <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="rounded-xl bg-[#241913] border border-[#564337] p-4 flex flex-col gap-3">
                <div className="flex items-center justify-between">
                  <h2 className="font-stitch-display text-sm font-bold text-[#F3DFD4] flex items-center gap-2">
                    <Calendar size={16} className="text-[#FFB689]" />
                    Comparativo Mês a Mês ({comparativos.mesAtualLabel} vs {comparativos.mesAntLabel})
                  </h2>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {[
                    {
                      label: 'Solicitações',
                      atual: comparativos.mesAtual.solicitacoes,
                      ant: comparativos.mesAnterior.solicitacoes,
                      fmt: (n: number) => String(n),
                    },
                    {
                      label: 'Orçamentos',
                      atual: comparativos.mesAtual.orcamentos,
                      ant: comparativos.mesAnterior.orcamentos,
                      fmt: (n: number) => String(n),
                    },
                    {
                      label: 'Receita',
                      atual: comparativos.mesAtual.receita,
                      ant: comparativos.mesAnterior.receita,
                      fmt: (n: number) => formatMoney(n),
                    },
                    {
                      label: 'Horas 3D',
                      atual: comparativos.mesAtual.horas,
                      ant: comparativos.mesAnterior.horas,
                      fmt: (n: number) => `${n.toFixed(1)}h`,
                    },
                  ].map((item) => (
                    <div key={item.label} className="rounded-lg bg-[#150C07] border border-[#564337]/60 p-3 flex flex-col gap-1">
                      <span className="text-[11px] text-[#DDC1B1]">{item.label}</span>
                      <span className="font-stitch-display text-lg font-bold text-[#F3DFD4] tabular-nums">
                        {item.fmt(item.atual)}
                      </span>
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[10px] text-[#A58C7E] tabular-nums">Ant: {item.fmt(item.ant)}</span>
                        <DeltaPill atual={item.atual} anterior={item.ant} />
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="rounded-xl bg-[#241913] border border-[#564337] p-4 flex flex-col gap-3">
                <div className="flex items-center justify-between">
                  <h2 className="font-stitch-display text-sm font-bold text-[#F3DFD4] flex items-center gap-2">
                    <TrendingUp size={16} className="text-[#85CFFF]" />
                    Comparativo Semana a Semana (Esta semana vs Anterior)
                  </h2>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {[
                    {
                      label: 'Solicitações',
                      atual: comparativos.semAtual.solicitacoes,
                      ant: comparativos.semAnterior.solicitacoes,
                      fmt: (n: number) => String(n),
                    },
                    {
                      label: 'Orçamentos',
                      atual: comparativos.semAtual.orcamentos,
                      ant: comparativos.semAnterior.orcamentos,
                      fmt: (n: number) => String(n),
                    },
                    {
                      label: 'Receita',
                      atual: comparativos.semAtual.receita,
                      ant: comparativos.semAnterior.receita,
                      fmt: (n: number) => formatMoney(n),
                    },
                    {
                      label: 'Filamento',
                      atual: comparativos.semAtual.metros,
                      ant: comparativos.semAnterior.metros,
                      fmt: (n: number) => `${n.toFixed(1)}m`,
                    },
                  ].map((item) => (
                    <div key={item.label} className="rounded-lg bg-[#150C07] border border-[#564337]/60 p-3 flex flex-col gap-1">
                      <span className="text-[11px] text-[#DDC1B1]">{item.label}</span>
                      <span className="font-stitch-display text-lg font-bold text-[#F3DFD4] tabular-nums">
                        {item.fmt(item.atual)}
                      </span>
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[10px] text-[#A58C7E] tabular-nums">Ant: {item.fmt(item.ant)}</span>
                        <DeltaPill atual={item.atual} anterior={item.ant} />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </section>

            {/* Row 3: Evolução Temporal (Mensal / Semanal) */}
            <section className="rounded-xl bg-[#241913] border border-[#564337] p-5 flex flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-stitch-display text-base font-bold text-[#F3DFD4] flex items-center gap-2">
                    <Flame size={18} className="text-[#FFB689]" />
                    Evolução de Demanda, Orçamentos e Receita
                  </h2>
                  <p className="text-xs text-[#DDC1B1]">
                    {modoTemporal === 'mensal'
                      ? 'Série histórica dos últimos 12 meses (Receita em barras, Solicitações e Orçamentos em linha).'
                      : 'Série histórica das últimas 12 semanas (Receita em barras, Solicitações e Orçamentos em linha).'}
                  </p>
                </div>

                <div className="inline-flex rounded-lg bg-[#150C07] border border-[#564337] p-1">
                  <button
                    type="button"
                    onClick={() => setModoTemporal('mensal')}
                    className={`px-3 py-1 rounded-md text-xs font-semibold cursor-pointer transition-colors ${
                      modoTemporal === 'mensal' ? 'bg-[#693B1B] text-[#E7A77E]' : 'text-[#DDC1B1] hover:text-[#F3DFD4]'
                    }`}
                  >
                    Mês a Mês
                  </button>
                  <button
                    type="button"
                    onClick={() => setModoTemporal('semanal')}
                    className={`px-3 py-1 rounded-md text-xs font-semibold cursor-pointer transition-colors ${
                      modoTemporal === 'semanal' ? 'bg-[#693B1B] text-[#E7A77E]' : 'text-[#DDC1B1] hover:text-[#F3DFD4]'
                    }`}
                  >
                    Semana a Semana
                  </button>
                </div>
              </div>

              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={serieAtiva} margin={{ top: 22, right: 16, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#564337" strokeOpacity={0.35} />
                    <XAxis dataKey="label" tick={{ fill: '#DDC1B1', fontSize: 11 }} stroke="#564337" />
                    <YAxis
                      yAxisId="left"
                      tick={{ fill: '#DDC1B1', fontSize: 11 }}
                      stroke="#564337"
                      tickFormatter={(v) => (ocultarReceita ? '•••' : `R$${v}`)}
                    />
                    <YAxis yAxisId="right" orientation="right" tick={{ fill: '#85CFFF', fontSize: 11 }} stroke="#564337" />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#150C07',
                        border: '1px solid #564337',
                        borderRadius: '10px',
                        fontSize: '12px',
                        color: '#F3DFD4',
                      }}
                      formatter={(value, name) => {
                        const num = Number(value) || 0
                        if (name === 'Receita (R$)') return [formatMoney(num), name]
                        return [num, name]
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: '12px', color: '#DDC1B1' }} />
                    <Bar yAxisId="left" dataKey="receita" name="Receita (R$)" fill="#FFB689" radius={[6, 6, 0, 0]} maxBarSize={36} className="cursor-pointer">
                      {serieAtiva.map((entry, idx) => (
                        <Cell
                          key={idx}
                          fill="#FFB689"
                          className="cursor-pointer"
                          onClick={() => abrirDrilldownPeriodo(entry.key, entry.label)}
                        />
                      ))}
                      {!ocultarReceita && (
                        <LabelList
                          dataKey="receita"
                          position="top"
                          formatter={(v: unknown) => {
                            const num = Number(v) || 0
                            if (num <= 0) return ''
                            if (num >= 1000) return `R$${(num / 1000).toFixed(1)}k`
                            return `R$${Math.round(num)}`
                          }}
                          style={{ fill: '#FFB689', fontSize: 10, fontWeight: 700 }}
                        />
                      )}
                    </Bar>
                    <Line
                      yAxisId="right"
                      type="monotone"
                      dataKey="solicitacoes"
                      name="Solicitações"
                      stroke="#85CFFF"
                      strokeWidth={2.5}
                      dot={{ r: 3, fill: '#85CFFF' }}
                    />
                    <Line
                      yAxisId="right"
                      type="monotone"
                      dataKey="orcamentos"
                      name="Orçamentos"
                      stroke="#34D399"
                      strokeWidth={2}
                      dot={{ r: 3, fill: '#34D399' }}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </section>

            {/* Row 4: Filamentos por Tipo & Impressoras Mais Utilizadas */}
            <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Filamentos */}
              <div className="rounded-xl bg-[#241913] border border-[#564337] p-5 flex flex-col gap-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="font-stitch-display text-base font-bold text-[#F3DFD4] flex items-center gap-2">
                      <Layers size={18} className="text-emerald-300" />
                      Filamentos Utilizados por Tipo
                    </h2>
                    <p className="text-xs text-[#DDC1B1]">Somente status Entregue • clique na barra para conferir registros</p>
                  </div>
                  <div className="inline-flex rounded-lg bg-[#150C07] border border-[#564337] p-1">
                    {(
                      [
                        { id: 'metros', label: 'Metros' },
                        { id: 'peso', label: 'Peso (g)' },
                        { id: 'usos', label: 'Pedidos' },
                      ] as { id: MetricaFilamento; label: string }[]
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setMetricaFilamento(m.id)}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                          metricaFilamento === m.id ? 'bg-[#693B1B] text-[#E7A77E]' : 'text-[#DDC1B1]'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>

                {dadosFilamentos.length === 0 ? (
                  <div className="py-12 text-center text-xs text-[#DDC1B1]">Sem dados de filamento no período.</div>
                ) : (
                  <div className="h-64 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={dadosFilamentos} layout="vertical" margin={{ top: 4, right: 56, left: 10, bottom: 4 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#564337" strokeOpacity={0.3} horizontal={false} />
                        <XAxis type="number" tick={{ fill: '#DDC1B1', fontSize: 11 }} stroke="#564337" />
                        <YAxis
                          dataKey="tipo"
                          type="category"
                          width={110}
                          tick={{ fill: '#F3DFD4', fontSize: 11 }}
                          stroke="#564337"
                        />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: '#150C07',
                            border: '1px solid #564337',
                            borderRadius: '10px',
                            fontSize: '12px',
                            color: '#F3DFD4',
                          }}
                          formatter={(v) => {
                            const num = Number(v) || 0
                            if (metricaFilamento === 'metros') return [`${num.toFixed(1)} m`, 'Comprimento']
                            if (metricaFilamento === 'peso') return [`${num.toFixed(0)} g`, 'Peso est.']
                            return [`${num} itens`, 'Ocorrências']
                          }}
                        />
                        <Bar dataKey={metricaFilamento} fill="#34D399" radius={[0, 6, 6, 0]} maxBarSize={24} className="cursor-pointer">
                          {dadosFilamentos.map((entry, idx) => (
                            <Cell
                              key={idx}
                              fill={PALETTE[idx % PALETTE.length]}
                              className="cursor-pointer"
                              onClick={() => abrirDrilldownFilamento(entry.tipo)}
                            />
                          ))}
                          <LabelList
                            dataKey={metricaFilamento}
                            position="right"
                            formatter={(v: unknown) => {
                              const num = Number(v) || 0
                              if (num <= 0) return ''
                              if (metricaFilamento === 'metros') return `${num.toFixed(0)}m`
                              if (metricaFilamento === 'peso') return `${num.toFixed(0)}g`
                              return `${num}`
                            }}
                            style={{ fill: '#F3DFD4', fontSize: 11, fontWeight: 600 }}
                          />
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>

              {/* Impressoras */}
              <div className="rounded-xl bg-[#241913] border border-[#564337] p-5 flex flex-col gap-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="font-stitch-display text-base font-bold text-[#F3DFD4] flex items-center gap-2">
                      <Printer size={18} className="text-[#85CFFF]" />
                      Impressoras Mais Utilizadas
                    </h2>
                    <p className="text-xs text-[#DDC1B1]">Carga de trabalho por equipamento • clique na barra para conferir registros</p>
                  </div>
                  <div className="inline-flex rounded-lg bg-[#150C07] border border-[#564337] p-1">
                    {(
                      [
                        { id: 'horas', label: 'Horas' },
                        { id: 'trabalhos', label: 'Trabalhos' },
                      ] as { id: MetricaImpressora; label: string }[]
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setMetricaImpressora(m.id)}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                          metricaImpressora === m.id ? 'bg-[#693B1B] text-[#E7A77E]' : 'text-[#DDC1B1]'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>

                {dadosImpressoras.length === 0 ? (
                  <div className="py-12 text-center text-xs text-[#DDC1B1]">Sem dados de impressoras no período.</div>
                ) : (
                  <div className="h-64 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={dadosImpressoras} layout="vertical" margin={{ top: 4, right: 52, left: 10, bottom: 4 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#564337" strokeOpacity={0.3} horizontal={false} />
                        <XAxis type="number" tick={{ fill: '#DDC1B1', fontSize: 11 }} stroke="#564337" />
                        <YAxis
                          dataKey="impressora"
                          type="category"
                          width={125}
                          tick={{ fill: '#F3DFD4', fontSize: 11 }}
                          stroke="#564337"
                        />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: '#150C07',
                            border: '1px solid #564337',
                            borderRadius: '10px',
                            fontSize: '12px',
                            color: '#F3DFD4',
                          }}
                          formatter={(v) => {
                            const num = Number(v) || 0
                            if (metricaImpressora === 'horas') return [`${num.toFixed(1)} h`, 'Tempo de uso']
                            return [`${num} trabalhos`, 'Impressões']
                          }}
                        />
                        <Bar dataKey={metricaImpressora} fill="#85CFFF" radius={[0, 6, 6, 0]} maxBarSize={24} className="cursor-pointer">
                          {dadosImpressoras.map((entry, idx) => (
                            <Cell
                              key={idx}
                              fill={PALETTE[(idx + 1) % PALETTE.length]}
                              className="cursor-pointer"
                              onClick={() => abrirDrilldownImpressora(entry.impressora)}
                            />
                          ))}
                          <LabelList
                            dataKey={metricaImpressora}
                            position="right"
                            formatter={(v: unknown) => {
                              const num = Number(v) || 0
                              if (num <= 0) return ''
                              if (metricaImpressora === 'horas') return `${num.toFixed(1)}h`
                              return `${num}`
                            }}
                            style={{ fill: '#F3DFD4', fontSize: 11, fontWeight: 600 }}
                          />
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>
            </section>

            {/* Row 4B: Comparativo Real — Memória das Impressoras (.gcode) */}
            <GcodeComparativoCharts orcamentos={orcFiltrados} />

            {/* Row 5: Status, Produtividade por Técnico e Origem/Unidades */}
            <section className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              {/* Funil de Status */}
              <div className="rounded-xl bg-[#241913] border border-[#564337] p-5 flex flex-col gap-3">
                <h2 className="font-stitch-display text-sm font-bold text-[#F3DFD4] flex items-center gap-2">
                  <Cpu size={16} className="text-[#FFB689]" />
                  Distribuição por Status
                </h2>
                {dadosStatus.length === 0 ? (
                  <div className="py-10 text-center text-xs text-[#DDC1B1]">Sem solicitações no período.</div>
                ) : (
                  <div className="h-56 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={dadosStatus}
                          dataKey="value"
                          nameKey="name"
                          cx="50%"
                          cy="50%"
                          innerRadius={42}
                          outerRadius={70}
                          paddingAngle={2}
                          labelLine={false}
                          label={({ value, percent }) => {
                            if (!percent || percent < 0.04) return ''
                            return `${value} (${Math.round(percent * 100)}%)`
                          }}
                        >
                          {dadosStatus.map((entry, idx) => (
                            <Cell
                              key={idx}
                              fill={PALETTE[idx % PALETTE.length]}
                              className="cursor-pointer"
                              onClick={() => abrirDrilldownStatus(entry.key, entry.name)}
                            />
                          ))}
                        </Pie>
                        <Tooltip
                          contentStyle={{
                            backgroundColor: '#150C07',
                            border: '1px solid #564337',
                            borderRadius: '10px',
                            fontSize: '12px',
                            color: '#F3DFD4',
                          }}
                        />
                        <Legend wrapperStyle={{ fontSize: '11px', color: '#DDC1B1' }} />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>

              {/* Produtividade por Técnico */}
              <div className="rounded-xl bg-[#241913] border border-[#564337] p-5 flex flex-col gap-3">
                <h2 className="font-stitch-display text-sm font-bold text-[#F3DFD4] flex items-center gap-2">
                  <Users size={16} className="text-[#85CFFF]" />
                  Ranking por Técnico Responsável
                </h2>
                {dadosTecnicos.length === 0 ? (
                  <div className="py-10 text-center text-xs text-[#DDC1B1]">Sem dados no período.</div>
                ) : (
                  <div className="flex flex-col gap-2 overflow-y-auto max-h-56 pr-1">
                    {dadosTecnicos.map((t, idx) => (
                      <button
                        type="button"
                        key={t.tecnico}
                        onClick={() => abrirDrilldownTecnico(t.tecnico)}
                        className="w-full text-left rounded-lg bg-[#150C07] border border-[#564337]/60 hover:border-[#FFB689] px-3 py-2 flex items-center justify-between gap-2 text-xs transition-colors cursor-pointer"
                        title="Clique para conferir os registros deste técnico"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-stitch-mono text-[11px] font-bold text-[#FFB689] w-4">
                            #{idx + 1}
                          </span>
                          <span className="font-semibold text-[#F3DFD4] truncate">{t.tecnico}</span>
                        </div>
                        <div className="flex items-center gap-3 shrink-0 tabular-nums text-[11px] text-[#DDC1B1]">
                          <span>{t.servicos} orç.</span>
                          <span>{t.horas.toFixed(1)}h</span>
                          <span className="font-semibold text-[#FBB88E]">{formatMoney(t.receita)}</span>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Canais de Origem & Unidades */}
              <div className="rounded-xl bg-[#241913] border border-[#564337] p-5 flex flex-col gap-4">
                <div className="flex flex-col gap-2">
                  <h2 className="font-stitch-display text-sm font-bold text-[#F3DFD4]">
                    Origem dos Orçamentos
                  </h2>
                  <div className="flex flex-wrap gap-2">
                    {dadosOrigem.map((o, idx) => (
                      <span
                        key={o.name}
                        className="text-xs px-2.5 py-1 rounded-full bg-[#150C07] border border-[#564337] text-[#F3DFD4] tabular-nums inline-flex items-center gap-1.5"
                      >
                        <span
                          className="w-2 h-2 rounded-full"
                          style={{ backgroundColor: PALETTE[idx % PALETTE.length] }}
                        />
                        <span>{o.name}:</span>
                        <strong>{o.value}</strong>
                      </span>
                    ))}
                  </div>
                </div>

                <div className="flex flex-col gap-2">
                  <h3 className="font-stitch-display text-xs font-bold uppercase tracking-wider text-[#DDC1B1]">
                    Demanda por Unidade
                  </h3>
                  <div className="flex flex-col gap-1.5">
                    {dadosUnidades.map((u) => {
                      const pct = kpis.totalSolicitacoes > 0 ? (u.qtd / kpis.totalSolicitacoes) * 100 : 0
                      return (
                        <button
                          type="button"
                          key={u.unidade}
                          onClick={() => abrirDrilldownUnidade(u.unidade)}
                          className="w-full text-left flex flex-col gap-1 p-1 -mx-1 rounded hover:bg-[#332821]/60 transition-colors cursor-pointer"
                          title="Clique para conferir solicitações desta unidade"
                        >
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="text-[#F3DFD4] truncate">{u.unidade}</span>
                            <span className="text-[#DDC1B1] tabular-nums">
                              {u.qtd} ({pct.toFixed(0)}%)
                            </span>
                          </div>
                          <div className="h-1.5 rounded-full bg-[#150C07] overflow-hidden">
                            <div
                              className="h-full rounded-full bg-[#FFB689]"
                              style={{ width: `${Math.min(pct, 100)}%` }}
                            />
                          </div>
                        </button>
                      )
                    })}
                  </div>
                </div>
              </div>
            </section>

            {/* Row 6: Insights Automáticos para Tomada de Decisão */}
            <section className="rounded-xl bg-[#241913] border border-[#564337] p-5 flex flex-col gap-3">
              <h2 className="font-stitch-display text-base font-bold text-[#F3DFD4] flex items-center gap-2">
                <Sparkles size={18} className="text-[#FFB689]" />
                Insights para Tomada de Decisão
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {insights.map((ins) => (
                  <div
                    key={ins.titulo}
                    className={`rounded-lg p-3.5 border text-xs flex flex-col gap-1 ${
                      ins.tom === 'warn'
                        ? 'bg-[#93000A]/25 border-[#FFB4AB]/40 text-[#FFDAD6]'
                        : ins.tom === 'ok'
                        ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-100'
                        : ins.tom === 'info'
                        ? 'bg-[#00A2E2]/10 border-[#85CFFF]/30 text-[#F3DFD4]'
                        : 'bg-[#150C07] border-[#564337] text-[#F3DFD4]'
                    }`}
                  >
                    <strong className="font-stitch-display text-sm">{ins.titulo}</strong>
                    <span className="text-[#DDC1B1] leading-relaxed">{ins.texto}</span>
                  </div>
                ))}
              </div>
            </section>
          </>
        )}
      </div>

      {/* Modal de Conferência / Drill-down de Registros */}
      {drilldown &&
        createPortal(
          <div
            className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 font-stitch-body"
            onClick={() => setDrilldown(null)}
          >
            <div
              className="w-full max-w-5xl rounded-xl overflow-hidden max-h-[88vh] flex flex-col bg-[#241913] border border-[#564337] text-[#F3DFD4]"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-b border-[#564337]">
                <div className="min-w-0">
                  <h3 className="font-stitch-display font-bold text-lg text-[#F3DFD4] flex items-center gap-2">
                    <span>{drilldown.titulo}</span>
                    <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-[#693B1B] text-[#E7A77E] tabular-nums">
                      {drilldownFiltrado.length} registro(s)
                    </span>
                  </h3>
                  <p className="text-xs text-[#DDC1B1] mt-0.5">{drilldown.subtitulo}</p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={exportarDrilldownCsv}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#332821] text-[#F3DFD4] border border-[#564337] hover:bg-[#3E322B] text-xs font-semibold cursor-pointer"
                  >
                    <Download size={14} className="text-[#FFB689]" />
                    <span>Exportar CSV</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDrilldown(null)}
                    className="p-1.5 rounded-lg hover:bg-[#332821] text-[#DDC1B1] cursor-pointer"
                    aria-label="Fechar conferência"
                  >
                    <X size={18} />
                  </button>
                </div>
              </div>

              {/* Barra de busca + totais do recorte */}
              <div className="px-5 py-3 border-b border-[#564337]/60 bg-[#1B110B] flex flex-wrap items-center justify-between gap-3">
                <div className="relative flex-1 min-w-[220px] max-w-md">
                  <Search size={14} className="text-[#DDC1B1] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={drillSearch}
                    onChange={(e) => setDrillSearch(e.target.value)}
                    placeholder="Filtrar por projeto, código, material original, impressora..."
                    className="w-full pl-9 pr-3 py-1.5 text-xs rounded-lg bg-[#150C07] border border-[#564337] text-[#F3DFD4] placeholder:text-[#A58C7E] focus:border-[#FFB689] focus:outline-none"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-4 text-xs text-[#DDC1B1] tabular-nums">
                  <span>
                    Metros:{' '}
                    <strong className="text-[#F3DFD4]">
                      {drilldownFiltrado.reduce((a, i) => a + i.metros, 0).toFixed(1)} m
                    </strong>
                  </span>
                  <span>
                    Horas:{' '}
                    <strong className="text-[#85CFFF]">
                      {drilldownFiltrado.reduce((a, i) => a + i.horas, 0).toFixed(1)} h
                    </strong>
                  </span>
                  <span>
                    Valor:{' '}
                    <strong className="text-[#FBB88E]">
                      {formatMoney(drilldownFiltrado.reduce((a, i) => a + i.valor, 0))}
                    </strong>
                  </span>
                </div>
              </div>

              {/* Tabela de registros */}
              <div className="overflow-auto flex-1">
                {drilldownFiltrado.length === 0 ? (
                  <div className="py-12 text-center text-xs text-[#DDC1B1]">
                    Nenhum registro encontrado para este filtro.
                  </div>
                ) : (
                  <table className="w-full text-xs text-left border-collapse">
                    <thead className="sticky top-0 bg-[#241913] border-b border-[#564337] text-[#DDC1B1]">
                      <tr>
                        <th className="py-2.5 px-3 font-semibold">Código</th>
                        <th className="py-2.5 px-3 font-semibold">Projeto / Solicitante</th>
                        <th className="py-2.5 px-3 font-semibold">Data</th>
                        <th className="py-2.5 px-3 font-semibold">Status</th>
                        <th className="py-2.5 px-3 font-semibold">Material (Original)</th>
                        <th className="py-2.5 px-3 font-semibold">Impressora (Original)</th>
                        <th className="py-2.5 px-3 font-semibold text-right">Metros</th>
                        <th className="py-2.5 px-3 font-semibold text-right">Horas</th>
                        <th className="py-2.5 px-3 font-semibold text-right">Valor</th>
                        <th className="py-2.5 px-3 font-semibold">Técnico</th>
                      </tr>
                    </thead>
                    <tbody>
                      {drilldownFiltrado.map((item) => (
                        <tr
                          key={item.id}
                          className="border-b border-[#564337]/40 hover:bg-[#332821]/40 transition-colors"
                        >
                          <td className="py-2 px-3 font-stitch-mono text-[11px] text-[#FFB689] whitespace-nowrap">
                            {item.codigo}
                          </td>
                          <td className="py-2 px-3 min-w-[200px] max-w-[280px]">
                            <div className="font-semibold text-[#F3DFD4] truncate" title={item.projeto}>
                              {item.projeto}
                            </div>
                            <div className="text-[11px] text-[#DDC1B1] truncate" title={item.solicitante}>
                              {item.solicitante}
                            </div>
                          </td>
                          <td className="py-2 px-3 whitespace-nowrap tabular-nums text-[#DDC1B1]">{item.data}</td>
                          <td className="py-2 px-3 whitespace-nowrap">
                            <span className="px-2 py-0.5 rounded-full bg-[#332821] text-[#F3DFD4] text-[11px]">
                              {item.status}
                            </span>
                          </td>
                          <td className="py-2 px-3 text-[#F3DFD4] max-w-[160px] truncate" title={item.materialOriginal}>
                            {item.materialOriginal}
                          </td>
                          <td className="py-2 px-3 text-[#85CFFF] max-w-[160px] truncate" title={item.impressoraOriginal}>
                            {item.impressoraOriginal}
                          </td>
                          <td className="py-2 px-3 text-right tabular-nums text-[#DDC1B1]">
                            {item.metros > 0 ? `${item.metros.toFixed(2)} m` : '-'}
                          </td>
                          <td className="py-2 px-3 text-right tabular-nums text-[#DDC1B1]">
                            {item.horas > 0 ? `${item.horas.toFixed(1)} h` : '-'}
                          </td>
                          <td className="py-2 px-3 text-right tabular-nums font-semibold text-[#FBB88E] whitespace-nowrap">
                            {item.valor > 0 ? formatMoney(item.valor) : '-'}
                          </td>
                          <td className="py-2 px-3 whitespace-nowrap text-[#DDC1B1]">{item.tecnico}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  )
}
