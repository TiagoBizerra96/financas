// Versão online: Google falso (login + Drive) compartilhado entre dois navegadores (Tiago e Iasmym).
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const XLSX = require(process.env.XLSX_PATH || '/home/claude/build/node_modules/xlsx');
const RAIZ = process.env.RAIZ || '/home/claude/financas';
const PORTA = 8766, BASE = 'http://localhost:' + PORTA + '/';
const tipos = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const srv = http.createServer((req, res) => {
  let f = decodeURIComponent(req.url.split('?')[0]); if (f === '/') f = '/index.html';
  const p = path.join(RAIZ, f); if (!p.startsWith(RAIZ) || !fs.existsSync(p)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': tipos[path.extname(p)] || 'application/octet-stream' }); res.end(fs.readFileSync(p));
}).listen(PORTA);

// ---- Drive falso ----
const XMIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const drive = { pl: { id: 'pl', name: 'PLANILHA FINANCEIRA - IASMYM E TIAGO.xlsx', mimeType: XMIME, bytes: fs.readFileSync('planilha.xlsx'), version: 1, parents: ['pasta1'], modifiedTime: new Date().toISOString() } };
let seq = 0; const perms = []; const log = [];
const meta = (f) => ({ id: f.id, name: f.name, mimeType: f.mimeType, version: String(f.version), parents: f.parents, modifiedTime: f.modifiedTime, capabilities: { canEdit: true } });
const GIS = `window.google = { accounts: { oauth2: {
  initTokenClient(c) { return { callback: c.callback, requestAccessToken() { const self = this; setTimeout(() => self.callback({ access_token: 'tok:' + (window.__email || 'x'), expires_in: 3600 }), 20); } }; },
  revoke(t, cb) { cb && cb(); } } } };`;
async function rotear(ctx) {
  await ctx.route('https://accounts.google.com/**', (r) => r.fulfill({ status: 200, contentType: 'text/javascript', body: GIS }));
  await ctx.route('https://www.googleapis.com/**', async (r) => {
    const req = r.request(), u = new URL(req.url()), m = req.method(), auth = (req.headers().authorization || '').replace('Bearer tok:', '');
    const json = (o, s) => r.fulfill({ status: s || 200, contentType: 'application/json', body: JSON.stringify(o) });
    log.push(m + ' ' + u.pathname);
    if (u.pathname === '/oauth2/v3/userinfo') return json({ email: auth, name: auth });
    let mt;
    if (m === 'GET' && u.pathname === '/drive/v3/files') {
      const q = u.searchParams.get('q'); let fs_ = Object.values(drive);
      const eq = /name = '([^']+)'/.exec(q); if (eq) fs_ = fs_.filter((f) => f.name === eq[1].replace(/\\'/g, "'"));
      if (/PLANILHA FINANCEIRA|mimeType = /.test(q)) fs_ = fs_.filter((f) => f.mimeType === XMIME);
      return json({ files: fs_.map(meta) });
    }
    if ((mt = /^\/drive\/v3\/files\/([^/]+)$/.exec(u.pathname)) && m === 'GET') {
      const f = drive[mt[1]]; if (!f) return json({ error: { message: 'not found' } }, 404);
      if (u.searchParams.get('alt') === 'media') return r.fulfill({ status: 200, body: f.bytes });
      return json(meta(f));
    }
    if ((mt = /^\/upload\/drive\/v3\/files\/([^/]+)$/.exec(u.pathname)) && m === 'PATCH') {
      const f = drive[mt[1]]; f.bytes = req.postDataBuffer(); f.version++; f.modifiedTime = new Date().toISOString(); return json(meta(f));
    }
    if (u.pathname === '/upload/drive/v3/files' && m === 'POST') {
      const corpo = req.postDataBuffer().toString('utf8'); const partes = corpo.split(/--financas\d+/);
      const md = JSON.parse(partes[1].split('\r\n\r\n')[1].trim()); const conteudo = partes[2].split('\r\n\r\n').slice(1).join('\r\n\r\n').replace(/\r\n$/, '');
      const id = 'f' + (++seq); drive[id] = { id, name: md.name, mimeType: md.mimeType, parents: md.parents || ['raiz'], bytes: Buffer.from(conteudo, 'utf8'), version: 1, modifiedTime: new Date().toISOString() };
      return json(meta(drive[id]));
    }
    if ((mt = /^\/drive\/v3\/files\/([^/]+)\/permissions$/.exec(u.pathname)) && m === 'POST') { perms.push({ id: mt[1], ...JSON.parse(req.postData()) }); return json({ id: 'p' + perms.length }); }
    return json({ error: { message: 'rota não simulada ' + m + ' ' + u.pathname } }, 500);
  });
}
const ok = (n, c) => console.log((c ? 'OK   ' : 'FALHA') + ' ' + n);
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const NOME_OF = 'FINANÇAS IASMYM E TIAGO - compras dos cartões (Open Finance).json';
function ofJson(v) {
  const tx = [
    { id: 't1', contaId: 'acc-nu', data: '2026-10-20', descricao: 'Mercado antigo', loja: '', valor: 100, tipo: 'DEBIT', status: 'POSTED', billId: 'b-nov' },
    { id: 't2', contaId: 'acc-nu', data: '2026-11-02', descricao: 'FARMACIA SAO JOAO', loja: 'Farmácia São João', valor: 50, tipo: 'DEBIT', status: 'POSTED', billId: 'b-nov' },
    { id: 't3', contaId: 'acc-nu', data: '2026-11-06', descricao: 'LOJA X', loja: 'Loja X', valor: 90, tipo: 'DEBIT', status: 'PENDING', parcela: 1, parcelas: 3, dataCompra: '2026-11-06' },
    { id: 't5', contaId: 'acc-nu', data: '2026-11-07', descricao: 'Estorno', valor: 30, tipo: 'CREDIT', status: 'PENDING' },
  ];
  if (v === 1) tx.push({ id: 't4', contaId: 'acc-nu', data: '2026-11-08', descricao: 'PADARIA', loja: 'Padaria', valor: 45.9, tipo: 'DEBIT', status: 'PENDING' });
  if (v === 2) tx.push({ id: 't3b', contaId: 'acc-nu', data: '2026-11-06', descricao: 'LOJA X', loja: 'Loja X', valor: 90, tipo: 'DEBIT', status: 'PENDING', parcela: 2, parcelas: 3, dataCompra: '2026-11-06' },
    { id: 't6', contaId: 'acc-nu', data: '2026-11-10', descricao: 'UBER', loja: 'Uber', valor: 20, tipo: 'DEBIT', status: 'PENDING' });
  return JSON.stringify({ fonte: 'pluggy', formato: 1, geradoEm: new Date().toISOString(), erros: [],
    contas: [{ id: 'acc-nu', itemId: 'it1', banco: 'Nubank', nome: 'Nubank Tiago Mastercard', numero: '1234', limite: 8000, disponivel: 1500, fechamento: '2026-12-03', vencimento: '2026-12-10',
      faturas: [{ id: 'b-nov', vencimento: '2026-11-10', total: 99999 }] }], transacoes: tx });
}

(async () => {
  const b = await chromium.launch(); const erros = [];
  drive.of = { id: 'of', name: NOME_OF, mimeType: 'application/json', parents: ['pasta1'], bytes: Buffer.from(ofJson(1)), version: 1, modifiedTime: new Date().toISOString() };
  async function abrir(email) {
    const ctx = await b.newContext({ viewport: { width: 1360, height: 900 } }); await rotear(ctx);
    await ctx.addInitScript((e) => { window.__email = e; localStorage.setItem('financas.googleClientId', '123-teste.apps.googleusercontent.com'); }, email);
    const p = await ctx.newPage(); p.on('pageerror', (e) => erros.push(email + ': ' + e.message));
    p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) erros.push(email + ': ' + m.text()); });
    await p.goto(BASE + '#dashboard'); await p.waitForTimeout(500); return p;
  }
  const T = async (p, s) => (await p.textContent(s)).replace(/ /g, ' ');
  const t = await abrir('tiago@exemplo.com');
  await t.click('[data-entrar-google]'); await t.waitForSelector('.modal', { timeout: 8000 }); await t.click('.modal-foot .btn.primary'); await t.waitForTimeout(3500);
  await t.evaluate(() => App.nuvem.sincronizar()); await t.waitForTimeout(500);
  await t.goto(BASE + '#cartoes'); await t.waitForTimeout(600);
  ok('Cartões mostra o painel do Open Finance com a conta do banco', /Compras automáticas \(Open Finance\)[\s\S]*Nubank Tiago Mastercard/.test(await T(t, '#view')));
  const nuId = await t.evaluate(() => { const c = App.store.state.cartoes.filter((x) => /nubank/i.test(x.nome)); return { todos: c.map((x) => x.nome), tiago: (c.find((x) => /tiago/i.test(x.nome)) || {}).id }; });
  const sug = await t.$eval('[name="ofCard-acc-nu"]', (s) => s.value);
  ok('sugere o cartão Nubank do Tiago (' + nuId.todos.join(', ') + ')', sug === nuId.tiago);
  await t.fill('[name="ofDesde-acc-nu"]', '2026-11-01'); await t.click('[data-of-salvar="acc-nu"]'); await t.waitForTimeout(800);
  const L = () => t.evaluate(() => App.store.state.lancamentos.filter((l) => l.origem === 'openfinance').map((l) => ({ id: l.id, d: l.descricao, v: l.valor, m: l.mesRef, p: !!l.projetado, c: l.cartaoId })).sort((a, b) => (a.m + a.d < b.m + b.d ? -1 : 1)));
  let ls = await L(); console.log('   ', JSON.stringify(ls.map((x) => x.m + ' ' + x.d + ' ' + x.v + (x.p ? ' (prev)' : ''))));
  ok('compra anterior à data de início não entra', !ls.some((x) => /antigo/i.test(x.d)));
  ok('estorno abate a fatura (valor negativo)', ls.some((x) => /^Estorno\/crédito/.test(x.d) && x.v === -30));
  ok('farmácia na fatura de novembro (fatura já fechada pelo banco)', ls.some((x) => /Farm/.test(x.d) && x.m === '2026-11'));
  ok('padaria (compra de 08/11, fecha dia 3) na fatura de dezembro', ls.some((x) => /Padaria/.test(x.d) && x.m === '2026-12'));
  ok('parcelada 3×: dez, jan, fev (2 previstas)', ['2026-12', '2027-01', '2027-02'].every((m, i) => ls.some((x) => x.d === 'Loja X (' + (i + 1) + '/3)' && x.m === m)) && ls.filter((x) => x.p).length === 2);
  ok('todas no cartão Nubank Tiago', ls.every((x) => x.c === nuId.tiago));
  const card = await t.evaluate((id) => App.store.state.cartoes.find((c) => c.id === id), nuId.tiago);
  ok('limite do cartão atualizado pelo banco (8.000, usado 6.500, fecha dia 3)', card.limite === 8000 && card.limiteUsado === 6500 && card.diaFechamento === 3);

  // Contas a pagar: compras agrupadas dentro da fatura
  await t.goto(BASE + '#contas'); await t.waitForTimeout(300);
  await t.evaluate(() => { App.sel.mes = '2026-12'; App.render(); }); await t.waitForTimeout(500);
  let tv = await T(t, '#view');
  ok('Contas a pagar (dez): fatura do Nubank inclui 2 compras e 1 estorno do Open Finance', /inclui 3 compra\(s\) do Open Finance: R\$ 105,90/.test(tv));
  ok('compras não aparecem soltas como contas', !/Padaria/.test(tv));
  const chave = await t.evaluate(() => { const b = [...document.querySelectorAll('.list-item')].find((x) => /Open Finance/.test(x.textContent)); return b.querySelector('[data-p]').dataset.p; });
  await t.click('[data-p="' + chave + '"]'); await t.waitForSelector('.modal');
  const total = await t.evaluate(() => App.U.parseValor(document.querySelector('.modal [name=valor]').value));
  await t.click('.modal-foot .btn.primary'); await t.waitForTimeout(500);
  const sits = await t.evaluate((id) => App.store.state.lancamentos.filter((l) => l.cartaoId === id && l.mesRef === '2026-12').map((l) => l.situacao), nuId.tiago);
  ok('pagar a fatura inteira (' + total + ') quita a fatura e as compras', sits.every((s) => s === 'pago'));
  await espera(4000);

  // Banco atualiza: parcela 2/3 chegou, padaria cancelada, Uber nova
  drive.of.bytes = Buffer.from(ofJson(2)); drive.of.version++;
  await t.evaluate(() => App.nuvem.sincronizar()); await t.waitForTimeout(800);
  ls = await L(); console.log('   ', JSON.stringify(ls.map((x) => x.m + ' ' + x.d + ' ' + x.v + (x.p ? ' (prev)' : ''))));
  ok('parcela 2/3 real substitui a prevista (sem duplicar)', ls.filter((x) => /Loja X/.test(x.d)).length === 3 && !ls.find((x) => x.d === 'Loja X (2/3)').p);
  ok('compra cancelada no banco sai do painel', !ls.some((x) => /Padaria/.test(x.d)));
  ok('compra nova (Uber) entra em dezembro', ls.some((x) => /Uber/.test(x.d) && x.m === '2026-12'));

  // conferência com a fatura oficial
  await t.goto(BASE + '#cartoes'); await t.waitForTimeout(600);
  tv = await T(t, '#view');
  ok('conferência mostra a fatura de novembro com valor oficial e diferença', /novembro de 2026[\s\S]*99\.999,00/.test(tv));
  const antes = await t.evaluate((id) => App.U.sum(App.store.state.lancamentos.filter((l) => l.cartaoId === id && l.mesRef === '2026-11'), (l) => l.valor), nuId.tiago);
  await t.click('[data-of-ajustar^="acc-nu|2026-11"]'); await t.waitForSelector('.modal'); await t.click('.modal-foot .btn.primary'); await t.waitForTimeout(600);
  const depois = await t.evaluate((id) => App.U.sum(App.store.state.lancamentos.filter((l) => l.cartaoId === id && l.mesRef === '2026-11'), (l) => l.valor), nuId.tiago);
  ok('"Ajustar" deixa a fatura igual à oficial (' + antes.toFixed(2) + ' → ' + depois.toFixed(2) + ')', Math.abs(depois - 99999) < 0.01);
  ok('agora mostra "confere"', /confere/.test(await T(t, '#ofPainel')));
  await t.screenshot({ path: 'of-cartoes.png', fullPage: false, clip: await t.$eval('#ofPainel', (e) => { e.scrollIntoView(); const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: Math.min(r.height, 700) }; }) });
  await espera(4500);

  // Planilha no Drive soma as compras na linha do cartão
  const wb = XLSX.read(drive.pl.bytes);
  const ctrl = XLSX.utils.sheet_to_json(wb.Sheets['CONTROLE DO DASHBOARD'], { header: 1 });
  ok('aba de controle da planilha lista as compras do Open Finance', ctrl.some((r) => r.join('|').includes('Uber')) && ctrl.some((r) => r.join('|').includes('Loja X (3/3)')));
  const iv = ctrl.findIndex((r) => /VALORES SOMADOS/.test(r[0] || '')); const contr = []; for (let k = iv + 2; k < ctrl.length && ctrl[k] && ctrl[k].length; k++) contr.push(ctrl[k]);
  ok('compras somadas nas células da planilha (' + contr.length + ' célula(s): ' + contr.slice(0, 3).map((r) => r[3] + '=' + r[4]).join(', ') + ')', contr.length > 0);

  // Iasmym vê tudo
  const ia = await abrir('iasmym@exemplo.com'); await ia.click('[data-entrar-google]'); await ia.waitForTimeout(4500);
  const nIa = await ia.evaluate(() => App.store.state.lancamentos.filter((l) => l.origem === 'openfinance').length);
  ok('Iasmym recebe as compras do Open Finance (' + nIa + ')', nIa === ls.length);
  // sem duplicar quando o outro aparelho também processa o arquivo
  await ia.evaluate(() => App.openfinance.aplicar()); 
  ok('processar de novo no outro aparelho não duplica', (await ia.evaluate(() => App.store.state.lancamentos.filter((l) => l.origem === 'openfinance').length)) === nIa);
  // apagar uma compra no painel: não volta
  await t.evaluate(() => App.store.remove('lancamentos', App.store.state.lancamentos.find((l) => /Uber/.test(l.descricao)).id));
  await t.evaluate(() => App.openfinance.aplicar());
  ok('compra apagada à mão não volta na próxima leitura', !(await t.evaluate(() => App.store.state.lancamentos.some((l) => /Uber/.test(l.descricao)))));
  // Modo "fatura inteira pelo banco"
  await t.goto(BASE + '#cartoes'); await t.waitForTimeout(600);
  const linhaDez = () => t.evaluate((id) => { const l = App.store.state.lancamentos.find((x) => x.origem === 'planilha' && x.cartaoId === id && x.mesRef === '2026-12'); return l && { v: l.valor, z: l.ofZerado }; }, nuId.tiago);
  const orig = await linhaDez();
  await t.selectOption('[name="ofModo-acc-nu"]', 'banco'); await t.click('[data-of-salvar="acc-nu"]'); await t.waitForTimeout(800);
  const z = await linhaDez();
  ok('modo banco: valor da planilha de dez zerado e guardado (' + orig.v + ')', z.v === 0 && z.z === orig.v);
  const totDez = await t.evaluate((id) => App.U.sum(App.store.state.lancamentos.filter((l) => l.cartaoId === id && l.mesRef === '2026-12'), (l) => l.valor), nuId.tiago);
  ok('fatura de dez = soma do banco (Loja X 1/3 = 90): ' + totDez, Math.abs(totDez - 90) < 0.01);
  const novMantida = await t.evaluate((id) => App.store.state.lancamentos.filter((l) => l.cartaoId === id && l.mesRef === '2026-11' && l.origem === 'planilha' && l.ofZerado == null).length, nuId.tiago);
  ok('fatura de nov (já vencida) não é mexida', novMantida > 0);
  ok('texto explica de qual fatura em diante vale o banco', /Desde a fatura de dezembro de 2026/.test(await T(t, '#ofPainel')));
  await espera(4500);
  const wb2 = XLSX.read(drive.pl.bytes); const ab = wb2.Sheets[wb2.SheetNames.find((n) => /PLANILHA FINANCEIRA/i.test(n))];
  ok('planilha do Drive recebeu o valor do banco no Nubank Tiago (dez)', (() => { const rows = XLSX.utils.sheet_to_json(ab, { header: 1, raw: true }); return rows.some((r) => /nubank tiago/i.test(String(r[0] || r[1] || '')) && r.includes(90)); })());
  await t.selectOption('[name="ofModo-acc-nu"]', 'novas'); await t.click('[data-of-salvar="acc-nu"]'); await t.waitForTimeout(800);
  const r2 = await linhaDez();
  ok('voltar ao modo normal devolve o valor da planilha', r2.v === orig.v && r2.z == null);
  await espera(4500); await t.evaluate(() => App.nuvem.sincronizar()); await t.waitForTimeout(800);
  ok('depois de sincronizar, a planilha volta a ter o valor original + compras', (await linhaDez()).v === orig.v);
  // Aba Faturas
  await t.goto(BASE + '#faturas'); await t.waitForTimeout(700);
  let fv = await T(t, '#view');
  ok('aba Faturas abre no cartão ligado ao Open Finance', (await t.$eval('[name=fCartao]', (s) => s.options[s.selectedIndex].text)).includes('Nubank Tiago'));
  ok('mostra a fatura aberta (dezembro) com as compras e a origem', /dezembro de 2026 \(aberta\)/.test(await t.$eval('[name=fMes]', (s) => s.options[s.selectedIndex].text)) && /Loja X \(1\/3\)[\s\S]*Open Finance/.test(fv));
  ok('mostra a data da compra (06/11/2026)', /06\/11\/2026/.test(fv));
  ok('situação (paga antes no teste) com fechamento dia 03/12', /(Aberta|Paga)[\s\S]*fecha 03\/12\/2026/.test(fv));
  ok('linha da planilha do Nubank (dez) continua existindo depois de voltar do modo banco', await t.evaluate((id) => App.store.state.lancamentos.some((l) => l.origem === 'planilha' && l.cartaoId === id && l.mesRef === '2026-12' && l.valor > 40), nuId.tiago));
  await t.fill('#fBusca', 'loja'); await t.waitForTimeout(600);
  ok('busca filtra as compras', /Loja X/.test(await T(t, '#view')) && /filtradas/.test(await T(t, '#view')));
  await t.fill('#fBusca', ''); await t.waitForTimeout(600);
  await t.click('#mProx'); await t.waitForTimeout(500);
  ok('próxima fatura (janeiro) tem a parcela 2/3', /Loja X \(2\/3\)/.test(await T(t, '#view')));
  await t.click('#fPagar'); await t.waitForTimeout(500);
  ok('marcar fatura como paga quita todas as compras do mês', await t.evaluate((id) => App.store.state.lancamentos.filter((l) => l.cartaoId === id && l.mesRef === '2027-01').every((l) => l.situacao === 'pago'), nuId.tiago));
  await t.setViewportSize({ width: 390, height: 844 }); await t.click('#mAnt'); await t.waitForTimeout(500); await t.screenshot({ path: 'faturas-celular.png', fullPage: true });
  await t.setViewportSize({ width: 1360, height: 900 }); await t.waitForTimeout(300); await t.screenshot({ path: 'faturas.png' });
  ok('sem erros de JavaScript' + (erros.length ? ': ' + erros.slice(0, 4).join(' | ') : ''), !erros.length);
  await b.close(); srv.close();
})().catch((e) => { console.error(e); process.exit(1); });
