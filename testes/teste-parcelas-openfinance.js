// Parcelas do Open Finance com "3/4" no texto (padrão Nubank) não podem se repetir.
const { chromium } = require('playwright');
const U = process.env.U || 'file:///home/claude/financas/index.html';
const ok = (n, c) => console.log((c ? 'OK   ' : 'FALHA') + ' ' + n);
(async () => {
  const b = await chromium.launch(); const p = await (await b.newContext()).newPage(); const erros = [];
  p.on('pageerror', (e) => erros.push(e.message));
  await p.goto(U + '#config'); await p.waitForTimeout(300);
  await p.setInputFiles('#arqImport', 'planilha.xlsx'); await p.waitForSelector('.modal'); await p.click('.modal-foot .btn.primary'); await p.waitForTimeout(700);
  const r = await p.evaluate(async () => {
    const card = App.store.state.cartoes.find((c) => /nubank tiago/i.test(c.nome));
    await App.store.setMeta('ofMapa', { 'acc-nu': { cartaoId: card.id, desde: '2026-08-01', modo: 'novas' } });
    // lixo da versão anterior: parcela prevista repetida e a parcela real com outro id
    await App.store.putMany('lancamentos', [
      { id: 'of-velho-4', origem: 'openfinance', tipo: 'despesa', descricao: 'Pague Menosa 3/4 (4/4)', valor: 42.25, mesRef: '2026-12', cartaoId: card.id, ofConta: 'acc-nu', projetado: true, ofData: '2026-08-10', situacao: 'pendente', categoria: 'Cartão de crédito' },
      { id: 'of-velho2-4', origem: 'openfinance', tipo: 'despesa', descricao: 'Pague Menosa 4/4 (4/4)', valor: 42.25, mesRef: '2026-12', cartaoId: card.id, ofConta: 'acc-nu', projetado: false, ofTx: 'n4', ofData: '2026-08-10', situacao: 'pendente', categoria: 'Cartão de crédito' }]);
    const tx = (id, j, st, bill, meta) => Object.assign({ id, contaId: 'acc-nu', data: '2026-08-10', descricao: 'Pague Menosa ' + j + '/4', loja: '', valor: 42.25, tipo: 'DEBIT', status: st, billId: bill }, meta ? { parcela: j, parcelas: 4 } : {});
    const dados = { fonte: 'pluggy', geradoEm: new Date().toISOString(), contas: [{ id: 'acc-nu', banco: 'MeuPluggy', nome: 'platinum', numero: '1687', fechamento: '2026-12-03', vencimento: '2026-12-10',
      faturas: [{ id: 'b9', vencimento: '2026-09-10', total: 1 }, { id: 'b10', vencimento: '2026-10-10', total: 1 }, { id: 'b11', vencimento: '2026-11-10', total: 1 }] }],
      transacoes: [tx('n1', 1, 'POSTED', 'b9'), tx('n2', 2, 'POSTED', 'b10'), tx('n3', 3, 'POSTED', 'b11'), tx('n4', 4, 'PENDING', null),
        { id: 'm2', contaId: 'acc-nu', data: '2026-10-15', descricao: 'FARMACIA X 2/3', loja: 'Farmácia X', valor: 30, tipo: 'DEBIT', status: 'POSTED', parcela: 2, parcelas: 3, dataCompra: '2026-09-15', billId: 'b11' },
        { id: 'm1', contaId: 'acc-nu', data: '2026-09-15', descricao: 'FARMACIA X 1/3', loja: 'Farmácia X', valor: 30, tipo: 'DEBIT', status: 'POSTED', parcela: 1, parcelas: 3, dataCompra: '2026-09-15', billId: 'b10' },
        { id: 'd1', contaId: 'acc-nu', data: '2026-11-08', descricao: 'UBER TRIP 05/11', valor: 19.9, tipo: 'DEBIT', status: 'PENDING' }] };
    await App.openfinance.receber(dados);
    const L = App.store.state.lancamentos.filter((l) => l.origem === 'openfinance');
    const res = { pm: L.filter((l) => /pague/i.test(l.descricao)).map((l) => l.mesRef + ' ' + l.descricao + (l.projetado ? ' prev' : '')).sort(),
      fx: L.filter((l) => /farm/i.test(l.descricao)).map((l) => l.mesRef + ' ' + l.descricao + (l.projetado ? ' prev' : '')).sort(),
      uber: L.filter((l) => /uber/i.test(l.descricao)).map((l) => l.descricao), velhos: L.filter((l) => /velho/.test(l.id)).length };
    await App.openfinance.receber(dados);
    res.n2 = App.store.state.lancamentos.filter((l) => l.origem === 'openfinance').length; res.n1 = L.length;
    return res;
  });
  console.log('   ', JSON.stringify(r));
  ok('Pague Menosa: 4 parcelas, uma por fatura (set, out, nov, dez), sem previstas repetidas', JSON.stringify(r.pm) === JSON.stringify(['2026-09 Pague Menosa (1/4)', '2026-10 Pague Menosa (2/4)', '2026-11 Pague Menosa (3/4)', '2026-12 Pague Menosa (4/4)']));
  ok('Farmácia 3×: 1/3 out, 2/3 nov, 3/3 dez prevista', JSON.stringify(r.fx) === JSON.stringify(['2026-10 Farmácia X (1/3)', '2026-11 Farmácia X (2/3)', '2026-12 Farmácia X (3/3) prev']));
  ok('"UBER TRIP 05/11" é data, não parcela', r.uber.length === 1 && r.uber[0] === 'UBER TRIP 05/11');
  ok('repetidas da versão anterior foram removidas', r.velhos === 0);
  ok('ler o mesmo arquivo de novo não muda nada', r.n1 === r.n2);
  ok('sem erros de JavaScript', !erros.length);
  await b.close();
})();
