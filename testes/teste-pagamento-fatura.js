// Pagamento de fatura informado pelo banco (Open Finance) marca a fatura como paga.
const { chromium } = require('playwright');
const U = process.env.U || 'file:///home/claude/financas/index.html';
const ok = (n, c) => console.log((c ? 'OK   ' : 'FALHA') + ' ' + n);
(async () => {
  const b = await chromium.launch(); const p = await (await b.newContext()).newPage(); const erros = [];
  p.on('pageerror', (e) => erros.push(e.message));
  await p.goto(U + '#config'); await p.waitForTimeout(300);
  await p.setInputFiles('#arqImport', 'planilha.xlsx'); await p.waitForSelector('.modal'); await p.click('.modal-foot .btn.primary'); await p.waitForTimeout(700);
  const r = await p.evaluate(async () => {
    const out = {}, S = () => App.store.state;
    const card = S().cartoes.find((c) => /nubank tiago/i.test(c.nome));
    await App.store.setMeta('ofMapa', { 'acc-nu': { cartaoId: card.id, desde: '2026-10-01', modo: 'novas' } });
    const itens = (m) => S().lancamentos.filter((l) => l.cartaoId === card.id && l.mesRef === m && l.tipo === 'despesa');
    const conta = { id: 'acc-nu', banco: 'MeuPluggy', nome: 'platinum', numero: '1687', fechamento: '2026-12-03', vencimento: '2026-12-10', faturas: [] };
    const base = [{ id: 'c1', contaId: 'acc-nu', data: '2026-10-20', descricao: 'MERCADO', valor: 100, tipo: 'DEBIT', status: 'POSTED' },
      { id: 'c2', contaId: 'acc-nu', data: '2026-11-08', descricao: 'PADARIA', valor: 50, tipo: 'DEBIT', status: 'PENDING' },
      { id: 'e1', contaId: 'acc-nu', data: '2026-11-07', descricao: 'Estorno de compra', valor: 30, tipo: 'CREDIT', status: 'POSTED' }];
    const dadosCom = (pags) => ({ fonte: 'pluggy', geradoEm: new Date().toISOString(), contas: [conta], transacoes: base.concat(pags) });
    await App.openfinance.receber(dadosCom([]));
    const totNov = App.U.round2(App.U.sum(itens('2026-11'), (l) => l.valor));
    out.totNov = totNov; out.antes = itens('2026-11').map((l) => l.situacao);
    // um item de dezembro marcado à mão como pago
    const manual = itens('2026-12').find((l) => l.origem === 'planilha');
    if (manual) await App.store.put('lancamentos', Object.assign({}, manual, { situacao: 'pago' }));
    // banco informa o pagamento da fatura de novembro (vence 10/11) feito em 09/11
    let r1 = await App.openfinance.receber(dadosCom([{ id: 'p1', contaId: 'acc-nu', data: '2026-11-09', descricao: 'Pagamento recebido', valor: totNov, tipo: 'CREDIT', status: 'POSTED' }]));
    out.r1 = r1.pagas; out.nov = itens('2026-11').map((l) => l.situacao);
    out.caixaPago = App.F.caixaMes('2026-11').pago;
    // pagamento parcial da fatura de dezembro, feito em 05/12 (antes do vencimento dia 10)
    const totDez = App.U.sum(itens('2026-12'), (l) => l.valor);
    const r2 = await App.openfinance.receber(dadosCom([{ id: 'p1', contaId: 'acc-nu', data: '2026-11-09', descricao: 'Pagamento recebido', valor: totNov, tipo: 'CREDIT', status: 'POSTED' },
      { id: 'p2', contaId: 'acc-nu', data: '2026-12-05', descricao: 'PAGAMENTO FATURA', valor: 20, tipo: 'CREDIT', status: 'POSTED' }]));
    out.dez = itens('2026-12').map((l) => l.descricao + ':' + App.F.situacaoDe(l) + ':' + App.F.valorPago(l)); out.totDez = totDez;
    out.manualIntacto = manual ? S().lancamentos.find((l) => l.id === manual.id).situacao === 'pago' && !(S().lancamentos.find((l) => l.id === manual.id).pagamentos || []).length : true;
    // de novo, mesmo arquivo: nada muda
    const antesJson = JSON.stringify(S().lancamentos.map((l) => [l.id, l.situacao, l.pagamentos]));
    await App.openfinance.receber(dadosCom([{ id: 'p1', contaId: 'acc-nu', data: '2026-11-09', descricao: 'Pagamento recebido', valor: totNov, tipo: 'CREDIT', status: 'POSTED' },
      { id: 'p2', contaId: 'acc-nu', data: '2026-12-05', descricao: 'PAGAMENTO FATURA', valor: 20, tipo: 'CREDIT', status: 'POSTED' }]));
    out.estavel = antesJson === JSON.stringify(S().lancamentos.map((l) => [l.id, l.situacao, l.pagamentos]));
    // pagamento some do banco (ex.: estornado): volta a pendente
    await App.openfinance.receber(dadosCom([{ id: 'p2', contaId: 'acc-nu', data: '2026-12-05', descricao: 'PAGAMENTO FATURA', valor: 20, tipo: 'CREDIT', status: 'POSTED' }]));
    out.novSemPag = itens('2026-11').map((l) => l.situacao);
    // desligar a opção tira as marcações automáticas
    await App.store.setMeta('ofMarcarPagas', false); await App.openfinance.aplicar();
    out.desligado = itens('2026-12').filter((l) => (l.pagamentos || []).some((p) => p.origem === 'openfinance')).length;
    out.manualAindaPago = manual ? S().lancamentos.find((l) => l.id === manual.id).situacao === 'pago' : true;
    out.ehPag = [App.openfinance._ehPagamento({ tipo: 'CREDIT', valor: 5, descricao: 'Estorno de compra' }), App.openfinance._ehPagamento({ tipo: 'CREDIT', valor: 5, descricao: 'Pagamento recebido' })];
    out.fatPag = [App.openfinance._faturaDoPagamento('2026-11-09', { fech: 3, venc: 10 }), App.openfinance._faturaDoPagamento('2026-11-02', { fech: 3, venc: 10 }), App.openfinance._faturaDoPagamento('2026-11-15', { fech: 3, venc: 10 }), App.openfinance._faturaDoPagamento('2026-11-25', { fech: 3, venc: 10 })];
    return out;
  });
  console.log('   ', JSON.stringify(r));
  ok('antes do pagamento a fatura de nov está pendente', r.antes.every((s) => s === 'pendente'));
  ok('pagamento do valor total marca toda a fatura de nov como paga', r.nov.length && r.nov.every((s) => s === 'pago'));
  ok('aviso "fatura paga" com o nome do cartão', (r.r1 || []).some((x) => /Nubank Tiago.*novembro/i.test(x)));
  ok('pagamento parcial (R$ 20) em dez fica como parcial', r.dez.some((x) => /:parcial:20$/.test(x)));
  ok('item marcado à mão continua como estava', r.manualIntacto);
  ok('ler o mesmo arquivo de novo não muda nada', r.estavel);
  ok('pagamento que sumiu do banco: fatura volta a pendente', r.novSemPag.every((s) => s === 'pendente'));
  ok('desligar a opção tira as marcações automáticas e mantém as manuais', r.desligado === 0 && r.manualAindaPago);
  ok('estorno não é pagamento; "Pagamento recebido" é', r.ehPag[0] === false && r.ehPag[1] === true);
  ok('qual fatura o pagamento quita: 09/11, 02/11 e 15/11 → nov; 25/11 → dez', JSON.stringify(r.fatPag) === JSON.stringify(['2026-11', '2026-11', '2026-11', '2026-12']));
  ok('sem erros de JavaScript', !erros.length);
  await b.close();
})();
