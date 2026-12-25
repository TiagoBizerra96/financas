/* Relatórios — 15 relatórios sobre os lançamentos, cartões (Open Finance), contas fixas e dívidas. */
(function (App) {
  'use strict';
  const U = App.U, F = App.F, ui = App.ui, Ch = App.charts;
  let aba = 'diarios', mes = null, ano = null, pessoa = 'todos', lojasPeriodo = 'mes', diarioModo = 'compras', dividaOrdem = 'fim';

  const ABAS = [
    ['diarios', 'Gastos diários'], ['categorias', 'Por categoria'], ['lojas', 'Onde mais gasta'], ['pessoa', 'Por pessoa'],
    ['mensal', '12 meses'], ['ritmo', 'Ritmo do mês'], ['anomalias', 'Fora do padrão'], ['futuro', 'Cartões: futuro'],
    ['parcelas', 'Parcelamentos'], ['dividas', 'Quitação das dívidas'], ['fixas', 'Fixas e assinaturas'],
    ['fechamento', 'Fechamento do mês'], ['anual', 'Resumo do ano'], ['metas', 'Metas'], ['atrasos', 'Atrasos'],
  ];
  const USA_PESSOA = ['diarios', 'categorias', 'lojas', 'ritmo', 'anomalias', 'futuro', 'parcelas', 'metas', 'anual'];
  const USA_MES = ['diarios', 'categorias', 'lojas', 'pessoa', 'mensal', 'ritmo', 'anomalias', 'fixas', 'fechamento', 'metas'];

  /* ---------------- utilitários ---------------- */
  const somaDias = (iso, n) => new Date(Date.parse(iso + 'T12:00:00') + n * 864e5).toISOString().slice(0, 10);
  const diasNoMes = (m) => +somaDias(U.mesAdd(m, 1) + '-01', -1).slice(8, 10);
  const DSEM = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
  const dsem = (iso) => new Date(iso + 'T12:00:00').getDay();
  const st = () => App.store.state;
  const cardDe = (l) => l.cartaoId && st().cartoes.find((c) => c.id === l.cartaoId);
  const semParcela = (s) => String(s || '').replace(/\s*\(\d+\/\d+\)\s*$/, '').trim();
  const parcelaDe = (l) => { const m = String(l.descricao || '').match(/\((\d+)\/(\d+)\)\s*$/); return m ? { k: +m[1], n: +m[2] } : null; };
  const brl = U.brl;
  const pctTxt = (v) => (v == null || !isFinite(v) ? '—' : (v > 0 ? '+' : '') + U.pct(v));
  const tabela = (cab, linhas, rodape) => '<div class="table-wrap"><table><thead><tr>' + cab.map((c) => '<th' + (c.num ? ' class="num"' : '') + '>' + c.t + '</th>').join('') + '</tr></thead><tbody>' +
    (linhas.length ? linhas.join('') : '<tr><td colspan="' + cab.length + '" class="muted">Nada para mostrar.</td></tr>') + '</tbody>' + (rodape || '') + '</table></div>';
  const tr = (cels) => '<tr>' + cels.map((c) => (typeof c === 'object' && c !== null ? '<td class="' + (c.num ? 'num ' : '') + (c.cls || '') + '">' + c.v + '</td>' : '<td>' + c + '</td>')).join('') + '</tr>';
  const n$ = (v, cls) => ({ v: brl(v), num: true, cls: cls || '' });
  const painel = (titulo, corpo, extra) => '<section class="panel"><div class="panel-head"><h2 style="margin:0">' + titulo + '</h2>' + (extra || '') + '</div>' + corpo + '</section>';
  const canvas = (id, cls) => '<div class="chart-box ' + (cls || '') + '"><canvas id="' + id + '"></canvas></div>';
  const hint = (t) => '<p class="hint">' + t + '</p>';

  /* ---------------- categoria "de verdade" (compras do cartão ganham a categoria do banco) ---------------- */
  const JUROS = 'Juros, multas e tarifas';
  const MAPA_BANCO = {
    'taxi and ride-hailing': 'Transporte por app', 'services': 'Serviços', 'shopping': 'Compras', 'transfers': 'Pix e transferências no cartão', 'transfer - foreign exchange': 'Compras internacionais',
    'groceries': 'Mercado', 'supermarkets': 'Mercado', 'eating out': 'Restaurantes e lanches', 'food delivery': 'Delivery', 'digital services': 'Assinaturas e serviços digitais', 'streaming': 'Assinaturas e serviços digitais',
    'interests charged': JUROS, 'late payment and overdraft costs': JUROS, 'tax on financial operations': JUROS, 'bank fees': JUROS, 'pharmacy': 'Saúde e farmácia', 'health': 'Saúde e farmácia',
    'clothing': 'Roupas', 'bookstore': 'Educação', 'education': 'Educação', 'cashback': 'Estornos e cashback', 'credit card payment': 'Pagamento de fatura', 'gas stations': 'Combustível',
    'entertainment': 'Lazer', 'leisure': 'Lazer', 'travel': 'Viagem', 'accommodation': 'Viagem', 'telecommunications': 'Telefone e internet', 'electronics': 'Eletrônicos', 'pet supplies and vet': 'Pet',
    'insurance': 'Seguros', 'parking': 'Transporte', 'public transportation': 'Transporte', 'gyms and fitness centers': 'Saúde e farmácia', 'houseware': 'Casa',
  };
  const PALAVRAS = [
    [/JUROS|MULTA|\bIOF\b|ENCARGO|TARIFA|ANUIDADE|ROTATIVO|MORA\b/, JUROS], [/^ESTORNO/, 'Estornos e cashback'], [/VALOR OFICIAL DO BANCO|OUTROS VALORES DA FATURA/, 'Ajuste da fatura (banco)'],
    [/PARC\.?\s*FATURA|PARCELAMENTO DE FATURA/, 'Parcelamento de fatura'], [/UBER|\b99\b|99 RIDE/, 'Transporte por app'], [/IFOOD|IFD\*/, 'Delivery'],
    [/DROGARIA|FARMAC|PAGUE MENOS|DROGASIL|RAIA/, 'Saúde e farmácia'], [/NETFLIX|SPOTIFY|APPLE\.COM|GOOGLE|YOUTUBE|CLAUDE|ANTHROPIC|PRIME VIDEO|DISNEY|DEEZER|MAX\b|GLOBOPLAY|CHATGPT|OPENAI/, 'Assinaturas e serviços digitais'],
    [/HIPER|ATACAD|ATAKAREJO|SUPERMERC|MERCEARIA|HORTI|ASSAI|ATACAREJO|GBARBOSA|EXTRA\b/, 'Mercado'], [/POSTO|SHELL|IPIRANGA|PETROBRAS/, 'Combustível'], [/MC ?DONALD|BURGER|PIZZA|LANCH|BAR\b|RESTAUR/, 'Restaurantes e lanches'],
    [/RECARGAPAY|RECARGA/, 'Telefone e internet'],
  ];
  function catDe(l) {
    if (l.tipo === 'receita') return l.categoria || 'Receita';
    const n = U.norm(l.descricao);
    for (const [re, c] of PALAVRAS.slice(0, 4)) if (re.test(n)) return c;
    if (l.categoria && l.categoria !== 'Cartão de crédito') return l.categoria;
    const partes = String(l.observacoes || '').split(' · ').map((x) => x.trim().toLowerCase());
    for (const p of partes) if (MAPA_BANCO[p]) return MAPA_BANCO[p];
    for (const [re, c] of PALAVRAS.slice(4)) if (re.test(n)) return c;
    return 'Fatura sem detalhe (planilha/manual)';
  }
  const NAO_CONSUMO = ['Pagamento de fatura', 'Ajuste da fatura (banco)', 'Estornos e cashback'];

  /* ---------------- dono (Iasmym / Tiago / Casal) ---------------- */
  const PESSOAS = ['Iasmym', 'Tiago', 'Casal'];
  const donos = () => App.store.getMeta('donosCartao', {}) || {};
  function donoCartao(c) {
    const d = donos()[c.id]; if (d) return d;
    const n = U.norm(c.nome); return /IASMYM/.test(n) ? 'Iasmym' : /TIAGO/.test(n) ? 'Tiago' : 'Casal';
  }
  function pessoaDe(l) {
    const c = cardDe(l); if (c) return donoCartao(c);
    const n = U.norm(l.descricao); return /IASMYM/.test(n) ? 'Iasmym' : /TIAGO/.test(n) ? 'Tiago' : 'Casal';
  }
  const filtroP = (l) => pessoa === 'todos' || pessoaDe(l) === pessoa;

  /* ---------------- bases ---------------- */
  /** Despesas do mês (mês de referência), sem reserva. */
  const despesasMes = (m, semFiltro) => st().lancamentos.filter((l) => l.tipo === 'despesa' && l.mesRef === m && App.Categorias.grupoDe(l) !== 'reserva' && (semFiltro || filtroP(l)));
  /** Loja: nome limpo do estabelecimento. */
  function lojaDe(l) {
    let s = semParcela(l.descricao).replace(/^Estorno\/crédito:\s*/i, '');
    const n = U.norm(s);
    if (/^(COMPRA|FATURA|COMPRAS)\b/.test(n) && n.length < 12) { const c = cardDe(l); return 'Compra no ' + (c ? c.nome.replace(/^Cartão\s+/i, '') : 'cartão'); }
    if (/UBER/.test(n)) return 'Uber'; if (/\b99\b|99 RIDE/.test(n)) return '99'; if (/IFOOD/.test(n)) return 'iFood';
    s = s.replace(/^(DL|MP|IFD|PICPAY|NEONPAG|INFPAY|JIM\.COM|RECARGAPAY|CAPPTA|PAG|EC|PG|SUMUP|STONE)\s*\*\s*/i, '').replace(/^NEONPAG\*Pix\s*/i, 'Pix ')
      .replace(/\s+\d+\/\d+$/, '').replace(/\s{2,}.*$/, '').replace(/\s+(SALVADOR|SAO PAULO|BR)(\s+BR)?$/i, '').trim();
    return U.titulo ? U.titulo(s.toLowerCase()) : s;
  }
  /** Compras (cada compra uma vez, com o valor total, na data da compra). */
  function compras(de, ate, modo) {
    const vistos = new Map(), out = [];
    st().lancamentos.forEach((l) => {
      if (l.tipo !== 'despesa' || !(l.valor > 0) || !filtroP(l)) return;
      const c = cardDe(l), grupo = App.Categorias.grupoDe(l), cat = catDe(l);
      if (NAO_CONSUMO.includes(cat) || cat === 'Parcelamento de fatura') return;
      const ehCompraCartao = c && c.tipo !== 'emprestimo' && (l.origem === 'openfinance' || l.dataCompra);
      if (!ehCompraCartao) {
        if (grupo === 'reserva') return;
        if (modo === 'compras' && grupo !== 'variavel') return;
        if (cat === JUROS && modo === 'compras') return;
        const d = l.data; if (!d || d < de || d > ate) return;
        out.push({ data: d, valor: l.valor, descricao: semParcela(l.descricao), loja: lojaDe(l), categoria: cat, pessoa: pessoaDe(l), cartao: c ? c.nome : (l.formaPagamento || ''), n: 1 });
        return;
      }
      if (cat === JUROS && modo === 'compras') return;
      const k = l.grupoCompra || l.id;
      const d = l.dataCompra || l.data;
      if (vistos.has(k)) { const x = vistos.get(k); x.valor = U.round2(x.valor + l.valor); x.qtd++; return; }
      if (!d || d < de || d > ate) { vistos.set(k, { valor: 0, qtd: 0, fora: true }); return; }
      const p = parcelaDe(l);
      const x = { data: d, valor: l.valor, descricao: semParcela(l.descricao), loja: lojaDe(l), categoria: cat, pessoa: pessoaDe(l), cartao: c.nome, n: p ? p.n : 1, qtd: 1 };
      vistos.set(k, x); out.push(x);
    });
    // compra parcelada com parcelas que não estão no sistema: estima pelo nº de parcelas
    out.forEach((x) => { if (x.n > 1 && x.qtd && x.qtd < x.n) x.valor = U.round2((x.valor / x.qtd) * x.n); });
    return out.sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : b.valor - a.valor));
  }
  const inicioMes = (m) => m + '-01', fimMes = (m) => m + '-' + String(diasNoMes(m)).padStart(2, '0');
  const porChave = (arr, fk, fv) => { const o = new Map(); arr.forEach((x) => { const k = fk(x); o.set(k, U.round2((o.get(k) || 0) + fv(x))); }); return o; };
  const ordenarMapa = (m) => [...m.entries()].sort((a, b) => b[1] - a[1]);

  /* ===================== RELATÓRIOS ===================== */
  const R = {};

  // 15. Gastos diários
  R.diarios = () => {
    const ini = inicioMes(mes), fim = fimMes(mes), hoje = U.hojeISO();
    const cs = compras(ini, fim, diarioModo);
    const dias = []; for (let d = ini; d <= fim; d = somaDias(d, 1)) dias.push(d);
    const porDia = porChave(cs, (x) => x.data, (x) => x.valor);
    const ate = mes === U.mesAtual() ? hoje : fim;
    const passados = dias.filter((d) => d <= ate);
    const total = U.sum(cs, (x) => x.valor), totAte = U.sum(cs.filter((x) => x.data <= ate), (x) => x.valor);
    const media = passados.length ? totAte / passados.length : 0;
    const semGasto = passados.filter((d) => !porDia.get(d)).length;
    const topo = [...porDia.entries()].sort((a, b) => b[1] - a[1])[0];
    const semana = [0, 0, 0, 0, 0, 0, 0], semanaN = [0, 0, 0, 0, 0, 0, 0];
    passados.forEach((d) => { semana[dsem(d)] += porDia.get(d) || 0; semanaN[dsem(d)]++; });
    const grupos = U.groupBy(cs, (x) => x.data);
    const html =
      '<section class="panel" style="padding:10px 16px"><div class="chips">' + [['compras', 'Só compras do dia a dia'], ['tudo', 'Tudo (inclui contas e boletos)']].map((o) => '<button class="chip' + (diarioModo === o[0] ? ' on' : '') + '" data-dm="' + o[0] + '">' + o[1] + '</button>').join('') + '</div>' +
      hint('Compras no cartão contam no <b>dia da compra</b>, com o valor total (parceladas também). ' + (diarioModo === 'compras' ? 'Contas fixas, empréstimos e juros ficam de fora.' : 'Contas e boletos contam no dia do vencimento.')) + '</section>' +
      '<section class="kpis">' +
      ui.kpi({ rotulo: 'Gasto no mês', valor: brl(total), icone: 'cash', sub: cs.length + ' compra(s)' }) +
      ui.kpi({ rotulo: 'Média por dia', valor: brl(media), icone: 'calendar', sub: 'em ' + passados.length + ' dia(s)' + (mes === U.mesAtual() ? ' até hoje' : '') }) +
      ui.kpi({ rotulo: 'Dia que mais gastou', valor: topo ? brl(topo[1]) : '—', icone: 'up', nivel: 'warn', sub: topo ? U.dataBR(topo[0]) + ' (' + DSEM[dsem(topo[0])] + ')' : 'nenhum' }) +
      ui.kpi({ rotulo: 'Dias sem gastar', valor: String(semGasto), icone: 'check', nivel: 'good', sub: 'de ' + passados.length + ' dia(s)' }) + '</section>' +
      '<div class="grid g-2-1">' + painel('Quanto saiu em cada dia', canvas('chDia', 'tall')) + painel('Média por dia da semana', canvas('chSem', 'tall')) + '</div>' +
      painel('Dia a dia', [...dias].reverse().filter((d) => grupos[d]).map((d) => '<details class="ag-dia"><summary class="ag-head" style="cursor:pointer"><b>' + U.dataBR(d) + ' (' + DSEM[dsem(d)] + ')</b><span><b>' + brl(porDia.get(d)) + '</b> · ' + grupos[d].length + ' compra(s)</span></summary>' +
        grupos[d].map((x) => '<div class="ag-item"><span class="ag-desc">' + U.esc(x.descricao) + ' <small class="muted">' + U.esc(x.categoria) + ' · ' + U.esc(x.cartao || '') + (x.n > 1 ? ' · em ' + x.n + '×' : '') + ' · ' + x.pessoa + '</small></span><span class="ag-val">' + brl(x.valor) + '</span></div>').join('') + '</details>').join('') || '<p class="muted">Nenhum gasto neste mês.</p>');
    return { html, depois: () => {
      Ch.render('chDia', { type: 'bar', data: { labels: dias.map((d) => d.slice(8)), datasets: [{ label: 'Gasto no dia', data: dias.map((d) => porDia.get(d) || 0), backgroundColor: dias.map((d) => (d > ate ? Ch.alpha('#5b6f82', 0.3) : Ch.cor.accent())) },
        { type: 'line', label: 'Média por dia', data: dias.map(() => U.round2(media)), borderColor: Ch.cor.warn(), borderDash: [5, 4], pointRadius: 0 }] } });
      Ch.render('chSem', { type: 'bar', data: { labels: DSEM, datasets: [{ label: 'Média', data: semana.map((v, i) => (semanaN[i] ? U.round2(v / semanaN[i]) : 0)), backgroundColor: Ch.cor.variavel() }] }, options: { plugins: { legend: { display: false } } } });
    } };
  };

  // 1. Por categoria
  R.categorias = () => {
    const atual = porChave(despesasMes(mes), catDe, (l) => l.valor);
    const ant = [1, 2, 3].map((i) => porChave(despesasMes(U.mesAdd(mes, -i)), catDe, (l) => l.valor));
    const media = (c) => U.round2((ant[0].get(c) || 0) / 3 + (ant[1].get(c) || 0) / 3 + (ant[2].get(c) || 0) / 3);
    const lista = ordenarMapa(atual).filter((x) => Math.abs(x[1]) > 0.004);
    const total = U.sum(lista.filter((x) => x[1] > 0), (x) => x[1]);
    const linhas = lista.map(([c, v]) => { const m = media(c), d = m ? (v - m) / m : null;
      return tr([U.esc(c), n$(v), { v: total ? U.pct(v / total) : '—', num: true }, n$(m), { v: d == null ? 'novo' : '<span class="' + (d > 0.15 ? 'neg' : d < -0.15 ? 'pos' : '') + '">' + pctTxt(d) + '</span>', num: true }]); });
    const html = '<section class="kpis">' + ui.kpi({ rotulo: 'Gastos de ' + U.mesLongo(mes), valor: brl(total), icone: 'pie', sub: lista.length + ' categoria(s)' }) +
      (lista[0] ? ui.kpi({ rotulo: 'Maior categoria', valor: brl(lista[0][1]), icone: 'up', sub: U.esc(lista[0][0]) + ' · ' + U.pct(lista[0][1] / total) }) : '') + '</section>' +
      '<div class="grid g-2-1">' + painel('Categorias do mês', tabela([{ t: 'Categoria' }, { t: 'Valor', num: true }, { t: '% do total', num: true }, { t: 'Média 3 meses', num: true }, { t: 'vs. média', num: true }], linhas) +
        hint('Compras do cartão ganham a categoria que o banco informa (Mercado, Transporte por app, Delivery…). Vermelho: mais de 15% acima da média dos 3 meses anteriores.')) +
      painel('Divisão', canvas('chCat', 'tall')) + '</div>';
    return { html, depois: () => Ch.render('chCat', { type: 'doughnut', data: { labels: lista.filter((x) => x[1] > 0).map((x) => x[0]), datasets: [{ data: lista.filter((x) => x[1] > 0).map((x) => x[1]), backgroundColor: Ch.paleta }] }, options: { plugins: { legend: { position: 'bottom' } } } }) };
  };

  // 2. Onde mais gasta
  R.lojas = () => {
    const [de, ate] = lojasPeriodo === 'ano' ? [mes.slice(0, 4) + '-01-01', mes.slice(0, 4) + '-12-31'] : [inicioMes(mes), fimMes(mes)];
    const cs = compras(de, ate, 'compras');
    const g = new Map(); cs.forEach((x) => { const k = U.norm(x.loja).split(' ').slice(0, 2).join(' ') || '?'; const o = g.get(k) || { nome: x.loja, n: 0, total: 0, cat: x.categoria }; o.n++; o.total = U.round2(o.total + x.valor); g.set(k, o); });
    const lista = [...g.values()].sort((a, b) => b.total - a.total);
    const top = lista.slice(0, 10), total = U.sum(cs, (x) => x.valor);
    const html = '<section class="panel" style="padding:10px 16px"><div class="chips">' + [['mes', U.mesLongo(mes)], ['ano', 'Ano de ' + mes.slice(0, 4)]].map((o) => '<button class="chip' + (lojasPeriodo === o[0] ? ' on' : '') + '" data-lp="' + o[0] + '">' + o[1] + '</button>').join('') + '</div></section>' +
      '<div class="grid g-2-1">' + painel('Top 10 lugares', canvas('chLoja', 'tall')) +
      painel('Resumo', '<p>' + cs.length + ' compra(s) em ' + lista.length + ' lugar(es), total <b>' + brl(total) + '</b>.</p>' + (top[0] ? '<p>Campeão: <b>' + U.esc(top[0].nome) + '</b> — ' + top[0].n + ' compra(s), ' + brl(top[0].total) + ' (' + U.pct(top[0].total / total) + ' de tudo).</p>' : '')) + '</div>' +
      painel('Todos os lugares', tabela([{ t: 'Lugar' }, { t: 'Categoria' }, { t: 'Compras', num: true }, { t: 'Total', num: true }, { t: 'Média por compra', num: true }],
        lista.slice(0, 40).map((o) => tr([U.esc(o.nome), U.esc(o.cat), { v: o.n, num: true }, n$(o.total), n$(o.total / o.n)]))) + hint('Pelas compras dos cartões (Open Finance) e despesas variáveis. Compras parceladas contam uma vez, com o valor total.'));
    return { html, depois: () => Ch.render('chLoja', { type: 'bar', data: { labels: top.map((o) => o.nome.slice(0, 22)), datasets: [{ label: 'Total', data: top.map((o) => o.total), backgroundColor: Ch.paleta }] }, options: { indexAxis: 'y', plugins: { legend: { display: false } }, scales: { x: { ticks: { callback: (v) => U.brl0(v) } }, y: { ticks: { callback: function (v) { return this.getLabelForValue(v); } } } } } }) };
  };

  // 3. Por pessoa
  R.pessoa = () => {
    const ds = despesasMes(mes, true);
    const tot = porChave(ds, pessoaDe, (l) => l.valor);
    const total = U.sum(ds, (l) => l.valor);
    const cats = PESSOAS.map((p) => ({ p, top: ordenarMapa(porChave(ds.filter((l) => pessoaDe(l) === p), catDe, (l) => l.valor)).slice(0, 5) }));
    const cartoes = st().cartoes.filter((c) => !c.encerrado);
    const porCartao = porChave(ds.filter((l) => l.cartaoId), (l) => l.cartaoId, (l) => l.valor);
    const html = '<section class="kpis">' + PESSOAS.map((p) => ui.kpi({ rotulo: p, valor: brl(tot.get(p) || 0), icone: p === 'Casal' ? 'house' : 'wallet', sub: total ? U.pct((tot.get(p) || 0) / total) + ' dos gastos de ' + U.mesLabel(mes) : '' })).join('') + '</section>' +
      '<div class="grid g3">' + cats.map((c) => painel(c.p + ': onde mais gastou', c.top.length ? c.top.map(([k, v]) => '<div class="ag-item"><span class="ag-desc">' + U.esc(k) + '</span><span class="ag-val">' + brl(v) + '</span></div>').join('') : '<p class="muted">Nada.</p>')).join('') + '</div>' +
      painel('De quem é cada cartão', tabela([{ t: 'Cartão' }, { t: 'Dono' }, { t: 'Gasto em ' + U.mesLabel(mes), num: true }],
        cartoes.map((c) => tr([U.esc(c.nome), ui.select('dono-' + c.id, PESSOAS, donoCartao(c), 'data-dono="' + U.esc(c.id) + '"'), n$(porCartao.get(c.id) || 0)]))) +
        hint('Cartões com "Iasmym" ou "Tiago" no nome já vêm com o dono certo; os outros ficam como Casal até você escolher. Contas sem cartão ficam como Casal (ou da pessoa citada na descrição).'));
    return { html, depois: (view) => view.querySelectorAll('[data-dono]').forEach((s) => s.addEventListener('change', async () => { const d = Object.assign({}, donos()); d[s.dataset.dono] = s.value; await App.store.setMeta('donosCartao', d); ui.toast('Dono do cartão atualizado.', 'good'); })) };
  };

  // 4. 12 meses
  R.mensal = () => {
    const meses = U.mesRange(U.mesAdd(mes, -11), mes);
    const rs = meses.map((m) => F.resumoMes(m));
    let acum = 0; const acumul = rs.map((r) => (acum = U.round2(acum + r.saldo)));
    const comDados = rs.filter((r) => r.qtd);
    const media = (f) => (comDados.length ? U.sum(comDados, f) / comDados.length : 0);
    const melhor = comDados.slice().sort((a, b) => b.saldo - a.saldo)[0], pior = comDados.slice().sort((a, b) => a.saldo - b.saldo)[0];
    const html = '<section class="kpis">' + ui.kpi({ rotulo: 'Receita média', valor: brl(media((r) => r.receitas)), icone: 'wallet' }) + ui.kpi({ rotulo: 'Gasto médio', valor: brl(media((r) => r.gastos)), icone: 'cash' }) +
      ui.kpi({ rotulo: 'Sobra acumulada (12 meses)', valor: brl(acum), icone: 'trend', nivel: acum < 0 ? 'bad' : 'good' }) +
      ui.kpi({ rotulo: 'Melhor / pior mês', valor: melhor ? U.mesLabel(melhor.mes) + ' / ' + U.mesLabel(pior.mes) : '—', icone: 'calendar', sub: melhor ? brl(melhor.saldo) + ' / ' + brl(pior.saldo) : '' }) + '</section>' +
      painel('Receita × gastos × sobra', canvas('chMes', 'tall')) +
      painel('Mês a mês', tabela([{ t: 'Mês' }, { t: 'Receita', num: true }, { t: 'Gastos', num: true }, { t: 'Sobra', num: true }, { t: 'Sobra acumulada', num: true }, { t: '% da renda', num: true }],
        rs.map((r, i) => tr([U.mesLongo(r.mes), n$(r.receitas), n$(r.gastos), n$(r.saldo, r.saldo < 0 ? 'neg' : 'pos'), n$(acumul[i], acumul[i] < 0 ? 'neg' : ''), { v: isFinite(r.comprometimento) ? U.pct(r.comprometimento) : '—', num: true }])).reverse()));
    return { html, depois: () => Ch.render('chMes', { type: 'bar', data: { labels: meses.map(U.mesLabel), datasets: [
      { label: 'Receita', data: rs.map((r) => r.receitas), backgroundColor: Ch.cor.receita() }, { label: 'Gastos', data: rs.map((r) => r.gastos), backgroundColor: Ch.cor.bad() },
      { type: 'line', label: 'Sobra acumulada', data: acumul, borderColor: Ch.cor.accent(), tension: 0.3, pointRadius: 3 }] } }) };
  };

  // 5. Ritmo do mês
  R.ritmo = () => {
    const ant = U.mesAdd(mes, -1), n = diasNoMes(mes), hoje = U.hojeISO();
    const acumDia = (m) => { const cs = compras(inicioMes(m), fimMes(m), 'compras'); const p = porChave(cs, (x) => +x.data.slice(8, 10), (x) => x.valor); let a = 0; return Array.from({ length: 31 }, (_, i) => (a = U.round2(a + (p.get(i + 1) || 0)))); };
    const a1 = acumDia(mes), a0 = acumDia(ant);
    const diaHoje = mes === U.mesAtual() ? +hoje.slice(8, 10) : n;
    const ate = a1[diaHoje - 1] || 0, antMesmoDia = a0[Math.min(diaHoje, diasNoMes(ant)) - 1] || 0, antTotal = a0[diasNoMes(ant) - 1] || 0;
    const proj = diaHoje ? U.round2((ate / diaHoje) * n) : 0;
    const dif = antMesmoDia ? (ate - antMesmoDia) / antMesmoDia : null;
    const fixas = U.sum(despesasMes(mes).filter((l) => !['variavel'].includes(App.Categorias.grupoDe(l)) && !(cardDe(l) && cardDe(l).tipo !== 'emprestimo' && l.origem === 'openfinance')), (l) => l.valor);
    const html = '<section class="kpis">' +
      ui.kpi({ rotulo: 'Gasto até ' + (mes === U.mesAtual() ? 'hoje' : 'o fim do mês'), valor: brl(ate), icone: 'cash', sub: 'compras do dia a dia, ' + diaHoje + ' dia(s)' }) +
      ui.kpi({ rotulo: 'Mesmo dia do mês passado', valor: brl(antMesmoDia), icone: 'calendar', nivel: dif != null && dif > 0.1 ? 'bad' : 'good', sub: dif == null ? '' : pctTxt(dif) + ' em relação a ' + U.mesLabel(ant) }) +
      ui.kpi({ rotulo: 'Se continuar nesse ritmo', valor: brl(proj), icone: 'trend', nivel: proj > antTotal * 1.1 ? 'warn' : '', sub: 'fecha o mês assim (o mês passado fechou em ' + brl(antTotal) + ')' }) +
      ui.kpi({ rotulo: 'Contas e parcelas do mês', valor: brl(fixas), icone: 'list', sub: 'fixas, empréstimos e faturas — não entram no ritmo' }) + '</section>' +
      painel('Gasto acumulado dia a dia', canvas('chRit', 'tall') + hint('Linha cheia: este mês. Tracejada: mês passado. Pontilhada: projeção se continuar no ritmo atual.'));
    return { html, depois: () => Ch.render('chRit', { type: 'line', data: { labels: Array.from({ length: n }, (_, i) => String(i + 1)), datasets: [
      { label: U.mesLabel(mes), data: a1.slice(0, n).map((v, i) => (i < diaHoje ? v : null)), borderColor: Ch.cor.accent(), pointRadius: 0, tension: 0.2 },
      { label: U.mesLabel(ant), data: a0.slice(0, n), borderColor: Ch.cor.muted(), borderDash: [6, 4], pointRadius: 0, tension: 0.2 },
      { label: 'Projeção', data: Array.from({ length: n }, (_, i) => (i >= diaHoje - 1 ? U.round2((ate / diaHoje) * (i + 1)) : null)), borderColor: Ch.cor.warn(), borderDash: [2, 3], pointRadius: 0 }] } }) };
  };

  // 6. Fora do padrão
  R.anomalias = () => {
    const alertas = [];
    const atual = porChave(despesasMes(mes), catDe, (l) => l.valor);
    const ants = [1, 2, 3].map((i) => porChave(despesasMes(U.mesAdd(mes, -i)), catDe, (l) => l.valor));
    atual.forEach((v, c) => { const m = (U.sum(ants, (a) => a.get(c) || 0)) / 3; const comHist = ants.filter((a) => (a.get(c) || 0) > 0).length >= 2; if (comHist && m > 0 && v > m * 1.25 && v - m > 80 && !NAO_CONSUMO.includes(c)) alertas.push({ nivel: v > m * 1.6 ? 'bad' : 'warn', t: '<b>' + U.esc(c) + '</b> está ' + pctTxt((v - m) / m) + ' acima da média', s: brl(v) + ' em ' + U.mesLabel(mes) + ' contra média de ' + brl(m), v: v - m }); });
    const cs = compras(inicioMes(mes), fimMes(mes), 'compras');
    const hist = compras(inicioMes(U.mesAdd(mes, -3)), somaDias(inicioMes(mes), -1), 'compras');
    const ticket = porChave(hist, (x) => x.categoria, (x) => x.valor), qtd = porChave(hist, (x) => x.categoria, () => 1);
    cs.forEach((x) => { const t = (ticket.get(x.categoria) || 0) / (qtd.get(x.categoria) || 1); if (x.valor >= 150 && (!t || x.valor > t * 3)) alertas.push({ nivel: 'warn', t: 'Compra grande: <b>' + U.esc(x.descricao) + '</b>', s: brl(x.valor) + ' em ' + U.dataBR(x.data) + ' (' + U.esc(x.categoria) + (t ? ', normal é ' + brl(t) : '') + ')' + (x.n > 1 ? ' · em ' + x.n + '×' : ''), v: x.valor }); });
    const lojasAntes = new Set(hist.map((x) => U.norm(x.loja)));
    cs.filter((x) => x.categoria === 'Assinaturas e serviços digitais' && !lojasAntes.has(U.norm(x.loja))).forEach((x) => alertas.push({ nivel: 'warn', t: 'Assinatura nova: <b>' + U.esc(x.loja) + '</b>', s: brl(x.valor) + ' em ' + U.dataBR(x.data) + ' — não aparecia nos 3 meses anteriores', v: x.valor }));
    const fixa = (m) => porChave(despesasMes(m).filter((l) => App.Categorias.grupoDe(l) === 'fixa'), (l) => App.recorrentes ? App.recorrentes.chave(l.descricao) : U.norm(l.descricao), (l) => l.valor);
    const fa = fixa(mes), f0 = fixa(U.mesAdd(mes, -1));
    fa.forEach((v, k) => { const o = f0.get(k); if (o && v > o * 1.03 && v - o > 5) { const l = despesasMes(mes).find((x) => (App.recorrentes ? App.recorrentes.chave(x.descricao) : U.norm(x.descricao)) === k); alertas.push({ nivel: 'warn', t: 'Conta fixa subiu: <b>' + U.esc(l ? semParcela(l.descricao) : k) + '</b>', s: brl(o) + ' → ' + brl(v) + ' (' + pctTxt((v - o) / o) + ')', v: v - o }); } });
    const juros = U.sum(despesasMes(mes).filter((l) => catDe(l) === JUROS), (l) => l.valor);
    if (juros > 0.004) alertas.push({ nivel: 'bad', t: '<b>Juros, multas e tarifas</b> no mês', s: brl(juros) + ' pagos só de encargos (atraso, rotativo, IOF). Pagar a fatura inteira no vencimento evita isso.', v: juros * 10 });
    alertas.sort((a, b) => (a.nivel === b.nivel ? b.v - a.v : a.nivel === 'bad' ? -1 : 1));
    const html = painel('O que chamou atenção em ' + U.mesLongo(mes), alertas.length ? alertas.map((a) => '<div class="ag-item"><span class="pill ' + a.nivel + '">' + (a.nivel === 'bad' ? 'atenção' : 'olhe') + '</span><span class="ag-desc">' + a.t + '<br><small class="muted">' + a.s + '</small></span></div>').join('') : '<p class="muted">Nada fora do normal neste mês. 👍</p>',
      '<span class="pill ' + (alertas.length ? 'warn' : 'good') + '">' + alertas.length + ' ponto(s)</span>') +
      hint('Compara com a média dos 3 meses anteriores: categorias mais de 25% acima, compras 3× maiores que o normal da categoria, assinaturas que surgiram, contas fixas que subiram e juros/multas.');
    return { html };
  };

  // 7. Cartões: comprometimento futuro
  R.futuro = () => {
    const pend0 = st().lancamentos.some((l) => l.tipo === 'despesa' && l.cartaoId && l.situacao !== 'pago' && l.mesRef === U.mesAtual() && filtroP(l));
    const m0 = pend0 ? U.mesAtual() : U.mesAdd(U.mesAtual(), 1), meses = U.mesRange(m0, U.mesAdd(m0, 11));
    const ls = st().lancamentos.filter((l) => l.tipo === 'despesa' && l.cartaoId && l.situacao !== 'pago' && U.mesDiff(m0, l.mesRef) >= 0 && U.mesDiff(l.mesRef, meses[11]) >= 0 && filtroP(l));
    const cs = [...new Set(ls.map((l) => l.cartaoId))].map((id) => st().cartoes.find((c) => c.id === id)).filter(Boolean);
    const mat = cs.map((c) => meses.map((m) => U.round2(U.sum(ls.filter((l) => l.cartaoId === c.id && l.mesRef === m), (l) => l.valor - F.valorPago(l)))));
    const totM = meses.map((_, i) => U.round2(U.sum(mat, (r) => r[i])));
    const tot = U.sum(totM, (x) => x);
    const ultimo = cs.map((c, i) => { let k = -1; mat[i].forEach((v, j) => { if (v > 0.004) k = j; }); return k; });
    const html = '<section class="kpis">' + ui.kpi({ rotulo: 'Já comprometido (12 meses)', valor: brl(tot), icone: 'card', sub: 'faturas e parcelas que ainda vão cair' }) +
      ui.kpi({ rotulo: 'Próxima fatura (' + U.mesLabel(meses[0]) + ')', valor: brl(totM[0]), icone: 'calendar' }) +
      ui.kpi({ rotulo: 'Daqui a 3 meses', valor: brl(totM[3]), icone: 'down', nivel: 'good', sub: 'libera ' + brl(totM[0] - totM[3]) + ' por mês' }) +
      ui.kpi({ rotulo: 'Daqui a 6 meses', valor: brl(totM[6]), icone: 'down', nivel: 'good', sub: 'libera ' + brl(totM[0] - totM[6]) + ' por mês' }) + '</section>' +
      painel('Quanto já está comprometido em cada mês', canvas('chFut', 'tall') + hint('Só o que já está lançado (parcelas e faturas abertas). Novas compras somam em cima disso.')) +
      painel('Por cartão', tabela([{ t: 'Cartão' }].concat(meses.slice(0, 6).map((m) => ({ t: U.mesLabel(m), num: true }))).concat([{ t: 'Total 12m', num: true }, { t: 'Livre em' }]),
        cs.map((c, i) => tr([U.esc(c.nome)].concat(mat[i].slice(0, 6).map((v) => n$(v))).concat([n$(U.sum(mat[i], (x) => x)), ultimo[i] >= 0 ? (ultimo[i] === 11 ? 'depois de ' + U.mesLabel(meses[11]) : U.mesLabel(U.mesAdd(meses[ultimo[i]], 1))) : '—'])))));
    return { html, depois: () => Ch.render('chFut', { type: 'bar', data: { labels: meses.map(U.mesLabel), datasets: cs.map((c, i) => ({ label: c.nome, data: mat[i], backgroundColor: Ch.paleta[i % Ch.paleta.length], stack: 's' })) }, options: { scales: { x: { stacked: true }, y: { stacked: true } } } }) };
  };

  // 8. Parcelamentos
  R.parcelas = () => {
    const m0 = U.mesAtual();
    const grupos = new Map();
    st().lancamentos.forEach((l) => {
      if (l.tipo !== 'despesa' || !filtroP(l)) return;
      const p = parcelaDe(l); if (!p || p.n < 2) return;
      const c = cardDe(l);
      const k = l.grupoCompra || ((l.cartaoId || '') + '|' + U.norm(semParcela(l.descricao)) + '|' + p.n + '|' + U.round2(l.valor));
      const g = grupos.get(k) || { desc: semParcela(l.descricao), cartao: c ? c.nome : '', n: p.n, valor: l.valor, itens: [] }; g.itens.push({ l, p }); grupos.set(k, g);
    });
    const lista = [...grupos.values()].map((g) => {
      const fut = g.itens.filter((x) => U.mesDiff(m0, x.l.mesRef) >= 0 && x.l.situacao !== 'pago');
      if (!fut.length) return null;
      const ult = g.itens.reduce((a, b) => (a.l.mesRef > b.l.mesRef ? a : b));
      const fimRef = U.mesAdd(ult.l.mesRef, g.n - ult.p.k);
      const atual = g.itens.find((x) => x.l.mesRef === m0) || fut.sort((a, b) => (a.l.mesRef < b.l.mesRef ? -1 : 1))[0];
      const restantes = g.n - atual.p.k + 1;
      return { desc: g.desc, cartao: g.cartao, n: g.n, parcela: g.valor, atual: atual.p.k, restantes, falta: U.round2(restantes * g.valor), fim: fimRef };
    }).filter(Boolean).sort((a, b) => (a.fim < b.fim ? -1 : a.fim > b.fim ? 1 : b.falta - a.falta));
    const porMesFim = U.groupBy(lista, (x) => x.fim);
    const html = '<section class="kpis">' + ui.kpi({ rotulo: 'Compras parceladas em andamento', valor: String(lista.length), icone: 'list' }) +
      ui.kpi({ rotulo: 'Ainda falta pagar', valor: brl(U.sum(lista, (x) => x.falta)), icone: 'card' }) +
      ui.kpi({ rotulo: 'Parcelas por mês (agora)', valor: brl(U.sum(lista, (x) => x.parcela)), icone: 'calendar' }) +
      ui.kpi({ rotulo: 'Terminam nos próximos 3 meses', valor: String(lista.filter((x) => U.mesDiff(x.fim, U.mesAdd(m0, 2)) >= 0).length), icone: 'check', nivel: 'good', sub: 'liberam ' + brl(U.sum(lista.filter((x) => U.mesDiff(x.fim, U.mesAdd(m0, 2)) >= 0), (x) => x.parcela)) + '/mês' }) + '</section>' +
      painel('Parcelamentos (os que acabam primeiro no topo)', tabela([{ t: 'Compra' }, { t: 'Cartão' }, { t: 'Parcela', num: true }, { t: 'Agora' }, { t: 'Faltam', num: true }, { t: 'Falta pagar', num: true }, { t: 'Última parcela' }],
        lista.map((x) => tr([U.esc(x.desc), U.esc(x.cartao), n$(x.parcela), x.atual + '/' + x.n, { v: x.restantes, num: true }, n$(x.falta), U.mesLongo(x.fim)])))) +
      painel('Quando cada parcela acaba', Object.keys(porMesFim).sort().map((m) => '<div class="ag-item"><span class="ag-desc"><b>' + U.mesLongo(m) + '</b> <small class="muted">' + porMesFim[m].map((x) => U.esc(x.desc)).join(', ') + '</small></span><span class="ag-val pos">−' + brl(U.sum(porMesFim[m], (x) => x.parcela)) + '/mês depois</span></div>').join('') || '<p class="muted">Nenhum parcelamento.</p>');
    return { html };
  };

  // 9. Plano de quitação das dívidas
  R.dividas = () => {
    const m0 = U.mesAtual();
    const ls = st().lancamentos.filter((l) => l.tipo === 'despesa' && App.Categorias.grupoDe(l) === 'emprestimo' && l.situacao !== 'pago' && U.mesDiff(m0, l.mesRef) >= 0 || (l.tipo === 'despesa' && l.situacao !== 'pago' && U.mesDiff(m0, l.mesRef) >= 0 && cardDe(l) && cardDe(l).tipo === 'emprestimo'));
    const g = new Map();
    ls.forEach((l) => { const c = cardDe(l); const k = c ? c.id : 'd:' + U.norm(semParcela(l.descricao)); const o = g.get(k) || { nome: c ? c.nome : semParcela(l.descricao), juros: c && c.taxaJuros, itens: [] }; o.itens.push(l); g.set(k, o); });
    let lista = [...g.values()].map((o) => { const its = o.itens.sort((a, b) => (a.mesRef < b.mesRef ? -1 : 1)); const prox = its[0];
      return { nome: o.nome, juros: o.juros, parcela: U.round2(U.sum(its.filter((l) => l.mesRef === prox.mesRef), (l) => l.valor - F.valorPago(l))), meses: new Set(its.map((l) => l.mesRef)).size, falta: U.round2(U.sum(its, (l) => l.valor - F.valorPago(l))), fim: its[its.length - 1].mesRef, porMes: porChave(its, (l) => l.mesRef, (l) => l.valor - F.valorPago(l)) }; });
    st().dividas.filter((d) => d.incluirProjecao !== false).forEach((d) => { const c = F.calcularDivida(d); const fut = c.linhas.filter((x) => U.mesDiff(m0, x.mes) >= 0 && x.pago > 0); if (!fut.length && !(c.saldoAtual > 0)) return;
      lista.push({ nome: d.nome || 'Dívida', juros: d.taxa || d.taxaJuros, parcela: fut[0] ? fut[0].pago : 0, meses: fut.length, falta: U.round2(c.saldoAtual), fim: fut.length ? fut[fut.length - 1].mes : m0, porMes: new Map(fut.map((x) => [x.mes, x.pago])), simulador: true }); });
    const ord = { fim: (a, b) => (a.fim < b.fim ? -1 : 1), valor: (a, b) => a.falta - b.falta, juros: (a, b) => (+b.juros || 0) - (+a.juros || 0) || a.falta - b.falta, parcela: (a, b) => b.parcela - a.parcela };
    lista = lista.sort(ord[dividaOrdem]);
    const total = U.sum(lista, (x) => x.falta), fimGeral = lista.reduce((a, x) => (x.fim > a ? x.fim : a), m0);
    const meses = U.mesRange(m0, fimGeral > U.mesAdd(m0, 35) ? U.mesAdd(m0, 35) : fimGeral);
    const porMes = meses.map((m) => U.round2(U.sum(lista, (x) => x.porMes.get(m) || 0)));
    const html = '<section class="kpis">' + ui.kpi({ rotulo: 'Total que falta pagar', valor: brl(total), icone: 'debt', nivel: 'warn', sub: lista.length + ' dívida(s) / empréstimo(s)' }) +
      (() => { const i = porMes.findIndex((v) => v > 0.004); return ui.kpi({ rotulo: 'Próximas parcelas' + (i >= 0 ? ' (' + U.mesLabel(meses[i]) + ')' : ''), valor: brl(i >= 0 ? porMes[i] : 0), icone: 'calendar' }); })() +
      ui.kpi({ rotulo: 'Livre de todas em', valor: lista.length ? U.mesLongo(U.mesAdd(fimGeral, 1)) : '—', icone: 'check', nivel: 'good', sub: 'se pagar tudo em dia' }) + '</section>' +
      '<section class="panel" style="padding:10px 16px"><span class="muted" style="margin-right:8px">Ordem:</span><span class="chips" style="display:inline-flex">' +
      [['fim', 'Acaba primeiro'], ['valor', 'Menor saldo (bola de neve)'], ['juros', 'Maior juros (avalanche)'], ['parcela', 'Maior parcela']].map((o) => '<button class="chip' + (dividaOrdem === o[0] ? ' on' : '') + '" data-do="' + o[0] + '">' + o[1] + '</button>').join('') + '</span>' +
      hint('Para quitar mais rápido: use qualquer sobra para adiantar a <b>primeira da lista</b> — pela bola de neve (menor saldo, motiva) ou pela avalanche (maior juros, economiza mais). Quando uma acabar, some a parcela dela na próxima.') + '</section>' +
      painel('Plano de quitação', tabela([{ t: '#' }, { t: 'Dívida' }, { t: 'Parcela atual', num: true }, { t: 'Meses', num: true }, { t: 'Falta pagar', num: true }, { t: 'Juros' }, { t: 'Última parcela' }],
        lista.map((x, i) => tr([String(i + 1), U.esc(x.nome) + (x.simulador ? ' <span class="pill info">simulador</span>' : ''), n$(x.parcela), { v: x.meses, num: true }, n$(x.falta), x.juros ? U.esc(String(x.juros)).replace('.', ',') + '% a.m.' : '<span class="muted">—</span>', U.mesLongo(x.fim)])))) +
      painel('Quanto vai sair com dívidas a cada mês', canvas('chDiv', 'tall'));
    return { html, depois: () => Ch.render('chDiv', { type: 'bar', data: { labels: meses.map(U.mesLabel), datasets: [{ label: 'Parcelas de dívidas', data: porMes, backgroundColor: Ch.cor.emprestimo() }] }, options: { plugins: { legend: { display: false } } } }) };
  };

  // 10. Fixas e assinaturas
  R.fixas = () => {
    const recs = (App.recorrentes ? App.recorrentes.lista() : []).filter((r) => r.ativa && (r.tipo || 'despesa') === 'despesa');
    const fixMes = despesasMes(mes, true).filter((l) => App.Categorias.grupoDe(l) === 'fixa');
    const chave = (s) => (App.recorrentes ? App.recorrentes.chave(s) : U.norm(s));
    const tres = porChave(despesasMes(U.mesAdd(mes, -3), true).filter((l) => App.Categorias.grupoDe(l) === 'fixa'), (l) => chave(l.descricao), (l) => l.valor);
    const hist = compras(inicioMes(U.mesAdd(mes, -2)), fimMes(mes), 'tudo').filter((x) => x.categoria === 'Assinaturas e serviços digitais');
    const ass = new Map(); hist.forEach((x) => { const k = U.norm(x.loja); const o = ass.get(k) || { nome: x.loja, meses: new Set(), total: 0, ult: x.data }; o.meses.add(x.data.slice(0, 7)); o.total = U.round2(o.total + x.valor); if (x.data > o.ult) o.ult = x.data; ass.set(k, o); });
    const assin = [...ass.values()].map((o) => Object.assign(o, { media: U.round2(o.total / Math.max(1, o.meses.size)) })).sort((a, b) => b.media - a.media);
    const totFix = U.sum(fixMes, (l) => l.valor), totAss = U.sum(assin, (o) => o.media);
    const html = '<section class="kpis">' + ui.kpi({ rotulo: 'Contas fixas em ' + U.mesLabel(mes), valor: brl(totFix), icone: 'house', sub: brl(totFix * 12) + ' por ano' }) +
      ui.kpi({ rotulo: 'Assinaturas (média/mês)', valor: brl(totAss), icone: 'refresh', sub: brl(totAss * 12) + ' por ano · ' + assin.length + ' serviço(s)' }) +
      ui.kpi({ rotulo: 'Contas fixas automáticas', valor: String(recs.length), icone: 'list', sub: brl(U.sum(recs, (r) => +r.valor || 0)) + '/mês cadastradas em Contas fixas' }) + '</section>' +
      painel('Contas fixas do mês', tabela([{ t: 'Conta' }, { t: 'Valor', num: true }, { t: 'Por ano', num: true }, { t: 'Há 3 meses', num: true }, { t: 'Variação', num: true }],
        fixMes.slice().sort((a, b) => b.valor - a.valor).map((l) => { const o = tres.get(chave(l.descricao)); const d = o ? (l.valor - o) / o : null;
          return tr([U.esc(semParcela(l.descricao)), n$(l.valor), n$(l.valor * 12), o ? n$(o) : { v: '—', num: true }, { v: d == null ? '—' : '<span class="' + (d > 0.02 ? 'neg' : d < -0.02 ? 'pos' : '') + '">' + pctTxt(d) + '</span>', num: true }]); }))) +
      painel('Assinaturas e serviços digitais (últimos 3 meses)', tabela([{ t: 'Serviço' }, { t: 'Média por mês', num: true }, { t: 'Por ano', num: true }, { t: 'Meses com cobrança', num: true }, { t: 'Última cobrança' }],
        assin.map((o) => tr([U.esc(o.nome), n$(o.media), n$(o.media * 12), { v: o.meses.size + '/3', num: true }, U.dataBR(o.ult) + (U.mesDiff(o.ult.slice(0, 7), mes) >= 2 ? ' <span class="pill">parou?</span>' : '')]))) +
        hint('Detectadas pelas compras do cartão que o banco classifica como serviços digitais (streaming, apps, Google, Apple…). Vale revisar o que ninguém usa.'));
    return { html };
  };

  // 11. Fechamento do mês
  function dadosFechamento(m) {
    const r = F.resumoMes(m), c = F.caixaMes(m), ant = F.resumoMes(U.mesAdd(m, -1));
    const ds = despesasMes(m, true);
    const blocos = new Map(); ds.forEach((l) => { const cd = cardDe(l); const k = cd && cd.tipo !== 'emprestimo' ? 'Fatura ' + cd.nome : semParcela(l.descricao); blocos.set(k, U.round2((blocos.get(k) || 0) + l.valor)); });
    const top = ordenarMapa(blocos).slice(0, 5);
    const cats = ordenarMapa(porChave(ds, catDe, (l) => l.valor)).filter((x) => x[1] > 0).slice(0, 5);
    const pend = App.pendencias ? App.pendencias().vencidas : [];
    return { r, c, ant, top, cats, pend };
  }
  function textoFechamento(m) {
    const { r, c, ant, top, cats, pend } = dadosFechamento(m);
    return '*Fechamento de ' + U.mesLongo(m) + '*\n\n' +
      '💰 Receita: ' + brl(r.receitas) + '\n💸 Gastos: ' + brl(r.gastos) + ' (' + (isFinite(r.comprometimento) ? U.pct(r.comprometimento) : '—') + ' da renda)\n' +
      (r.saldo >= 0 ? '✅' : '⚠️') + ' Sobra: ' + brl(r.saldo) + '\n' + '📊 Comparado a ' + U.mesLabel(U.mesAdd(m, -1)) + ': gastos ' + pctTxt(F.variacao(r.gastos, ant.gastos)) + '\n' +
      '✔️ Já pago: ' + brl(c.pago) + ' · falta pagar: ' + brl(c.aPagar) + '\n\n*Maiores contas*\n' + top.map(([k, v], i) => (i + 1) + '. ' + k + ': ' + brl(v)).join('\n') +
      '\n\n*Onde mais gastamos*\n' + cats.map(([k, v]) => '• ' + k + ': ' + brl(v)).join('\n') +
      (pend.length ? '\n\n⏰ *Pendências*: ' + pend.length + ' conta(s) em atraso, ' + brl(U.sum(pend, (x) => x.valor)) : '\n\n⏰ Nenhuma conta em atraso');
  }
  R.fechamento = () => {
    const { r, c, ant, top, cats, pend } = dadosFechamento(mes);
    const html = '<div class="rel-print">' +
      '<section class="panel no-print" style="padding:10px 16px;display:flex;gap:8px;flex-wrap:wrap"><button class="btn primary" id="relPrint">' + ui.icon('download') + 'Imprimir / salvar PDF</button><button class="btn" id="relZap">' + ui.icon('copy') + 'Copiar para WhatsApp</button></section>' +
      '<section class="panel"><h2 style="margin-top:0">Fechamento de ' + U.mesLongo(mes) + '</h2><p class="muted" style="margin-top:-6px">Iasmym e Tiago · gerado em ' + U.dataBR(U.hojeISO()) + '</p>' +
      '<section class="kpis">' + ui.kpi({ rotulo: 'Receita', valor: brl(r.receitas), icone: 'wallet', sub: pctTxt(F.variacao(r.receitas, ant.receitas)) + ' vs. ' + U.mesLabel(ant.mes) }) +
      ui.kpi({ rotulo: 'Gastos', valor: brl(r.gastos), icone: 'cash', sub: pctTxt(F.variacao(r.gastos, ant.gastos)) + ' vs. ' + U.mesLabel(ant.mes) }) +
      ui.kpi({ rotulo: 'Sobra', valor: brl(r.saldo), icone: 'piggy', nivel: r.saldo < 0 ? 'bad' : 'good', sub: isFinite(r.comprometimento) ? U.pct(r.comprometimento) + ' da renda comprometida' : '' }) +
      ui.kpi({ rotulo: 'Pago / falta pagar', valor: brl(c.pago), icone: 'check', sub: 'falta ' + brl(c.aPagar) }) + '</section>' +
      '<div class="grid g2" style="margin-top:12px"><div><h3>Maiores contas</h3>' + top.map(([k, v], i) => '<div class="ag-item"><span class="ag-desc">' + (i + 1) + '. ' + U.esc(k) + '</span><span class="ag-val">' + brl(v) + '</span></div>').join('') + '</div>' +
      '<div><h3>Onde mais gastaram</h3>' + cats.map(([k, v]) => '<div class="ag-item"><span class="ag-desc">' + U.esc(k) + '</span><span class="ag-val">' + brl(v) + '</span></div>').join('') + '</div></div>' +
      '<h3>Comparado a ' + U.mesLongo(ant.mes) + '</h3>' + tabela([{ t: '' }, { t: U.mesLabel(ant.mes), num: true }, { t: U.mesLabel(mes), num: true }, { t: 'Diferença', num: true }],
        [['Receita', ant.receitas, r.receitas], ['Despesas fixas', ant.fixa, r.fixa], ['Cartões', ant.cartao, r.cartao], ['Empréstimos', ant.emprestimo, r.emprestimo], ['Variáveis', ant.variavel, r.variavel], ['Sobra', ant.saldo, r.saldo]]
          .map(([t, a, b]) => tr([t, n$(a), n$(b), n$(b - a, (t === 'Receita' || t === 'Sobra') === b - a >= 0 ? 'pos' : 'neg')]))) +
      '<h3>Pendências</h3>' + (pend.length ? '<p><b class="neg">' + pend.length + ' conta(s) em atraso</b>, total ' + brl(U.sum(pend, (x) => x.valor)) + ': ' + pend.slice(0, 8).map((x) => U.esc(x.descricao.split(' · ')[0])).join(', ') + '.</p>' : '<p class="pos">Nenhuma conta em atraso.</p>') +
      '</section></div>';
    return { html, depois: (view) => {
      view.querySelector('#relPrint').addEventListener('click', () => { document.body.classList.add('imprimindo-rel'); window.print(); setTimeout(() => document.body.classList.remove('imprimindo-rel'), 500); });
      view.querySelector('#relZap').addEventListener('click', async () => { const t = textoFechamento(mes); try { await navigator.clipboard.writeText(t); ui.toast('Resumo copiado. É só colar no WhatsApp.', 'good'); } catch (e) { ui.modal({ titulo: 'Copie o resumo', corpo: '<textarea style="width:100%;height:320px">' + U.esc(t) + '</textarea>', botoes: [{ texto: 'Fechar', classe: 'primary' }] }); } });
    } };
  };

  // 12. Resumo do ano
  R.anual = () => {
    const a = ano, meses = U.mesRange(a + '-01', a + '-12');
    const rs = meses.map((m) => F.resumoMes(m)), comDados = rs.filter((r) => r.qtd);
    const ds = st().lancamentos.filter((l) => l.tipo === 'despesa' && l.mesRef && l.mesRef.slice(0, 4) === a && App.Categorias.grupoDe(l) !== 'reserva' && filtroP(l));
    const cats = ordenarMapa(porChave(ds, catDe, (l) => l.valor)).filter((x) => Math.abs(x[1]) > 0.004);
    const receita = U.sum(rs, (r) => r.receitas), gastos = U.sum(rs, (r) => r.gastos), sobra = U.round2(receita - gastos - U.sum(rs, (r) => r.reserva));
    const juros = U.sum(ds.filter((l) => catDe(l) === JUROS), (l) => l.valor);
    const ir = ds.filter((l) => /SAUDE|EDUCA|FARMAC|MEDIC|ODONTO|CRECHE|ESCOLA|FACULDADE|PLANO DE SAUDE/.test(U.norm(catDe(l) + ' ' + l.descricao)) && !/JUROS/.test(U.norm(l.descricao)));
    const irG = ordenarMapa(porChave(ir, (l) => semParcela(l.descricao), (l) => l.valor));
    const melhor = comDados.slice().sort((x, y) => y.saldo - x.saldo)[0], pior = comDados.slice().sort((x, y) => x.saldo - y.saldo)[0];
    const anos = [...new Set(F.mesesComDados().map((m) => m.slice(0, 4)))].sort();
    const html = '<section class="panel no-print" style="padding:10px 16px"><label class="field" style="margin:0;max-width:200px"><span>Ano</span>' + ui.select('relAno', anos.length ? anos : [a], a) + '</label></section>' +
      '<section class="kpis">' + ui.kpi({ rotulo: 'Receita em ' + a, valor: brl(receita), icone: 'wallet' }) + ui.kpi({ rotulo: 'Gastos em ' + a, valor: brl(gastos), icone: 'cash' }) +
      ui.kpi({ rotulo: 'Sobra do ano', valor: brl(sobra), icone: 'piggy', nivel: sobra < 0 ? 'bad' : 'good' }) +
      ui.kpi({ rotulo: 'Juros, multas e tarifas', valor: brl(juros), icone: 'alert', nivel: juros > 0 ? 'bad' : 'good', sub: 'dinheiro que foi só para encargos' }) +
      ui.kpi({ rotulo: 'Melhor mês', valor: melhor ? U.mesLabel(melhor.mes) : '—', icone: 'up', nivel: 'good', sub: melhor ? 'sobra ' + brl(melhor.saldo) : '' }) +
      ui.kpi({ rotulo: 'Pior mês', valor: pior ? U.mesLabel(pior.mes) : '—', icone: 'down', nivel: 'bad', sub: pior ? 'sobra ' + brl(pior.saldo) : '' }) + '</section>' +
      '<div class="grid g-2-1">' + painel('Gastos por categoria no ano', tabela([{ t: 'Categoria' }, { t: 'No ano', num: true }, { t: 'Média/mês', num: true }, { t: '%', num: true }],
        cats.map(([k, v]) => tr([U.esc(k), n$(v), n$(v / Math.max(1, comDados.length)), { v: gastos ? U.pct(v / U.sum(cats.filter((x) => x[1] > 0), (x) => x[1])) : '—', num: true }])))) +
      painel('Saúde e educação (para o Imposto de Renda)', irG.length ? irG.slice(0, 25).map(([k, v]) => '<div class="ag-item"><span class="ag-desc">' + U.esc(k) + '</span><span class="ag-val">' + brl(v) + '</span></div>').join('') + '<div class="ag-foot"><b>Total: ' + brl(U.sum(ir, (l) => l.valor)) + '</b></div>' : '<p class="muted">Nada encontrado.</p>',
        '') + '</div>' + hint('Para o IR, guarde os recibos e notas: aqui é só um apoio para lembrar o que foi gasto com saúde (médico, dentista, plano, farmácia não deduz) e educação (creche, escola, faculdade).');
    return { html, depois: (view) => view.querySelector('[name=relAno]').addEventListener('change', (e) => { ano = e.target.value; App.render(); }) };
  };

  // 13. Metas
  const metas = () => App.store.getMeta('metasCategoria', {}) || {};
  R.metas = () => {
    const atual = porChave(despesasMes(mes), catDe, (l) => l.valor), mt = metas();
    const cats = [...new Set([...atual.keys()].filter((c) => atual.get(c) > 0 && !NAO_CONSUMO.includes(c)).concat(Object.keys(mt)))].sort((a, b) => (mt[b] ? 1 : 0) - (mt[a] ? 1 : 0) || (atual.get(b) || 0) - (atual.get(a) || 0));
    const ndias = diasNoMes(mes), dia = mes === U.mesAtual() ? +U.hojeISO().slice(8, 10) : ndias;
    const linhas = cats.map((c) => { const v = atual.get(c) || 0, t = +mt[c] || 0; const p = t ? v / t : null; const nivel = p == null ? '' : p >= 1 ? 'bad' : p >= 0.8 ? 'warn' : 'good';
      return '<div class="ag-item" style="flex-wrap:wrap"><span class="ag-desc" style="min-width:200px"><b>' + U.esc(c) + '</b>' + (t ? ' <small class="muted">teto ' + brl(t) + (p < 1 ? ' · pode gastar mais ' + brl(t - v) + (dia < ndias ? ' (' + brl((t - v) / (ndias - dia + 1)) + '/dia)' : '') : ' · passou ' + brl(v - t)) + '</small>' : ' <small class="muted">sem meta</small>') + '</span>' +
        '<span class="ag-val">' + brl(v) + (t ? ' <span class="pill ' + nivel + '">' + U.pct(p) + '</span>' : '') + '</span>' + (t ? '<div class="bar ' + nivel + '" style="flex-basis:100%;margin-top:6px"><span style="width:' + Math.min(100, p * 100).toFixed(1) + '%"></span></div>' : '') + '</div>'; });
    const alerta = cats.filter((c) => mt[c] && (atual.get(c) || 0) >= 0.8 * mt[c]);
    const html = (alerta.length ? '<section class="panel" style="border-color:var(--warn)"><b>' + ui.icon('alert') + ' Atenção:</b> ' + alerta.map((c) => U.esc(c) + ' (' + U.pct((atual.get(c) || 0) / mt[c]) + ')').join(', ') + ' já passou de 80% da meta.</section>' : '') +
      painel('Metas de ' + U.mesLongo(mes), linhas.join('') || '<p class="muted">Sem gastos.</p>', '<button class="btn sm primary" id="relMetas">' + ui.icon('edit') + 'Definir metas</button>') +
      hint('A meta vale para todo mês. Verde até 80%, amarelo de 80% a 100%, vermelho acima. As metas ficam iguais para vocês dois.');
    return { html, depois: (view) => view.querySelector('#relMetas').addEventListener('click', () => {
      const todas = [...new Set(cats.concat(Object.values(MAPA_BANCO)).concat(st().categorias.filter((c) => c.grupo !== 'receita').map((c) => c.nome)))].filter((c) => !NAO_CONSUMO.includes(c) && c !== 'Cartão de crédito').sort();
      ui.modal({ titulo: 'Metas por categoria (teto por mês)', largo: true, corpo: '<p class="hint">Deixe vazio para não ter meta.</p><div class="grid g2">' + todas.map((c) => ui.field(c, ui.input('meta-' + U.slug(c), mt[c] ? U.num2(mt[c]) : '', 'inputmode="decimal" data-cat="' + U.esc(c) + '" placeholder="sem meta"'))).join('') + '</div>',
        botoes: [{ texto: 'Cancelar' }, { texto: 'Salvar', classe: 'primary', acao: async (m) => { const o = {}; m.body.querySelectorAll('[data-cat]').forEach((i) => { const v = U.parseValor(i.value); if (v > 0) o[i.dataset.cat] = v; }); await App.store.setMeta('metasCategoria', o); ui.toast('Metas salvas.', 'good'); } }] });
    }) };
  };

  // 14. Atrasos
  R.atrasos = () => {
    const m0 = U.mesAtual(), meses = U.mesRange(U.mesAdd(m0, -11), m0), hoje = U.hojeISO();
    const quando = (l) => l.pagoEm || ((l.pagamentos || []).map((p) => p.data).filter(Boolean).sort().pop()) || null;
    const pagos = st().lancamentos.filter((l) => l.tipo === 'despesa' && l.situacao === 'pago' && l.data && l.valor > 0 && meses.includes(l.mesRef));
    const fat = new Map(); const comData = [];
    pagos.forEach((l) => { const d = quando(l); if (!d) return; const c = cardDe(l);
      if (c && c.tipo !== 'emprestimo') { const k = c.id + '|' + l.mesRef; const o = fat.get(k); if (!o) { const x = { l: Object.assign({}, l, { descricao: 'Fatura ' + c.nome }), d }; fat.set(k, x); comData.push(x); } else if (d > o.d) o.d = d; return; }
      comData.push({ l, d }); });
    const atrasados = comData.filter((x) => x.d > x.l.data).map((x) => Object.assign(x, { dias: Math.round((Date.parse(x.d) - Date.parse(x.l.data)) / 864e5) }));
    const pend = App.pendencias ? App.pendencias().vencidas : [];
    const porMes = meses.map((m) => ({ m, atr: atrasados.filter((x) => x.l.mesRef === m).length, ok: comData.filter((x) => x.l.mesRef === m && x.d <= x.l.data).length, aberto: pend.filter((x) => U.mesDeData(x.data) === m).length }));
    const quem = new Map(); atrasados.forEach((x) => { const k = semParcela(x.l.descricao).replace(/^Fatura\s+/i, ''); const o = quem.get(k) || { n: 0, dias: 0, dia: x.l.data.slice(8) }; o.n++; o.dias += x.dias; quem.set(k, o); });
    pend.forEach((x) => { const k = x.descricao.split(' · ')[0]; const o = quem.get(k) || { n: 0, dias: 0, dia: x.data.slice(8) }; o.n++; o.dias += Math.round((Date.parse(hoje) - Date.parse(x.data)) / 864e5); quem.set(k, o); });
    const ranking = [...quem.entries()].sort((a, b) => b[1].n - a[1].n || b[1].dias - a[1].dias).slice(0, 15);
    const html = '<section class="kpis">' + ui.kpi({ rotulo: 'Pagas com atraso (12 meses)', valor: String(atrasados.length), icone: 'alert', nivel: atrasados.length ? 'warn' : 'good', sub: comData.length ? 'de ' + comData.length + ' com data de pagamento conhecida' : 'ainda sem histórico' }) +
      ui.kpi({ rotulo: 'Em atraso agora', valor: String(pend.length), icone: 'calendar', nivel: pend.length ? 'bad' : 'good', sub: brl(U.sum(pend, (x) => x.valor)) }) +
      ui.kpi({ rotulo: 'Atraso médio', valor: atrasados.length ? Math.round(U.sum(atrasados, (x) => x.dias) / atrasados.length) + ' dia(s)' : '—', icone: 'trend' }) + '</section>' +
      painel('Atrasos por mês', canvas('chAtr', 'tall')) +
      painel('Contas que mais atrasam', tabela([{ t: 'Conta' }, { t: 'Vezes', num: true }, { t: 'Atraso médio', num: true }, { t: 'Vence dia', num: true }], ranking.map(([k, o]) => tr([U.esc(k), { v: o.n, num: true }, { v: Math.round(o.dias / o.n) + ' dia(s)', num: true }, { v: o.dia, num: true }]))) +
        hint('Se uma conta atrasa sempre, vale pedir para mudar o vencimento para logo depois do dia em que o salário cai. A partir desta versão o sistema guarda o dia em que você marca cada conta como paga — o histórico vai ficando mais completo com o tempo.'));
    return { html, depois: () => Ch.render('chAtr', { type: 'bar', data: { labels: meses.map(U.mesLabel), datasets: [{ label: 'Pagas em dia', data: porMes.map((x) => x.ok), backgroundColor: Ch.cor.good(), stack: 's' }, { label: 'Pagas com atraso', data: porMes.map((x) => x.atr), backgroundColor: Ch.cor.warn(), stack: 's' }, { label: 'Ainda em aberto', data: porMes.map((x) => x.aberto), backgroundColor: Ch.cor.bad(), stack: 's' }] },
      options: { scales: { x: { stacked: true }, y: { stacked: true, ticks: { callback: (v) => v } } }, plugins: { tooltip: { callbacks: { label: (c) => c.dataset.label + ': ' + c.parsed.y } } } } }) };
  };

  /* ===================== tela ===================== */
  App.views.relatorios = {
    render(view, acoes) {
      if (!st().lancamentos.length) { view.innerHTML = ui.semDados(); return; }
      if (!mes) mes = U.mesAtual();
      if (!ano) ano = mes.slice(0, 4);
      const meses = [...new Set(F.mesesComDados().concat([U.mesAtual()]))].sort().reverse();
      acoes.innerHTML = '';
      const r = (R[aba] || R.diarios)();
      view.innerHTML =
        '<section class="panel no-print" style="padding:12px 16px"><div class="chips" role="tablist" aria-label="Relatórios">' + ABAS.map((a) => '<button class="chip' + (aba === a[0] ? ' on' : '') + '" data-rel="' + a[0] + '">' + a[1] + '</button>').join('') + '</div>' +
        '<div style="display:flex;gap:10px;flex-wrap:wrap;align-items:flex-end;margin-top:10px">' +
        (USA_MES.includes(aba) ? '<label class="field" style="margin:0"><span>Mês</span>' + ui.select('relMes', meses.map((m) => ({ v: m, t: U.mesLongo(m) })), mes) + '</label>' : '') +
        (USA_PESSOA.includes(aba) ? '<label class="field" style="margin:0"><span>Pessoa</span>' + ui.select('relPessoa', [{ v: 'todos', t: 'Todos' }].concat(PESSOAS.map((p) => ({ v: p, t: p }))), pessoa) + '</label>' : '') +
        '</div></section>' + r.html;
      view.querySelectorAll('[data-rel]').forEach((b) => b.addEventListener('click', () => { aba = b.dataset.rel; App.render(); }));
      const sm = view.querySelector('[name=relMes]'); if (sm) sm.addEventListener('change', (e) => { mes = e.target.value; ano = mes.slice(0, 4); App.render(); });
      const sp = view.querySelector('[name=relPessoa]'); if (sp) sp.addEventListener('change', (e) => { pessoa = e.target.value; App.render(); });
      view.querySelectorAll('[data-dm]').forEach((b) => b.addEventListener('click', () => { diarioModo = b.dataset.dm; App.render(); }));
      view.querySelectorAll('[data-lp]').forEach((b) => b.addEventListener('click', () => { lojasPeriodo = b.dataset.lp; App.render(); }));
      view.querySelectorAll('[data-do]').forEach((b) => b.addEventListener('click', () => { dividaOrdem = b.dataset.do; App.render(); }));
      if (r.depois) r.depois(view);
    },
  };
  App.relatorios = { catDe, pessoaDe, compras, lojaDe, textoFechamento };
})(window.App = window.App || {});
