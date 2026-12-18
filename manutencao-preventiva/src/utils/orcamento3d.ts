import { jsPDF } from 'jspdf'
import { applyPlugin } from 'jspdf-autotable'
import { format } from 'date-fns'
import type { MaterialImpressao, ParametrosOrcamento, Equipamento } from '../lib/database.types'

applyPlugin(jsPDF)

/**
 * Parâmetros padrão oficiais (idênticos à planilha "Custos 3D -filamento 2025.xlsx" aba "Custos (2)")
 */
export const DEFAULT_PARAMETROS: Omit<ParametrosOrcamento, 'id' | 'webhook_token' | 'updated_at'> = {
  valor_maquina_padrao: 6000,
  preco_kwh: 0.954,
  consumo_watts_padrao: 220,
  vida_util_anos: 1,
  taxa_falhas: 0.1,
  taxa_manutencao: 0.1,
  taxa_acabamento: 0,
  taxa_servico_tecnico: 0,
  custo_diaria_admin: 3,
  payback_meses: 12,
  payback_horas_dia: 8,
  payback_dias_mes: 20,
  margem_lucro: 1,        // 100%
  desconto_pesquisa: 0.5, // 50% sobre o valor total (Valor de Venda)
}

/**
 * Tabela de potência elétrica nominal conhecida por modelo de impressora 3D FDM do IPElab
 */
export function inferirPotenciaWatts(
  equipamento?: Pick<Equipamento, 'nome' | 'modelo' | 'potencia_watts'> | null,
  fallbackWatts = 220
): number {
  if (!equipamento) return fallbackWatts
  if (equipamento.potencia_watts != null && Number(equipamento.potencia_watts) > 0) {
    return Number(equipamento.potencia_watts)
  }

  const texto = `${equipamento.nome || ''} ${equipamento.modelo || ''}`.toLowerCase()
  if (texto.includes('ender 5 max') || texto.includes('ender-5 max')) return 1250
  if (texto.includes('k1 max') || texto.includes('k1max')) return 1000
  if (texto.includes('ad5x') || texto.includes('flashforge')) return 650
  if (texto.includes('ender 5 plus') || texto.includes('ender-5 plus')) return 500
  if (texto.includes('ender 5 s1') || texto.includes('ender-5 s1')) return 350
  if (texto.includes('ender 3 s1') || texto.includes('ender-3 s1') || texto.includes('s1 pro')) return 350
  if (/\bk1\b/.test(texto) || texto.includes('k1c') || texto.includes('k1 se')) return 350
  if (texto.includes('ender 5') || texto.includes('ender-5')) return 350
  if (texto.includes('ender 3') || texto.includes('ender-3')) return 270

  return fallbackWatts
}

export interface ItemEntradaCalculo {
  nomePeca: string
  equipamentoId: string | null
  impressoraNome: string
  potenciaWatts: number
  materialId: string | null
  materialNome: string
  material?: Pick<MaterialImpressao, 'valor_unitario' | 'densidade_g_cm3' | 'diametro_mm' | 'eh_material_cliente'> | null
  clienteForneceMaterial: boolean
  comprimentoValor: number
  comprimentoUnidade: 'm' | 'mm'
  tempoHoras: number
  tempoMinutos: number
  preenchimentoPct: number | null
  quantidade: number
  multiplicarPorQtd?: boolean
}

export interface ItemCalculado extends ItemEntradaCalculo {
  comprimentoMm: number
  tempoTotalHoras: number
  pesoEstimadoG: number
  custoMaterial: number
  custoEnergia: number
  custoManutencao: number
  custoFalhas: number
  custoAcabamento: number
  custoServicoTecnico: number
  custoPayback: number
}

export interface ResultadoOrcamento3D {
  itens: ItemCalculado[]
  pesoTotalG: number
  tempoTotalHoras: number
  paybackPorHora: number
  custoMaterialTotal: number
  custoEnergiaTotal: number
  custoManutencaoTotal: number
  custoFalhasTotal: number
  custoAcabamentoTotal: number
  custoServicoTecnicoTotal: number
  custoDepreciacao: number
  custoPaybackTotal: number
  custoAdministrativo: number
  valorProducao: number
  valorVenda: number
  valorDesconto: number
  valorFinal: number
  lucroEstimado: number
}

export function calcularOrcamento3D(
  itensEntrada: ItemEntradaCalculo[],
  params: Pick<
    ParametrosOrcamento,
    | 'valor_maquina_padrao'
    | 'preco_kwh'
    | 'consumo_watts_padrao'
    | 'vida_util_anos'
    | 'taxa_falhas'
    | 'taxa_manutencao'
    | 'taxa_acabamento'
    | 'taxa_servico_tecnico'
    | 'custo_diaria_admin'
    | 'payback_meses'
    | 'payback_horas_dia'
    | 'payback_dias_mes'
    | 'margem_lucro'
    | 'desconto_pesquisa'
  >,
  opcoes: {
    aplicarSubsidioPesquisa: boolean
    percentualSubsidio?: number
    custoModelagem: number
    custosExtras: number
    usarPotenciaGlobal: boolean
  }
): ResultadoOrcamento3D {
  const valorMaquina = Number(params.valor_maquina_padrao) || 6000
  const precoKwh = Number(params.preco_kwh) || 0.954
  const wattsPadrao = Number(params.consumo_watts_padrao) || 220
  const vidaUtil = Math.max(Number(params.vida_util_anos) || 1, 0.01)
  const taxaFalhas = Number(params.taxa_falhas) || 0
  const taxaManutencao = Number(params.taxa_manutencao) || 0
  const taxaAcabamento = Number(params.taxa_acabamento) || 0
  const taxaServicoTecnico = Number(params.taxa_servico_tecnico) || 0
  const custoDiaria = Number(params.custo_diaria_admin) || 0
  const horasPaybackTotal =
    Math.max(Number(params.payback_horas_dia) || 8, 1) *
    Math.max(Number(params.payback_dias_mes) || 20, 1) *
    Math.max(Number(params.payback_meses) || 12, 1)
  const paybackPorHora = valorMaquina / horasPaybackTotal
  const margemLucro = Number(params.margem_lucro) ?? 1
  const pctSubsidio = opcoes.percentualSubsidio ?? (Number(params.desconto_pesquisa) || 0.5)

  // Fórmula fiel à célula C37 da planilha: ((ValorMaquina / VidaUtilAnos) / 365) / 12
  const custoDepreciacao = itensEntrada.length > 0 ? valorMaquina / vidaUtil / 365 / 12 : 0

  const itensCalculados: ItemCalculado[] = itensEntrada.map((item) => {
    const qty = Math.max(Number(item.quantidade) || 1, 1)
    const fator = item.multiplicarPorQtd ? qty : 1
    const compUnitMm =
      item.comprimentoUnidade === 'm'
        ? (Number(item.comprimentoValor) || 0) * 1000
        : Number(item.comprimentoValor) || 0
    const comprimentoMm = compUnitMm * fator

    const horasUnit = (Number(item.tempoHoras) || 0) + (Number(item.tempoMinutos) || 0) / 60
    const tempoTotalHoras = horasUnit * fator

    const semFilamento = item.clienteForneceMaterial || Boolean(item.material?.eh_material_cliente)
    const diametro = semFilamento ? 0 : Number(item.material?.diametro_mm ?? 1.75)
    const densidade = semFilamento ? 0 : Number(item.material?.densidade_g_cm3 ?? 0)
    const valorKg = semFilamento ? 0 : Number(item.material?.valor_unitario ?? 0)

    // C8 = PI() * (d/2)^2 ; C9 = C8 * (L_mm / 1000) * densidade
    const areaMm2 = Math.PI * Math.pow(diametro / 2, 2)
    const pesoEstimadoG = areaMm2 * (comprimentoMm / 1000) * densidade

    // C32 = (valorKg / 1000) * pesoG
    const custoMaterial = (valorKg / 1000) * pesoEstimadoG

    // C33 = (watts / 1000) * tempoHoras * precoKwh
    const wattsEfetivos = opcoes.usarPotenciaGlobal ? wattsPadrao : Number(item.potenciaWatts) || wattsPadrao
    const custoEnergia = (wattsEfetivos / 1000) * tempoTotalHoras * precoKwh

    const custoManutencao = custoMaterial * taxaManutencao
    const custoFalhas = custoMaterial * taxaFalhas
    const custoAcabamento = custoMaterial * taxaAcabamento
    const custoServicoTecnico = custoMaterial * taxaServicoTecnico
    const custoPayback = paybackPorHora * tempoTotalHoras

    return {
      ...item,
      comprimentoMm,
      tempoTotalHoras,
      pesoEstimadoG,
      custoMaterial,
      custoEnergia,
      custoManutencao,
      custoFalhas,
      custoAcabamento,
      custoServicoTecnico,
      custoPayback,
    }
  })

  const pesoTotalG = itensCalculados.reduce((acc, i) => acc + i.pesoEstimadoG, 0)
  const tempoTotalHoras = itensCalculados.reduce((acc, i) => acc + i.tempoTotalHoras, 0)
  const custoMaterialTotal = itensCalculados.reduce((acc, i) => acc + i.custoMaterial, 0)
  const custoEnergiaTotal = itensCalculados.reduce((acc, i) => acc + i.custoEnergia, 0)
  const custoManutencaoTotal = itensCalculados.reduce((acc, i) => acc + i.custoManutencao, 0)
  const custoFalhasTotal = itensCalculados.reduce((acc, i) => acc + i.custoFalhas, 0)
  const custoAcabamentoTotal = itensCalculados.reduce((acc, i) => acc + i.custoAcabamento, 0)
  const custoServicoTecnicoTotal = itensCalculados.reduce((acc, i) => acc + i.custoServicoTecnico, 0)
  const custoPaybackTotal = itensCalculados.reduce((acc, i) => acc + i.custoPayback, 0)
  const custoAdministrativo =
    (itensEntrada.length > 0 ? custoDiaria : 0) +
    (Number(opcoes.custoModelagem) || 0) +
    (Number(opcoes.custosExtras) || 0)

  const valorProducao =
    custoMaterialTotal +
    custoEnergiaTotal +
    custoManutencaoTotal +
    custoFalhasTotal +
    custoAcabamentoTotal +
    custoServicoTecnicoTotal +
    custoDepreciacao +
    custoPaybackTotal +
    custoAdministrativo

  const valorVenda = valorProducao * (1 + margemLucro)
  const valorDesconto = opcoes.aplicarSubsidioPesquisa ? valorVenda * pctSubsidio : 0
  const valorFinal = Math.max(valorVenda - valorDesconto, 0)
  const lucroEstimado = valorFinal - valorProducao

  return {
    itens: itensCalculados,
    pesoTotalG,
    tempoTotalHoras,
    paybackPorHora,
    custoMaterialTotal,
    custoEnergiaTotal,
    custoManutencaoTotal,
    custoFalhasTotal,
    custoAcabamentoTotal,
    custoServicoTecnicoTotal,
    custoDepreciacao,
    custoPaybackTotal,
    custoAdministrativo,
    valorProducao,
    valorVenda,
    valorDesconto,
    valorFinal,
    lucroEstimado,
  }
}

export function formatBRL(value: number): string {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(Number(value) || 0)
}

export function formatHorasMinutos(totalHoras: number): string {
  const h = Math.floor(totalHoras)
  const m = Math.round((totalHoras - h) * 60)
  if (m === 60) return `${h + 1}h 00min`
  return `${h}h ${String(m).padStart(2, '0')}min`
}

/**
 * Para links do Google Drive / Docs, adiciona authuser=ipelab.suporte@gmail.com
 * para abrir diretamente na conta institucional do laboratório (evitando erro de acesso).
 */
export function normalizarLinkDrive(
  url: string | null | undefined,
  conta = 'ipelab.suporte@gmail.com'
): string {
  if (!url) return ''
  const trimmed = url.trim()
  if (!trimmed) return ''
  try {
    const parsed = new URL(trimmed)
    const host = parsed.hostname.toLowerCase()
    if (host === 'drive.google.com' || host === 'docs.google.com') {
      if (!parsed.searchParams.has('authuser')) {
        parsed.searchParams.set('authuser', conta)
      }
      return parsed.toString()
    }
    return trimmed
  } catch {
    return trimmed
  }
}

export interface DadosPdfOrcamento {
  numeroOrcamento: string
  dataEmissao?: string
  dataSolicitacao?: string
  dataPrevisaoEntrega?: string
  solicitanteNome: string
  solicitanteEmail?: string | null
  solicitanteDocumento?: string | null
  nomeProjeto: string
  unidade?: string | null
  aplicarSubsidioPesquisa: boolean
  percentualSubsidio: number
  custoModelagem: number
  custosExtras: number
  observacoes?: string | null
  resultado: ResultadoOrcamento3D
}

interface ImagemCarregada {
  dataUrl: string
  width: number
  height: number
}

const imagemCache = new Map<string, ImagemCarregada | null>()

async function carregarImagemPublica(arquivo: string): Promise<ImagemCarregada | null> {
  if (imagemCache.has(arquivo)) {
    return imagemCache.get(arquivo) ?? null
  }
  try {
    const base = (import.meta.env.BASE_URL || '/').replace(/\/+$/, '')
    const url = `${base}/${arquivo.replace(/^\/+/, '')}`
    const resp = await fetch(url)
    if (!resp.ok) {
      imagemCache.set(arquivo, null)
      return null
    }
    const blob = await resp.blob()
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onloadend = () => resolve(String(reader.result || ''))
      reader.onerror = () => reject(reader.error)
      reader.readAsDataURL(blob)
    })
    const dims = await new Promise<{ width: number; height: number }>((resolve) => {
      const img = new Image()
      img.onload = () => resolve({ width: img.naturalWidth || 637, height: img.naturalHeight || 327 })
      img.onerror = () => resolve({ width: 637, height: 327 })
      img.src = dataUrl
    })
    const loaded: ImagemCarregada = { dataUrl, ...dims }
    imagemCache.set(arquivo, loaded)
    return loaded
  } catch {
    imagemCache.set(arquivo, null)
    return null
  }
}

export async function gerarPdfOrcamento3D(dados: DadosPdfOrcamento) {
  const doc = new jsPDF() as jsPDF & { lastAutoTable?: { finalY: number } }
  const [logoIpelab, logoUfg] = await Promise.all([
    carregarImagemPublica('logo-ipelab-white.png'),
    carregarImagemPublica('logo-ufg-white.png'),
  ])

  // Cabeçalho escuro estilo IPElab com logos oficiais IPElab + UFG
  const headerHeight = 36
  doc.setFillColor(20, 20, 22)
  doc.rect(0, 0, 210, headerHeight, 'F')
  doc.setFillColor(249, 115, 22)
  doc.rect(0, headerHeight, 210, 2, 'F')

  // Logos institucionais alinhadas à direita (margem direita = 14 mm -> x = 196)
  const logoH = 13.5
  const logoY = (headerHeight - logoH) / 2
  let rightCursorX = 196

  if (logoUfg) {
    const ufgW = logoH * (logoUfg.width / logoUfg.height)
    rightCursorX -= ufgW
    doc.addImage(logoUfg.dataUrl, 'PNG', rightCursorX, logoY, ufgW, logoH, undefined, 'FAST')
  }

  if (logoUfg && logoIpelab) {
    rightCursorX -= 3
    doc.setDrawColor(82, 82, 91)
    doc.setLineWidth(0.35)
    doc.line(rightCursorX, logoY + 0.5, rightCursorX, logoY + logoH - 0.5)
    rightCursorX -= 3
  }

  if (logoIpelab) {
    const ipeW = logoH * (logoIpelab.width / logoIpelab.height)
    rightCursorX -= ipeW
    doc.addImage(logoIpelab.dataUrl, 'PNG', rightCursorX, logoY, ipeW, logoH, undefined, 'FAST')
  }

  doc.setTextColor(255, 255, 255)
  doc.setFontSize(14.5)
  doc.setFont('helvetica', 'bold')
  doc.text('IPELAB — ORÇAMENTO DE IMPRESSÃO 3D', 14, 15.5)

  doc.setFontSize(9)
  doc.setFont('helvetica', 'normal')
  doc.setTextColor(200, 200, 210)
  doc.text('Laboratório de Prototipagem e Fabricação Digital — UFG', 14, 22.5)
  doc.text(
    `Nº ${dados.numeroOrcamento}  |  Emissão: ${dados.dataEmissao || format(new Date(), 'dd/MM/yyyy')}`,
    14,
    28.5
  )

  // Bloco de dados do solicitante
  let y = 46
  doc.setTextColor(30, 30, 35)
  doc.setFontSize(11)
  doc.setFont('helvetica', 'bold')
  doc.text('Dados do Solicitante e Projeto', 14, y)
  y += 6

  doc.setFontSize(9.5)
  doc.setFont('helvetica', 'normal')
  const infoLines = [
    `Solicitante: ${dados.solicitanteNome || '-'}`,
    `E-mail: ${dados.solicitanteEmail || '-'}${dados.solicitanteDocumento ? `   |   CPF/CNPJ: ${dados.solicitanteDocumento}` : ''}`,
    `Projeto: ${dados.nomeProjeto || '-'}`,
    `Unidade IPElab: ${dados.unidade || 'Sede / Não informada'}`,
    ...(dados.dataSolicitacao || dados.dataPrevisaoEntrega
      ? [
          `Data da Solicitação: ${dados.dataSolicitacao || '-'}   |   Previsão (+5 dias / dia útil): ${dados.dataPrevisaoEntrega || '-'}`,
        ]
      : []),
    `Enquadramento: ${
      dados.aplicarSubsidioPesquisa
        ? `Projeto de Pesquisa (Subsídio de ${Math.round(dados.percentualSubsidio * 100)}% aplicado)`
        : 'Padrão (Sem subsídio de pesquisa)'
    }`,
  ]
  infoLines.forEach((line) => {
    doc.text(line, 14, y)
    y += 5.5
  })

  // Tabela de Peças
  y += 4
  const bodyRows = dados.resultado.itens.map((item, idx) => [
    String(idx + 1),
    item.nomePeca || `Peça ${idx + 1}`,
    item.impressoraNome || '-',
    item.clienteForneceMaterial ? 'Material do cliente' : item.materialNome || '-',
    `${(item.comprimentoMm / 1000).toFixed(2)} m`,
    formatHorasMinutos(item.tempoTotalHoras),
    item.preenchimentoPct != null ? `${item.preenchimentoPct}%` : '-',
    String(item.quantidade),
    `${item.pesoEstimadoG.toFixed(1)} g`,
  ])

  ;(doc as unknown as { autoTable: (opts: unknown) => void }).autoTable({
    startY: y,
    head: [['#', 'Peça', 'Impressora', 'Material', 'Comp.', 'Tempo', 'Infill', 'Qtd', 'Peso Est.']],
    body: bodyRows,
    theme: 'grid',
    headStyles: { fillColor: [249, 115, 22], textColor: 255, fontSize: 8.5 },
    styles: { fontSize: 8.2, cellPadding: 2.4 },
    columnStyles: {
      0: { halign: 'center', cellWidth: 8 },
      4: { halign: 'right' },
      5: { halign: 'right' },
      6: { halign: 'center' },
      7: { halign: 'center' },
      8: { halign: 'right' },
    },
  })

  y = (doc.lastAutoTable?.finalY ?? y + 30) + 10

  // Resumo Financeiro
  doc.setFontSize(11)
  doc.setFont('helvetica', 'bold')
  doc.setTextColor(30, 30, 35)
  doc.text('Resumo do Orçamento', 14, y)
  y += 4

  const resumoRows: [string, string][] = [
    ['Tempo Total Estimado de Impressão', formatHorasMinutos(dados.resultado.tempoTotalHoras)],
    ['Peso Total Estimado de Filamento', `${dados.resultado.pesoTotalG.toFixed(1)} g`],
  ]
  if (dados.custoModelagem > 0) {
    resumoRows.push(['Serviço de Modelagem 3D (incluso)', formatBRL(dados.custoModelagem)])
  }
  if (dados.custosExtras > 0) {
    resumoRows.push(['Custos Extras / Acabamento (incluso)', formatBRL(dados.custosExtras)])
  }
  resumoRows.push(['Valor Total Padrão', formatBRL(dados.resultado.valorVenda)])
  if (dados.aplicarSubsidioPesquisa) {
    resumoRows.push([
      `Subsídio Vínculo de Pesquisa (-${Math.round(dados.percentualSubsidio * 100)}%)`,
      `- ${formatBRL(dados.resultado.valorDesconto)}`,
    ])
  }
  resumoRows.push(['VALOR FINAL DO ORÇAMENTO', formatBRL(dados.resultado.valorFinal)])

  ;(doc as unknown as { autoTable: (opts: unknown) => void }).autoTable({
    startY: y,
    body: resumoRows,
    theme: 'plain',
    styles: { fontSize: 9.5, cellPadding: 2.8 },
    columnStyles: {
      0: { cellWidth: 130 },
      1: { halign: 'right', fontStyle: 'bold' },
    },
    didParseCell: (hookData: { row: { index: number }; cell: { styles: Record<string, unknown> } }) => {
      if (hookData.row.index === resumoRows.length - 1) {
        hookData.cell.styles.fillColor = [249, 115, 22]
        hookData.cell.styles.textColor = [255, 255, 255]
        hookData.cell.styles.fontSize = 11
      }
    },
  })

  y = (doc.lastAutoTable?.finalY ?? y + 40) + 10

  if (dados.observacoes && dados.observacoes.trim()) {
    doc.setFontSize(9.5)
    doc.setFont('helvetica', 'bold')
    doc.setTextColor(40, 40, 45)
    doc.text('Observações:', 14, y)
    y += 5
    doc.setFont('helvetica', 'normal')
    const splitObs = doc.splitTextToSize(dados.observacoes.trim(), 182)
    doc.text(splitObs, 14, y)
    y += splitObs.length * 4.8 + 6
  }

  // Rodapé
  doc.setFontSize(8)
  doc.setTextColor(120, 120, 130)
  doc.text(
    'Validade estimada do orçamento: 15 dias. Valores sujeitos a reavaliação caso haja alteração nos arquivos STL ou parâmetros de impressão.',
    14,
    286
  )

  const safeName = (dados.nomeProjeto || dados.solicitanteNome || 'orcamento')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .slice(0, 40)
  doc.save(`${dados.numeroOrcamento}_${safeName}.pdf`)
}
