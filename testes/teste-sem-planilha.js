// Lançar só no sistema: desligar planilha, contas fixas, parar de pagar, encerrar cartão.
const { chromium } = require('playwright');
const U = process.env.U || 'file:///home/claude/financas/index.html';
const ok = (n, c) => console.log((c ? 'OK   ' : 'FALHA') + ' ' + n);
(async () => {
  const b = await chromium.launch(); const p = await (await b.newContext({ viewport: { width: 1360, height: 900 } })).newPage(); const erros = [];
  p.on('pageerror', (e) => erros.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') erros.push(m.text()); });
  await p.goto(U + '#config'); await p.waitForTimeout(300);
  await p.setInputFiles('#arqImport', 'planilha.xlsx'); await p.waitForSelector('.modal'); await p.click('.modal-foot .btn.primary'); await p.waitForTimeout(800);
  const T = async (s) => (await p.textContent(s)).replace(/ /g, ' ');
  const info = await p.evaluate(() => { const L = App.store.state.lancamentos; return { ultimo: L.map((l) => l.mesRef).sort().at(-1), n: L.length }; });
  console.log('    planilha até', info.ultimo, 'lançamentos', info.n);
  await p.goto(U + '#config'); await p.waitForTimeout(400);
  ok('Configurações oferece "Desligar a planilha…"', !!(await p.$('#btnDesligarPlanilha')));
  await p.click('#btnDesligarPlanilha'); await p.waitForSelector('.modal [data-sug], .modal .muted'); await p.waitForTimeout(300);
  const sug = await p.$$eval('.modal tbody tr', (rs) => rs.map((r) => r.children[1].textContent.trim()));
  console.log('    sugestões:', JSON.stringify(sug.slice(0, 12)));
  ok('sugere contas fixas a partir da planilha (' + sug.length + ')', sug.length >= 3);
  ok('não sugere cartões nem empréstimos', !sug.some((s) => /cart[aã]o|emprest/i.test(s)));
  const tirada = sug[sug.length - 1];
  await p.$$eval('.modal [data-sug]', (cs) => { cs[cs.length - 1].checked = false; });
  await p.click('.modal-foot .btn.primary'); await p.waitForTimeout(900);
  const r1 = await p.evaluate(() => { const R = App.recorrentes.lista(); const L = App.store.state.lancamentos; return {
    sem: App.planilhaDesligada(), nRec: R.length, rec: R.map((r) => ({ d: r.descricao, ini: r.inicio, v: r.valor })),
    gerados: L.filter((l) => l.origem === 'recorrente').length,
    dup: (() => { const k = {}; let d = 0; L.forEach((l) => { const x = l.tipo + '|' + l.mesRef + '|' + App.recorrentes.chave(l.descricao); if (l.cartaoId) return; if (k[x]) d++; k[x] = 1; }); return d; })(),
    ate: L.filter((l) => l.origem === 'recorrente').map((l) => l.mesRef).sort().at(-1) }; });
  console.log('    ', JSON.stringify({ nRec: r1.nRec, gerados: r1.gerados, ate: r1.ate, dup: r1.dup }));
  ok('planilha desligada', r1.sem);
  ok('conta desmarcada não virou conta fixa ("' + tirada + '")', !r1.rec.some((r) => r.d === tirada.replace(/receita$/, '').trim()));
  ok('meses criados até 12 meses à frente', r1.ate === '2027-11');
  ok('sem duplicar meses que já vieram da planilha', r1.dup === 0);
  await p.goto(U + '#dashboard'); await p.waitForTimeout(400);
  ok('botão do topo vira "Sincronizar"', /Sincronizar/.test(await T('#btnAtualizarPlanilha')));
  ok('rodapé: "Lançamentos só no sistema"', /Lançamentos só no sistema/.test(await T('#syncInfo')));
  ok('sem avisos de planilha', !/planilha ainda não estão sincronizados|planilha vinculada/i.test(await T('#view')));
  const gravou = await p.evaluate(async () => { let chamou = false; const g = App.Writer.gerar; App.Writer.gerar = async () => { chamou = true; return null; }; await App.sync.gravar(true); App.Writer.gerar = g; return chamou; });
  ok('não tenta gravar na planilha', gravou === false);

  // Contas fixas: editar valor, mês pago fica intacto
  await p.click('a[data-route="fixas"]'); await p.waitForTimeout(500);
  ok('aba "Contas fixas" lista as contas', (await p.$$('[data-enc]')).length === r1.nRec - r1.rec.filter((r) => 0).length);
  const alvo = r1.rec.find((r) => r.ini <= '2027-01') || r1.rec[0];
  const r2 = await p.evaluate(async (d) => {
    const R = App.recorrentes, r = R.lista().find((x) => x.descricao === d);
    const ls = () => App.store.state.lancamentos.filter((l) => !l.cartaoId && l.tipo === r.tipo && R.chave(l.descricao) === R.chave(r.chave || r.descricao) && l.mesRef >= App.U.mesAtual()).sort((a, b) => (a.mesRef < b.mesRef ? -1 : 1));
    const primeiro = ls()[0]; await App.store.put('lancamentos', Object.assign({}, primeiro, { situacao: 'pago' }));
    await R.salvar(Object.assign({}, r, { valor: 999.99 }));
    const depois = ls(); return { pagoFicou: depois[0].valor === primeiro.valor && depois[0].situacao === 'pago', outros: depois.slice(1).every((l) => l.valor === 999.99), n: depois.length };
  }, alvo.d);
  ok('mudar o valor ajusta os meses não pagos e preserva o mês pago', r2.pagoFicou && r2.outros && r2.n > 2);
  // encerrar conta fixa
  await p.goto(U + '#fixas'); await p.evaluate(() => App.render()); await p.waitForTimeout(400);
  const idEnc = await p.evaluate((d) => App.recorrentes.lista().find((x) => x.descricao === d).id, alvo.d);
  await p.click('[data-enc="' + idEnc + '"]'); await p.waitForSelector('.modal'); 
  ok('confirmação mostra quantos meses e quanto', /mês\(es\) ainda não pago\(s\), somando R\$/.test(await T('.modal')));
  await p.click('.modal-foot .btn.primary'); await p.waitForTimeout(700);
  const r3 = await p.evaluate((d) => { const L = App.store.state.lancamentos.filter((l) => App.recorrentes.chave(l.descricao) === App.recorrentes.chave(d)); return { pend: L.filter((l) => l.situacao !== 'pago' && l.mesRef >= App.U.mesAtual()).length, pagos: L.filter((l) => l.situacao === 'pago').length, ativa: App.recorrentes.lista().find((x) => x.descricao === d).ativa }; }, alvo.d);
  console.log('    r3', JSON.stringify(r3)); ok('encerrar: apaga os meses futuros não pagos e mantém os pagos', r3.pend === 0 && r3.pagos >= 1 && r3.ativa === false);
  await p.check('#verEnc'); await p.waitForTimeout(300);
  const idR = await p.$eval('[data-reat]', (x) => x.dataset.reat);
  await p.click('[data-reat="' + idR + '"]'); await p.waitForTimeout(700);
  const r4 = await p.evaluate((d) => App.store.state.lancamentos.filter((l) => App.recorrentes.chave(l.descricao) === App.recorrentes.chave(d) && l.situacao !== 'pago' && l.mesRef >= App.U.mesAtual()).length, alvo.d);
  ok('reativar recria os meses futuros (' + r4 + ')', r4 >= 10);

  // Parar de pagar uma conta que veio da planilha (pelo lançamento)
  const conta = await p.evaluate(() => { const l = App.store.state.lancamentos.find((x) => x.origem === 'planilha' && x.tipo === 'despesa' && !x.cartaoId && x.mesRef === '2026-12' && x.situacao !== 'pago'); return l && { id: l.id, d: l.descricao }; });
  await p.goto(U + '#lancamentos'); await p.waitForTimeout(400);
  await p.evaluate((id) => App.editarLancamento(App.store.state.lancamentos.find((l) => l.id === id)), conta.id); await p.waitForSelector('.modal');
  const btnParar = await p.$('.modal-foot .btn.danger');
  ok('lançamento tem o botão "Parar de pagar…"', btnParar && /Parar de pagar/.test(await btnParar.textContent()));
  await btnParar.click(); await p.waitForTimeout(300);
  await p.locator('.modal-back').last().locator('.modal-foot .btn.primary').click(); await p.waitForTimeout(700);
  const r5 = await p.evaluate((c) => { const L = App.store.state.lancamentos.filter((l) => App.recorrentes.chave(l.descricao) === App.recorrentes.chave(c.d)); return { dezEmDiante: L.filter((l) => l.mesRef >= '2026-12' && l.situacao !== 'pago').length, antes: L.filter((l) => l.mesRef < '2026-12').length }; }, conta);
  ok('"' + conta.d + '" parou a partir de dez/2026 e o histórico ficou (' + r5.antes + ' meses antes)', r5.dezEmDiante === 0 && r5.antes > 0);
  while (await p.$('.modal-back')) { await p.keyboard.press('Escape'); await p.waitForTimeout(150); }

  // Encerrar cartão
  await p.goto(U + '#cartoes'); await p.waitForTimeout(500);
  const card = await p.evaluate(() => { const c = App.store.state.cartoes.find((x) => x.tipo !== 'emprestimo' && /duquinha|shoppe/i.test(x.nome)) || App.store.state.cartoes.find((x) => x.tipo !== 'emprestimo'); return { id: c.id, nome: c.nome, fut: App.store.state.lancamentos.filter((l) => l.cartaoId === c.id && l.mesRef >= App.U.mesAtual() && l.situacao !== 'pago').length, pass: App.store.state.lancamentos.filter((l) => l.cartaoId === c.id && l.mesRef < App.U.mesAtual()).length }; });
  if (!(await p.$('[data-encerrar="' + card.id + '"]'))) { await p.check('#inativos'); await p.waitForTimeout(300); }
  await p.click('[data-encerrar="' + card.id + '"]'); await p.waitForSelector('.modal'); await p.click('.modal-foot .btn.primary'); await p.waitForTimeout(700);
  const r6 = await p.evaluate((c) => ({ enc: !!App.store.state.cartoes.find((x) => x.id === c.id).encerrado, fut: App.store.state.lancamentos.filter((l) => l.cartaoId === c.id && l.mesRef >= App.U.mesAtual() && l.situacao !== 'pago').length, pass: App.store.state.lancamentos.filter((l) => l.cartaoId === c.id && l.mesRef < App.U.mesAtual()).length }), card);
  ok('encerrar ' + card.nome + ': futuros apagados (' + card.fut + ' → ' + r6.fut + '), passado mantido (' + r6.pass + ')', r6.enc && r6.fut === 0 && r6.pass === card.pass);
  await p.uncheck('#inativos').catch(() => {}); await p.evaluate(() => App.render()); await p.waitForTimeout(300);
  ok('cartão encerrado some da tela Cartões', !(await T('#view')).includes(card.nome));
  await p.evaluate(() => App.editarLancamento(null)); await p.waitForSelector('.modal');
  ok('e da lista de cartões ao lançar uma compra', !(await p.$eval('.modal [name=cartaoId]', (s) => [...s.options].map((o) => o.text).join('|'))).includes(card.nome));
  await p.keyboard.press('Escape'); await p.waitForTimeout(200);

  await p.goto(U + '#config'); await p.waitForTimeout(400);
  ok('Configurações mostra "Lançamentos só no sistema" e "Religar"', /Lançamentos só no sistema/.test(await T('#view')) && !!(await p.$('#btnReligar')));
  await p.goto(U + '#fixas'); await p.waitForTimeout(400); await p.screenshot({ path: 'fixas.png' });
  ok('sem erros de JavaScript' + (erros.length ? ': ' + erros.slice(0, 3).join(' | ') : ''), !erros.length);
  await b.close();
})();
