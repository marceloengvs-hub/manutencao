/**
 * ============================================================================
 * IPElab Portal — Apps Script para "planilha de controle de serviço" (Aba 2026)
 * ============================================================================
 *
 * COMO CONFIGURAR:
 * 1. Abra a planilha online "planilha de controle de serviço".
 * 2. Vá em: Extensões → Apps Script.
 * 3. Cole este código inteiro e coloque o seu WEBHOOK_TOKEN na linha 19.
 * 4. Salve (Ctrl+S) e recarregue a planilha (F5).
 * 5. No menu "IPElab Controle" lá no topo:
 *    - Rode 1 vez "Importar Controle (2026) → Portal" para trazer os Status reais,
 *      metragem, tempo e valores históricos de Impressão 3D FDM.
 *    - Sempre que fizer novos orçamentos no Portal, use "Atualizar Controle ← Portal"
 *      (ou crie um acionador por tempo a cada 15 min chamando "atualizarControleDoPortal").
 */

// ==================== CONFIGURAÇÃO ====================
const SUPABASE_URL = 'https://liyvnkjstmdvawyutqvg.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImxpeXZua2pzdG1kdmF3eXV0cXZnIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODgyNjUzNTUsImV4cCI6MjEwMzg0MTM1NX0.YDWXsnNvj3iVBeNKzIk3H2IMYV__IesBCF3d4jiM2VI';
const WEBHOOK_TOKEN = 'COLE_O_TOKEN_DO_PORTAL_AQUI'; // Mesmo token da aba "Parâmetros & Materiais"
const ABA_CONTROLE = '2026';
// ======================================================

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('IPElab Controle')
    .addItem('Importar Controle (2026) → Portal (Status, Metragem, Tempo)', 'importarControleParaPortal')
    .addItem('Atualizar Controle (2026) ← Portal (Trazer Orçamentos)', 'atualizarControleDoPortal')
    .addSeparator()
    .addItem('Sincronização Completa (Controle ↔ Portal)', 'sincronizarControleBidirecional')
    .addToUi();
}

/**
 * Converte Status da planilha de controle ("Entregue", "Não iniciada", "Em execução", etc.) → código do Portal
 */
function mapearStatusControleParaPortal(texto) {
  const s = String(texto || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  if (!s || s.indexOf('nao iniciad') !== -1) return 'nova';
  if (s.indexOf('entregue') !== -1 || s.indexOf('concluid') !== -1 || s.indexOf('finalizad') !== -1) return 'concluido';
  if (s.indexOf('para retirada') !== -1 || s.indexOf('aprovado') !== -1) return 'aprovado';
  if (s.indexOf('execucao') !== -1 || s.indexOf('producao') !== -1 || s.indexOf('imprimindo') !== -1) return 'em_producao';
  if (s.indexOf('orcamento enviado') !== -1 || s.indexOf('aguardando') !== -1) return 'aguardando_aprovacao';
  if (s.indexOf('analise') !== -1 || s.indexOf('orcamento') !== -1) return 'em_orcamento';
  if (s.indexOf('nao realizad') !== -1 || s.indexOf('bloquead') !== -1 || s.indexOf('cancelad') !== -1) return 'cancelado';
  return 'nova';
}

function mapearStatusPortalParaControle(status) {
  const mapa = {
    nova: 'Não iniciada',
    em_orcamento: 'Em analise de arquivo',
    aguardando_aprovacao: 'orçamento enviado',
    aprovado: 'Para retirada',
    em_producao: 'Em execução',
    concluido: 'Entregue',
    cancelado: 'não realizado',
  };
  return mapa[status] || 'Não iniciada';
}

/**
 * Faz parse flexível de textos de tempo como "40 horas", "35 minutos", "1h30min", "6hs", "2 h"
 * Também trata células de duração do Google Sheets (Date com ano 1899)
 */
function parseTempoHoras(raw) {
  if (raw == null || raw === '') return 0;
  if (raw instanceof Date) {
    if (raw.getFullYear() < 1910) {
      return Number((raw.getHours() + raw.getMinutes() / 60).toFixed(4));
    }
    return 0;
  }
  if (typeof raw === 'number') {
    if (!isFinite(raw) || raw < 0 || raw > 5000) return 0;
    return Number(raw.toFixed(4));
  }
  const s = String(raw).trim().toLowerCase().replace(',', '.');
  if (!s || s === 'na' || s === 'n.a' || s === 'n.a.') return 0;

  let horas = 0;
  const mHM = s.match(/(\d+(?:\.\d+)?)\s*h(?:oras?|s)?\s*(\d+)?\s*(?:m(?:in)?)?/);
  if (mHM) {
    horas += parseFloat(mHM[1]) || 0;
    if (mHM[2]) horas += (parseFloat(mHM[2]) || 0) / 60;
    return horas > 0 && horas <= 5000 ? Number(horas.toFixed(4)) : 0;
  }
  const mMin = s.match(/(\d+(?:\.\d+)?)\s*m(?:in(?:utos?)?)?/);
  if (mMin) {
    const h = (parseFloat(mMin[1]) || 0) / 60;
    return h > 0 && h <= 5000 ? Number(h.toFixed(4)) : 0;
  }
  const num = parseFloat(s);
  return !isNaN(num) && num >= 0 && num <= 5000 ? Number(num.toFixed(4)) : 0;
}

/**
 * Faz parse flexível de metragem como "157,10 mt", "5,74 mts", "0,3 metros", "25.4"
 */
function parseMetragemMetros(raw) {
  if (raw == null || raw === '' || raw instanceof Date) return 0;
  if (typeof raw === 'number') {
    if (!isFinite(raw) || raw < 0 || raw > 100000) return 0;
    return Number(raw.toFixed(3));
  }
  const s = String(raw)
    .trim()
    .toLowerCase()
    .replace(/\.(?=\d{3}(?:,|$))/g, '')
    .replace(',', '.');
  if (!s || s.indexOf('ml') !== -1 || s === 'na' || s === 'n.a') return 0;
  const match = s.match(/(\d+(?:\.\d+)?)/);
  if (!match) return 0;
  let val = parseFloat(match[1]);
  if (isNaN(val) || val < 0) return 0;
  if (s.indexOf('mm') !== -1) val = val / 1000;
  else if (s.indexOf('cm') !== -1) val = val / 100;
  if (val > 100000) return 0; // protege contra códigos/telefones digitados na célula
  return Number(val.toFixed(3));
}

/**
 * Faz parse flexível de valor em R$ como "R$ 250,00", "91.75", 120
 */
function parseValorReais(raw) {
  if (raw == null || raw === '' || raw instanceof Date) return 0;
  if (typeof raw === 'number') {
    if (!isFinite(raw) || raw < 0 || raw > 1000000) return 0;
    return Number(raw.toFixed(2));
  }
  const s = String(raw)
    .replace(/R\$/gi, '')
    .replace(/\s+/g, '')
    .replace(/\.(?=\d{3}(?:,|$))/g, '')
    .replace(',', '.');
  const match = s.match(/\d+(?:\.\d+)?/);
  if (!match) return 0;
  const val = parseFloat(match[0]);
  if (isNaN(val) || val < 0 || val > 1000000) return 0;
  return Number(val.toFixed(2));
}

function extrairDataIsoControle(raw) {
  if (raw instanceof Date && !isNaN(raw.getTime())) return raw.toISOString();
  if (typeof raw === 'string' && raw.trim()) {
    const d = new Date(raw);
    if (!isNaN(d.getTime())) return d.toISOString();
  }
  return new Date().toISOString();
}

function formatarHorasControle(horasDec) {
  const total = Number(horasDec) || 0;
  const h = Math.floor(total);
  const m = Math.round((total - h) * 60);
  if (h > 0 && m > 0) return h + 'h ' + m + 'min';
  if (h > 0) return h + 'h';
  return m + ' min';
}

function chamarRpcControle(nomeRpc, payload) {
  const url = SUPABASE_URL.replace(/\/$/, '') + '/rest/v1/rpc/' + nomeRpc;
  const response = UrlFetchApp.fetch(url, {
    method: 'post',
    contentType: 'application/json',
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: 'Bearer ' + SUPABASE_ANON_KEY,
    },
    payload: JSON.stringify(payload),
    muteHttpExceptions: true,
  });
  const code = response.getResponseCode();
  const body = response.getContentText();
  if (code < 200 || code >= 300) {
    throw new Error('Erro HTTP ' + code + ': ' + body);
  }
  return JSON.parse(body);
}

function obterUiSeguro(silencioso) {
  if (silencioso) return null;
  try {
    return SpreadsheetApp.getUi();
  } catch (e) {
    return null;
  }
}

/**
 * DIREÇÃO 1: Controle (Aba 2026 — Impressão 3D FDM) → Portal
 */
function importarControleParaPortal(silencioso) {
  const ui = obterUiSeguro(silencioso);
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(ABA_CONTROLE);
  if (!sheet) {
    if (ui) ui.alert('Aba "' + ABA_CONTROLE + '" não encontrada.');
    return null;
  }

  const lastRow = sheet.getLastRow();
  if (lastRow <= 1) return null;

  const numCols = Math.max(sheet.getLastColumn(), 20);
  const values = sheet.getRange(2, 1, lastRow - 1, numCols).getValues();
  const registros = [];

  // Colunas da aba 2026:
  // A(0)=nome_projeto, B(1)=tipo_servico, C(2)=cliente/email, D(3)=prioridade, E(4)=TIPO(NORMAL/PESQUISA),
  // F(5)=Status, G(6)=Data inicio, H(7)=Data termino, I(8)=tempo, J(9)=metragem, K(10)=material,
  // M(12)=qtd_pecas, N(13)=valor, O(14)=link, P(15)=tecnico, Q(16)=obs, R(17)=maquina
  for (let i = 0; i < values.length; i++) {
    const r = values[i];
    const nomeProjeto = String(r[0] || '').trim();
    const tipoServico = String(r[1] || '')
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
    if (!nomeProjeto) continue;
    const ehFdm =
      tipoServico.indexOf('fdm') !== -1 ||
      (tipoServico.indexOf('3d') !== -1 &&
        tipoServico.indexOf('resina') === -1 &&
        tipoServico.indexOf('sla') === -1 &&
        tipoServico.indexOf('scanner') === -1 &&
        tipoServico.indexOf('caneta') === -1);
    if (!ehFdm) continue; // Foca apenas em impressão 3D FDM

    const clienteRaw = String(r[2] || '').trim();
    const email = clienteRaw.indexOf('@') !== -1 ? clienteRaw : '';
    const tipoPerfil = String(r[4] || '').trim().toUpperCase();
    const statusPortal = mapearStatusControleParaPortal(r[5]);
    const dataInicioIso = extrairDataIsoControle(r[6]);
    const tempoHoras = parseTempoHoras(r[8]);
    const metragemM = parseMetragemMetros(r[9]);
    const material = String(r[10] || '').trim();
    const qtdPecas = String(r[12] || '').trim();
    const valorServico = parseValorReais(r[13]);
    const linkArquivos = String(r[14] || '').trim();
    const tecnico = String(r[15] || '').trim();
    const obs = String(r[16] || '').trim();
    const maquina = String(r[17] || '').trim();

    const obsParts = [];
    if (tecnico) obsParts.push('Técnico: ' + tecnico);
    if (maquina) obsParts.push('Máquina: ' + maquina);
    if (obs) obsParts.push(obs);

    registros.push({
      controle_chave: 'controle_' + ABA_CONTROLE + '|row_' + (i + 2) + '|' + nomeProjeto.toLowerCase().slice(0, 50),
      nome_projeto: nomeProjeto,
      cliente: clienteRaw,
      email: email,
      eh_pesquisa: tipoPerfil.indexOf('PESQUISA') !== -1,
      status: statusPortal,
      data_inicio: dataInicioIso,
      tempo_horas_decimal: tempoHoras,
      metragem_m: metragemM,
      material: material,
      quantidade_pecas: qtdPecas,
      valor_servico: valorServico,
      link_arquivos: linkArquivos,
      tecnico_responsavel: tecnico,
      maquina: maquina,
      obs_resumo: obsParts.join(' | '),
    });
  }

  const BATCH = 40;
  let solAtu = 0, solCri = 0, orcCri = 0, orcAtu = 0;

  try {
    for (let i = 0; i < registros.length; i += BATCH) {
      const res = chamarRpcControle('sincronizar_controle_servico', {
        p_token: WEBHOOK_TOKEN,
        p_registros: registros.slice(i, i + BATCH),
      });
      solAtu += res.solicitacoes_atualizadas || 0;
      solCri += res.solicitacoes_criadas || 0;
      orcCri += res.orcamentos_criados || 0;
      orcAtu += res.orcamentos_atualizados || 0;
    }

    const resumo = { totalFdm: registros.length, solAtu, solCri, orcCri, orcAtu };
    if (ui) {
      ui.alert(
        'Importação Controle (2026) → Portal concluída!\n\n' +
          '• Serviços 3D FDM lidos: ' + resumo.totalFdm + '\n' +
          '• Solicitações cruzadas e atualizadas: ' + resumo.solAtu + '\n' +
          '• Novas solicitações criadas (avulsas): ' + resumo.solCri + '\n' +
          '• Orçamentos históricos criados: ' + resumo.orcCri + '\n' +
          '• Orçamentos atualizados: ' + resumo.orcAtu
      );
    }
    return resumo;
  } catch (err) {
    if (ui) ui.alert('Erro ao importar Controle → Portal:\n' + err.message);
    else throw err;
  }
}

/**
 * DIREÇÃO 2: Portal → Controle (Aba 2026) — atualiza linhas existentes e adiciona novos orçamentos FDM do Portal
 */
function atualizarControleDoPortal(silencioso) {
  const ui = obterUiSeguro(silencioso);
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(ABA_CONTROLE);
  if (!sheet) {
    if (ui) ui.alert('Aba "' + ABA_CONTROLE + '" não encontrada.');
    return null;
  }

  try {
    const orcsPortal = chamarRpcControle('exportar_orcamentos_para_controle', {
      p_token: WEBHOOK_TOKEN,
    });
    if (!orcsPortal || !orcsPortal.length) {
      if (ui) ui.alert('Nenhum orçamento FDM encontrado no Portal.');
      return { atualizados: 0, adicionados: 0 };
    }

    const lastRow = sheet.getLastRow();
    const numCols = Math.max(sheet.getLastColumn(), 20);
    const values = lastRow > 1 ? sheet.getRange(2, 1, lastRow - 1, numCols).getValues() : [];

    // Índice das linhas existentes (por link, por email+projeto ou por nº orçamento nas obs)
    const indexPorLink = {};
    const indexPorEmailProj = {};
    const indexPorNumOrc = {};

    for (let i = 0; i < values.length; i++) {
      const r = values[i];
      const rowNum = i + 2;
      const proj = String(r[0] || '').trim().toLowerCase();
      const cli = String(r[2] || '').trim().toLowerCase();
      const link = String(r[14] || '').trim();
      const obs = String(r[16] || '');
      if (link && link.indexOf('http') === 0) indexPorLink[link] = rowNum;
      if (cli && proj) indexPorEmailProj[cli + '|' + proj] = rowNum;
      const mOrc = obs.match(/ORC-\d{4}-\d{4}/);
      if (mOrc) indexPorNumOrc[mOrc[0]] = rowNum;
    }

    let atualizados = 0;
    let adicionados = 0;

    for (let k = 0; k < orcsPortal.length; k++) {
      const o = orcsPortal[k];
      const numOrc = o.numero_orcamento || '';
      const projKey = String(o.nome_projeto || '').trim().toLowerCase();
      const emailKey = String(o.solicitante_email || o.solicitante_nome || '').trim().toLowerCase();
      const linkKey = String(o.link_arquivos || '').trim();

      const rowMatch =
        (numOrc && indexPorNumOrc[numOrc]) ||
        (linkKey && indexPorLink[linkKey]) ||
        (emailKey && projKey && indexPorEmailProj[emailKey + '|' + projKey]) ||
        null;

      const statusControle = mapearStatusPortalParaControle(o.status_solicitacao);
      const tempoFmt = formatarHorasControle(o.tempo_total_horas);
      const metragemFmt = o.metragem_total_m > 0 ? String(o.metragem_total_m).replace('.', ',') + ' m' : '';
      const valorFinal = Number(o.valor_final) || 0;

      if (rowMatch) {
        const matResumo = String(o.material_resumo || '').trim();
        const maqResumo = String(o.maquina_resumo || '').trim();
        const matGenerico = !matResumo || matResumo.toLowerCase() === 'filamento';
        const maqGenerica =
          !maqResumo ||
          maqResumo.toLowerCase() === 'impressora 3d fdm' ||
          maqResumo.toLowerCase() === 'impressora 3d';

        sheet.getRange(rowMatch, 6).setValue(statusControle); // F: Status
        if (o.tempo_total_horas > 0) sheet.getRange(rowMatch, 9).setValue(tempoFmt); // I: Tempo
        if (metragemFmt) sheet.getRange(rowMatch, 10).setValue(metragemFmt); // J: Metragem
        if (!matGenerico) sheet.getRange(rowMatch, 11).setValue(matResumo); // K: Material (nunca sobrescreve com genérico)
        if (valorFinal > 0) sheet.getRange(rowMatch, 14).setValue(valorFinal).setNumberFormat('R$ #,##0.00'); // N: Valor
        if (o.tecnico_responsavel) sheet.getRange(rowMatch, 16).setValue(o.tecnico_responsavel); // P: Técnico Responsável
        if (!maqGenerica) sheet.getRange(rowMatch, 18).setValue(maqResumo); // R: Máquina (nunca sobrescreve com genérico)
        atualizados++;
      } else {
        // Novo orçamento criado no Portal (ex: Presencial/WhatsApp ou novo pedido) → adiciona na aba 2026
        const novaLinha = new Array(20).fill('');
        novaLinha[0] = o.nome_projeto || 'Impressão 3D';
        novaLinha[1] = 'impressão 3D FDM';
        novaLinha[2] = o.solicitante_email || o.solicitante_nome || '';
        novaLinha[3] = 'NORMAL';
        novaLinha[4] = o.eh_pesquisa ? 'PESQUISA' : 'NORMAL';
        novaLinha[5] = statusControle;
        novaLinha[6] = o.data_solicitacao ? new Date(o.data_solicitacao + 'T12:00:00') : new Date();
        novaLinha[8] = tempoFmt;
        novaLinha[9] = metragemFmt;
        novaLinha[10] = o.material_resumo || '';
        novaLinha[12] = o.qtd_pecas_total || 1;
        novaLinha[13] = valorFinal;
        novaLinha[14] = linkKey;
        novaLinha[15] = o.tecnico_responsavel || '';
        novaLinha[16] = '[' + numOrc + '] ' + (o.observacoes || '');
        novaLinha[17] = o.maquina_resumo || '';

        sheet.appendRow(novaLinha);
        const addedRow = sheet.getLastRow();
        sheet.getRange(addedRow, 14).setNumberFormat('R$ #,##0.00');
        adicionados++;
      }
    }

    if (ui) {
      ui.alert(
        'Atualização Controle (2026) ← Portal concluída!\n\n' +
          '• Linhas existentes atualizadas: ' + atualizados + '\n' +
          '• Novos orçamentos adicionados na aba 2026: ' + adicionados
      );
    }
    return { atualizados, adicionados };
  } catch (err) {
    if (ui) ui.alert('Erro ao atualizar Controle ← Portal:\n' + err.message);
    else throw err;
  }
}

function sincronizarControleBidirecional() {
  const ui = obterUiSeguro(false);
  try {
    const r1 = importarControleParaPortal(true) || { solAtu: 0, solCri: 0, orcCri: 0, orcAtu: 0 };
    const r2 = atualizarControleDoPortal(true) || { atualizados: 0, adicionados: 0 };
    if (ui) {
      ui.alert(
        'Sincronização Controle (2026) ↔ Portal concluída!\n\n' +
          '• Controle → Portal: ' + r1.solAtu + ' atualizadas, ' + r1.solCri + ' criadas, ' + r1.orcCri + ' orçamentos importados, ' + (r1.orcAtu || 0) + ' atualizados\n' +
          '• Portal → Controle: ' + r2.atualizados + ' atualizadas, ' + r2.adicionados + ' novas linhas adicionadas'
      );
    }
  } catch (err) {
    if (ui) ui.alert('Erro na sincronização:\n' + err.message);
    else throw err;
  }
}

/**
 * Use ESTA função no Acionador por tempo (ex: a cada 15 minutos).
 * Ela roda silenciosamente nas duas direções (Planilha → Portal e Portal → Planilha)
 * sem chamar SpreadsheetApp.getUi().
 */
function sincronizarAutomatico() {
  const r1 = importarControleParaPortal(true) || { solAtu: 0, solCri: 0, orcCri: 0, orcAtu: 0 };
  const r2 = atualizarControleDoPortal(true) || { atualizados: 0, adicionados: 0 };
  Logger.log(
    'Sync automático OK | Controle→Portal: ' +
      JSON.stringify(r1) +
      ' | Portal→Controle: ' +
      JSON.stringify(r2)
  );
}
