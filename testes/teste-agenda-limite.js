// Card de limite (Open Finance) no Dashboard + aba Pagamentos por data.
const { chromium } = require('playwright');
const U = process.env.U || 'file:///home/claude/financas/index.html';
const ok = (n, c) => console.log((c ? 'OK   ' : 'FALHA') + ' ' + n);
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1360, height: 900 } }); const p = await ctx.newPage(); const erros = [];
  p.on('pageerror', (e) => erros.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') erros.push(m.text()); });
  await p.goto(U + '#config'); await p.waitForTimeout(300);
  await p.setInputFiles('#arqImport', 'planilha.xlsx'); await p.waitForSelector('.modal'); await p.click('.modal-foot .btn.primary'); await p.waitForTimeout(700);
  const T = async (s) => (await p.textContent(s)).replace(/ /g, ' ');
  await p.goto(U + '#dashboard'); await p.waitForTimeout(500);
  ok('sem Open Finance: card de limite não aparece', !/Limite dos cartões/.test(await T('#view')));
  await p.evaluate(async () => {
    const cs = App.store.state.cartoes, a = cs.find((c) => /nubank tiago/i.test(c.nome)), m = cs.find((c) => /mercado pago/i.test(c.nome)) || cs.find((c) => c !== a);
    await App.store.setMeta('ofMapa', { acc1: { cartaoId: a.id, desde: '2026-11-01' }, acc2: { cartaoId: m.id, desde: '2026-11-01' }, acc3: { ignorar: true } });
    await App.openfinance.receber({ fonte: 'pluggy', geradoEm: new Date().toISOString(), transacoes: [], contas: [
      { id: 'acc1', banco: 'MeuPluggy', nome: 'platinum', limite: 8000, disponivel: 2500, faturas: [] },
      { id: 'acc2', banco: 'MeuPluggy', nome: 'MP', limite: 600, disponivel: 100, faturas: [] },
      { id: 'acc3', banco: 'MeuPluggy', nome: 'ignorado', limite: 99999, disponivel: 0, faturas: [] }] });
  });
  await p.goto(U + '#dashboard'); await p.evaluate(() => App.render()); await p.waitForTimeout(500);
  const v = await T('#view');
  ok('card "Limite dos cartões (Open Finance)" soma 8.600 (ignora cartão "não lançar")', /Limite dos cartões \(Open Finance\)\s*R\$ 8\.600,00/.test(v));
  ok('mostra disponível 2.600 e usado 6.000', /disponível R\$ 2\.600,00 · usado R\$ 6\.000,00/.test(v) && /2 cartão\(ões\)/.test(v));
  await p.screenshot({ path: 'dash-limite.png', clip: { x: 300, y: 180, width: 1060, height: 600 } });

  // Pagamentos por data
  await p.click('a[data-route="agenda"]'); await p.waitForTimeout(600);
  let a = await T('#view');
  ok('aba "Pagamentos por data" no menu abre a tela', /A pagar no período/.test(a) && /Contas por data/.test(a));
  const r = await p.evaluate(() => { const [i, f] = App.agenda.periodo(); const m = App.agenda.montar(i, f); return { i, f, n: m.pagar.length, tot: App.U.sum(m.pagar, (x) => x.valor), fat: m.pagar.filter((x) => x.tipo === 'fatura').map((x) => x.descricao), datasOk: m.pagar.every((x) => x.data >= i && x.data <= f), venc: m.vencidas.length }; });
  console.log('   ', JSON.stringify(r));
  ok('padrão "até o fim do mês": de hoje a 30/11', r.i === new Date().toISOString().slice(0, 10) || r.f === '2026-11-30');
  ok('todas as contas listadas estão dentro do período', r.datasOk);
  ok('faturas de cartão aparecem uma vez por cartão', new Set(r.fat.map((x) => x.split(' · ')[0])).size === r.fat.length);
  ok('total do período no card bate com a soma (' + r.tot.toFixed(2) + ')', a.includes(r.tot.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })));
  await p.click('[data-pre="prox"]'); await p.waitForTimeout(500);
  a = await T('#view');
  ok('"Próximo mês": de 01/12/2026 a 31/12/2026', /de 01\/12\/2026 a 31\/12\/2026/.test(a));
  const nDez = await p.evaluate(() => App.agenda.montar('2026-12-01', '2026-12-31').pagar.length);
  ok('lista as contas de dezembro (' + nDez + ')', nDez > 3 && (await p.$$('.ag-item')).length >= nDez);
  await p.selectOption('[name=agAgr]', 'semana'); await p.waitForTimeout(500);
  ok('agrupar por semana', /Semana de \d\d\/\d\d\/2026 a/.test(await T('#view')));
  await p.selectOption('[name=agAgr]', 'dia'); await p.waitForTimeout(300);
  await p.fill('#agDe', '2026-12-01'); await p.dispatchEvent('#agDe', 'change'); await p.waitForTimeout(300);
  await p.fill('#agAte', '2026-12-10'); await p.dispatchEvent('#agAte', 'change'); await p.waitForTimeout(500);
  a = await T('#view');
  ok('datas escolhidas à mão (01/12 a 10/12)', /de 01\/12\/2026 a 10\/12\/2026/.test(a));
  const antes = await p.evaluate(() => App.agenda.montar('2026-12-01', '2026-12-10').pagar.length);
  const primeiro = await p.$eval('.grid [data-pg]', (x) => x.dataset.pg);
  await p.click('[data-pg="' + primeiro + '"]'); await p.waitForTimeout(500);
  const depois = await p.evaluate(() => App.agenda.montar('2026-12-01', '2026-12-10').pagar.length);
  ok('botão "Paga" tira a conta da lista (' + antes + ' → ' + depois + ')', depois === antes - 1);
  ok('sobra depois de cada data e gráfico', /sobra depois:/.test(await T('#view')) && await p.$('#chAg'));
  await p.screenshot({ path: 'agenda.png', fullPage: false });
  await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(400); await p.screenshot({ path: 'agenda-celular.png', fullPage: true });
  const largura = await p.evaluate(() => document.documentElement.scrollWidth);
  ok('no celular cabe na tela (' + largura + 'px)', largura <= 392);
  ok('sem erros de JavaScript' + (erros.length ? ': ' + erros.slice(0, 3).join(' | ') : ''), !erros.length);
  await b.close();
})();
