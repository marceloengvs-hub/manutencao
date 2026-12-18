import { useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Calendar, FolderOpen, Layers, Printer, Trash2, Loader2, ShieldCheck, X } from 'lucide-react'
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
  Cell,
  Legend,
  LabelList,
} from 'recharts'
import toast from 'react-hot-toast'
import { parseGcodeFile } from '../../utils/gcodeParser'
import type { OrcamentoComItens } from '../../hooks/useOrcamentos'

const STORAGE_KEY = 'ipelab_gcode_comparativo_v2'

const PALETTE = [
  '#FFB689',
  '#85CFFF',
  '#34D399',
  '#C084FC',
  '#F472B6',
  '#FACC15',
  '#FB7185',
  '#FBB88E',
]

const MESES_PT = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez']

const DENSIDADES: Record<string, number> = {
  PLA: 1.24,
  ABS: 1.04,
  PETG: 1.27,
  'TPU / Flexível': 1.26,
  ASA: 1.07,
  HIPS: 1.04,
  'Outros / Não ident.': 1.2,
}

type MetricaFilamento = 'metros' | 'peso' | 'usos'
type MetricaImpressora = 'horas' | 'trabalhos'
type MetricaMensal = 'horas' | 'trabalhos' | 'metros'

interface GcodeCompactRecord {
  k: string // chave única: impressora|arquivo|tamanhoBytes (evita duplicidade!)
  imp: string
  mat: string
  m: number // metros
  g: number // gramas
  h: number // horas
  ym: string // 'yyyy-MM'
  dh: boolean // true = data veio do cabeçalho interno do gcode
}

interface StoredGcodeState {
  atualizadoEm: string
  records: GcodeCompactRecord[]
}

function normalizarMaterial(raw: string | null, fname: string): string {
  const txt = `${raw || ''} ${fname}`.toUpperCase()
  if (txt.includes('PETG')) return 'PETG'
  if (txt.includes('TPU') || txt.includes('FLEX')) return 'TPU / Flexível'
  if (txt.includes('ASA')) return 'ASA'
  if (txt.includes('HIPS')) return 'HIPS'
  if (txt.includes('ABS')) return 'ABS'
  if (txt.includes('PLA')) return 'PLA'
  return 'Outros / Não ident.'
}

function normalizarImpressora(folderOrModel: string | null): string {
  const low = (folderOrModel || '').trim().toLowerCase().replace(/_/g, ' ')
  if (!low) return 'Não identificada'
  if (low.includes('k1 max') || low.includes('k1max')) return 'Creality K1 Max'
  if (low.includes('ender 5 max')) return 'Ender 5 Max'
  if (low.includes('ender 5 plus')) return 'Ender 5 Plus'
  if (low.includes('ender 5')) return 'Ender 5'
  if (low.includes('ender 3 s1')) return 'Ender 3 S1'
  if (low.includes('ender 3')) return 'Ender 3'
  if (low.includes('ad5x') || low.includes('flashforge')) return 'Flashforge AD5X'
  if (/\bk1\b/.test(low) || low.includes('creality k1')) return 'Creality K1'
  return folderOrModel!.trim()
}

function extrairPastaImpressora(file: File): string | null {
  const rel = (file as File & { webkitRelativePath?: string }).webkitRelativePath || ''
  const parts = rel.split('/').filter(Boolean)
  if (parts.length >= 3) return parts[1]
  if (parts.length === 2) return parts[0]
  return null
}

function formatarMesAno(ym: string): string {
  const [y, m] = ym.split('-')
  const idx = parseInt(m, 10) - 1
  if (idx >= 0 && idx < 12 && y) {
    return `${MESES_PT[idx]}/${y.slice(2)}`
  }
  return ym
}

function loadSavedState(): StoredGcodeState | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as StoredGcodeState
    if (!Array.isArray(parsed.records)) return null
    return parsed
  } catch {
    return null
  }
}

interface GcodeComparativoChartsProps {
  orcamentos?: OrcamentoComItens[]
}

export default function GcodeComparativoCharts({ orcamentos = [] }: GcodeComparativoChartsProps) {
  const [stored, setStored] = useState<StoredGcodeState | null>(() => loadSavedState())
  const [metricaFilamento, setMetricaFilamento] = useState<MetricaFilamento>('metros')
  const [metricaImpressora, setMetricaImpressora] = useState<MetricaImpressora>('horas')
  const [metricaMensal, setMetricaMensal] = useState<MetricaMensal>('horas')
  const [mesDrilldown, setMesDrilldown] = useState<{ ym: string; label: string } | null>(null)
  const [loading, setLoading] = useState(false)
  const [progress, setProgress] = useState({ done: 0, total: 0 })
  const folderInputRef = useRef<HTMLInputElement | null>(null)

  const handleSelectFolder = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return
    const gfiles = Array.from(fileList).filter((f) => f.name.toLowerCase().endsWith('.gcode'))
    if (gfiles.length === 0) {
      toast.error('Nenhum arquivo .gcode encontrado na pasta selecionada.')
      return
    }

    setLoading(true)
    setProgress({ done: 0, total: gfiles.length })

    try {
      const mapaExistente = new Map<string, GcodeCompactRecord>()
      ;(stored?.records || []).forEach((r) => mapaExistente.set(r.k, r))

      let novosCount = 0
      let ignoradosCount = 0

      const BATCH = 25
      for (let i = 0; i < gfiles.length; i += BATCH) {
        const chunk = gfiles.slice(i, i + BATCH)
        const parsedChunk = await Promise.all(chunk.map((f) => parseGcodeFile(f)))

        parsedChunk.forEach((meta, idx) => {
          const file = chunk[idx]
          const pastaImp = extrairPastaImpressora(file)
          const impressora = normalizarImpressora(pastaImp || meta.impressora)
          const chaveUnica = `${impressora}|${file.name.toLowerCase()}|${file.size}`

          if (mapaExistente.has(chaveUnica)) {
            ignoradosCount++
            return
          }

          const mat = normalizarMaterial(meta.material, file.name)
          const metros = meta.comprimentoM ?? 0
          const areaMm2 = Math.PI * Math.pow(1.75 / 2, 2)
          const peso =
            meta.pesoG != null && meta.pesoG > 0
              ? meta.pesoG
              : metros > 0
              ? areaMm2 * metros * (DENSIDADES[mat] ?? 1.2)
              : 0
          const horas = (meta.tempoHoras || 0) + (meta.tempoMinutos || 0) / 60
          const ym = meta.dataGeracao ? meta.dataGeracao.slice(0, 7) : 'Sem data'

          mapaExistente.set(chaveUnica, {
            k: chaveUnica,
            imp: impressora,
            mat,
            m: Number(metros.toFixed(2)),
            g: Number(peso.toFixed(1)),
            h: Number(horas.toFixed(3)),
            ym,
            dh: meta.dataOrigem === 'cabecalho',
          })
          novosCount++
        })

        setProgress({ done: Math.min(i + BATCH, gfiles.length), total: gfiles.length })
      }

      const nextState: StoredGcodeState = {
        atualizadoEm: new Date().toLocaleString('pt-BR', {
          day: '2-digit',
          month: '2-digit',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        }),
        records: Array.from(mapaExistente.values()),
      }

      setStored(nextState)
      localStorage.setItem(STORAGE_KEY, JSON.stringify(nextState))

      if (ignoradosCount > 0) {
        toast.success(`+${novosCount} novos .gcode adicionados (${ignoradosCount} duplicados ignorados)!`)
      } else {
        toast.success(`${novosCount} arquivos .gcode importados com sucesso!`)
      }
    } catch (err) {
      console.error(err)
      toast.error('Erro ao ler a pasta de arquivos .gcode.')
    } finally {
      setLoading(false)
    }
  }

  const handleLimpar = () => {
    setStored(null)
    localStorage.removeItem(STORAGE_KEY)
    toast.success('Dados comparativos de G-code limpos.')
  }

  const aggregated = useMemo(() => {
    const recs = stored?.records || []
    if (recs.length === 0) return null

    const byMat = new Map<string, { metros: number; peso: number; usos: number }>()
    const byPrinter = new Map<string, { horas: number; trabalhos: number; metros: number; peso: number }>()
    const byMonth = new Map<string, Record<string, { horas: number; trabalhos: number; metros: number }>>()

    let totalHoras = 0
    let totalMetros = 0
    let totalPeso = 0
    let comDataInterna = 0

    recs.forEach((r) => {
      totalHoras += r.h
      totalMetros += r.m
      totalPeso += r.g
      if (r.dh) comDataInterna++

      const pm = byMat.get(r.mat) || { metros: 0, peso: 0, usos: 0 }
      byMat.set(r.mat, { metros: pm.metros + r.m, peso: pm.peso + r.g, usos: pm.usos + 1 })

      const pi = byPrinter.get(r.imp) || { horas: 0, trabalhos: 0, metros: 0, peso: 0 }
      byPrinter.set(r.imp, {
        horas: pi.horas + r.h,
        trabalhos: pi.trabalhos + 1,
        metros: pi.metros + r.m,
        peso: pi.peso + r.g,
      })

      if (!byMonth.has(r.ym)) byMonth.set(r.ym, {})
      const mBucket = byMonth.get(r.ym)!
      const prev = mBucket[r.imp] || { horas: 0, trabalhos: 0, metros: 0 }
      mBucket[r.imp] = {
        horas: prev.horas + r.h,
        trabalhos: prev.trabalhos + 1,
        metros: prev.metros + r.m,
      }
    })

    const filamentos = Array.from(byMat.entries())
      .map(([tipo, v]) => ({
        tipo,
        metros: Number(v.metros.toFixed(1)),
        peso: Number(v.peso.toFixed(0)),
        usos: v.usos,
      }))
      .sort((a, b) => b.metros - a.metros)

    const impressoras = Array.from(byPrinter.entries())
      .map(([impressora, v]) => ({
        impressora,
        horas: Number(v.horas.toFixed(1)),
        trabalhos: v.trabalhos,
        metros: Number(v.metros.toFixed(1)),
        peso: Number(v.peso.toFixed(0)),
      }))
      .sort((a, b) => b.horas - a.horas)

    const listaImpressoras = impressoras.map((i) => i.impressora)

    // Agrega dados mensais do Banco / Planilha (orcamentos) + detalhamento por impressora e lista de registros
    const bancoPorMes = new Map<
      string,
      {
        horas: number
        trabalhos: number
        metros: number
        porImpressora: Map<string, { horas: number; trabalhos: number; metros: number }>
        registros: OrcamentoComItens[]
      }
    >()
    orcamentos.forEach((o) => {
      const rawDate = (o.data_solicitacao || o.created_at || '').slice(0, 7)
      if (!/^\d{4}-\d{2}$/.test(rawDate)) return
      if (!bancoPorMes.has(rawDate)) {
        bancoPorMes.set(rawDate, {
          horas: 0,
          trabalhos: 0,
          metros: 0,
          porImpressora: new Map(),
          registros: [],
        })
      }
      const bucket = bancoPorMes.get(rawDate)!
      const horasOrc = Number(o.tempo_total_horas) || 0
      const metrosOrc = (o.orcamento_itens || []).reduce(
        (acc, it) => acc + (Number(it.comprimento_mm) || 0) / 1000,
        0
      )
      const rawImp = o.orcamento_itens?.[0]?.impressora_nome || ''
      const impNorm =
        !rawImp || rawImp.toLowerCase() === 'impressora 3d fdm' || rawImp.toLowerCase() === 'impressora 3d'
          ? 'FDM (Não especificada)'
          : normalizarImpressora(rawImp)

      bucket.horas += horasOrc
      bucket.trabalhos += 1
      bucket.metros += metrosOrc
      bucket.registros.push(o)

      const prevImp = bucket.porImpressora.get(impNorm) || { horas: 0, trabalhos: 0, metros: 0 }
      bucket.porImpressora.set(impNorm, {
        horas: prevImp.horas + horasOrc,
        trabalhos: prevImp.trabalhos + 1,
        metros: prevImp.metros + metrosOrc,
      })
    })

    const mesesSet = new Set<string>([...byMonth.keys(), ...bancoPorMes.keys()])
    const mesesOrdenados = Array.from(mesesSet)
      .filter((ym) => ym.startsWith('2026-'))
      .sort()

    const mensalHoras = mesesOrdenados.map((ym) => {
      const bucket = byMonth.get(ym) || {}
      let gcodeTotal = 0
      const row: Record<string, string | number> = {
        mes: formatarMesAno(ym),
        ym,
        __banco__: Number((bancoPorMes.get(ym)?.horas || 0).toFixed(1)),
      }
      listaImpressoras.forEach((imp) => {
        const v = Number((bucket[imp]?.horas || 0).toFixed(1))
        row[imp] = v
        gcodeTotal += v
      })
      row.__gcodeTotal__ = Number(gcodeTotal.toFixed(1))
      return row
    })
    const mensalTrabalhos = mesesOrdenados.map((ym) => {
      const bucket = byMonth.get(ym) || {}
      let gcodeTotal = 0
      const row: Record<string, string | number> = {
        mes: formatarMesAno(ym),
        ym,
        __banco__: bancoPorMes.get(ym)?.trabalhos || 0,
      }
      listaImpressoras.forEach((imp) => {
        const v = bucket[imp]?.trabalhos || 0
        row[imp] = v
        gcodeTotal += v
      })
      row.__gcodeTotal__ = gcodeTotal
      return row
    })
    const mensalMetros = mesesOrdenados.map((ym) => {
      const bucket = byMonth.get(ym) || {}
      let gcodeTotal = 0
      const row: Record<string, string | number> = {
        mes: formatarMesAno(ym),
        ym,
        __banco__: Number((bancoPorMes.get(ym)?.metros || 0).toFixed(1)),
      }
      listaImpressoras.forEach((imp) => {
        const v = Number((bucket[imp]?.metros || 0).toFixed(1))
        row[imp] = v
        gcodeTotal += v
      })
      row.__gcodeTotal__ = Number(gcodeTotal.toFixed(1))
      return row
    })

    return {
      totalArquivos: recs.length,
      comDataInterna,
      totalHoras: Number(totalHoras.toFixed(1)),
      totalMetros: Number(totalMetros.toFixed(1)),
      totalPesoKg: Number((totalPeso / 1000).toFixed(2)),
      filamentos,
      impressoras,
      listaImpressoras,
      bancoPorMes,
      mensal: {
        horas: mensalHoras,
        trabalhos: mensalTrabalhos,
        metros: mensalMetros,
      },
    }
  }, [stored, orcamentos])

  return (
    <div className="flex flex-col gap-4">
      {/* Barra de controle da seção comparativa G-code */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#1D130E] border border-[#564337] px-4 py-3">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="font-stitch-display text-sm font-bold text-[#FFB689]">
            Comparativo Real — Memória das Impressoras (.gcode)
          </span>
          {aggregated && stored && (
            <span className="text-[#DDC1B1] font-mono text-[11px]">
              • {aggregated.totalArquivos} arquivos únicos • {aggregated.totalHoras.toFixed(1)} h •{' '}
              {aggregated.totalMetros.toFixed(1)} m • {aggregated.totalPesoKg.toFixed(2)} kg (atualizado{' '}
              {stored.atualizadoEm})
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            className="inline-flex items-center gap-1 text-[11px] text-emerald-300/90 bg-emerald-500/10 border border-emerald-500/25 px-2.5 py-1 rounded-lg"
            title="Cada arquivo é identificado por Impressora + Nome + Tamanho: reexportar a pasta inteira nunca gera duplicidade."
          >
            <ShieldCheck size={13} /> Sem duplicidade
          </span>

          <button
            type="button"
            disabled={loading}
            onClick={() => folderInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer bg-[#693B1B] text-[#F3DFD4] border border-[#FFB689]/30 hover:opacity-90 disabled:opacity-60"
          >
            {loading ? (
              <>
                <Loader2 size={14} className="animate-spin" />
                Lendo {progress.done}/{progress.total}...
              </>
            ) : (
              <>
                <FolderOpen size={14} />
                {aggregated ? 'Mesclar / Atualizar Pasta .gcode' : 'Carregar Pasta .gcode'}
              </>
            )}
          </button>

          {aggregated && !loading && (
            <button
              type="button"
              onClick={handleLimpar}
              title="Zerar histórico de G-code"
              className="p-1.5 rounded-lg border border-[#564337] text-[#DDC1B1] hover:text-rose-300 hover:border-rose-500/40 cursor-pointer"
            >
              <Trash2 size={14} />
            </button>
          )}

          <input
            ref={folderInputRef}
            type="file"
            multiple
            accept=".gcode"
            // @ts-expect-error webkitdirectory is supported by Chromium/Edge/Firefox
            webkitdirectory=""
            className="hidden"
            onChange={(e) => {
              handleSelectFolder(e.target.files)
              e.target.value = ''
            }}
          />
        </div>
      </div>

      {/* Dois gráficos espelhados lado a lado */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Filamentos Reais (G-code) */}
        <div className="rounded-xl bg-[#241913] border border-[#564337] p-5 flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-stitch-display text-base font-bold text-[#F3DFD4] flex items-center gap-2">
                <Layers size={18} className="text-emerald-300" />
                Filamentos Reais por Tipo (G-code)
              </h2>
              <p className="text-xs text-[#DDC1B1]">
                Dados extraídos direto dos arquivos .gcode das impressoras
              </p>
            </div>
            <div className="inline-flex rounded-lg bg-[#150C07] border border-[#564337] p-1">
              {(
                [
                  { id: 'metros', label: 'Metros' },
                  { id: 'peso', label: 'Peso (g)' },
                  { id: 'usos', label: 'Arquivos' },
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

          {!aggregated || aggregated.filamentos.length === 0 ? (
            <div className="py-12 text-center text-xs text-[#DDC1B1]">
              Clique em <strong>Carregar Pasta .gcode</strong> acima e selecione{' '}
              <code className="px-1.5 py-0.5 rounded bg-[#150C07] text-[#FFB689]">Historico_Impressoras_2026</code>.
            </div>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={aggregated.filamentos} layout="vertical" margin={{ top: 4, right: 56, left: 10, bottom: 4 }}>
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
                      if (metricaFilamento === 'metros') return [`${num.toFixed(1)} m`, 'Comprimento real']
                      if (metricaFilamento === 'peso') return [`${num.toFixed(0)} g`, 'Peso real']
                      return [`${num} arquivos`, 'G-codes']
                    }}
                  />
                  <Bar dataKey={metricaFilamento} fill="#34D399" radius={[0, 6, 6, 0]} maxBarSize={24}>
                    {aggregated.filamentos.map((_entry, idx) => (
                      <Cell key={idx} fill={PALETTE[idx % PALETTE.length]} />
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

        {/* Impressoras Reais (G-code) */}
        <div className="rounded-xl bg-[#241913] border border-[#564337] p-5 flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-stitch-display text-base font-bold text-[#F3DFD4] flex items-center gap-2">
                <Printer size={18} className="text-[#85CFFF]" />
                Impressoras Mais Utilizadas (G-code)
              </h2>
              <p className="text-xs text-[#DDC1B1]">
                Carga de trabalho real lida da memória interna de cada máquina
              </p>
            </div>
            <div className="inline-flex rounded-lg bg-[#150C07] border border-[#564337] p-1">
              {(
                [
                  { id: 'horas', label: 'Horas' },
                  { id: 'trabalhos', label: 'Arquivos' },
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

          {!aggregated || aggregated.impressoras.length === 0 ? (
            <div className="py-12 text-center text-xs text-[#DDC1B1]">
              Os dados reais por impressora aparecerão aqui após carregar a pasta de `.gcode`.
            </div>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={aggregated.impressoras} layout="vertical" margin={{ top: 4, right: 52, left: 10, bottom: 4 }}>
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
                      if (metricaImpressora === 'horas') return [`${num.toFixed(1)} h`, 'Tempo real']
                      return [`${num} arquivos`, 'G-codes']
                    }}
                  />
                  <Bar dataKey={metricaImpressora} fill="#85CFFF" radius={[0, 6, 6, 0]} maxBarSize={24}>
                    {aggregated.impressoras.map((_entry, idx) => (
                      <Cell key={idx} fill={PALETTE[(idx + 1) % PALETTE.length]} />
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

      {/* Novo Gráfico: Distribuição Mensal por Equipamento (G-code) */}
      {aggregated && aggregated.mensal[metricaMensal].length > 0 && (
        <section className="rounded-xl bg-[#241913] border border-[#564337] p-5 flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-stitch-display text-base font-bold text-[#F3DFD4] flex items-center gap-2">
                <Calendar size={18} className="text-[#FFB689]" />
                Uso Mensal por Equipamento (G-code)
              </h2>
              <p className="text-xs text-[#DDC1B1]">
                Barras = memória G-code ({aggregated.comDataInterna}/{aggregated.totalArquivos} com data interna) • Linha = Planilha/Banco • <strong>clique em qualquer mês para abrir os registros</strong>
              </p>
            </div>
            <div className="inline-flex rounded-lg bg-[#150C07] border border-[#564337] p-1">
              {(
                [
                  { id: 'horas', label: 'Horas' },
                  { id: 'trabalhos', label: 'Arquivos' },
                  { id: 'metros', label: 'Metros' },
                ] as { id: MetricaMensal; label: string }[]
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setMetricaMensal(m.id)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                    metricaMensal === m.id ? 'bg-[#693B1B] text-[#E7A77E]' : 'text-[#DDC1B1]'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart
                data={aggregated.mensal[metricaMensal]}
                margin={{ top: 22, right: 20, left: 4, bottom: 4 }}
                className="cursor-pointer"
                onClick={(state) => {
                  const activePayload = (state as { activePayload?: Array<{ payload?: { ym?: string; mes?: string } }> })?.activePayload
                  const p = activePayload?.[0]?.payload
                  if (p?.ym && p?.mes) {
                    setMesDrilldown({ ym: p.ym, label: p.mes })
                  }
                }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#564337" strokeOpacity={0.3} vertical={false} />
                <XAxis dataKey="mes" tick={{ fill: '#F3DFD4', fontSize: 11 }} stroke="#564337" />
                <YAxis tick={{ fill: '#DDC1B1', fontSize: 11 }} stroke="#564337" />
                <Tooltip
                  content={({ active, payload, label }) => {
                    if (!active || !payload || payload.length === 0) return null
                    const rowData = payload[0]?.payload as { ym?: string } | undefined
                    const ym = rowData?.ym || ''
                    const bancoMes = ym ? aggregated.bancoPorMes.get(ym) : undefined
                    const gcodeEntries = payload.filter((p) => p.dataKey !== '__banco__')
                    const bancoEntry = payload.find((p) => p.dataKey === '__banco__')
                    const fmtVal = (v: number, isBanco = false) => {
                      if (metricaMensal === 'horas') return `${v.toFixed(1)} h`
                      if (metricaMensal === 'metros') return `${v.toFixed(1)} m`
                      return isBanco ? `${v} ped.` : `${v} arq.`
                    }
                    const impBancoList = bancoMes
                      ? Array.from(bancoMes.porImpressora.entries()).sort((a, b) => b[1][metricaMensal] - a[1][metricaMensal])
                      : []
                    const totalGcodeMes = gcodeEntries.reduce((acc, e) => acc + (Number(e.value) || 0), 0)
                    const totalBancoMes = Number(bancoEntry?.value) || 0
                    const totalCombinado = totalGcodeMes + totalBancoMes

                    return (
                      <div className="rounded-xl bg-[#150C07] border border-[#564337] px-3.5 py-2.5 text-xs text-[#F3DFD4] shadow-xl min-w-[225px] space-y-2">
                        <div className="font-bold text-[#FFB689] border-b border-[#564337]/60 pb-1">{label}</div>

                        <div className="space-y-0.5">
                          <div className="flex items-center justify-between gap-4 text-[10px] uppercase tracking-wider text-[#DDC1B1]/80">
                            <span>Memória G-code</span>
                            <span className="font-mono font-bold text-[#F3DFD4]">{fmtVal(totalGcodeMes)}</span>
                          </div>
                          {gcodeEntries.map((entry) => (
                            <div key={String(entry.dataKey)} className="flex items-center justify-between gap-4">
                              <span style={{ color: entry.color }}>{String(entry.name)}:</span>
                              <span className="font-mono font-semibold">{fmtVal(Number(entry.value) || 0)}</span>
                            </div>
                          ))}
                        </div>

                        <div className="border-t border-[#564337]/60 pt-1.5 space-y-0.5">
                          <div className="flex items-center justify-between gap-4 font-bold text-[#FACC15]">
                            <span>Planilha / Banco:</span>
                            <span className="font-mono">{fmtVal(totalBancoMes, true)}</span>
                          </div>
                          {impBancoList.map(([impNome, stats]) => (
                            <div key={impNome} className="flex items-center justify-between gap-4 text-[11px] text-[#DDC1B1] pl-2">
                              <span>• {impNome}</span>
                              <span className="font-mono">{fmtVal(stats[metricaMensal], true)}</span>
                            </div>
                          ))}
                        </div>

                        <div className="border-t border-[#FFB689]/40 pt-1.5 flex items-center justify-between gap-4 font-extrabold text-[#FFB689]">
                          <span>Total (G-code + Planilha):</span>
                          <span className="font-mono">{fmtVal(totalCombinado)}</span>
                        </div>

                        <div className="text-[10px] text-[#DDC1B1]/60 pt-1 border-t border-[#564337]/40">
                          Clique no mês para abrir os registros
                        </div>
                      </div>
                    )
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '12px', color: '#DDC1B1' }} />
                {aggregated.listaImpressoras.map((imp, idx) => {
                  const isTop = idx === aggregated.listaImpressoras.length - 1
                  return (
                    <Bar
                      key={imp}
                      dataKey={imp}
                      stackId="equip"
                      fill={PALETTE[(idx + 1) % PALETTE.length]}
                      radius={isTop ? [4, 4, 0, 0] : [0, 0, 0, 0]}
                      maxBarSize={42}
                    >
                      <LabelList
                        dataKey={imp}
                        position="center"
                        content={(props) => {
                          const { x, y, width, height, value } = props
                          const num = Number(value) || 0
                          const h = Number(height) || 0
                          if (num <= 0 || h < 16) return null
                          const txt =
                            metricaMensal === 'horas'
                              ? `${Math.round(num)}h`
                              : metricaMensal === 'metros'
                              ? `${Math.round(num)}m`
                              : `${num}`
                          return (
                            <text
                              x={Number(x) + Number(width) / 2}
                              y={Number(y) + h / 2 + 4}
                              fill="#150C07"
                              fontSize={10}
                              fontWeight={700}
                              textAnchor="middle"
                              style={{ pointerEvents: 'none' }}
                            >
                              {txt}
                            </text>
                          )
                        }}
                      />
                      {isTop && (
                        <LabelList
                          dataKey="__gcodeTotal__"
                          position="top"
                          formatter={(v: unknown) => {
                            const num = Number(v) || 0
                            if (num <= 0) return ''
                            if (metricaMensal === 'horas') return `${num.toFixed(0)}h`
                            if (metricaMensal === 'metros') return `${num.toFixed(0)}m`
                            return `${num}`
                          }}
                          style={{ fill: '#F3DFD4', fontSize: 10, fontWeight: 700 }}
                        />
                      )}
                    </Bar>
                  )
                })}
                <Line
                  type="monotone"
                  dataKey="__banco__"
                  name="Total Planilha / Banco"
                  stroke="#FACC15"
                  strokeWidth={2.5}
                  dot={{ r: 3.5, fill: '#FACC15', stroke: '#150C07', strokeWidth: 1.5 }}
                  activeDot={{ r: 5 }}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </section>
      )}

      {/* Modal Drill-down dos registros do mês clicado */}
      {mesDrilldown &&
        aggregated &&
        createPortal(
          <div
            className="fixed inset-0 z-[110] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
            onClick={() => setMesDrilldown(null)}
          >
            <div
              className="w-full max-w-3xl max-h-[85vh] rounded-xl bg-[#241913] border border-[#564337] flex flex-col overflow-hidden shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <header className="flex items-center justify-between px-5 py-4 border-b border-[#564337]">
                <div>
                  <h3 className="font-stitch-display text-base font-bold text-[#F3DFD4]">
                    Detalhamento de {mesDrilldown.label} — Planilha / Banco
                  </h3>
                  {(() => {
                    const b = aggregated.bancoPorMes.get(mesDrilldown.ym)
                    return (
                      <p className="text-xs text-[#DDC1B1] mt-0.5 font-mono">
                        {b ? `${b.trabalhos} registros • ${b.horas.toFixed(1)} h • ${b.metros.toFixed(1)} m` : 'Nenhum registro no banco neste mês'}
                      </p>
                    )
                  })()}
                </div>
                <button
                  type="button"
                  onClick={() => setMesDrilldown(null)}
                  className="p-1.5 rounded-lg hover:bg-white/10 text-[#DDC1B1] cursor-pointer"
                >
                  <X size={18} />
                </button>
              </header>

              <div className="flex-1 overflow-y-auto p-5">
                {(() => {
                  const regs = aggregated.bancoPorMes.get(mesDrilldown.ym)?.registros || []
                  if (regs.length === 0) {
                    return (
                      <div className="py-10 text-center text-xs text-[#DDC1B1]">
                        Nenhum orçamento registrado na Planilha/Banco em {mesDrilldown.label}.
                      </div>
                    )
                  }
                  return (
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs text-left">
                        <thead>
                          <tr className="border-b border-[#564337] text-[#DDC1B1]">
                            <th className="py-2 pr-3">Data</th>
                            <th className="py-2 pr-3">Projeto</th>
                            <th className="py-2 pr-3">Impressora</th>
                            <th className="py-2 pr-3">Material</th>
                            <th className="py-2 pr-3 text-right">Tempo</th>
                            <th className="py-2 pr-3 text-right">Metros</th>
                            <th className="py-2 text-right">Status</th>
                          </tr>
                        </thead>
                        <tbody>
                          {regs.map((o) => {
                            const metros = (o.orcamento_itens || []).reduce(
                              (acc, it) => acc + (Number(it.comprimento_mm) || 0) / 1000,
                              0
                            )
                            const imp = o.orcamento_itens?.[0]?.impressora_nome || '-'
                            const mat = o.orcamento_itens?.[0]?.material_nome || '-'
                            const dt = (o.data_solicitacao || o.created_at || '').slice(0, 10)
                            const dtBr = dt ? dt.split('-').reverse().join('/') : '-'
                            return (
                              <tr key={o.id} className="border-b border-[#564337]/40 text-[#F3DFD4]">
                                <td className="py-2 pr-3 font-mono text-[11px] text-[#DDC1B1]">{dtBr}</td>
                                <td className="py-2 pr-3 font-semibold max-w-[200px] truncate" title={o.nome_projeto}>
                                  {o.nome_projeto}
                                </td>
                                <td className="py-2 pr-3 text-[#85CFFF]">{imp}</td>
                                <td className="py-2 pr-3 text-[#DDC1B1]">{mat}</td>
                                <td className="py-2 pr-3 text-right font-mono">{Number(o.tempo_total_horas || 0).toFixed(2)} h</td>
                                <td className="py-2 pr-3 text-right font-mono">{metros.toFixed(1)} m</td>
                                <td className="py-2 text-right capitalize text-[11px]">{o.status}</td>
                              </tr>
                            )
                          })}
                        </tbody>
                      </table>
                    </div>
                  )
                })()}
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  )
}
