/**
 * FINANÇAS IASMYM E TIAGO — busca as compras dos cartões pelo Open Finance (Meu Pluggy)
 * e salva no Google Drive, ao lado da planilha, para o painel lançar nas faturas.
 *
 * Roda no Google Apps Script da sua conta Google (grátis). Veja INTEGRAR-CARTOES.txt.
 * As chaves ficam só aqui, no seu projeto do Apps Script (privado). Não publique este arquivo com as chaves.
 */

// ====== 1. PREENCHA AQUI ======
const PLUGGY_CLIENT_ID = '';      // Pluggy Dashboard → Applications → sua aplicação → Client ID
const PLUGGY_CLIENT_SECRET = '';  // ... → Client Secret
const PLUGGY_ITEM_IDS = [];       // IDs das conexões (um por banco), ex.: ['a1b2c3d4-....', 'e5f6....']

// Só se os bancos de outra pessoa foram conectados em OUTRA conta/aplicação da Pluggy (ex.: o painel aberto com o e-mail dela):
// copie o Client ID e o Client Secret DAQUELA aplicação e os IDs das conexões dela. Se não for o caso, deixe vazio.
const OUTRAS_CONTAS_PLUGGY = [
  // { clientId: '', clientSecret: '', itemIds: ['', ''] },
];
// ===============================

const DIAS_HISTORICO = 120;   // quanto buscar para trás
const NOME_PLANILHA = 'PLANILHA FINANCEIRA - IASMYM E TIAGO';
const NOME_ARQUIVO = 'FINANÇAS IASMYM E TIAGO - compras dos cartões (Open Finance).json';
const API = 'https://api.pluggy.ai';

/** Rode esta função uma vez para testar: mostra no registro os cartões e quantas compras achou. */
function testar() {
  const r = sincronizar();
  Logger.log('Arquivo salvo: ' + r.arquivo);
  r.dados.contas.forEach(function (c) {
    const n = r.dados.transacoes.filter(function (t) { return t.contaId === c.id; }).length;
    Logger.log(c.banco + ' — ' + c.nome + ' final ' + (c.numero || '?') + ': ' + n + ' lançamentos, limite ' + c.limite + ', fecha ' + c.fechamento + ', vence ' + c.vencimento);
  });
  if (r.erros.length) Logger.log('Avisos: ' + r.erros.join(' | '));
}

/** Rode uma vez para buscar sozinho a cada 3 horas. */
function instalarAgendamento() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'sincronizar') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('sincronizar').timeBased().everyHours(3).create();
  Logger.log('Pronto: vai buscar as compras a cada 3 horas.');
}

/** Para de buscar sozinho. */
function removerAgendamento() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'sincronizar') ScriptApp.deleteTrigger(t); });
}

function chamar_(metodo, caminho, corpo, chave) {
  const op = { method: metodo, muteHttpExceptions: true, contentType: 'application/json', headers: {} };
  if (chave) op.headers['X-API-KEY'] = chave;
  if (corpo) op.payload = JSON.stringify(corpo);
  // A Pluggy às vezes responde 502/503/429 por alguns segundos: tenta de novo até 4 vezes antes de desistir.
  let r, cod, txt;
  for (let tentativa = 0; tentativa < 4; tentativa++) {
    try { r = UrlFetchApp.fetch(API + caminho, op); cod = r.getResponseCode(); txt = r.getContentText(); }
    catch (e) { cod = 599; txt = String(e.message || e); }
    if (cod < 300 || (cod !== 429 && cod < 500)) break;
    Utilities.sleep(3000 * (tentativa + 1));
  }
  if (cod >= 300) {
    const curto = /<html/i.test(txt) ? (cod === 502 || cod === 503 || cod === 504 ? 'servidor da Pluggy fora do ar (temporário)' : 'erro do servidor') : txt.slice(0, 300);
    throw new Error('Pluggy ' + metodo + ' ' + caminho.split('?')[0] + ' → ' + cod + ': ' + curto);
  }
  return txt ? JSON.parse(txt) : null;
}

function iso_(d) { return Utilities.formatDate(d, 'America/Sao_Paulo', 'yyyy-MM-dd'); }
function dia_(s) { return s ? String(s).slice(0, 10) : null; }

function sincronizar() {
  if (!PLUGGY_CLIENT_ID || !PLUGGY_CLIENT_SECRET || !PLUGGY_ITEM_IDS.length) throw new Error('Preencha PLUGGY_CLIENT_ID, PLUGGY_CLIENT_SECRET e PLUGGY_ITEM_IDS no topo do script.');
  const grupos = [{ clientId: PLUGGY_CLIENT_ID, clientSecret: PLUGGY_CLIENT_SECRET, itemIds: PLUGGY_ITEM_IDS }]
    .concat(OUTRAS_CONTAS_PLUGGY.filter(function (g) { return g && g.clientId && g.clientSecret && g.itemIds && g.itemIds.filter(String).length; }));
  const desde = iso_(new Date(Date.now() - DIAS_HISTORICO * 864e5));
  const dados = { fonte: 'pluggy', formato: 1, geradoEm: new Date().toISOString(), contas: [], transacoes: [] };
  const erros = [];

  grupos.forEach(function (g, gi) {
  let chave;
  try { chave = chamar_('post', '/auth', { clientId: g.clientId, clientSecret: g.clientSecret }).apiKey; }
  catch (e) { erros.push((gi ? 'outra conta Pluggy ' + gi : 'conta Pluggy principal') + ': chaves recusadas (' + e.message + ')'); return; }
  g.itemIds.filter(String).forEach(function (itemId) {
    let item = null;
    try { item = chamar_('get', '/items/' + itemId, null, chave); }
    catch (e) { erros.push('conexão ' + itemId + ': ' + (/404/.test(e.message) ? 'não existe na aplicação destas chaves (Client ID ' + g.clientId.slice(0, 8) + '…). Ela foi criada em outra conta/aplicação da Pluggy.' : e.message)); return; }
    const banco = (item.connector && item.connector.name) || 'Banco';
    const contas = (chamar_('get', '/accounts?itemId=' + itemId, null, chave).results || []).filter(function (a) { return a.type === 'CREDIT'; });
    contas.forEach(function (a) {
      const cd = a.creditData || {};
      const conta = { id: a.id, itemId: itemId, banco: banco, nome: a.marketingName || a.name || banco, numero: a.number ? String(a.number).slice(-4) : '',
        limite: cd.creditLimit != null ? cd.creditLimit : null, disponivel: cd.availableCreditLimit != null ? cd.availableCreditLimit : null,
        fechamento: dia_(cd.balanceCloseDate), vencimento: dia_(cd.balanceDueDate), saldo: a.balance != null ? a.balance : null,
        atualizadoEm: item.lastUpdatedAt || item.updatedAt || null, situacaoConexao: item.status || null, faturas: [] };
      try {
        (chamar_('get', '/bills?accountId=' + a.id + '&pageSize=24', null, chave).results || []).forEach(function (b) {
          conta.faturas.push({ id: b.id, vencimento: dia_(b.dueDate), total: b.totalAmount, minimo: b.minimumPaymentAmount != null ? b.minimumPaymentAmount : null });
        });
      } catch (e) { erros.push(conta.nome + ' faturas: ' + e.message); conta.faturasFalharam = true; }
      // GET /v2/transactions (paginação por cursor: "next" é a consulta pronta da próxima página)
      let caminho = '/v2/transactions?accountId=' + a.id + '&dateFrom=' + desde, voltas = 0;
      while (caminho && voltas < 50) {
        const r = chamar_('get', caminho, null, chave);
        (r.results || []).forEach(function (t) {
          const cc = t.creditCardMetadata || {};
          dados.transacoes.push({ id: t.id, contaId: a.id, data: dia_(t.date), descricao: t.description || '', loja: (t.merchant && (t.merchant.businessName || t.merchant.name)) || '',
            valor: Math.abs(t.amount), tipo: t.type, status: t.status || null, categoria: t.category || '',
            parcela: cc.installmentNumber || null, parcelas: cc.totalInstallments || null, dataCompra: dia_(cc.purchaseDate), billId: cc.billId || null, cartaoFinal: cc.cardNumber || '' });
        });
        const prox = r.next;
        caminho = !prox ? null : /^https?:/.test(prox) ? prox.replace(API, '') : prox.charAt(0) === '/' ? prox : '/v2/transactions' + (prox.charAt(0) === '?' ? '' : '?') + prox;
        voltas++;
      }
      dados.contas.push(conta);
    });
  });
  });
  dados.erros = erros;
  manterAnterior_(dados, erros);
  return { arquivo: salvar_(JSON.stringify(dados)), dados: dados, erros: erros };
}

/** Se um banco falhou nesta busca (ex.: Pluggy fora do ar), mantém os dados dele da busca anterior
 *  em vez de sumir com o cartão. Ele volta a ser atualizado na próxima busca que der certo. */
function manterAnterior_(dados, erros) {
  let ant = null;
  try { const ex = DriveApp.getFilesByName(NOME_ARQUIVO); if (ex.hasNext()) ant = JSON.parse(ex.next().getBlob().getDataAsString() || 'null'); } catch (e) { ant = null; }
  if (!ant || !ant.contas) return;
  const itensOk = {}; dados.contas.forEach(function (c) { itensOk[c.itemId] = true; });
  const contasOk = {}; dados.contas.forEach(function (c) { contasOk[c.id] = c; });
  ant.contas.forEach(function (c) {
    const atual = contasOk[c.id];
    if (atual) { if (atual.faturasFalharam && c.faturas && c.faturas.length) atual.faturas = c.faturas; return; }
    if (itensOk[c.itemId]) return; // o banco respondeu e esta conta não existe mais
    const ligado = PLUGGY_ITEM_IDS.concat.apply(PLUGGY_ITEM_IDS, OUTRAS_CONTAS_PLUGGY.map(function (g) { return (g && g.itemIds) || []; })).indexOf(c.itemId) > -1;
    if (!ligado) return; // banco tirado da lista do script
    c.desatualizado = true;
    dados.contas.push(c);
    (ant.transacoes || []).forEach(function (t) { if (t.contaId === c.id) dados.transacoes.push(t); });
  });
  dados.contas.forEach(function (c) { delete c.faturasFalharam; });
  void erros;
}

/** Salva o JSON na mesma pasta da planilha (ou atualiza o arquivo que já existe). */
function salvar_(conteudo) {
  const ex = DriveApp.getFilesByName(NOME_ARQUIVO);
  if (ex.hasNext()) { const f = ex.next(); f.setContent(conteudo); return f.getName(); }
  let pasta = DriveApp.getRootFolder();
  const pls = DriveApp.searchFiles("title contains '" + NOME_PLANILHA + "' and trashed = false");
  if (pls.hasNext()) { const ps = pls.next().getParents(); if (ps.hasNext()) pasta = ps.next(); }
  return pasta.createFile(NOME_ARQUIVO, conteudo, 'application/json').getName();
}
