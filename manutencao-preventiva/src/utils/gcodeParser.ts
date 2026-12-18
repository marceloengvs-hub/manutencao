export interface GcodeMetadata {
  arquivo: string
  nomePeca: string
  tamanhoBytes: number
  impressora: string | null
  material: string | null
  comprimentoM: number | null
  pesoG: number | null
  tempoHoras: number
  tempoMinutos: number
  infillPct: number | null
  dataGeracao: string | null // 'yyyy-MM-dd'
  dataOrigem: 'cabecalho' | 'arquivo'
}

function extrairTempoDoNome(fname: string): { h: number; m: number } | null {
  const mHM = fname.match(/(\d+)h\s*(\d+)m/i)
  if (mHM) return { h: parseInt(mHM[1], 10) || 0, m: parseInt(mHM[2], 10) || 0 }
  const mM = fname.match(/[_\-\s](\d+)m(?:\d+s)?(?:\.gcode|$|_)/i)
  if (mM) return { h: 0, m: parseInt(mM[1], 10) || 0 }
  return null
}

function extrairMaterialDoNome(fname: string): string | null {
  const up = fname.toUpperCase()
  for (const mat of ['PETG', 'TPU', 'ABS', 'ASA', 'HIPS', 'PLA']) {
    if (new RegExp(`(?:^|[_\\-\\s\\.])${mat}(?:[_\\-\\s\\.]|$)`).test(up)) {
      return mat
    }
  }
  return null
}

function extrairImpressoraDoNome(fname: string): string | null {
  const low = fname.toLowerCase()
  if (low.includes('k1 max') || low.includes('k1_max') || low.includes('k1max')) return 'K1 Max'
  if (low.includes('ender 5 max') || low.includes('ender5max')) return 'Ender 5 Max'
  if (low.includes('ad5x')) return 'AD5X'
  if (/\bk1\b/.test(low) || low.includes('-k1_') || low.includes('_k1')) return 'K1'
  if (low.includes('ender 5') || low.includes('ender5')) return 'Ender 5'
  if (low.includes('ender 3') || low.includes('ender3')) return 'Ender 3'
  return null
}

function limparNomePeca(fname: string): string {
  return fname
    .replace(/\.gcode$/i, '')
    .replace(/\.stl/gi, '')
    .replace(/[_\-\s]+(?:PLA|ABS|PETG|TPU|ASA|Hyper\s*PLA)[_\-\s]*\d+.*$/i, '')
    .replace(/[_\-]+/g, ' ')
    .trim() || 'Peça'
}

function parseTempoEstimadoTexto(texto: string): { h: number; m: number } | null {
  let totalMin = 0
  const md = texto.match(/(\d+)\s*d/i)
  const mh = texto.match(/(\d+)\s*h/i)
  const mm = texto.match(/(\d+)\s*m/i)
  const ms = texto.match(/(\d+)\s*s/i)
  if (md) totalMin += parseInt(md[1], 10) * 24 * 60
  if (mh) totalMin += parseInt(mh[1], 10) * 60
  if (mm) totalMin += parseInt(mm[1], 10)
  if (ms && parseInt(ms[1], 10) >= 30) totalMin += 1
  if (totalMin === 0 && !mh && !mm && !ms && !md) return null
  return { h: Math.floor(totalMin / 60), m: totalMin % 60 }
}

/**
 * Lê apenas os primeiros 64 KB e os últimos 64 KB do arquivo .gcode direto no navegador,
 * extraindo metadados do fatiador (Creality Print, OrcaSlicer, PrusaSlicer, Bambu Studio, Cura)
 * em milissegundos, mesmo para arquivos grandes.
 */
export async function parseGcodeFile(file: File): Promise<GcodeMetadata> {
  const CHUNK = 65536
  const headText = await file.slice(0, Math.min(file.size, CHUNK)).text()
  const tailText =
    file.size > CHUNK ? await file.slice(Math.max(0, file.size - CHUNK), file.size).text() : ''
  const text = `${headText}\n${tailText}`

  // 1. Material
  let material: string | null = null
  const matMatch =
    text.match(/;\s*filament_type\s*=\s*(.+)/i) ||
    text.match(/;\s*MATERIAL\s*[:=]\s*(.+)/i)
  if (matMatch) {
    const raw = matMatch[1].trim().replace(/^"|"$/g, '').split(';')[0].trim()
    if (raw) material = raw
  }
  if (!material) material = extrairMaterialDoNome(file.name)

  // 2. Comprimento (m)
  let comprimentoM: number | null = null
  const mmMatch = text.match(/;\s*(?:total\s+)?filament\s+(?:used|length)\s*\[mm\]\s*=\s*([\d.]+)/i)
  if (mmMatch) {
    comprimentoM = Number((parseFloat(mmMatch[1]) / 1000).toFixed(3))
  } else {
    const mMatch = text.match(/;\s*Filament used:\s*([\d.]+)\s*m/i)
    if (mMatch) comprimentoM = Number(parseFloat(mMatch[1]).toFixed(3))
  }

  // 3. Peso (g)
  let pesoG: number | null = null
  const gMatch = text.match(/;\s*(?:total\s+)?filament\s+used\s*\[g\]\s*=\s*([\d.]+)/i)
  if (gMatch) pesoG = Number(parseFloat(gMatch[1]).toFixed(2))

  // 4. Tempo estimado
  let tempoHoras = 0
  let tempoMinutos = 0
  const tNorm = text.match(/;\s*estimated printing time \(normal mode\)\s*=\s*(.+)/i)
  if (tNorm) {
    const parsed = parseTempoEstimadoTexto(tNorm[1])
    if (parsed) {
      tempoHoras = parsed.h
      tempoMinutos = parsed.m
    }
  } else {
    const tSec = text.match(/;\s*TIME:(\d+)/)
    if (tSec) {
      const totalMin = Math.round(parseInt(tSec[1], 10) / 60)
      tempoHoras = Math.floor(totalMin / 60)
      tempoMinutos = totalMin % 60
    } else {
      const fromName = extrairTempoDoNome(file.name)
      if (fromName) {
        tempoHoras = fromName.h
        tempoMinutos = fromName.m
      }
    }
  }

  // 5. Infill (%)
  let infillPct: number | null = null
  const infMatch = text.match(/;\s*(?:sparse_infill_density|fill_density)\s*=\s*([\d.]+)/i)
  if (infMatch) infillPct = Math.round(parseFloat(infMatch[1]))

  // 6. Impressora
  let impressora: string | null = null
  const prtMatch = text.match(/;\s*(?:printer_model|MachineName)\s*[:=]\s*(.+)/i)
  if (prtMatch) {
    const raw = prtMatch[1].trim().replace(/^"|"$/g, '')
    if (raw) impressora = raw
  }
  if (!impressora) impressora = extrairImpressoraDoNome(file.name)

  // 7. Data real do fatiamento (cabeçalho interno do fatiador → imune a cópia de pasta!)
  let dataGeracao: string | null = null
  let dataOrigem: 'cabecalho' | 'arquivo' = 'arquivo'
  const dateIsoMatch = text.match(/(?:on|date\s*[:=])\s*(\d{4})[-/](\d{2})[-/](\d{2})/i)
  if (dateIsoMatch) {
    dataGeracao = `${dateIsoMatch[1]}-${dateIsoMatch[2]}-${dateIsoMatch[3]}`
    dataOrigem = 'cabecalho'
  } else {
    const dateBrMatch = text.match(/(?:on|date\s*[:=])\s*(\d{2})[-/](\d{2})[-/](\d{4})/i)
    if (dateBrMatch) {
      dataGeracao = `${dateBrMatch[3]}-${dateBrMatch[2]}-${dateBrMatch[1]}`
      dataOrigem = 'cabecalho'
    }
  }
  if (!dataGeracao && file.lastModified) {
    const d = new Date(file.lastModified)
    if (!isNaN(d.getTime())) {
      const yyyy = d.getFullYear()
      const mm = String(d.getMonth() + 1).padStart(2, '0')
      const dd = String(d.getDate()).padStart(2, '0')
      dataGeracao = `${yyyy}-${mm}-${dd}`
    }
  }

  return {
    arquivo: file.name,
    nomePeca: limparNomePeca(file.name),
    tamanhoBytes: file.size,
    impressora,
    material,
    comprimentoM,
    pesoG,
    tempoHoras,
    tempoMinutos,
    infillPct,
    dataGeracao,
    dataOrigem,
  }
}
