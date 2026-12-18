import { useState, useMemo, useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import toast from 'react-hot-toast'
import {
  ArrowLeft,
  Plus,
  Trash2,
  FileText,
  Save,
  ChevronDown,
  ChevronUp,
  GraduationCap,
  Zap,
  Package,
  Printer,
  Clock,
  Scale,
  ExternalLink,
  Link2,
  MessageCircle,
  CalendarDays,
  Timer,
  User,
  SlidersHorizontal,
  Receipt,
  Mail,
  Phone,
  AlertTriangle,
  Upload,
} from 'lucide-react'
import { format } from 'date-fns'
import { ptBR } from 'date-fns/locale'
import type {
  Equipamento,
  MaterialImpressao,
  ParametrosOrcamento,
  Projeto,
  SolicitacaoServico,
  Orcamento,
} from '../../lib/database.types'
import type { OrcamentoComItens } from '../../hooks/useOrcamentos'
import {
  calcularOrcamento3D,
  formatBRL,
  formatHorasMinutos,
  gerarPdfOrcamento3D,
  inferirPotenciaWatts,
  normalizarLinkDrive,
  type ItemEntradaCalculo,
} from '../../utils/orcamento3d'
import {
  calcularPrazoPrevisto,
  calcularContadorPrazo,
  parseDateLocal,
} from '../../utils/prazoUtil'
import { parseGcodeFile } from '../../utils/gcodeParser'

interface CalculadoraOrcamentoModalProps {
  isOpen: boolean
  onClose: () => void
  equipamentos: Equipamento[]
  materiais: MaterialImpressao[]
  projetos: Projeto[]
  parametros: ParametrosOrcamento
  solicitacaoOrigem?: SolicitacaoServico | null
  orcamentoEdicao?: OrcamentoComItens | null
  userId?: string | null
  isSaving: boolean
  onSave: (payload: {
    id?: string
    orcamento: Record<string, unknown>
    itens: Record<string, unknown>[]
    novoStatusSolicitacao?: SolicitacaoServico['status']
  }) => Promise<void>
}

interface ItemFormState {
  uid: string
  nomePeca: string
  equipamentoId: string
  impressoraNome: string
  potenciaWatts: number
  materialId: string
  clienteForneceMaterial: boolean
  comprimentoValor: string
  comprimentoUnidade: 'm' | 'mm'
  tempoHoras: string
  tempoMinutos: string
  preenchimentoPct: string
  quantidade: string
  multiplicarPorQtd: boolean
}

const STATUS_LABELS: Record<Orcamento['status'], string> = {
  rascunho: 'Rascunho',
  enviado: 'Enviado ao Solicitante',
  aprovado: 'Aprovado',
  recusado: 'Recusado',
  concluido: 'Concluído',
}

function sugerirMaterial(
  textoSolicitado: string | null | undefined,
  materiais: MaterialImpressao[]
): MaterialImpressao | undefined {
  const padraoPla =
    materiais.find((m) => !m.eh_material_cliente && m.nome.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').includes('pla basico')) ||
    materiais.find((m) => !m.eh_material_cliente && m.nome.toLowerCase().includes('pla')) ||
    materiais.find((m) => !m.eh_material_cliente)

  if (!textoSolicitado || materiais.length === 0) return padraoPla
  const lower = textoSolicitado
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')

  if (
    lower.includes('meu material') ||
    lower.includes('sem filamento') ||
    lower.includes('proprio') ||
    lower.includes('do cliente') ||
    lower.includes('da cliente')
  ) {
    return materiais.find((m) => m.eh_material_cliente)
  }
  if (lower.includes('petg')) return materiais.find((m) => m.nome.toLowerCase().includes('petg')) || padraoPla
  if (lower.includes('abs')) {
    return (
      materiais.find((m) => m.nome.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').includes('abs basico')) ||
      materiais.find((m) => m.nome.toLowerCase().includes('abs')) ||
      padraoPla
    )
  }
  if (lower.includes('tpu') || lower.includes('flex')) return materiais.find((m) => m.nome.toLowerCase().includes('flex')) || padraoPla
  if (lower.includes('asa')) return materiais.find((m) => m.nome.toLowerCase().includes('asa')) || padraoPla
  if (lower.includes('hips')) return materiais.find((m) => m.nome.toLowerCase().includes('hips')) || padraoPla
  if (lower.includes('pla')) return padraoPla
  return padraoPla
}

function sugerirEquipamento(
  nomeTexto: string | null | undefined,
  listaEquipamentos: Equipamento[]
): Equipamento | undefined {
  if (!nomeTexto || listaEquipamentos.length === 0) return undefined
  const t = nomeTexto.trim().toLowerCase()
  if (!t || t === 'impressora 3d' || t === 'impressora 3d fdm') return undefined

  const chaves = ['k1 max', 'ender 5 max', 'ender 5 plus', 'ender 5 s1', 'ender 3 s1', 'ad5x', 'k1', 'ender 5', 'ender 3']
  for (const chave of chaves) {
    if (t.includes(chave)) {
      const found = listaEquipamentos.find((eq) => {
        const eqTxt = `${eq.nome || ''} ${eq.modelo || ''}`.toLowerCase()
        if (chave === 'k1') return eqTxt.includes('k1') && !eqTxt.includes('k1 max')
        return eqTxt.includes(chave)
      })
      if (found) return found
    }
  }
  return listaEquipamentos.find((eq) => {
    const eqTxt = `${eq.nome || ''} ${eq.modelo || ''}`.toLowerCase()
    return eqTxt.includes(t) || t.includes((eq.nome || '').toLowerCase())
  })
}

const INPUT_STYLE: React.CSSProperties = {
  padding: '9px 12px',
  background: 'var(--color-surface-main)',
  borderColor: 'var(--color-border-default)',
  color: 'var(--color-text-heading)',
}

const CARD_STYLE: React.CSSProperties = {
  padding: '20px',
  background: 'var(--color-surface-panel)',
  borderColor: 'var(--color-border-default)',
}

export default function CalculadoraOrcamentoModal({
  isOpen,
  onClose,
  equipamentos,
  materiais,
  projetos,
  parametros,
  solicitacaoOrigem,
  orcamentoEdicao,
  userId,
  isSaving,
  onSave,
}: CalculadoraOrcamentoModalProps) {
  const materiaisFdm = useMemo(
    () => materiais.filter((m) => m.ativo && m.tipo_processo === 'fdm'),
    [materiais]
  )

  const { impressorasFdm, outrosEquipamentos } = useMemo(() => {
    const fdm: Equipamento[] = []
    const outros: Equipamento[] = []
    equipamentos.forEach((eq) => {
      const txt = `${eq.nome || ''} ${eq.modelo || ''}`.toLowerCase()
      const ehNaoFdm =
        txt.includes('mercury') ||
        txt.includes('wash') ||
        txt.includes('cura') ||
        txt.includes('lavagem') ||
        txt.includes('resina') ||
        txt.includes('photon') ||
        txt.includes('halot') ||
        txt.includes('ld-00') ||
        txt.includes('ld00') ||
        txt.includes('elegoo') ||
        txt.includes('saturn') ||
        txt.includes('mars') ||
        txt.includes('anycubic') ||
        txt.includes('laser') ||
        txt.includes('fresa') ||
        txt.includes('cnc') ||
        txt.includes('scanner') ||
        txt.includes('proto 1s')
      const ehFdm =
        !ehNaoFdm &&
        (txt.includes('ender') ||
          txt.includes('k1') ||
          txt.includes('ad5x') ||
          txt.includes('flashforge') ||
          txt.includes('creality') ||
          txt.includes('bambu') ||
          txt.includes('prusa') ||
          txt.includes('fdm') ||
          txt.includes('3d'))
      if (ehFdm) fdm.push(eq)
      else outros.push(eq)
    })
    return { impressorasFdm: fdm, outrosEquipamentos: outros }
  }, [equipamentos])

  const [solicitanteNome, setSolicitanteNome] = useState('')
  const [solicitanteEmail, setSolicitanteEmail] = useState('')
  const [solicitanteTelefone, setSolicitanteTelefone] = useState('')
  const [solicitanteDocumento, setSolicitanteDocumento] = useState('')
  const [origem, setOrigem] = useState<Orcamento['origem']>('presencial')
  const [nomeProjeto, setNomeProjeto] = useState('')
  const [unidade, setUnidade] = useState('')
  const [linkArquivos, setLinkArquivos] = useState('')
  const [dataSolicitacao, setDataSolicitacao] = useState(format(new Date(), 'yyyy-MM-dd'))
  const [projetoId, setProjetoId] = useState('')
  const [aplicarSubsidio, setAplicarSubsidio] = useState(false)
  const [usarPotenciaGlobal, setUsarPotenciaGlobal] = useState(false)
  const [custoModelagem, setCustoModelagem] = useState('0')
  const [custosExtras, setCustosExtras] = useState('0')
  const [tecnicoResponsavel, setTecnicoResponsavel] = useState('')
  const [status, setStatus] = useState<Orcamento['status']>('rascunho')
  const [observacoes, setObservacoes] = useState('')
  const [showBreakdown, setShowBreakdown] = useState(false)
  const [itens, setItens] = useState<ItemFormState[]>([])
  const [draggingGcode, setDraggingGcode] = useState(false)
  const gcodeInputRef = useRef<HTMLInputElement | null>(null)

  const criarItemPadrao = (index: number, materialDefault?: MaterialImpressao, clienteFornece = false): ItemFormState => {
    const firstEquip = impressorasFdm[0] || equipamentos[0]
    const watts = inferirPotenciaWatts(firstEquip, Number(parametros.consumo_watts_padrao) || 220)
    return {
      uid: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      nomePeca: `Peça ${String(index + 1).padStart(2, '0')}`,
      equipamentoId: firstEquip?.id || '',
      impressoraNome: firstEquip ? `${firstEquip.nome}${firstEquip.modelo ? ` (${firstEquip.modelo})` : ''}` : 'Impressora 3D',
      potenciaWatts: watts,
      materialId:
        materialDefault?.id ||
        sugerirMaterial(solicitacaoOrigem?.material_solicitado, materiaisFdm)?.id ||
        materiaisFdm.find((m) => !m.eh_material_cliente)?.id ||
        '',
      clienteForneceMaterial: clienteFornece,
      comprimentoValor: '0',
      comprimentoUnidade: 'm',
      tempoHoras: '1',
      tempoMinutos: '0',
      preenchimentoPct: '20',
      quantidade: '1',
      multiplicarPorQtd: false,
    }
  }

  useEffect(() => {
    if (!isOpen) return

    if (orcamentoEdicao) {
      setSolicitanteNome(orcamentoEdicao.solicitante_nome || '')
      setSolicitanteEmail(orcamentoEdicao.solicitante_email || '')
      setSolicitanteTelefone(orcamentoEdicao.solicitante_telefone || '')
      setSolicitanteDocumento(orcamentoEdicao.solicitante_documento || '')
      setOrigem(orcamentoEdicao.origem || 'presencial')
      setNomeProjeto(orcamentoEdicao.nome_projeto || '')
      setUnidade(orcamentoEdicao.unidade || '')
      setLinkArquivos(orcamentoEdicao.link_arquivos || '')
      setDataSolicitacao(
        format(parseDateLocal(orcamentoEdicao.data_solicitacao || orcamentoEdicao.created_at), 'yyyy-MM-dd')
      )
      setProjetoId(orcamentoEdicao.projeto_id || '')
      setAplicarSubsidio(Boolean(orcamentoEdicao.aplicar_subsidio_pesquisa))
      setUsarPotenciaGlobal(Boolean(orcamentoEdicao.usar_potencia_global))
      setCustoModelagem(String(orcamentoEdicao.custo_modelagem ?? 0))
      setCustosExtras(String(orcamentoEdicao.custos_extras ?? 0))
      setTecnicoResponsavel(orcamentoEdicao.tecnico_responsavel || '')
      setStatus(orcamentoEdicao.status)
      setObservacoes(orcamentoEdicao.observacoes || '')

      const loadedItens = (orcamentoEdicao.orcamento_itens || [])
        .slice()
        .sort((a, b) => a.ordem - b.ordem)
        .map((it) => {
          const qty = Math.max(Number(it.quantidade) || 1, 1)
          const mult = Boolean(it.multiplicar_por_qtd)
          const compUnitM = (Number(it.comprimento_mm) || 0) / (mult ? qty : 1) / 1000
          const eqMatch = it.equipamento_id
            ? equipamentos.find((e) => e.id === it.equipamento_id)
            : sugerirEquipamento(it.impressora_nome, impressorasFdm.length > 0 ? impressorasFdm : equipamentos)
          const matMatch = it.material_id
            ? materiaisFdm.find((m) => m.id === it.material_id)
            : sugerirMaterial(it.material_nome, materiaisFdm)
          const matLower = (it.material_nome || '').toLowerCase()
          const clienteFornece =
            Boolean(it.cliente_fornece_material) ||
            Boolean(matMatch?.eh_material_cliente) ||
            matLower.includes('cliente') ||
            matLower.includes('meu material') ||
            matLower.includes('próprio')
          const wattsResolvido =
            it.equipamento_id && Number(it.potencia_watts) > 0
              ? Number(it.potencia_watts)
              : inferirPotenciaWatts(eqMatch, Number(it.potencia_watts) || Number(parametros.consumo_watts_padrao) || 220)
          return {
            uid: it.id,
            nomePeca: it.nome_peca,
            equipamentoId: eqMatch?.id || '',
            impressoraNome: eqMatch
              ? `${eqMatch.nome}${eqMatch.modelo ? ` (${eqMatch.modelo})` : ''}`
              : it.impressora_nome,
            potenciaWatts: wattsResolvido,
            materialId: matMatch?.id || '',
            clienteForneceMaterial: clienteFornece,
            comprimentoValor: Number(compUnitM.toFixed(3)).toString(),
            comprimentoUnidade: 'm' as const,
            tempoHoras: String(it.tempo_horas ?? 0),
            tempoMinutos: String(it.tempo_minutos ?? 0),
            preenchimentoPct: it.preenchimento_pct != null ? String(it.preenchimento_pct) : '',
            quantidade: String(qty),
            multiplicarPorQtd: mult,
          }
        })
      setItens(loadedItens.length > 0 ? loadedItens : [criarItemPadrao(0)])
    } else if (solicitacaoOrigem) {
      setSolicitanteNome(solicitacaoOrigem.autor || '')
      setSolicitanteEmail(solicitacaoOrigem.email || '')
      setSolicitanteTelefone('')
      setSolicitanteDocumento(solicitacaoOrigem.documento || '')
      setOrigem('formulario')
      setNomeProjeto(solicitacaoOrigem.nome_projeto || '')
      setUnidade(solicitacaoOrigem.unidade || '')
      setLinkArquivos(solicitacaoOrigem.link_arquivos || '')
      setDataSolicitacao(format(parseDateLocal(solicitacaoOrigem.data_solicitacao), 'yyyy-MM-dd'))
      setProjetoId('')
      setAplicarSubsidio(Boolean(solicitacaoOrigem.vinculo_pesquisa))
      setUsarPotenciaGlobal(false)
      setCustoModelagem('0')
      setCustosExtras('0')
      setTecnicoResponsavel(solicitacaoOrigem.tecnico_responsavel || '')
      setStatus('rascunho')
      const obsParts = []
      if (solicitacaoOrigem.dimensoes_consideracoes) {
        obsParts.push(`Considerações do solicitante: ${solicitacaoOrigem.dimensoes_consideracoes}`)
      }
      if (solicitacaoOrigem.quantidade_pecas) {
        obsParts.push(`Qtd informada no formulário: ${solicitacaoOrigem.quantidade_pecas}`)
      }
      setObservacoes(obsParts.join('\n'))

      const matSugerido = sugerirMaterial(solicitacaoOrigem.material_solicitado, materiaisFdm)
      setItens([criarItemPadrao(0, matSugerido, Boolean(solicitacaoOrigem.cliente_fornece_material))])
    } else {
      setSolicitanteNome('')
      setSolicitanteEmail('')
      setSolicitanteTelefone('')
      setSolicitanteDocumento('')
      setOrigem('presencial')
      setNomeProjeto('')
      setUnidade('IPElab - Und. Parque Tecnológico Samambaia UFG ( Sede )')
      setLinkArquivos('')
      setDataSolicitacao(format(new Date(), 'yyyy-MM-dd'))
      setProjetoId('')
      setAplicarSubsidio(false)
      setUsarPotenciaGlobal(false)
      setCustoModelagem('0')
      setCustosExtras('0')
      setTecnicoResponsavel('')
      setStatus('rascunho')
      setObservacoes('')
      setItens([criarItemPadrao(0)])
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, orcamentoEdicao, solicitacaoOrigem])

  const itensEntrada: ItemEntradaCalculo[] = useMemo(() => {
    return itens.map((it) => {
      const mat = materiais.find((m) => m.id === it.materialId) || null
      return {
        nomePeca: it.nomePeca,
        equipamentoId: it.equipamentoId || null,
        impressoraNome: it.impressoraNome,
        potenciaWatts: Number(it.potenciaWatts) || Number(parametros.consumo_watts_padrao) || 220,
        materialId: it.materialId || null,
        materialNome: mat?.nome || 'Sem filamento',
        material: mat,
        clienteForneceMaterial: it.clienteForneceMaterial || Boolean(mat?.eh_material_cliente),
        comprimentoValor: parseFloat(it.comprimentoValor.replace(',', '.')) || 0,
        comprimentoUnidade: it.comprimentoUnidade,
        tempoHoras: parseInt(it.tempoHoras, 10) || 0,
        tempoMinutos: parseInt(it.tempoMinutos, 10) || 0,
        preenchimentoPct: it.preenchimentoPct ? parseInt(it.preenchimentoPct, 10) : null,
        quantidade: Math.max(parseInt(it.quantidade, 10) || 1, 1),
        multiplicarPorQtd: it.multiplicarPorQtd,
      }
    })
  }, [itens, materiais, parametros.consumo_watts_padrao])

  const prazoInfo = useMemo(() => calcularPrazoPrevisto(dataSolicitacao, 5), [dataSolicitacao])
  const contadorPrazo = useMemo(
    () => calcularContadorPrazo(prazoInfo.dataPrevista, status),
    [prazoInfo.dataPrevista, status]
  )

  const resultado = useMemo(() => {
    return calcularOrcamento3D(itensEntrada, parametros, {
      aplicarSubsidioPesquisa: aplicarSubsidio,
      percentualSubsidio: Number(parametros.desconto_pesquisa) || 0.5,
      custoModelagem: parseFloat(custoModelagem.replace(',', '.')) || 0,
      custosExtras: parseFloat(custosExtras.replace(',', '.')) || 0,
      usarPotenciaGlobal,
    })
  }, [itensEntrada, parametros, aplicarSubsidio, custoModelagem, custosExtras, usarPotenciaGlobal])

  const pctMaterial = useMemo(() => {
    if (resultado.valorProducao <= 0) return 0
    return Math.min(100, Math.max(0, (resultado.custoMaterialTotal / resultado.valorProducao) * 100))
  }, [resultado.custoMaterialTotal, resultado.valorProducao])
  const pctMaquina = Math.max(0, 100 - pctMaterial)

  if (!isOpen) return null

  const updateItem = (uid: string, patch: Partial<ItemFormState>) => {
    setItens((prev) => prev.map((it) => (it.uid === uid ? { ...it, ...patch } : it)))
  }

  const handleSelectEquipamento = (uid: string, equipId: string) => {
    const eq = equipamentos.find((e) => e.id === equipId)
    const watts = inferirPotenciaWatts(eq, Number(parametros.consumo_watts_padrao) || 220)
    updateItem(uid, {
      equipamentoId: equipId,
      impressoraNome: eq ? `${eq.nome}${eq.modelo ? ` (${eq.modelo})` : ''}` : 'Impressora 3D',
      potenciaWatts: watts,
    })
  }

  const handleImportarGcodes = async (fileList: FileList | File[] | null) => {
    if (!fileList || fileList.length === 0) return
    const files = Array.from(fileList).filter((f) => f.name.toLowerCase().endsWith('.gcode'))
    if (files.length === 0) {
      toast.error('Selecione apenas arquivos .gcode.')
      return
    }

    try {
      const parsedList = await Promise.all(files.map((f) => parseGcodeFile(f)))
      const poolEquip = impressorasFdm.length > 0 ? impressorasFdm : equipamentos

      const novosItens: ItemFormState[] = parsedList.map((g, i) => {
        const eqMatch = sugerirEquipamento(g.impressora, poolEquip) || poolEquip[0]
        const matMatch = sugerirMaterial(g.material, materiaisFdm)
        const watts = inferirPotenciaWatts(eqMatch, Number(parametros.consumo_watts_padrao) || 220)
        return {
          uid: `${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
          nomePeca: g.nomePeca,
          equipamentoId: eqMatch?.id || '',
          impressoraNome: eqMatch
            ? `${eqMatch.nome}${eqMatch.modelo ? ` (${eqMatch.modelo})` : ''}`
            : g.impressora || 'Impressora 3D',
          potenciaWatts: watts,
          materialId: matMatch?.id || materiaisFdm.find((m) => !m.eh_material_cliente)?.id || '',
          clienteForneceMaterial: false,
          comprimentoValor: g.comprimentoM != null ? String(g.comprimentoM) : '0',
          comprimentoUnidade: 'm',
          tempoHoras: String(g.tempoHoras),
          tempoMinutos: String(g.tempoMinutos),
          preenchimentoPct: g.infillPct != null ? String(g.infillPct) : '20',
          quantidade: '1',
          multiplicarPorQtd: false,
        }
      })

      setItens((prev) => {
        const ehPlaceholderVazio =
          prev.length === 1 &&
          (prev[0].comprimentoValor === '0' || prev[0].comprimentoValor === '') &&
          prev[0].nomePeca === 'Peça 01'
        return ehPlaceholderVazio ? novosItens : [...prev, ...novosItens]
      })

      toast.success(
        novosItens.length === 1
          ? `G-code "${parsedList[0].nomePeca}" importado automaticamente!`
          : `${novosItens.length} arquivos .gcode importados com sucesso!`
      )
    } catch (err) {
      console.error(err)
      toast.error('Erro ao ler arquivo .gcode.')
    }
  }

  const handleGerarPdf = () => {
    gerarPdfOrcamento3D({
      numeroOrcamento: orcamentoEdicao?.numero_orcamento || 'SIMULACAO',
      dataSolicitacao: format(prazoInfo.dataSolicitacao, 'dd/MM/yyyy'),
      dataPrevisaoEntrega: format(prazoInfo.dataPrevista, 'dd/MM/yyyy'),
      solicitanteNome: solicitanteNome || 'Não informado',
      solicitanteEmail,
      solicitanteDocumento,
      nomeProjeto: nomeProjeto || 'Impressão 3D',
      unidade,
      aplicarSubsidioPesquisa: aplicarSubsidio,
      percentualSubsidio: Number(parametros.desconto_pesquisa) || 0.5,
      custoModelagem: parseFloat(custoModelagem.replace(',', '.')) || 0,
      custosExtras: parseFloat(custosExtras.replace(',', '.')) || 0,
      observacoes,
      resultado,
    })
  }

  const handleSalvar = async () => {
    const orcPayload = {
      tipo_processo: 'fdm',
      solicitacao_id: orcamentoEdicao?.solicitacao_id ?? solicitacaoOrigem?.id ?? null,
      projeto_id: projetoId || null,
      solicitante_nome: solicitanteNome.trim() || 'Não informado',
      solicitante_email: solicitanteEmail.trim() || null,
      solicitante_telefone: solicitanteTelefone.trim() || null,
      solicitante_documento: solicitanteDocumento.trim() || null,
      origem,
      nome_projeto: nomeProjeto.trim() || 'Impressão 3D',
      unidade: unidade.trim() || null,
      link_arquivos: linkArquivos.trim() || null,
      data_solicitacao: prazoInfo.dataSolicitacaoISO,
      data_previsao_entrega: prazoInfo.dataPrevistaISO,
      aplicar_subsidio_pesquisa: aplicarSubsidio,
      percentual_subsidio: Number(parametros.desconto_pesquisa) || 0.5,
      custo_modelagem: parseFloat(custoModelagem.replace(',', '.')) || 0,
      custos_extras: parseFloat(custosExtras.replace(',', '.')) || 0,
      usar_potencia_global: usarPotenciaGlobal,
      parametros_snapshot: {
        valor_maquina_padrao: parametros.valor_maquina_padrao,
        preco_kwh: parametros.preco_kwh,
        consumo_watts_padrao: parametros.consumo_watts_padrao,
        margem_lucro: parametros.margem_lucro,
        desconto_pesquisa: parametros.desconto_pesquisa,
      },
      peso_total_g: Number(resultado.pesoTotalG.toFixed(2)),
      tempo_total_horas: Number(resultado.tempoTotalHoras.toFixed(4)),
      valor_producao: Number(resultado.valorProducao.toFixed(2)),
      valor_venda: Number(resultado.valorVenda.toFixed(2)),
      valor_desconto: Number(resultado.valorDesconto.toFixed(2)),
      valor_final: Number(resultado.valorFinal.toFixed(2)),
      status,
      tecnico_responsavel: tecnicoResponsavel.trim() || null,
      observacoes: observacoes.trim() || null,
      ...(orcamentoEdicao ? {} : { user_id: userId || null }),
    }

    const itensPayload = resultado.itens.map((it) => ({
      nome_peca: it.nomePeca.trim() || 'Peça',
      equipamento_id: it.equipamentoId || null,
      impressora_nome: it.impressoraNome || 'Impressora 3D',
      potencia_watts: usarPotenciaGlobal ? Number(parametros.consumo_watts_padrao) || 220 : it.potenciaWatts,
      material_id: it.materialId || null,
      material_nome: it.clienteForneceMaterial ? 'Material do cliente' : it.materialNome,
      cliente_fornece_material: it.clienteForneceMaterial,
      comprimento_mm: Number(it.comprimentoMm.toFixed(2)),
      tempo_horas: it.tempoHoras,
      tempo_minutos: it.tempoMinutos,
      preenchimento_pct: it.preenchimentoPct,
      quantidade: it.quantidade,
      multiplicar_por_qtd: Boolean(it.multiplicarPorQtd),
      peso_estimado_g: Number(it.pesoEstimadoG.toFixed(2)),
      custo_material: Number(it.custoMaterial.toFixed(2)),
      custo_energia: Number(it.custoEnergia.toFixed(2)),
      custo_manutencao: Number(it.custoManutencao.toFixed(2)),
      custo_falhas: Number(it.custoFalhas.toFixed(2)),
      custo_payback: Number(it.custoPayback.toFixed(2)),
    }))

    const novoStatusSolicitacao: SolicitacaoServico['status'] | undefined =
      status === 'enviado'
        ? 'aguardando_aprovacao'
        : status === 'aprovado'
        ? 'aprovado'
        : status === 'concluido'
        ? 'concluido'
        : 'em_orcamento'

    await onSave({
      id: orcamentoEdicao?.id,
      orcamento: orcPayload,
      itens: itensPayload,
      novoStatusSolicitacao,
    })
    onClose()
  }

  const buildWhatsAppLink = () => {
    const digits = solicitanteTelefone.replace(/\D/g, '')
    if (!digits) return null
    const phone = digits.startsWith('55') ? digits : `55${digits}`
    const linhas = [
      `Olá ${solicitanteNome || ''}! Segue o orçamento de Impressão 3D do *IPElab / UFG*:`,
      `• *Projeto:* ${nomeProjeto || 'Impressão 3D'}`,
      `• *Tempo estimado:* ${formatHorasMinutos(resultado.tempoTotalHoras)} | *Peso:* ${resultado.pesoTotalG.toFixed(1)} g`,
      aplicarSubsidio
        ? `• *Valor Padrão:* ${formatBRL(resultado.valorVenda)} (Subsídio Pesquisa -50%)`
        : null,
      `• *Valor Final:* *${formatBRL(resultado.valorFinal)}*`,
      '',
      'Ficamos à disposição para confirmar a impressão!',
    ]
      .filter(Boolean)
      .join('\n')
    return `https://wa.me/${phone}?text=${encodeURIComponent(linhas)}`
  }

  const whatsAppUrl = buildWhatsAppLink()

  return createPortal(
    <div
      className="fixed top-0 right-0 bottom-0 left-0 lg:left-[260px] z-30 flex flex-col overflow-hidden"
      style={{
        background: 'var(--color-surface-main)',
        borderLeft: '1px solid var(--color-border-default)',
      }}
    >
      {/* Top Contextual Header (Stitch Style) */}
      <header
        className="shrink-0"
        style={{
          padding: '14px 24px',
          background: 'var(--color-surface-panel)',
          borderBottom: '1px solid var(--color-border-default)',
        }}
      >
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onClose}
              title="Voltar para lista"
              className="w-9 h-9 rounded-lg flex items-center justify-center border cursor-pointer hover:bg-white/5 shrink-0"
              style={{
                background: 'var(--color-surface-elevated)',
                borderColor: 'var(--color-border-default)',
                color: 'var(--color-text-heading)',
              }}
            >
              <ArrowLeft size={18} />
            </button>

            <div>
              <div className="flex flex-wrap items-center gap-2">
                <Printer size={18} style={{ color: 'var(--color-accent)' }} />
                <h2 className="text-lg font-extrabold tracking-tight" style={{ color: 'var(--color-text-heading)' }}>
                  {orcamentoEdicao
                    ? 'Editar Orçamento'
                    : solicitacaoOrigem
                    ? 'Orçamento de Solicitação'
                    : 'Novo Orçamento 3D'}
                </h2>
                {orcamentoEdicao?.numero_orcamento && (
                  <span
                    className="text-xs font-mono font-bold rounded border"
                    style={{
                      padding: '2px 8px',
                      background: 'var(--color-surface-elevated)',
                      borderColor: 'var(--color-border-accent)',
                      color: 'var(--color-accent)',
                    }}
                  >
                    {orcamentoEdicao.numero_orcamento}
                  </span>
                )}
              </div>
              <p className="text-xs mt-0.5" style={{ color: 'var(--color-text-muted)' }}>
                Cálculo automático • Máquina padrão {formatBRL(parametros.valor_maquina_padrao)} • kWh R${' '}
                {Number(parametros.preco_kwh).toFixed(3)}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span
              className="text-xs font-semibold rounded-full border"
              style={{
                padding: '5px 12px',
                background: 'var(--color-surface-elevated)',
                borderColor: 'var(--color-border-default)',
                color: 'var(--color-text-heading)',
              }}
            >
              {STATUS_LABELS[status]}
            </span>

            <span
              className={`text-xs font-bold rounded-full border inline-flex items-center gap-1.5 ${contadorPrazo.badgeCls}`}
              style={{ padding: '5px 12px' }}
            >
              <Timer size={13} />
              {contadorPrazo.label}
            </span>

            <button
              type="button"
              disabled={isSaving}
              onClick={handleSalvar}
              className="text-sm font-bold rounded-lg inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
              style={{
                padding: '8px 18px',
                background: 'var(--color-accent)',
                color: '#0C0C0E',
              }}
            >
              <Save size={15} />
              {isSaving ? 'Salvando...' : 'Salvar Orçamento'}
            </button>
          </div>
        </div>
      </header>

      {/* Main 12-Column Asymmetric Workspace */}
      <div className="flex-1 overflow-y-auto" style={{ padding: '24px' }}>
        <div className="max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* LEFT COLUMN: 4 Structured Cards (8 cols) */}
          <div className="lg:col-span-8 flex flex-col gap-6">
            {/* Section 1: Dados do Solicitante e Projeto */}
            <section className="rounded-xl border flex flex-col gap-4" style={CARD_STYLE}>
              <header
                className="flex items-center gap-2.5 border-b"
                style={{ paddingBottom: '12px', borderColor: 'var(--color-border-default)' }}
              >
                <User size={18} style={{ color: 'var(--color-accent)' }} />
                <div>
                  <h3 className="text-sm font-bold" style={{ color: 'var(--color-text-heading)' }}>
                    Dados do Solicitante e Projeto
                  </h3>
                  <p className="text-xs" style={{ color: 'var(--color-text-muted)' }}>
                    Identificação do cliente, contato direto e arquivos 3D
                  </p>
                </div>
              </header>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <label className="flex flex-col gap-1.5">
                  <span className="text-xs font-semibold" style={{ color: 'var(--color-text-secondary)' }}>
                    Solicitante *
                  </span>
                  <input
                    type="text"
                    value={solicitanteNome}
                    onChange={(e) => setSolicitanteNome(e.target.value)}
                    placeholder="Nome completo"
                    className="w-full text-sm rounded-lg border"
                    style={INPUT_STYLE}
                  />
                </label>

                <label className="flex flex-col gap-1.5">
                  <span className="text-xs font-semibold" style={{ color: 'var(--color-text-secondary)' }}>
                    Nome do Projeto / Peça *
                  </span>
                  <input
                    type="text"
                    value={nomeProjeto}
                    onChange={(e) => setNomeProjeto(e.target.value)}
                    placeholder="Ex: Suporte sensor, Prótese..."
                    className="w-full text-sm rounded-lg border"
                    style={INPUT_STYLE}
                  />
                </label>

                <label className="flex flex-col gap-1.5">
                  <span className="text-xs font-semibold" style={{ color: 'var(--color-text-secondary)' }}>
                    E-mail
                  </span>
                  <div className="relative flex items-center">
                    <Mail size={15} className="absolute left-3 pointer-events-none" style={{ color: 'var(--color-text-muted)' }} />
                    <input
                      type="email"
                      value={solicitanteEmail}
                      onChange={(e) => setSolicitanteEmail(e.target.value)}
                      placeholder="email@ufg.br"
                      className="w-full text-sm rounded-lg border"
                      style={{ ...INPUT_STYLE, paddingLeft: '36px' }}
                    />
                  </div>
                </label>

                <label className="flex flex-col gap-1.5">
                  <span className="text-xs font-semibold" style={{ color: 'var(--color-text-secondary)' }}>
                    WhatsApp / Telefone
                  </span>
                  <div className="relative flex items-center">
                    <Phone size={15} className="absolute left-3 pointer-events-none" style={{ color: 'var(--color-text-muted)' }} />
                    <input
                      type="tel"
                      value={solicitanteTelefone}
                      onChange={(e) => setSolicitanteTelefone(e.target.value)}
                      placeholder="(62) 99999-9999"
                      className="w-full text-sm rounded-lg border"
                      style={{ ...INPUT_STYLE, paddingLeft: '36px' }}
                    />
                  </div>
                </label>

                <label className="flex flex-col gap-1.5">
                  <span className="text-xs font-semibold" style={{ color: 'var(--color-text-secondary)' }}>
                    CPF / CNPJ
                  </span>
                  <input
                    type="text"
                    value={solicitanteDocumento}
                    onChange={(e) => setSolicitanteDocumento(e.target.value)}
                    placeholder="Opcional"
                    className="w-full text-sm rounded-lg border"
                    style={INPUT_STYLE}
                  />
                </label>

                <label className="flex flex-col gap-1.5">
                  <span className="text-xs font-semibold" style={{ color: 'var(--color-text-secondary)' }}>
                    Origem do Atendimento
                  </span>
                  <select
                    value={origem}
                    onChange={(e) => setOrigem(e.target.value as Orcamento['origem'])}
                    className="w-full text-sm rounded-lg border"
                    style={INPUT_STYLE}
                  >
                    <option value="presencial">Presencial (Laboratório)</option>
                    <option value="whatsapp">WhatsApp</option>
                    <option value="formulario">Formulário Online (Site)</option>
                    <option value="email">E-mail</option>
                    <option value="outro">Outro</option>
                  </select>
                </label>

                <label className="flex flex-col gap-1.5">
                  <span className="text-xs font-semibold" style={{ color: 'var(--color-text-secondary)' }}>
                    Unidade IPElab
                  </span>
                  <input
                    type="text"
                    value={unidade}
                    onChange={(e) => setUnidade(e.target.value)}
                    placeholder="Ex: Sede Samambaia"
                    className="w-full text-sm rounded-lg border"
                    style={INPUT_STYLE}
                  />
                </label>

                <label className="flex flex-col gap-1.5">
                  <span className="text-xs font-semibold" style={{ color: 'var(--color-text-secondary)' }}>
                    Vincular a Projeto (opcional)
                  </span>
                  <select
                    value={projetoId}
                    onChange={(e) => setProjetoId(e.target.value)}
                    className="w-full text-sm rounded-lg border"
                    style={INPUT_STYLE}
                  >
                    <option value="">Nenhum</option>
                    {projetos.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.titulo}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              {/* File Link Row */}
              <div
                className="border-t flex flex-col gap-1.5"
                style={{ paddingTop: '14px', borderColor: 'var(--color-border-default)' }}
              >
                <span className="text-xs font-semibold" style={{ color: 'var(--color-text-secondary)' }}>
                  Link dos Arquivos (.STL / Google Drive / OneDrive)
                </span>
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                  <div className="relative flex-1 flex items-center">
                    <Link2 size={15} className="absolute left-3 pointer-events-none" style={{ color: 'var(--color-text-muted)' }} />
                    <input
                      type="url"
                      value={linkArquivos}
                      onChange={(e) => setLinkArquivos(e.target.value)}
                      placeholder="https://drive.google.com/..."
                      className="w-full text-xs font-mono rounded-lg border"
                      style={{ ...INPUT_STYLE, paddingLeft: '36px' }}
                    />
                  </div>
                  {linkArquivos.trim() && (
                    <a
                      href={normalizarLinkDrive(linkArquivos)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs font-bold rounded-lg inline-flex items-center justify-center gap-1.5 shrink-0"
                      style={{
                        padding: '9px 14px',
                        background: 'var(--color-accent-muted)',
                        color: 'var(--color-accent)',
                        border: '1px solid var(--color-border-accent)',
                      }}
                    >
                      <ExternalLink size={14} /> Abrir / Baixar Arquivos
                    </a>
                  )}
                </div>
              </div>
            </section>

            {/* Section 2: Prazos e Parâmetros Globais */}
            <section className="rounded-xl border flex flex-col gap-4" style={CARD_STYLE}>
              <header
                className="flex items-center gap-2.5 border-b"
                style={{ paddingBottom: '12px', borderColor: 'var(--color-border-default)' }}
              >
                <CalendarDays size={18} style={{ color: 'var(--color-accent)' }} />
                <div>
                  <h3 className="text-sm font-bold" style={{ color: 'var(--color-text-heading)' }}>
                    Prazos e Parâmetros Globais
                  </h3>
                  <p className="text-xs" style={{ color: 'var(--color-text-muted)' }}>
                    Datas de entrega (+5 dias úteis) e regras aplicadas a todas as peças
                  </p>
                </div>
              </header>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <label className="flex flex-col gap-1.5">
                  <span className="text-xs font-semibold" style={{ color: 'var(--color-text-secondary)' }}>
                    Data da Solicitação
                  </span>
                  <input
                    type="date"
                    value={dataSolicitacao}
                    onChange={(e) => setDataSolicitacao(e.target.value)}
                    onClick={(e) => e.currentTarget.showPicker?.()}
                    className="w-full text-sm font-mono rounded-lg border cursor-pointer"
                    style={{ ...INPUT_STYLE, colorScheme: 'dark' }}
                  />
                </label>

                <div className="flex flex-col gap-1.5">
                  <span className="text-xs font-semibold" style={{ color: 'var(--color-text-secondary)' }}>
                    Previsão (+5 dias • Dia Útil)
                  </span>
                  <div
                    className="w-full text-sm font-mono font-bold rounded-lg border flex items-center justify-between"
                    style={INPUT_STYLE}
                  >
                    <span>{format(prazoInfo.dataPrevista, 'dd/MM/yyyy')}</span>
                    <span className="text-xs font-sans font-normal capitalize" style={{ color: 'var(--color-text-muted)' }}>
                      {format(prazoInfo.dataPrevista, 'EEEE', { locale: ptBR })}
                    </span>
                  </div>
                  {prazoInfo.foiAjustado && (
                    <span className="text-[11px] text-amber-400">{prazoInfo.motivoAjuste}</span>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <label
                  className="flex items-start justify-between gap-3 rounded-lg border cursor-pointer transition-colors"
                  style={{
                    padding: '14px',
                    background: aplicarSubsidio ? 'rgba(34, 197, 94, 0.08)' : 'var(--color-surface-elevated)',
                    borderColor: aplicarSubsidio ? 'rgba(34, 197, 94, 0.4)' : 'var(--color-border-default)',
                  }}
                >
                  <div className="flex items-start gap-2.5">
                    <GraduationCap size={18} className={`mt-0.5 shrink-0 ${aplicarSubsidio ? 'text-emerald-400' : 'text-zinc-400'}`} />
                    <div>
                      <div className="text-sm font-semibold" style={{ color: 'var(--color-text-heading)' }}>
                        Subsídio de Pesquisa (-{Math.round((Number(parametros.desconto_pesquisa) || 0.5) * 100)}%)
                      </div>
                      <div className="text-xs mt-0.5" style={{ color: 'var(--color-text-muted)' }}>
                        Desconto de 50% sobre o valor total para projetos de pesquisa
                      </div>
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={aplicarSubsidio}
                    onChange={(e) => setAplicarSubsidio(e.target.checked)}
                    className="w-4 h-4 mt-1 accent-emerald-500 shrink-0"
                  />
                </label>

                <label
                  className="flex items-start justify-between gap-3 rounded-lg border cursor-pointer transition-colors"
                  style={{
                    padding: '14px',
                    background: usarPotenciaGlobal ? 'rgba(249, 115, 22, 0.08)' : 'var(--color-surface-elevated)',
                    borderColor: usarPotenciaGlobal ? 'rgba(249, 115, 22, 0.4)' : 'var(--color-border-default)',
                  }}
                >
                  <div className="flex items-start gap-2.5">
                    <Zap size={18} className={`mt-0.5 shrink-0 ${usarPotenciaGlobal ? 'text-orange-400' : 'text-zinc-400'}`} />
                    <div>
                      <div className="text-sm font-semibold" style={{ color: 'var(--color-text-heading)' }}>
                        Usar potência padrão global ({Number(parametros.consumo_watts_padrao)}W)
                      </div>
                      <div className="text-xs mt-0.5" style={{ color: 'var(--color-text-muted)' }}>
                        Desmarcado = usa a potência específica (W) de cada impressora
                      </div>
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={usarPotenciaGlobal}
                    onChange={(e) => setUsarPotenciaGlobal(e.target.checked)}
                    className="w-4 h-4 mt-1 accent-orange-500 shrink-0"
                  />
                </label>
              </div>
            </section>

            {/* Section 3: Peças do Orçamento */}
            <section className="rounded-xl border flex flex-col gap-4" style={CARD_STYLE}>
              <header
                className="flex flex-wrap items-center justify-between gap-3 border-b"
                style={{ paddingBottom: '12px', borderColor: 'var(--color-border-default)' }}
              >
                <div className="flex items-center gap-2.5">
                  <Package size={18} style={{ color: 'var(--color-accent)' }} />
                  <h3 className="text-sm font-bold" style={{ color: 'var(--color-text-heading)' }}>
                    Peças do Orçamento
                  </h3>
                  <span
                    className="text-xs font-mono font-bold rounded-full"
                    style={{
                      padding: '2px 9px',
                      background: 'var(--color-accent-muted)',
                      color: 'var(--color-accent)',
                    }}
                  >
                    {itens.length}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => setItens((prev) => [...prev, criarItemPadrao(prev.length)])}
                  className="text-xs font-bold rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                  style={{
                    padding: '7px 13px',
                    background: 'var(--color-accent-muted)',
                    color: 'var(--color-accent)',
                    border: '1px solid var(--color-border-accent)',
                  }}
                >
                  <Plus size={14} /> Adicionar Peça
                </button>
              </header>

              {/* Zona de Arrastar / Selecionar .gcode */}
              <div
                onDragOver={(e) => {
                  e.preventDefault()
                  setDraggingGcode(true)
                }}
                onDragLeave={() => setDraggingGcode(false)}
                onDrop={(e) => {
                  e.preventDefault()
                  setDraggingGcode(false)
                  handleImportarGcodes(e.dataTransfer.files)
                }}
                onClick={() => gcodeInputRef.current?.click()}
                className="rounded-lg border-2 border-dashed flex flex-col sm:flex-row items-center justify-between gap-3 cursor-pointer transition-colors"
                style={{
                  padding: '12px 16px',
                  background: draggingGcode ? 'var(--color-accent-muted)' : 'var(--color-surface-elevated)',
                  borderColor: draggingGcode ? 'var(--color-accent)' : 'var(--color-border-default)',
                }}
              >
                <div className="flex items-center gap-3">
                  <div
                    className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0"
                    style={{ background: 'var(--color-accent-muted)', color: 'var(--color-accent)' }}
                  >
                    <Upload size={17} />
                  </div>
                  <div>
                    <div className="text-xs font-bold" style={{ color: 'var(--color-text-heading)' }}>
                      Arraste arquivos <code className="font-mono text-orange-400">.gcode</code> aqui ou clique para importar
                    </div>
                    <div className="text-[11px]" style={{ color: 'var(--color-text-muted)' }}>
                      Preenche automaticamente Peça, Impressora, Filamento, Comprimento (m), Tempo e Infill (aceita vários arquivos)
                    </div>
                  </div>
                </div>
                <span
                  className="text-[11px] font-bold rounded shrink-0"
                  style={{
                    padding: '5px 10px',
                    background: 'var(--color-surface-panel)',
                    border: '1px solid var(--color-border-default)',
                    color: 'var(--color-text-heading)',
                  }}
                >
                  Selecionar .gcode
                </span>
                <input
                  ref={gcodeInputRef}
                  type="file"
                  accept=".gcode"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    handleImportarGcodes(e.target.files)
                    e.target.value = ''
                  }}
                />
              </div>

              <div className="flex flex-col gap-4">
                {itens.map((item, idx) => {
                  const calcItem = resultado.itens[idx]
                  return (
                    <article
                      key={item.uid}
                      className="rounded-lg border flex flex-col gap-3.5"
                      style={{
                        padding: '16px',
                        background: 'var(--color-surface-elevated)',
                        borderColor: 'var(--color-border-default)',
                      }}
                    >
                      {/* Part Card Header */}
                      <div
                        className="flex flex-wrap items-center justify-between gap-2 border-b"
                        style={{ paddingBottom: '10px', borderColor: 'rgba(255,255,255,0.06)' }}
                      >
                        <div className="flex items-center gap-2 flex-1 min-w-[180px]">
                          <span
                            className="text-xs font-mono font-bold rounded"
                            style={{
                              padding: '3px 7px',
                              background: 'var(--color-surface-panel)',
                              color: 'var(--color-accent)',
                            }}
                          >
                            #{idx + 1}
                          </span>
                          <input
                            type="text"
                            value={item.nomePeca}
                            onChange={(e) => updateItem(item.uid, { nomePeca: e.target.value })}
                            placeholder="Nome da peça"
                            className="flex-1 text-sm font-bold rounded border"
                            style={{ ...INPUT_STYLE, padding: '5px 10px' }}
                          />
                        </div>

                        <div className="flex flex-wrap items-center gap-3 text-xs">
                          <span style={{ color: 'var(--color-text-muted)' }}>
                            Peso: <strong style={{ color: 'var(--color-text-heading)' }}>{calcItem ? calcItem.pesoEstimadoG.toFixed(1) : '0.0'} g</strong>
                          </span>
                          <span style={{ color: 'var(--color-text-muted)' }}>
                            Mat.: <strong style={{ color: 'var(--color-text-heading)' }}>{formatBRL(calcItem?.custoMaterial || 0)}</strong>
                          </span>
                          <label className="inline-flex items-center gap-1.5 cursor-pointer" style={{ color: 'var(--color-text-secondary)' }}>
                            <input
                              type="checkbox"
                              checked={item.clienteForneceMaterial}
                              onChange={(e) => updateItem(item.uid, { clienteForneceMaterial: e.target.checked })}
                              className="accent-orange-500"
                            />
                            Cliente fornece filamento
                          </label>
                          {itens.length > 1 && (
                            <button
                              type="button"
                              onClick={() => setItens((prev) => prev.filter((x) => x.uid !== item.uid))}
                              className="p-1.5 rounded hover:bg-red-500/10 text-red-400 cursor-pointer"
                              title="Remover peça"
                            >
                              <Trash2 size={14} />
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Hardware & Material Row (12-col) */}
                      <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                        <label className="md:col-span-5 flex flex-col gap-1">
                          <span className="text-[11px] font-medium" style={{ color: 'var(--color-text-muted)' }}>
                            Impressora
                          </span>
                          <select
                            value={item.equipamentoId}
                            onChange={(e) => handleSelectEquipamento(item.uid, e.target.value)}
                            className="w-full text-xs rounded-lg border"
                            style={{ ...INPUT_STYLE, padding: '8px 10px' }}
                          >
                            <option value="">Selecionar impressora...</option>
                            {impressorasFdm.length > 0 && (
                              <optgroup label="Impressoras 3D FDM">
                                {impressorasFdm.map((eq) => (
                                  <option key={eq.id} value={eq.id}>
                                    {eq.nome} {eq.modelo ? `(${eq.modelo})` : ''} — {inferirPotenciaWatts(eq, Number(parametros.consumo_watts_padrao) || 220)}W
                                  </option>
                                ))}
                              </optgroup>
                            )}
                            {outrosEquipamentos.length > 0 && (
                              <optgroup label="Outros Equipamentos">
                                {outrosEquipamentos.map((eq) => (
                                  <option key={eq.id} value={eq.id}>
                                    {eq.nome} {eq.modelo ? `(${eq.modelo})` : ''} — {inferirPotenciaWatts(eq, Number(parametros.consumo_watts_padrao) || 220)}W
                                  </option>
                                ))}
                              </optgroup>
                            )}
                          </select>
                        </label>

                        <label className="md:col-span-2 flex flex-col gap-1">
                          <span className="text-[11px] font-medium" style={{ color: 'var(--color-text-muted)' }}>
                            Potência (W)
                          </span>
                          <input
                            type="number"
                            min={0}
                            disabled={usarPotenciaGlobal}
                            value={usarPotenciaGlobal ? Number(parametros.consumo_watts_padrao) : item.potenciaWatts}
                            onChange={(e) => updateItem(item.uid, { potenciaWatts: Number(e.target.value) || 0 })}
                            className="w-full text-xs font-mono rounded-lg border disabled:opacity-50"
                            style={{ ...INPUT_STYLE, padding: '8px 10px' }}
                          />
                        </label>

                        <label className="md:col-span-3 flex flex-col gap-1">
                          <span className="text-[11px] font-medium" style={{ color: 'var(--color-text-muted)' }}>
                            Filamento
                          </span>
                          <select
                            disabled={item.clienteForneceMaterial}
                            value={item.materialId}
                            onChange={(e) => updateItem(item.uid, { materialId: e.target.value })}
                            className="w-full text-xs rounded-lg border disabled:opacity-50"
                            style={{ ...INPUT_STYLE, padding: '8px 10px' }}
                          >
                            {materiaisFdm.map((m) => (
                              <option key={m.id} value={m.id}>
                                {m.nome} {m.eh_material_cliente ? '' : `— ${formatBRL(m.valor_unitario)}/kg`}
                              </option>
                            ))}
                          </select>
                        </label>

                        <label className="md:col-span-2 flex flex-col gap-1">
                          <span className="text-[11px] font-medium" style={{ color: 'var(--color-text-muted)' }}>
                            Qtd. Peças
                          </span>
                          <input
                            type="number"
                            min={1}
                            value={item.quantidade}
                            onChange={(e) => updateItem(item.uid, { quantidade: e.target.value })}
                            className="w-full text-xs font-mono rounded-lg border"
                            style={{ ...INPUT_STYLE, padding: '8px 10px' }}
                          />
                        </label>
                      </div>

                      {/* Slicer Metrics Row (12-col) */}
                      <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                        <div className="md:col-span-4 flex flex-col gap-1">
                          <span className="text-[11px] font-medium" style={{ color: 'var(--color-text-muted)' }}>
                            Comprimento ({item.multiplicarPorQtd ? 'unitário' : 'total fatiador'})
                          </span>
                          <div className="flex gap-1.5">
                            <input
                              type="text"
                              inputMode="decimal"
                              value={item.comprimentoValor}
                              onChange={(e) => updateItem(item.uid, { comprimentoValor: e.target.value })}
                              placeholder="Ex: 25.74"
                              className="flex-1 text-xs font-mono rounded-lg border"
                              style={{ ...INPUT_STYLE, padding: '8px 10px' }}
                            />
                            <select
                              value={item.comprimentoUnidade}
                              onChange={(e) => updateItem(item.uid, { comprimentoUnidade: e.target.value as 'm' | 'mm' })}
                              className="w-16 text-xs rounded-lg border"
                              style={{ ...INPUT_STYLE, padding: '8px 6px' }}
                            >
                              <option value="m">m</option>
                              <option value="mm">mm</option>
                            </select>
                          </div>
                        </div>

                        <div className="md:col-span-4 flex flex-col gap-1">
                          <span className="text-[11px] font-medium" style={{ color: 'var(--color-text-muted)' }}>
                            Tempo ({item.multiplicarPorQtd ? 'unitário' : 'total fatiador'})
                          </span>
                          <div className="flex items-center gap-1.5">
                            <input
                              type="number"
                              min={0}
                              value={item.tempoHoras}
                              onChange={(e) => updateItem(item.uid, { tempoHoras: e.target.value })}
                              className="w-full text-xs font-mono rounded-lg border"
                              style={{ ...INPUT_STYLE, padding: '8px 8px' }}
                            />
                            <span className="text-xs" style={{ color: 'var(--color-text-muted)' }}>h</span>
                            <input
                              type="number"
                              min={0}
                              max={59}
                              value={item.tempoMinutos}
                              onChange={(e) => updateItem(item.uid, { tempoMinutos: e.target.value })}
                              className="w-full text-xs font-mono rounded-lg border"
                              style={{ ...INPUT_STYLE, padding: '8px 8px' }}
                            />
                            <span className="text-xs" style={{ color: 'var(--color-text-muted)' }}>min</span>
                          </div>
                        </div>

                        <label className="md:col-span-2 flex flex-col gap-1">
                          <span className="text-[11px] font-medium" style={{ color: 'var(--color-text-muted)' }}>
                            Infill (%)
                          </span>
                          <input
                            type="number"
                            min={0}
                            max={100}
                            value={item.preenchimentoPct}
                            onChange={(e) => updateItem(item.uid, { preenchimentoPct: e.target.value })}
                            placeholder="20"
                            className="w-full text-xs font-mono rounded-lg border"
                            style={{ ...INPUT_STYLE, padding: '8px 10px' }}
                          />
                        </label>

                        <div className="md:col-span-2 flex items-center" style={{ paddingBottom: '6px' }}>
                          <label
                            className="inline-flex items-center gap-1.5 text-[11px] cursor-pointer select-none"
                            style={{ color: 'var(--color-text-muted)' }}
                            title="Marque apenas se o tempo/comprimento for de 1 unidade e quiser multiplicar pela Qtd."
                          >
                            <input
                              type="checkbox"
                              checked={item.multiplicarPorQtd}
                              onChange={(e) => updateItem(item.uid, { multiplicarPorQtd: e.target.checked })}
                              className="accent-orange-500"
                            />
                            Mult. qtd
                          </label>
                        </div>
                      </div>
                    </article>
                  )
                })}
              </div>
            </section>

            {/* Section 4: Custos Adicionais, Responsável e Observações */}
            <section className="rounded-xl border flex flex-col gap-4" style={CARD_STYLE}>
              <header
                className="flex items-center gap-2.5 border-b"
                style={{ paddingBottom: '12px', borderColor: 'var(--color-border-default)' }}
              >
                <SlidersHorizontal size={18} style={{ color: 'var(--color-accent)' }} />
                <div>
                  <h3 className="text-sm font-bold" style={{ color: 'var(--color-text-heading)' }}>
                    Custos Adicionais, Responsável e Observações
                  </h3>
                  <p className="text-xs" style={{ color: 'var(--color-text-muted)' }}>
                    Serviços extras, técnico responsável e notas exibidas no PDF
                  </p>
                </div>
              </header>

              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
                <label className="flex flex-col gap-1.5">
                  <span className="text-xs font-semibold" style={{ color: 'var(--color-text-secondary)' }}>
                    Modelagem 3D (R$)
                  </span>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={custoModelagem}
                    onChange={(e) => setCustoModelagem(e.target.value)}
                    className="w-full text-sm font-mono rounded-lg border"
                    style={INPUT_STYLE}
                  />
                </label>

                <label className="flex flex-col gap-1.5">
                  <span className="text-xs font-semibold" style={{ color: 'var(--color-text-secondary)' }}>
                    Custos Extras (R$)
                  </span>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={custosExtras}
                    onChange={(e) => setCustosExtras(e.target.value)}
                    className="w-full text-sm font-mono rounded-lg border"
                    style={INPUT_STYLE}
                  />
                </label>

                <label className="flex flex-col gap-1.5">
                  <span className="text-xs font-semibold" style={{ color: 'var(--color-text-secondary)' }}>
                    Técnico Responsável
                  </span>
                  <input
                    type="text"
                    list="tecnicos-ipelab-list"
                    value={tecnicoResponsavel}
                    onChange={(e) => setTecnicoResponsavel(e.target.value)}
                    placeholder="MARCELO, SCHAITL..."
                    className="w-full text-sm rounded-lg border"
                    style={INPUT_STYLE}
                  />
                  <datalist id="tecnicos-ipelab-list">
                    <option value="MARCELO" />
                    <option value="SCHAITL" />
                    <option value="GEOVANE" />
                    <option value="LAURA" />
                    <option value="LUCAS" />
                    <option value="RAQUEL" />
                  </datalist>
                </label>

                <label className="flex flex-col gap-1.5">
                  <span className="text-xs font-semibold" style={{ color: 'var(--color-text-secondary)' }}>
                    Status do Orçamento
                  </span>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as Orcamento['status'])}
                    className="w-full text-sm rounded-lg border"
                    style={INPUT_STYLE}
                  >
                    <option value="rascunho">Rascunho</option>
                    <option value="enviado">Enviado ao Solicitante</option>
                    <option value="aprovado">Aprovado</option>
                    <option value="recusado">Recusado</option>
                    <option value="concluido">Concluído</option>
                  </select>
                </label>
              </div>

              <label className="flex flex-col gap-1.5">
                <span className="text-xs font-semibold" style={{ color: 'var(--color-text-secondary)' }}>
                  Observações (aparece no PDF)
                </span>
                <textarea
                  rows={3}
                  value={observacoes}
                  onChange={(e) => setObservacoes(e.target.value)}
                  placeholder="Prazo estimado, cores disponíveis, condições..."
                  className="w-full text-sm rounded-lg border"
                  style={INPUT_STYLE}
                />
              </label>
            </section>
          </div>

          {/* RIGHT COLUMN: Sticky Financial & Deadline Summary (4 cols) */}
          <aside className="lg:col-span-4 lg:sticky lg:top-0 flex flex-col gap-4">
            <section
              className="rounded-xl border flex flex-col gap-4"
              style={{
                padding: '20px',
                background: 'var(--color-surface-panel)',
                borderColor: 'var(--color-border-accent)',
              }}
            >
              <header
                className="flex items-center justify-between gap-2 border-b"
                style={{ paddingBottom: '12px', borderColor: 'var(--color-border-default)' }}
              >
                <div className="flex items-center gap-2">
                  <Receipt size={18} style={{ color: 'var(--color-accent)' }} />
                  <h3 className="text-sm font-bold" style={{ color: 'var(--color-text-heading)' }}>
                    Resumo do Orçamento
                  </h3>
                </div>
                {orcamentoEdicao?.numero_orcamento && (
                  <span className="text-xs font-mono" style={{ color: 'var(--color-text-muted)' }}>
                    {orcamentoEdicao.numero_orcamento}
                  </span>
                )}
              </header>

              {/* Deadline Alert Banner */}
              <div
                className={`rounded-lg border flex items-start gap-2.5 ${contadorPrazo.badgeCls}`}
                style={{ padding: '12px' }}
              >
                {contadorPrazo.diasRestantes < 0 && !contadorPrazo.encerrado ? (
                  <AlertTriangle size={16} className="shrink-0 mt-0.5" />
                ) : (
                  <Timer size={16} className="shrink-0 mt-0.5" />
                )}
                <div className="text-xs">
                  <div className="font-bold">{contadorPrazo.label}</div>
                  <div className="opacity-85 mt-0.5 capitalize">
                    Previsão: {format(prazoInfo.dataPrevista, "dd/MM/yyyy (EEEE)", { locale: ptBR })}
                  </div>
                </div>
              </div>

              {/* Production Metrics */}
              <div className="grid grid-cols-2 gap-3">
                <div
                  className="rounded-lg border"
                  style={{
                    padding: '12px',
                    background: 'var(--color-surface-elevated)',
                    borderColor: 'var(--color-border-default)',
                  }}
                >
                  <div className="flex items-center gap-1.5 text-[11px]" style={{ color: 'var(--color-text-muted)' }}>
                    <Scale size={12} /> Peso Total
                  </div>
                  <div className="text-lg font-extrabold font-mono mt-1" style={{ color: 'var(--color-text-heading)' }}>
                    {resultado.pesoTotalG.toFixed(1)} g
                  </div>
                </div>

                <div
                  className="rounded-lg border"
                  style={{
                    padding: '12px',
                    background: 'var(--color-surface-elevated)',
                    borderColor: 'var(--color-border-default)',
                  }}
                >
                  <div className="flex items-center gap-1.5 text-[11px]" style={{ color: 'var(--color-text-muted)' }}>
                    <Clock size={12} /> Tempo Total
                  </div>
                  <div className="text-lg font-extrabold font-mono mt-1" style={{ color: 'var(--color-text-heading)' }}>
                    {formatHorasMinutos(resultado.tempoTotalHoras)}
                  </div>
                </div>
              </div>

              {/* Cost Composition Bar */}
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span style={{ color: 'var(--color-text-secondary)' }}>Composição do Custo</span>
                  <span className="font-mono text-[11px]" style={{ color: 'var(--color-text-muted)' }}>
                    {pctMaterial.toFixed(0)}% Mat. • {pctMaquina.toFixed(0)}% Máq./Op.
                  </span>
                </div>
                <div
                  className="h-2 w-full rounded-full overflow-hidden flex"
                  style={{ background: 'var(--color-surface-elevated)' }}
                >
                  <div className="h-full" style={{ width: `${pctMaterial}%`, background: 'var(--color-accent)' }} />
                  <div className="h-full bg-sky-400" style={{ width: `${pctMaquina}%` }} />
                </div>
              </div>

              {/* Financial Line Items */}
              <div
                className="flex flex-col gap-2 border-t text-sm"
                style={{ paddingTop: '12px', borderColor: 'var(--color-border-default)' }}
              >
                <div className="flex items-center justify-between">
                  <span style={{ color: 'var(--color-text-secondary)' }}>Custo de Produção</span>
                  <span className="font-mono font-semibold" style={{ color: 'var(--color-text-heading)' }}>
                    {formatBRL(resultado.valorProducao)}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span style={{ color: 'var(--color-text-secondary)' }}>
                    Valor Padrão (+{Math.round((Number(parametros.margem_lucro) ?? 1) * 100)}%)
                  </span>
                  <span
                    className={`font-mono font-semibold ${aplicarSubsidio ? 'line-through opacity-50' : ''}`}
                    style={{ color: 'var(--color-text-heading)' }}
                  >
                    {formatBRL(resultado.valorVenda)}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span style={{ color: 'var(--color-text-secondary)' }}>Subsídio Pesquisa (-50%)</span>
                  <span className={`font-mono font-semibold ${aplicarSubsidio ? 'text-emerald-400' : 'text-zinc-500'}`}>
                    {aplicarSubsidio ? `- ${formatBRL(resultado.valorDesconto)}` : 'Inativo'}
                  </span>
                </div>
              </div>

              {/* Final Value Highlight */}
              <div
                className="rounded-lg border flex items-center justify-between gap-2"
                style={{
                  padding: '14px 16px',
                  background: 'linear-gradient(135deg, rgba(249,115,22,0.14), rgba(249,115,22,0.03))',
                  borderColor: 'var(--color-accent)',
                }}
              >
                <div>
                  <div className="text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--color-accent)' }}>
                    Valor Final
                  </div>
                  <div className="text-[11px]" style={{ color: 'var(--color-text-muted)' }}>
                    {aplicarSubsidio ? 'Com subsídio de pesquisa' : 'Pronto para aprovação'}
                  </div>
                </div>
                <div className="text-2xl sm:text-3xl font-extrabold font-mono" style={{ color: 'var(--color-accent)' }}>
                  {formatBRL(resultado.valorFinal)}
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex flex-col gap-2">
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={handleSalvar}
                  className="w-full text-sm font-bold rounded-lg flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                  style={{
                    padding: '10px 16px',
                    background: 'var(--color-accent)',
                    color: '#0C0C0E',
                  }}
                >
                  <Save size={16} />
                  {isSaving ? 'Salvando...' : 'Salvar Orçamento'}
                </button>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={handleGerarPdf}
                    className="text-xs font-semibold rounded-lg flex items-center justify-center gap-1.5 border cursor-pointer hover:bg-white/5"
                    style={{
                      padding: '9px 12px',
                      borderColor: 'var(--color-border-default)',
                      color: 'var(--color-text-heading)',
                    }}
                  >
                    <FileText size={14} /> Gerar PDF
                  </button>

                  {whatsAppUrl ? (
                    <a
                      href={whatsAppUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs font-semibold rounded-lg flex items-center justify-center gap-1.5 border border-emerald-500/30 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25"
                      style={{ padding: '9px 12px' }}
                    >
                      <MessageCircle size={14} /> WhatsApp
                    </a>
                  ) : (
                    <button
                      type="button"
                      onClick={onClose}
                      className="text-xs font-semibold rounded-lg flex items-center justify-center gap-1.5 border cursor-pointer hover:bg-white/5"
                      style={{
                        padding: '9px 12px',
                        borderColor: 'var(--color-border-default)',
                        color: 'var(--color-text-secondary)',
                      }}
                    >
                      Cancelar
                    </button>
                  )}
                </div>
              </div>

              {/* Expandable Formula Breakdown */}
              <div
                className="rounded-lg border"
                style={{
                  padding: '10px 12px',
                  background: 'var(--color-surface-elevated)',
                  borderColor: 'var(--color-border-default)',
                }}
              >
                <button
                  type="button"
                  onClick={() => setShowBreakdown((s) => !s)}
                  className="w-full text-xs font-semibold flex items-center justify-between cursor-pointer"
                  style={{ color: 'var(--color-accent)' }}
                >
                  <span>Detalhamento das fórmulas</span>
                  {showBreakdown ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                </button>

                {showBreakdown && (
                  <div
                    className="mt-2.5 pt-2.5 border-t flex flex-col gap-1.5 text-xs font-mono"
                    style={{ borderColor: 'rgba(255,255,255,0.08)' }}
                  >
                    <div className="flex justify-between">
                      <span style={{ color: 'var(--color-text-muted)' }}>Material:</span>
                      <strong>{formatBRL(resultado.custoMaterialTotal)}</strong>
                    </div>
                    <div className="flex justify-between">
                      <span style={{ color: 'var(--color-text-muted)' }}>Energia:</span>
                      <strong>{formatBRL(resultado.custoEnergiaTotal)}</strong>
                    </div>
                    <div className="flex justify-between">
                      <span style={{ color: 'var(--color-text-muted)' }}>Manutenção (10%):</span>
                      <strong>{formatBRL(resultado.custoManutencaoTotal)}</strong>
                    </div>
                    <div className="flex justify-between">
                      <span style={{ color: 'var(--color-text-muted)' }}>Falhas (10%):</span>
                      <strong>{formatBRL(resultado.custoFalhasTotal)}</strong>
                    </div>
                    <div className="flex justify-between">
                      <span style={{ color: 'var(--color-text-muted)' }}>Depreciação:</span>
                      <strong>{formatBRL(resultado.custoDepreciacao)}</strong>
                    </div>
                    <div className="flex justify-between">
                      <span style={{ color: 'var(--color-text-muted)' }}>Payback ({formatBRL(resultado.paybackPorHora)}/h):</span>
                      <strong>{formatBRL(resultado.custoPaybackTotal)}</strong>
                    </div>
                    <div className="flex justify-between">
                      <span style={{ color: 'var(--color-text-muted)' }}>Admin + Extras:</span>
                      <strong>{formatBRL(resultado.custoAdministrativo)}</strong>
                    </div>
                  </div>
                )}
              </div>
            </section>
          </aside>
        </div>
      </div>
    </div>,
    document.body
  )
}
