/**
 * ============================================================================
 * IPElab Portal — Integração Bidirecional Google Forms / Sheets ↔ Supabase
 * ============================================================================
 *
 * RECURSOS:
 * 1. Planilha → Portal: envia novos pedidos e sincroniza a coluna "Status".
 * 2. Portal → Planilha: traz de volta Status, Nº Orçamento, Valor Final e
 *    Previsão de Entrega gerados no Portal (colunas a partir de AA, sem mexer em A..Z).
 * 3. Automático: gatilho onFormSubmit envia novos pedidos do Google Forms na hora.
 *    (Opcional: crie também um acionador por tempo a cada 15 min para
 *     "atualizarPlanilhaDoPortal" manter a planilha sempre espelhada!)
 */

// ==================== CONFIGURAÇÃO ====================
const SUPABASE_URL = 'https://liyvnkjstmdvawyutqvg.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImxpeXZua2pzdG1kdmF3eXV0cXZnIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODgyNjUzNTUsImV4cCI6MjEwMzg0MTM1NX0.YDWXsnNvj3iVBeNKzIk3H2IMYV__IesBCF3d4jiM2VI';
const WEBHOOK_TOKEN = 'COLE_O_TOKEN_DO_PORTAL_AQUI'; // Copie na aba "Parâmetros & Materiais" do Portal
const ABA_RESPOSTAS = 'Respostas ao formulário 1';
const TIPO_SERVICO = 'impressao_3d';
// ======================================================

// Nomes das colunas de acompanhamento criadas automaticamente após a coluna Z
const COL_TITULOS = {
  STATUS: 'Status',
  NUM_ORCAMENTO: 'Nº Orçamento',
  VALOR_FINAL: 'Valor Final',
  PREVISAO: 'Previsão Entrega',
  SINCRONIZADO_EM: 'Sincronizado em',
};

const STATUS_PORTAL_PARA_PLANILHA = {
  nova: 'Nova',
  em_orcamento: 'Em Orçamento',
  aguardando_aprovacao: 'Aguardando Aprovação',
  aprovado: 'Aprovado',
  em_producao: 'Em Produção',
  concluido: 'Concluído',
  cancelado: 'Cancelado',
};

/**
 * Converte o texto da coluna "Status" da planilha ("De → Para") para o código do Portal
 */
function normalizarStatusParaPortal(texto) {
  if (!texto) return null;
  const s = String(texto)
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  if (!s) return null;
  if (
    s === 'nova' ||
    s === 'novo' ||
    s === 'pendente' ||
    s.indexOf('nao iniciad') !== -1 ||
    s.indexOf('a iniciar') !== -1
  ) return 'nova';
  if (s.indexOf('orcamento') !== -1 || s === 'orcando' || s === 'orcado') return 'em_orcamento';
  if (s.indexOf('aguardando') !== -1 || s.indexOf('enviado') !== -1) return 'aguardando_aprovacao';
  if (s.indexOf('aprovado') !== -1 && s.indexOf('nao') === -1) return 'aprovado';
  if (
    s.indexOf('producao') !== -1 ||
    s.indexOf('imprimindo') !== -1 ||
    s.indexOf('impressao') !== -1 ||
    s.indexOf('andamento') !== -1 ||
    s.indexOf('iniciad') !== -1
  ) return 'em_producao';
  if (
    s.indexOf('concluid') !== -1 ||
    s.indexOf('finalizad') !== -1 ||
    s.indexOf('entregue') !== -1 ||
    s.indexOf('impresso') !== -1 ||
    s.indexOf('feito') !== -1
  ) return 'concluido';
  if (
    s.indexOf('cancelad') !== -1 ||
    s.indexOf('recusad') !== -1 ||
    s.indexOf('reprovad') !== -1 ||
    s.indexOf('nao aprovad') !== -1 ||
    s.indexOf('desist') !== -1
  ) return 'cancelado';
  return null;
}

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('IPElab Portal')
    .addItem('Sincronizar Planilha → Portal (Novos + Status)', 'sincronizarHistorico')
    .addItem('Atualizar Planilha ← Portal (Trazer Orçamentos)', 'atualizarPlanilhaDoPortal')
    .addSeparator()
    .addItem('Sincronização Completa (Planilha ↔ Portal)', 'sincronizarBidirecional')
    .addSeparator()
    .addItem('Testar Conexão com Supabase', 'testarConexao')
    .addToUi();
}

/**
 * Localiza ou cria automaticamente as colunas de acompanhamento após a coluna Z (26)
 * Retorna mapa com índices 1-based das colunas
 */
function garantirColunasAcompanhamento(sheet) {
  const lastCol = Math.max(sheet.getLastColumn(), 26);
  const headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map((h) => String(h || '').trim());

  const findOrCreate = (titulo) => {
    const idx = headers.findIndex((h) => h.toLowerCase() === titulo.toLowerCase());
    if (idx !== -1) return idx + 1;
    headers.push(titulo);
    const novaCol = headers.length;
    sheet.getRange(1, novaCol).setValue(titulo).setFontWeight('bold');
    return novaCol;
  };

  const cols = {
    status: findOrCreate(COL_TITULOS.STATUS),
    numOrcamento: findOrCreate(COL_TITULOS.NUM_ORCAMENTO),
    valorFinal: findOrCreate(COL_TITULOS.VALOR_FINAL),
    previsao: findOrCreate(COL_TITULOS.PREVISAO),
    sincronizadoEm: findOrCreate(COL_TITULOS.SINCRONIZADO_EM),
  };

  // Aplica lista suspensa amigável na coluna Status para evitar erros de digitação
  const lastRow = Math.max(sheet.getLastRow(), 2);
  const rule = SpreadsheetApp.newDataValidation()
    .requireValueInList(Object.values(STATUS_PORTAL_PARA_PLANILHA), true)
    .setAllowInvalid(true)
    .build();
  sheet.getRange(2, cols.status, lastRow - 1, 1).setDataValidation(rule);

  return cols;
}

function gerarOrigemChave(dataIso, email, nomeProjeto) {
  return [
    TIPO_SERVICO,
    dataIso.slice(0, 19),
    email.toLowerCase(),
    nomeProjeto.toLowerCase().slice(0, 80),
  ].join('|');
}

function extrairDataIso(dataRaw) {
  if (dataRaw instanceof Date && !isNaN(dataRaw.getTime())) {
    return dataRaw.toISOString();
  }
  if (typeof dataRaw === 'string' && dataRaw.trim()) {
    const parsed = new Date(dataRaw);
    if (!isNaN(parsed.getTime())) return parsed.toISOString();
  }
  return new Date().toISOString();
}

/**
 * Normaliza uma linha da planilha "Respostas ao formulário 1" (colunas A..Z + Status se houver)
 */
function mapearLinhaParaRegistro(row, statusColIndex1Based) {
  const dataIso = extrairDataIso(row[0]);
  const email = String(row[1] || '').trim();
  const nomeProjeto = String(row[2] || '').trim();
  const autor = String(row[3] || '').trim();
  const tipoDoc = String(row[4] || '').trim();
  const documento = String(row[5] || '').trim();
  const unidade = String(row[6] || '').trim();
  const vinculoInst = String(row[7] || '').trim();
  const vinculoUfg = String(row[8] || '').trim();
  const unidadeAcad = String(row[9] || '').trim();
  const pesquisaStr = String(row[10] || '').trim().toUpperCase();
  const orientador = String(row[11] || '').trim();
  const labVinculado = String(row[12] || '').trim();
  const codigoPesquisa = String(row[13] || '').trim();
  const declaracaoStr = String(row[14] || '').trim().toUpperCase();
  const cidade = String(row[15] || '').trim();
  const tipoOrg = String(row[16] || '').trim();
  const descricao = String(row[17] || '').trim();
  const materialSolicitado = String(row[18] || '').trim();
  const linkArquivos = String(row[19] || '').trim();
  const dimensoes = String(row[20] || '').trim();
  const licenca = String(row[21] || '').trim();
  const divulgacao = String(row[22] || '').trim();
  const quantidade = String(row[23] || '').trim();
  const nomeEmpresa = String(row[25] || '').trim();

  const vinculoPesquisa = pesquisaStr === 'SIM' || pesquisaStr.startsWith('SIM');
  const declaracaoPesquisa = declaracaoStr === 'SIM' || declaracaoStr.startsWith('SIM');
  const matUpper = materialSolicitado.toUpperCase();
  const clienteForneceMaterial =
    matUpper.indexOf('MEU MATERIAL') !== -1 ||
    matUpper.indexOf('PRÓPRIO') !== -1 ||
    matUpper.indexOf('PROPRIO') !== -1 ||
    matUpper.indexOf('SEM FILAMENTO') !== -1;

  const statusBruto = statusColIndex1Based ? row[statusColIndex1Based - 1] : null;
  const statusNormalizado = normalizarStatusParaPortal(statusBruto);

  return {
    origem_chave: gerarOrigemChave(dataIso, email, nomeProjeto),
    tipo_servico: TIPO_SERVICO,
    data_solicitacao: dataIso,
    email: email,
    nome_projeto: nomeProjeto,
    autor: autor,
    tipo_documento: tipoDoc || null,
    documento: documento || null,
    nome_empresa: nomeEmpresa || null,
    unidade: unidade,
    vinculo_instituicao: vinculoInst || null,
    vinculo_ufg: vinculoUfg || null,
    unidade_academica: unidadeAcad || null,
    vinculo_pesquisa: vinculoPesquisa,
    orientador: orientador || null,
    laboratorio_vinculado: labVinculado || null,
    codigo_pesquisa: codigoPesquisa || null,
    declaracao_pesquisa: declaracaoPesquisa,
    cidade: cidade || null,
    tipo_organizacao: tipoOrg || null,
    descricao: descricao || null,
    material_solicitado: materialSolicitado || null,
    cliente_fornece_material: clienteForneceMaterial,
    link_arquivos: linkArquivos || null,
    dimensoes_consideracoes: dimensoes || null,
    quantidade_pecas: quantidade || null,
    licenca: licenca || null,
    autoriza_divulgacao: divulgacao || null,
    status: statusNormalizado || 'nova',
  };
}

function chamarRpcSupabase(nomeRpc, payload) {
  const url = SUPABASE_URL.replace(/\/$/, '') + '/rest/v1/rpc/' + nomeRpc;
  const options = {
    method: 'post',
    contentType: 'application/json',
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: 'Bearer ' + SUPABASE_ANON_KEY,
    },
    payload: JSON.stringify(payload),
    muteHttpExceptions: true,
  };

  const response = UrlFetchApp.fetch(url, options);
  const code = response.getResponseCode();
  const body = response.getContentText();

  if (code < 200 || code >= 300) {
    throw new Error('Erro HTTP ' + code + ': ' + body);
  }
  return JSON.parse(body);
}

/**
 * Gatilho automático: disparado sempre que alguém envia o Google Forms
 */
function onFormSubmit(e) {
  if (!e || !e.range) return;
  const sheet = e.range.getSheet();
  if (sheet.getName() !== ABA_RESPOSTAS) return;

  const rowNum = e.range.getRow();
  if (rowNum <= 1) return;

  const cols = garantirColunasAcompanhamento(sheet);
  const numCols = Math.max(sheet.getLastColumn(), cols.sincronizadoEm);
  const row = sheet.getRange(rowNum, 1, 1, numCols).getValues()[0];
  if (!row[1] && !row[2] && !row[3]) return;

  const registro = mapearLinhaParaRegistro(row, cols.status);
  chamarRpcSupabase('ingestar_solicitacao_forms', {
    p_token: WEBHOOK_TOKEN,
    p_registros: [registro],
    p_atualizar_status: false,
  });

  if (!row[cols.status - 1]) {
    sheet.getRange(rowNum, cols.status).setValue('Nova');
  }
}

/**
 * DIREÇÃO 1: Planilha → Portal (envia novos pedidos e atualiza Status da coluna "Status")
 */
function sincronizarHistorico(silencioso) {
  const ui = silencioso ? null : SpreadsheetApp.getUi();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(ABA_RESPOSTAS);

  if (!sheet) {
    if (ui) ui.alert('Aba "' + ABA_RESPOSTAS + '" não encontrada.');
    return null;
  }

  const cols = garantirColunasAcompanhamento(sheet);
  const lastRow = sheet.getLastRow();
  if (lastRow <= 1) {
    if (ui) ui.alert('Nenhum registro encontrado para sincronizar.');
    return null;
  }

  const numCols = Math.max(sheet.getLastColumn(), cols.sincronizadoEm);
  const values = sheet.getRange(2, 1, lastRow - 1, numCols).getValues();
  const registros = [];
  for (let i = 0; i < values.length; i++) {
    const r = values[i];
    if (!r[1] && !r[2] && !r[3]) continue;
    const reg = mapearLinhaParaRegistro(r, cols.status);
    // Só sobrescreve status se a célula "Status" na planilha estiver preenchida
    if (!String(r[cols.status - 1] || '').trim()) {
      reg.status = null;
    }
    registros.push(reg);
  }

  const BATCH_SIZE = 50;
  let totalInseridos = 0;
  let totalAtualizados = 0;
  let totalIgnorados = 0;

  try {
    for (let i = 0; i < registros.length; i += BATCH_SIZE) {
      const lote = registros.slice(i, i + BATCH_SIZE);
      const res = chamarRpcSupabase('ingestar_solicitacao_forms', {
        p_token: WEBHOOK_TOKEN,
        p_registros: lote,
        p_atualizar_status: true,
      });
      totalInseridos += res.inseridos || 0;
      totalAtualizados += res.atualizados || 0;
      totalIgnorados += res.ignorados || 0;
    }

    const resumo = { total: registros.length, inseridos: totalInseridos, atualizados: totalAtualizados, ignorados: totalIgnorados };
    if (ui) {
      ui.alert(
        'Sincronização Planilha → Portal concluída!\n\n' +
          '• Total analisado: ' + resumo.total + '\n' +
          '• Novos inseridos: ' + resumo.inseridos + '\n' +
          '• Status atualizados no Portal: ' + resumo.atualizados + '\n' +
          '• Sem alterações: ' + resumo.ignorados
      );
    }
    return resumo;
  } catch (err) {
    if (ui) ui.alert('Erro na sincronização Planilha → Portal:\n' + err.message);
    else throw err;
  }
}

/**
 * DIREÇÃO 2: Portal → Planilha (puxa Status, Nº Orçamento, Valor Final e Previsão de Entrega)
 */
function atualizarPlanilhaDoPortal(silencioso) {
  const ui = silencioso ? null : SpreadsheetApp.getUi();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(ABA_RESPOSTAS);

  if (!sheet) {
    if (ui) ui.alert('Aba "' + ABA_RESPOSTAS + '" não encontrada.');
    return null;
  }

  const cols = garantirColunasAcompanhamento(sheet);
  const lastRow = sheet.getLastRow();
  if (lastRow <= 1) return null;

  try {
    const listaPortal = chamarRpcSupabase('exportar_resumo_orcamentos_forms', {
      p_token: WEBHOOK_TOKEN,
    });

    const mapaPortal = {};
    for (let i = 0; i < listaPortal.length; i++) {
      const item = listaPortal[i];
      if (item.origem_chave) mapaPortal[item.origem_chave] = item;
    }

    const numRows = lastRow - 1;
    const baseValues = sheet.getRange(2, 1, numRows, 4).getValues();
    const statusVals = sheet.getRange(2, cols.status, numRows, 1).getValues();
    const numOrcVals = sheet.getRange(2, cols.numOrcamento, numRows, 1).getValues();
    const valorVals = sheet.getRange(2, cols.valorFinal, numRows, 1).getValues();
    const prevVals = sheet.getRange(2, cols.previsao, numRows, 1).getValues();
    const syncVals = sheet.getRange(2, cols.sincronizadoEm, numRows, 1).getValues();

    let linhasAtualizadas = 0;
    const agoraFmt = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'dd/MM/yyyy HH:mm');

    for (let i = 0; i < numRows; i++) {
      const row = baseValues[i];
      if (!row[1] && !row[2] && !row[3]) continue;

      const chave = gerarOrigemChave(
        extrairDataIso(row[0]),
        String(row[1] || '').trim(),
        String(row[2] || '').trim()
      );
      const dados = mapaPortal[chave];
      if (!dados) continue;

      const labelStatus = STATUS_PORTAL_PARA_PLANILHA[dados.status] || dados.status || 'Nova';
      const numOrc = dados.numero_orcamento || '';
      const valFinal = dados.valor_final != null ? Number(dados.valor_final) : '';
      let prevFmt = '';
      if (dados.data_previsao_entrega) {
        const parts = String(dados.data_previsao_entrega).split('-');
        if (parts.length === 3) prevFmt = parts[2] + '/' + parts[1] + '/' + parts[0];
      }

      const mudou =
        statusVals[i][0] !== labelStatus ||
        numOrcVals[i][0] !== numOrc ||
        valorVals[i][0] !== valFinal ||
        prevVals[i][0] !== prevFmt;

      if (mudou) {
        statusVals[i][0] = labelStatus;
        numOrcVals[i][0] = numOrc;
        valorVals[i][0] = valFinal;
        prevVals[i][0] = prevFmt;
        syncVals[i][0] = agoraFmt;
        linhasAtualizadas++;
      }
    }

    sheet.getRange(2, cols.status, numRows, 1).setValues(statusVals);
    sheet.getRange(2, cols.numOrcamento, numRows, 1).setValues(numOrcVals);
    sheet.getRange(2, cols.valorFinal, numRows, 1).setValues(valorVals).setNumberFormat('R$ #,##0.00');
    sheet.getRange(2, cols.previsao, numRows, 1).setValues(prevVals);
    sheet.getRange(2, cols.sincronizadoEm, numRows, 1).setValues(syncVals);

    if (ui) {
      ui.alert(
        'Atualização Portal → Planilha concluída!\n\n' +
          '• Linhas atualizadas na planilha: ' + linhasAtualizadas
      );
    }
    return linhasAtualizadas;
  } catch (err) {
    if (ui) ui.alert('Erro ao atualizar planilha do Portal:\n' + err.message);
    else throw err;
  }
}

/**
 * Executa as duas direções em sequência (Planilha ↔ Portal)
 */
function sincronizarBidirecional() {
  const ui = SpreadsheetApp.getUi();
  try {
    const resIda = sincronizarHistorico(true) || { inseridos: 0, atualizados: 0 };
    const resVolta = atualizarPlanilhaDoPortal(true) || 0;
    ui.alert(
      'Sincronização Bidirecional (Planilha ↔ Portal) concluída!\n\n' +
        '• Novos pedidos enviados ao Portal: ' + resIda.inseridos + '\n' +
        '• Status da Planilha aplicados no Portal: ' + resIda.atualizados + '\n' +
        '• Linhas da Planilha atualizadas com dados do Portal: ' + resVolta
    );
  } catch (err) {
    ui.alert('Erro na sincronização bidirecional:\n' + err.message);
  }
}

function testarConexao() {
  const ui = SpreadsheetApp.getUi();
  try {
    const res = chamarRpcSupabase('ingestar_solicitacao_forms', {
      p_token: WEBHOOK_TOKEN,
      p_registros: [],
      p_atualizar_status: false,
    });
    ui.alert('Conexão OK com o Supabase!\nResposta: ' + JSON.stringify(res));
  } catch (err) {
    ui.alert('Falha na conexão:\n' + err.message);
  }
}
