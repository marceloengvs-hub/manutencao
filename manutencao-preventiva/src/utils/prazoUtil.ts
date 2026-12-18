import { addDays, differenceInCalendarDays, format, startOfDay } from 'date-fns'

/**
 * Calcula a data da Páscoa (algoritmo gregoriano de Meeus/Jones/Butcher)
 */
function calcularPascoa(ano: number): Date {
  const a = ano % 19
  const b = Math.floor(ano / 100)
  const c = ano % 100
  const d = Math.floor(b / 4)
  const e = b % 4
  const f = Math.floor((b + 8) / 25)
  const g = Math.floor((b - f + 1) / 3)
  const h = (19 * a + b - d - g + 15) % 30
  const i = Math.floor(c / 4)
  const k = c % 4
  const l = (32 + 2 * e + 2 * i - h - k) % 7
  const m = Math.floor((a + 11 * h + 22 * l) / 451)
  const mes = Math.floor((h + l - 7 * m + 114) / 31) // 3 = março, 4 = abril
  const dia = ((h + l - 7 * m + 114) % 31) + 1
  return new Date(ano, mes - 1, dia)
}

/**
 * Retorna mapa 'yyyy-MM-dd' -> Nome do feriado (Nacionais + Goiânia/GO)
 */
export function obterFeriadosAno(ano: number): Map<string, string> {
  const feriados = new Map<string, string>()

  // Feriados Nacionais Fixos
  feriados.set(`${ano}-01-01`, 'Confraternização Universal')
  feriados.set(`${ano}-04-21`, 'Tiradentes')
  feriados.set(`${ano}-05-01`, 'Dia do Trabalho')
  feriados.set(`${ano}-09-07`, 'Independência do Brasil')
  feriados.set(`${ano}-10-12`, 'Nossa Senhora Aparecida')
  feriados.set(`${ano}-11-02`, 'Finados')
  feriados.set(`${ano}-11-15`, 'Proclamação da República')
  feriados.set(`${ano}-11-20`, 'Dia da Consciência Negra')
  feriados.set(`${ano}-12-25`, 'Natal')

  // Feriados Municipais Goiânia / GO (UFG / IPElab)
  feriados.set(`${ano}-05-24`, 'Nossa Senhora Auxiliadora (Goiânia)')
  feriados.set(`${ano}-10-24`, 'Aniversário de Goiânia')

  // Feriados Móveis (Páscoa)
  const pascoa = calcularPascoa(ano)
  feriados.set(format(addDays(pascoa, -48), 'yyyy-MM-dd'), 'Carnaval (Segunda)')
  feriados.set(format(addDays(pascoa, -47), 'yyyy-MM-dd'), 'Carnaval (Terça)')
  feriados.set(format(addDays(pascoa, -2), 'yyyy-MM-dd'), 'Sexta-Feira Santa')
  feriados.set(format(addDays(pascoa, 60), 'yyyy-MM-dd'), 'Corpus Christi')

  return feriados
}

export function parseDateLocal(input: string | Date | null | undefined): Date {
  if (!input) return startOfDay(new Date())
  if (input instanceof Date) return startOfDay(input)
  // Se vier 'yyyy-MM-dd' puro, evita shift de fuso horário UTC
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(input.trim())
  if (match) {
    return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  }
  const d = new Date(input)
  return isNaN(d.getTime()) ? startOfDay(new Date()) : startOfDay(d)
}

export interface ResultadoPrazo {
  dataSolicitacao: Date
  dataSolicitacaoISO: string
  dataPrevista: Date
  dataPrevistaISO: string
  foiAjustado: boolean
  motivoAjuste: string | null
}

/**
 * Soma +5 dias corridos à data da solicitação; se cair em final de semana ou feriado,
 * avança automaticamente para o próximo dia útil.
 */
export function calcularPrazoPrevisto(
  dataSolicitacaoInput: string | Date | null | undefined,
  dias = 5
): ResultadoPrazo {
  const base = parseDateLocal(dataSolicitacaoInput)
  let alvo = addDays(base, dias)
  const motivos: string[] = []

  const feriadosCache = new Map<number, Map<string, string>>()
  const getFeriado = (d: Date) => {
    const ano = d.getFullYear()
    if (!feriadosCache.has(ano)) feriadosCache.set(ano, obterFeriadosAno(ano))
    return feriadosCache.get(ano)!.get(format(d, 'yyyy-MM-dd')) || null
  }

  // Avança enquanto cair em sábado (6), domingo (0) ou feriado
  for (let guard = 0; guard < 15; guard++) {
    const dow = alvo.getDay()
    const feriado = getFeriado(alvo)
    if (dow === 6) {
      if (!motivos.includes('fim de semana')) motivos.push('fim de semana')
      alvo = addDays(alvo, 1)
    } else if (dow === 0) {
      if (!motivos.includes('fim de semana')) motivos.push('fim de semana')
      alvo = addDays(alvo, 1)
    } else if (feriado) {
      motivos.push(`feriado (${feriado})`)
      alvo = addDays(alvo, 1)
    } else {
      break
    }
  }

  return {
    dataSolicitacao: base,
    dataSolicitacaoISO: format(base, 'yyyy-MM-dd'),
    dataPrevista: alvo,
    dataPrevistaISO: format(alvo, 'yyyy-MM-dd'),
    foiAjustado: motivos.length > 0,
    motivoAjuste: motivos.length > 0 ? `Ajustado para próximo dia útil (${motivos.join(', ')})` : null,
  }
}

export interface ContadorPrazo {
  diasRestantes: number
  label: string
  badgeCls: string
  encerrado: boolean
}

/**
 * Contador de dias até a data prevista de entrega/resposta
 */
export function calcularContadorPrazo(
  dataPrevistaInput: string | Date | null | undefined,
  status?: string
): ContadorPrazo {
  if (status === 'concluido') {
    return {
      diasRestantes: 0,
      label: 'Concluído',
      badgeCls: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
      encerrado: true,
    }
  }
  if (status === 'cancelado' || status === 'recusado') {
    return {
      diasRestantes: 0,
      label: 'Encerrado',
      badgeCls: 'bg-zinc-500/15 text-zinc-400 border-zinc-500/30',
      encerrado: true,
    }
  }

  const hoje = startOfDay(new Date())
  const prevista = parseDateLocal(dataPrevistaInput)
  const diff = differenceInCalendarDays(prevista, hoje)

  if (diff > 1) {
    return {
      diasRestantes: diff,
      label: `Faltam ${diff} dias`,
      badgeCls: 'bg-blue-500/15 text-blue-300 border-blue-500/30',
      encerrado: false,
    }
  }
  if (diff === 1) {
    return {
      diasRestantes: 1,
      label: 'Vence amanhã (1 dia)',
      badgeCls: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
      encerrado: false,
    }
  }
  if (diff === 0) {
    return {
      diasRestantes: 0,
      label: 'Vence hoje',
      badgeCls: 'bg-orange-500/20 text-orange-300 border-orange-500/40',
      encerrado: false,
    }
  }
  const atraso = Math.abs(diff)
  return {
    diasRestantes: diff,
    label: atraso === 1 ? 'Atrasado há 1 dia' : `Atrasado há ${atraso} dias`,
    badgeCls: 'bg-rose-500/20 text-rose-300 border-rose-500/40',
    encerrado: false,
  }
}
