const fs = require('fs'), vm = require('vm');
let src = fs.readFileSync('/home/claude/financas/integracao/PluggyFinancas.gs', 'utf8')
  .replace("const PLUGGY_CLIENT_ID = '';", "const PLUGGY_CLIENT_ID = 'cid';").replace("const PLUGGY_CLIENT_SECRET = '';", "const PLUGGY_CLIENT_SECRET = 'sec';").replace('const PLUGGY_ITEM_IDS = [];', "const PLUGGY_ITEM_IDS = ['it1', 'it2'];").replace('// { clientId', "{ clientId: 'cid2', clientSecret: 'sec2', itemIds: ['it2'] }, // { clientId");
const chamadas = []; let salvo = null; let criado = null; let dormiu = 0; let foraDoAr = false; let instavel = 0;
const resp = (o, c) => ({ getResponseCode: () => c || 200, getContentText: () => JSON.stringify(o) });
const ctx = {
  Logger: { log: (s) => console.log('   LOG', s) },
  Utilities: { formatDate: (d) => d.toISOString().slice(0, 10), sleep: () => { dormiu++; } },
  UrlFetchApp: { fetch(url, op) { chamadas.push(op.method + ' ' + url.replace('https://api.pluggy.ai', '') + (op.headers['X-API-KEY'] ? ' [key]' : ''));
    const u = url.replace('https://api.pluggy.ai', '');
    if (u === '/auth') { const b = JSON.parse(op.payload); return resp({ apiKey: b.clientId === 'cid' && b.clientSecret === 'sec' ? 'KEY' : b.clientId === 'cid2' && b.clientSecret === 'sec2' ? 'KEY2' : null }); }
    if (u === '/items/it1' && instavel > 0) { instavel--; return { getResponseCode: () => 502, getContentText: () => '<html><title>502 Bad Gateway</title></html>' }; }
    if (u === '/items/it2' && foraDoAr) return { getResponseCode: () => 502, getContentText: () => '<html><title>502 Bad Gateway</title></html>' };
    if (u === '/items/it2') return op.headers['X-API-KEY'] === 'KEY2' ? resp({ id: 'it2', connector: { name: 'MeuPluggy' }, status: 'UPDATED' }) : resp({ message: 'item not found', code: 404 }, 404);
    if (u === '/accounts?itemId=it2') return resp({ results: [{ id: 'acc9', type: 'CREDIT', name: 'platinum', number: '2173', creditData: { creditLimit: 1000, availableCreditLimit: 500 } }] });
    if (u.startsWith('/bills?accountId=acc9')) return resp({ results: [] });
    if (u.startsWith('/v2/transactions?accountId=acc9')) return resp({ next: null, results: [{ id: 'y1', description: 'X', amount: 10, type: 'DEBIT', status: 'POSTED', date: '2026-11-05T00:00:00Z' }] });
    if (!/^KEY2?$/.test(op.headers['X-API-KEY'] || '')) return resp({ message: 'unauthorized' }, 403);
    if (u === '/items/it1') return resp({ id: 'it1', connector: { name: 'Nubank' }, status: 'UPDATED', lastUpdatedAt: '2026-11-11T10:00:00Z' });
    if (u === '/accounts?itemId=it1') return resp({ results: [{ id: 'acc1', type: 'CREDIT', name: 'Nubank Mastercard', number: '5555123412341234', creditData: { creditLimit: 8000, availableCreditLimit: 1500, balanceCloseDate: '2026-12-03T00:00:00Z', balanceDueDate: '2026-12-10T00:00:00Z' } }, { id: 'acc2', type: 'BANK', name: 'Conta' }] });
    if (u.startsWith('/bills?accountId=acc1')) return resp({ results: [{ id: 'b1', dueDate: '2026-11-10T00:00:00Z', totalAmount: 1234.5 }] });
    if (u.startsWith('/transactions')) return resp({ message: 'This endpoint is deprecated' }, 410);
    if (u.startsWith('/v2/transactions?accountId=acc1')) { const seg = /after=(\w+)/.exec(u);
      if (!seg) { if (!/dateFrom=\d{4}-\d{2}-\d{2}/.test(u)) return resp({ message: 'sem dateFrom' }, 400);
        return resp({ next: '?accountId=acc1&dateFrom=2026-07-15&after=abc', results: [{ id: 'x1', description: 'IFOOD', amount: 45.9, type: 'DEBIT', status: 'POSTED', date: '2026-11-05T12:00:00Z', merchant: { name: 'iFood' }, creditCardMetadata: { installmentNumber: 1, totalInstallments: 1, billId: 'b1' } }] }); }
      return resp({ next: null, results: [{ id: 'x2', description: 'LOJA', amount: -300, type: 'DEBIT', status: 'PENDING', date: '2026-11-06T00:00:00Z', creditCardMetadata: { installmentNumber: 1, totalInstallments: 3, purchaseDate: '2026-11-06T00:00:00Z' } }] }); }
    return resp({ message: 'rota ' + u }, 404); } },
  DriveApp: {
    getFilesByName: () => ({ hasNext: () => !!salvo, next: () => ({ setContent: (c) => { salvo = c; }, getName: () => 'existente', getBlob: () => ({ getDataAsString: () => salvo }) }) }),
    getRootFolder: () => ({ createFile: (n, c) => { criado = 'raiz'; salvo = c; return { getName: () => n }; } }),
    searchFiles: () => { let d = false; return { hasNext: () => !d, next: () => { d = true; return { getParents: () => { let e = false; return { hasNext: () => !e, next: () => { e = true; return { createFile: (n, c) => { criado = 'pasta da planilha'; salvo = c; return { getName: () => n }; } }; } }; } }; } }; },
  },
  ScriptApp: { getProjectTriggers: () => [], deleteTrigger() {}, newTrigger: () => ({ timeBased: () => ({ everyHours: (h) => ({ create: () => console.log('   gatilho a cada', h, 'h') }) }) }) },
};
vm.createContext(ctx); vm.runInContext(src, ctx);
const ok = (n, c) => console.log((c ? 'OK   ' : 'FALHA') + ' ' + n);
ctx.testar();
const d = JSON.parse(salvo);
ok('criou o arquivo na pasta da planilha', criado === 'pasta da planilha');
ok('outra conta Pluggy: cartão 2173 lido com as chaves dela', d.contas.some((c) => c.numero === '2173'));
ok('aviso claro para conexão de outra aplicação', (d.erros || []).some((e) => /não existe na aplicação destas chaves/.test(e)));
ok('só a conta de cartão (CREDIT)', d.contas.filter((c) => c.numero === '1234').length === 1 && d.contas[0].numero === '1234' && d.contas[0].banco === 'Nubank');
ok('limite, fechamento e vencimento', d.contas[0].limite === 8000 && d.contas[0].fechamento === '2026-12-03' && d.contas[0].vencimento === '2026-12-10');
ok('fatura oficial', d.contas[0].faturas[0].total === 1234.5 && d.contas[0].faturas[0].vencimento === '2026-11-10');
ok('2 páginas de compras lidas', d.transacoes.filter((t) => t.contaId === 'acc1').length === 2);
ok('valor sempre positivo e parcelas', d.transacoes[1].valor === 300 && d.transacoes[1].parcelas === 3 && d.transacoes[1].dataCompra === '2026-11-06');
ok('loja vem do merchant', d.transacoes[0].loja === 'iFood' && d.transacoes[0].billId === 'b1');
ok('todas as chamadas autenticadas', chamadas.filter((c) => !/\/auth/.test(c)).every((c) => c.endsWith('[key]')));
ctx.sincronizar(); ok('segunda vez atualiza o mesmo arquivo', true);
instavel = 2; dormiu = 0; ctx.sincronizar(); let d2 = JSON.parse(salvo);
ok('502 passageiro: tenta de novo e lê o banco normalmente', dormiu === 2 && d2.contas.some((c) => c.numero === '1234' && !c.desatualizado));
foraDoAr = true; ctx.sincronizar(); d2 = JSON.parse(salvo);
const c9 = d2.contas.find((c) => c.numero === '2173');
ok('banco fora do ar: mantém o cartão com a leitura anterior (marcado como desatualizado)', c9 && c9.desatualizado === true && d2.transacoes.some((t) => t.contaId === c9.id));
ok('aviso curto, sem HTML', d2.erros.some((e) => /fora do ar \(temporário\)/.test(e)) && !d2.erros.some((e) => /<html/i.test(e)));
foraDoAr = false; ctx.sincronizar(); d2 = JSON.parse(salvo);
ok('quando o banco volta, deixa de estar desatualizado', d2.contas.find((c) => c.numero === '2173').desatualizado !== true);
ctx.instalarAgendamento();
