/* Pagamentos por data — quanto falta pagar em cada dia (ou semana) de um período, e se o dinheiro dá. */
(function (App) {
  'use strict';
  const U = App.U, F = App.F, ui = App.ui, Ch = App.charts;
  let preset = 'mes', de = null, ate = null, agrupar = 'dia';

  const somaDias = (iso, n) => new Date(Date.parse(iso + 'T12:00:00') + n * 864e5).toISOString().slice(0, 10);
  const fimDoMes = (mes) => somaDias(U.mesAdd(mes, 1) + '-01', -1);
  const segunda = (iso) => { const d = new Date(iso + 'T12:00:00'); const w = (d.getDay() + 6) % 7; return somaDias(iso, -w); };
  const diaSemana = (iso) => ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'][new Date(iso + 'T12:00:00').getDay()];

  function periodo() {
    const hoje = U.hojeISO(), mes = U.mesAtual();
    if (preset === '7') return [hoje, somaDias(hoje, 6)];
    if (preset === '15') return [hoje, somaDias(hoje, 14)];
    if (preset === '30') return [hoje, somaDias(hoje, 29)];
    if (preset === 'mes') return [hoje, fimDoMes(mes)];
    if (preset === 'prox') return [U.mesAdd(mes, 1) + '-01', fimDoMes(U.mesAdd(mes, 1))];
    return [de || hoje, ate || fimDoMes(mes)];
  }

  /** Tudo que falta pagar (e receber) entre duas datas. Fatura de cartão = uma linha por cartão e mês. */
  function montar(ini, fim, diasVencidas) {
    const st = App.store.state, hoje = U.hojeISO(), limiteVencidas = diasVencidas === 0 ? '0000-00-00' : somaDias(hoje, -(diasVencidas || 90));
    const pagar = [], receber = [], vencidas = [], naoRecebidas = [], pagosMap = new Map();
    const faturas = new Map();
    st.lancamentos.forEach((l) => {
      if (!l.data) return;
      if (l.tipo === 'receita') {
        // A receber = ainda não entrou no "disponível agora". Vale a data em que o dinheiro cai na conta.
        const d = F.dataDoDinheiro(l), mesAtual = U.mesAtual();
        const jaNoCaixa = l.mesRef === mesAtual && F.recebida(l);
        const naoEntrou = l.situacao !== 'pago' ? !F.recebida(l) : (l.mesRef !== mesAtual && d > hoje); // marcada recebida num mês futuro
        if (jaNoCaixa || !naoEntrou || !(l.valor > 0)) return;
        if (d < hoje) { if (d >= limiteVencidas) naoRecebidas.push({ id: l.id, data: d, descricao: l.descricao, valor: l.valor, categoria: l.categoria, l }); } // devia ter entrado e não entrou → Pendências
        else if (d >= ini && d <= fim) receber.push({ id: l.id, data: d, descricao: l.descricao, valor: l.valor, categoria: l.categoria });
        return;
      }
      if (l.tipo !== 'despesa') return;
      const falta = U.round2(l.valor - F.valorPago(l));
      const card = l.cartaoId && st.cartoes.find((c) => c.id === l.cartaoId);
      // Já pago (inteiro ou parte) com data no período: continua abatendo do saldo do período.
      // No mês atual isso já está no "Disponível agora" (recebido − pago), então só conta o que é de outro mês.
      const jaPago = U.round2(F.valorPago(l));
      if (jaPago > 0.004 && l.valor > 0 && l.mesRef !== U.mesAtual() && l.data >= ini && l.data <= fim) {
        const kp = card && card.tipo !== 'emprestimo' ? 'f:' + card.id + '|' + l.mesRef : 'l:' + l.id;
        const pg = pagosMap.get(kp) || { chave: 'p' + kp, tipo: 'pago', descricao: card && card.tipo !== 'emprestimo' ? 'Fatura ' + card.nome : l.descricao, data: l.data, valor: 0, n: 0, grupo: card ? 'cartao' : App.Categorias.grupoDe(l) };
        pg.valor = U.round2(pg.valor + jaPago); pg.n++; if (l.data < pg.data) pg.data = l.data; pagosMap.set(kp, pg);
      }
      if (falta <= 0.004 && !(card && l.valor < 0 && l.situacao !== 'pago')) return; // estorno no cartão abate a fatura
      if (card && card.tipo !== 'emprestimo') {
        const k = card.id + '|' + l.mesRef;
        const f = faturas.get(k) || { chave: 'f:' + k, tipo: 'fatura', descricao: 'Fatura ' + card.nome, data: null, valor: 0, itens: [], grupo: 'cartao' };
        f.itens.push(l); f.valor = U.round2(f.valor + falta);
        // vencimento da fatura: o da linha da planilha; sem ela, o das compras (todas vencem no mesmo dia)
        if (l.origem === 'planilha') f.temPlanilha = true, f.data = l.data; else if (!f.temPlanilha && (!f.data || l.data < f.data)) f.data = l.data;
        faturas.set(k, f); return;
      }
      const item = { chave: 'l:' + l.id, tipo: 'lan', descricao: l.descricao, data: l.data, valor: falta, itens: [l], grupo: App.Categorias.grupoDe(l), parcial: F.valorPago(l) > 0.004 };
      if (item.data < hoje) { if (item.data >= limiteVencidas) vencidas.push(item); }
      else if (item.data >= ini && item.data <= fim) pagar.push(item);
    });
    faturas.forEach((f) => {
      if (f.valor <= 0.004) return;
      if (f.itens.length > 1) f.descricao += ' · ' + f.itens.length + ' lançamentos';
      if (f.data < hoje) { if (f.data >= limiteVencidas) vencidas.push(f); } else if (f.data >= ini && f.data <= fim) pagar.push(f);
    });
    // dívidas do simulador
    U.mesRange(U.mesDeData(ini), U.mesDeData(fim)).forEach((m) => {
      F.contasDividasMes(m).forEach((r) => {
        if (r.pago || !(r.valor > 0)) return;
        const falta = U.round2(r.valor - (r.valorPago || 0)); if (falta <= 0.004) return;
        const item = { chave: 'd:' + r.divida.id + ':' + m, tipo: 'divida', descricao: 'Dívida: ' + r.divida.nome, data: r.data, valor: falta, itens: [], grupo: 'emprestimo' };
        if (r.data >= ini && r.data <= fim && r.data >= hoje) pagar.push(item);
      });
    });
    const ord = (a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : b.valor - a.valor);
    const pagos = [...pagosMap.values()].map((x) => Object.assign(x, { descricao: x.descricao + (x.n > 1 ? ' · ' + x.n + ' lançamentos' : '') }));
    return { pagar: pagar.sort(ord), receber: receber.sort(ord), vencidas: vencidas.sort(ord), naoRecebidas: naoRecebidas.sort(ord), pagos: pagos.sort(ord) };
  }
  /**
   * Sugestão de pagamentos: começa com o disponível agora e, a cada receita (na data em que o dinheiro cai na conta),
   * paga as contas em ordem de vencimento — vencidas primeiro. Diz com qual dinheiro pagar cada conta, se dá para pagar
   * antes de vencer, se vai atrasar esperando a próxima receita ou se falta dinheiro no período.
   */
  function sugerir(disp, receber, contas, rotIni, dataIni) {
    const hoje = U.hojeISO();
    const fontes = [{ id: 'agora', data: dataIni && dataIni > hoje ? dataIni : hoje, descricao: rotIni || 'Disponível agora', valor: U.round2(disp), agora: true, oculto: !rotIni && !(Math.abs(disp) > 0.004) }]
      .concat(receber.slice().sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : 0)));
    const blocos = fontes.map((f) => ({ fonte: f, contas: [], entra: f.valor, sobra: 0 }));
    const fila = contas.slice().sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : b.valor - a.valor));
    let i = 0, caixa = blocos[0].entra;
    const semDinheiro = [];
    for (const c of fila) {
      while (caixa < c.valor - 0.004 && i < blocos.length - 1) { i++; caixa = U.round2(caixa + blocos[i].entra); }
      if (caixa < c.valor - 0.004) { semDinheiro.push(Object.assign({}, c)); continue; }
      const quando = blocos[i].fonte.data > hoje ? blocos[i].fonte.data : hoje;
      const status = c.data < hoje ? 'vencida' : quando > c.data ? 'atrasa' : 'em-dia';
      blocos[i].contas.push(Object.assign({}, c, { pagarEm: quando, status, diasAtraso: status === 'atrasa' ? Math.round((Date.parse(quando) - Date.parse(c.data)) / 864e5) : 0 }));
      caixa = U.round2(caixa - c.valor);
      blocos[i].sobra = caixa;
    }
    if (semDinheiro.length) semDinheiro[0].parcialPossivel = Math.max(0, U.round2(caixa));
    // sobra depois de cada receita (mesmo das que não pagaram nada)
    let acum = 0; blocos.forEach((b) => { acum = U.round2(acum + b.entra - U.sum(b.contas, (x) => x.valor)); b.sobra = acum; });
    const falta = U.round2(U.sum(semDinheiro, (x) => x.valor) - Math.max(0, acum));
    return { blocos, semDinheiro, falta: Math.max(0, falta), sobraFinal: acum };
  }
  App.agenda = { montar, sugerir, periodo: () => periodo() };

  async function marcarPago(item) {
    if (item.tipo === 'divida') { location.hash = '#dividas'; return; }
    await App.store.putMany('lancamentos', item.itens.map((l) => Object.assign({}, l, { situacao: 'pago', situacaoPresumida: false })));
    ui.toast(item.descricao.split(' · ')[0] + ' marcada como paga.', 'good');
  }

  function painelSugestao(s, linhaItem) {
    const bl = s.blocos.filter((b) => !b.fonte.oculto && (b.contas.length || !b.fonte.agora || Math.abs(b.entra) > 0.004));
    if (!bl.length && !s.semDinheiro.length) return '';
    const st = { 'em-dia': '<span class="pill good">antes de vencer</span>', vencida: '<span class="pill bad">já vencida</span>' };
    const linha = (c) => '<div class="ag-item"><span class="dot g-' + (c.grupo || 'fixa') + '"></span><span class="ag-desc">' + U.esc(c.descricao) +
      ' <small class="muted">vence ' + U.dataBR(c.data) + '</small> ' + (c.status === 'atrasa' ? '<span class="pill warn">atrasa ' + c.diasAtraso + ' dia(s)</span>' : st[c.status]) + '</span>' +
      '<span class="ag-val">' + U.brl(c.valor) + '</span></div>';
    const cab = (b) => b.fonte.agora ? '<b>Com: ' + U.esc(b.fonte.descricao) + '</b> <span class="' + (b.entra < 0 ? 'neg' : 'pos') + '">' + U.brl(b.entra) + '</span>' + (b.entra < 0 ? ' <small class="muted">(negativo: a próxima receita cobre isso primeiro)</small>' : '')
      : '<b>Quando cair ' + U.esc(b.fonte.descricao) + '</b> · ' + U.dataBR(b.fonte.data) + ' (' + diaSemana(b.fonte.data) + ')' + (b.fonte.atrasada ? ' <span class="pill warn">era para ' + U.dataBR(b.fonte.atrasada) + '</span>' : '') +
        ' <span class="pos">+ ' + U.brl(b.entra) + '</span>' + (b.fonte.id ? ' <button class="btn sm" data-rec="' + U.esc(b.fonte.id) + '" title="Mudar a data em que esse dinheiro cai">' + ui.icon('edit') + 'mudar data</button>' : '');
    return '<section class="panel"><div class="panel-head"><h2 style="margin:0">Sugestão: o que pagar com cada dinheiro</h2>' +
      (s.falta > 0 ? '<span class="pill bad">faltam ' + U.brl(s.falta) + '</span>' : '<span class="pill good">o dinheiro dá</span>') + '</div>' +
      '<p class="hint" style="margin-top:0">Só as contas do período (as vencidas ficam em Pendências). Paga primeiro as que vencem antes, usando o dinheiro na data em que ele cai na conta. Para mudar essa data, edite a receita (campo <b>Dinheiro na conta em</b>).</p>' +
      bl.map((b) => '<div class="ag-dia"><div class="ag-head"><span>' + cab(b) + '</span></div>' +
        (b.contas.length ? b.contas.map(linha).join('') + '<div class="ag-foot">' + (b.fonte.agora && b.fonte.data <= U.hojeISO() ? 'pode pagar já' : 'pode pagar a partir de ' + U.dataBR(b.contas[0].pagarEm)) + ' · total ' + U.brl(U.sum(b.contas, (x) => x.valor)) + ' · ' : '<div class="ag-foot">nenhuma conta para este dinheiro · ') +
        '<span class="' + (b.sobra < 0 ? 'neg' : 'pos') + '">sobra depois: ' + U.brl(b.sobra) + '</span></div></div>').join('') +
      (s.semDinheiro.length ? '<div class="ag-dia"><div class="ag-head"><b class="neg">Sem dinheiro previsto no período</b></div>' + s.semDinheiro.map((c) => '<div class="ag-item"><span class="dot g-' + (c.grupo || 'fixa') + '"></span><span class="ag-desc">' + U.esc(c.descricao) +
        ' <small class="muted">vence ' + U.dataBR(c.data) + '</small>' + (c.parcialPossivel > 0.004 ? ' <span class="pill warn">dá para pagar ' + U.brl(c.parcialPossivel) + ' (parcial)</span>' : '') + '</span><span class="ag-val">' + U.brl(c.valor) + '</span></div>').join('') +
        '<div class="ag-foot">Aumente o período (outra receita pode chegar depois), negocie a data ou pague parcial.</div></div>' : '') + '</section>';
  }

  // ---------------- Pendências: tudo que venceu e não foi pago (e receitas que não entraram) ----------------
  let pendDias = 0, pendOrdem = 'antigas';
  const diasAtraso = (iso) => Math.max(0, Math.round((Date.parse(U.hojeISO() + 'T12:00:00') - Date.parse(iso + 'T12:00:00')) / 864e5));
  const faixa = (d) => (d <= 7 ? 'Até 7 dias de atraso' : d <= 30 ? '8 a 30 dias de atraso' : d <= 90 ? '31 a 90 dias de atraso' : 'Mais de 90 dias de atraso');
  App.pendencias = () => montar(U.hojeISO(), U.hojeISO(), 0);
  App.atualizarBadgePendencias = () => {
    const el = document.getElementById('navPend'); if (!el || !App.store.state.lancamentos.length) return;
    const n = App.pendencias().vencidas.length; el.hidden = !n; el.textContent = n;
  };

  App.views.pendencias = {
    render(view, acoes) {
      if (!App.store.state.lancamentos.length) { view.innerHTML = ui.semDados(); return; }
      acoes.innerHTML = '';
      const hoje = U.hojeISO();
      const { vencidas, naoRecebidas } = montar(hoje, hoje, pendDias);
      vencidas.forEach((x) => { x.atraso = diasAtraso(x.data); });
      const lista = vencidas.slice().sort((a, b) => (pendOrdem === 'valor' ? b.valor - a.valor : pendOrdem === 'recentes' ? (a.data < b.data ? 1 : -1) : (a.data < b.data ? -1 : 1)));
      const tot = U.round2(U.sum(lista, (x) => x.valor)), totRec = U.round2(U.sum(naoRecebidas, (x) => x.valor));
      const maisAntiga = vencidas.length ? vencidas.reduce((a, b) => (a.data < b.data ? a : b)) : null;
      const cartoes = lista.filter((x) => x.tipo === 'fatura'), contas = lista.filter((x) => x.tipo !== 'fatura');
      const disp = F.caixaMes(U.mesAtual()).disponivel;
      const linha = (x) => '<div class="ag-item"><span class="dot g-' + (x.grupo || 'fixa') + '"></span><span class="ag-desc">' + U.esc(x.descricao) +
        ' <small class="muted">venceu ' + U.dataBR(x.data) + '</small> <span class="pill ' + (x.atraso > 30 ? 'bad' : 'warn') + '">' + x.atraso + ' dia(s)</span>' + (x.parcial ? ' <span class="pill warn">parcial</span>' : '') + '</span>' +
        '<span class="ag-val">' + U.brl(x.valor) + '</span>' + (x.tipo === 'lan' && x.itens[0] ? '<button class="btn sm" data-pe="' + U.esc(x.itens[0].id) + '" title="Editar">' + ui.icon('edit') + '</button>' : '') +
        '<button class="btn sm" data-pg="' + U.esc(x.chave) + '">' + ui.icon('check') + 'Paga</button></div>';
      const grupos = new Map(); lista.forEach((x) => { const k = pendOrdem === 'antigas' || pendOrdem === 'recentes' ? faixa(x.atraso) : 'Maiores valores primeiro'; const g = grupos.get(k) || []; g.push(x); grupos.set(k, g); });

      view.innerHTML =
        '<section class="panel" style="padding:12px 16px;display:flex;gap:10px;flex-wrap:wrap;align-items:flex-end">' +
        '<label class="field" style="margin:0"><span>Mostrar</span>' + ui.select('peDias', [{ v: 0, t: 'Todas as pendências' }, { v: 30, t: 'Vencidas nos últimos 30 dias' }, { v: 90, t: 'Últimos 90 dias' }, { v: 365, t: 'Últimos 12 meses' }], pendDias) + '</label>' +
        '<label class="field" style="margin:0"><span>Ordenar</span>' + ui.select('peOrd', [{ v: 'antigas', t: 'Mais atrasadas primeiro' }, { v: 'recentes', t: 'Mais recentes primeiro' }, { v: 'valor', t: 'Maior valor primeiro' }], pendOrdem) + '</label></section>' +
        '<section class="kpis">' +
        ui.kpi({ rotulo: 'Total em atraso', valor: U.brl(tot), icone: 'alert', nivel: tot > 0 ? 'bad' : 'good', sub: lista.length ? lista.length + ' conta(s) vencida(s) sem pagar' : 'nada em atraso' }) +
        ui.kpi({ rotulo: 'Faturas de cartão em atraso', valor: U.brl(U.sum(cartoes, (x) => x.valor)), icone: 'card', nivel: cartoes.length ? 'bad' : 'good', sub: cartoes.length + ' fatura(s)' }) +
        ui.kpi({ rotulo: 'Mais antiga', valor: maisAntiga ? maisAntiga.atraso + ' dias' : '—', icone: 'calendar', sub: maisAntiga ? U.esc(maisAntiga.descricao.split(' · ')[0]) + ' · ' + U.dataBR(maisAntiga.data) : 'nenhuma' }) +
        ui.kpi({ rotulo: 'Receitas que não entraram', valor: U.brl(totRec), icone: 'wallet', nivel: totRec > 0 ? 'warn' : 'good', sub: naoRecebidas.length ? naoRecebidas.length + ' receita(s) com data passada e não recebida(s)' : 'tudo recebido' }) +
        '</section>' +
        (lista.length ? '<section class="panel"><div class="panel-head"><h2 style="margin:0">Contas vencidas sem pagar</h2><span class="pill bad">' + U.brl(tot) + '</span></div>' +
          '<p class="hint" style="margin-top:0">Disponível agora: <b class="' + (disp < 0 ? 'neg' : 'pos') + '">' + U.brl(disp) + '</b>' + (disp > 0.004 ? (disp >= tot ? ' — dá para quitar tudo.' : ' — dá para quitar ' + U.brl(disp) + ' do atraso.') : '.') +
          ' Se pagou só uma parte, abra a conta em <a href="#contas">Contas a pagar</a> e registre o pagamento parcial.</p>' +
          [...grupos.entries()].map(([k, it]) => '<div class="ag-dia"><div class="ag-head"><b>' + k + '</b><span><b>' + U.brl(U.sum(it, (x) => x.valor)) + '</b> · ' + it.length + ' conta(s)</span></div>' + it.map(linha).join('') + '</div>').join('') + '</section>'
          : '<section class="panel"><p class="muted" style="margin:0">Nenhuma conta vencida sem pagar. 🎉</p></section>') +
        (naoRecebidas.length ? '<section class="panel"><div class="panel-head"><h2 style="margin:0">Receitas que deviam ter entrado</h2><span class="pill warn">' + U.brl(totRec) + '</span></div>' +
          '<p class="hint" style="margin-top:0">A data já passou e não estão como recebidas. Se o dinheiro entrou, marque como recebida; se vai atrasar, mude a data.</p>' +
          naoRecebidas.map((r) => '<div class="ag-item"><span class="dot g-receita"></span><span class="ag-desc">' + U.esc(r.descricao) + ' <small class="muted">era para ' + U.dataBR(r.data) + '</small></span><span class="ag-val pos">' + U.brl(r.valor) + '</span>' +
            '<button class="btn sm" data-pe="' + U.esc(r.id) + '">' + ui.icon('edit') + 'mudar data</button><button class="btn sm" data-rc="' + U.esc(r.id) + '">' + ui.icon('check') + 'Recebida</button></div>').join('') + '</section>' : '');

      view.querySelector('[name=peDias]').addEventListener('change', (e) => { pendDias = +e.target.value; App.render(); });
      view.querySelector('[name=peOrd]').addEventListener('change', (e) => { pendOrdem = e.target.value; App.render(); });
      const todos = new Map(vencidas.map((x) => [x.chave, x]));
      view.querySelectorAll('[data-pg]').forEach((b) => b.addEventListener('click', () => marcarPago(todos.get(b.dataset.pg))));
      view.querySelectorAll('[data-pe]').forEach((b) => b.addEventListener('click', () => App.editarLancamento(App.store.state.lancamentos.find((l) => l.id === b.dataset.pe))));
      view.querySelectorAll('[data-rc]').forEach((b) => b.addEventListener('click', async () => {
        const l = App.store.state.lancamentos.find((x) => x.id === b.dataset.rc); if (!l) return;
        await App.store.put('lancamentos', Object.assign({}, l, { situacao: 'pago', situacaoPresumida: false, atualizadoEm: Date.now() })); ui.toast('Receita marcada como recebida.', 'good');
      }));
    },
  };

  App.views.agenda = {
    render(view, acoes) {
      if (!App.store.state.lancamentos.length) { view.innerHTML = ui.semDados(); return; }
      acoes.innerHTML = '';
      const [ini, fim] = periodo();
      const { pagar, receber, vencidas, pagos } = montar(ini, fim);
      const totPago = U.round2(U.sum(pagos, (x) => x.valor));
      const totPagar = U.round2(U.sum(pagar, (x) => x.valor)), totVenc = U.round2(U.sum(vencidas, (x) => x.valor)), totRec = U.round2(U.sum(receber, (x) => x.valor));
      // Sobra que vem antes do período, sempre DENTRO do mesmo mês (saldo de outro mês e contas vencidas não entram — ficam em Pendências):
      //  - mês atual: disponível agora (recebido − pago neste mês) + o que entra e sai de hoje até a véspera do período;
      //  - mês futuro: o que entra − o que sai do dia 1º do mês até a véspera do período (ex.: 20 a 31/01 começa com a sobra de 01 a 19/01).
      const hoje = U.hojeISO(), mesIni = U.mesDeData(ini), mesAtual = U.mesAtual(), vespera = somaDias(ini, -1);
      let disp = 0, rotIni = '', subIni = '';
      if (U.mesDiff(mesAtual, mesIni) >= 0 && (mesIni === mesAtual || vespera >= mesIni + '-01')) {
        const atual = mesIni === mesAtual, de0 = atual ? hoje : mesIni + '-01';
        const base = atual ? F.caixaMes(mesAtual).disponivel : 0;
        const antes = vespera >= de0 ? montar(de0, vespera) : { pagar: [], receber: [], pagos: [] };
        const r0 = U.sum(antes.receber, (x) => x.valor), p0 = U.round2(U.sum(antes.pagar, (x) => x.valor) + U.sum(antes.pagos, (x) => x.valor));
        disp = U.round2(base + r0 - p0);
        if (atual && vespera < hoje) { rotIni = 'Disponível agora'; subIni = 'recebido − pago em ' + U.mesLongo(mesAtual); }
        else { rotIni = 'Sobra de ' + U.dataBR(atual ? hoje : de0) + ' a ' + U.dataBR(vespera); subIni = (atual ? 'disponível agora ' + U.brl(base) + ' + ' : '') + 'a receber ' + U.brl(r0) + ' − a pagar ' + U.brl(p0); }
      }
      const usaDisp = !!rotIni;
      const saldoFim = U.round2(disp + totRec - totPagar - totPago);
      const chave = (iso) => (agrupar === 'semana' ? segunda(iso) : iso);
      const grupos = new Map();
      pagar.forEach((x) => { const k = chave(x.data); const g = grupos.get(k) || { k, itens: [], total: 0, receitas: 0 }; g.itens.push(x); g.total = U.round2(g.total + x.valor); grupos.set(k, g); });
      pagos.forEach((x) => { const k = chave(x.data); const g = grupos.get(k) || { k, itens: [], total: 0, receitas: 0 }; g.itens.push(x); g.total = U.round2(g.total + x.valor); grupos.set(k, g); });
      receber.forEach((x) => { const k = chave(x.data); const g = grupos.get(k) || { k, itens: [], total: 0, receitas: 0 }; g.receitas = U.round2(g.receitas + x.valor); grupos.set(k, g); });
      const lista = [...grupos.values()].sort((a, b) => (a.k < b.k ? -1 : 1));
      let acum = 0, saldo = disp;
      lista.forEach((g) => { acum = U.round2(acum + g.total); saldo = U.round2(saldo + g.receitas - g.total); g.acum = acum; g.saldo = saldo; });
      const rotulo = (g) => (agrupar === 'semana' ? 'Semana de ' + U.dataBR(g.k) + ' a ' + U.dataBR(somaDias(g.k, 6)) : U.dataBR(g.k) + ' (' + diaSemana(g.k) + ')' + (g.k === U.hojeISO() ? ' · hoje' : ''));
      const presets = [['7', 'Próximos 7 dias'], ['15', 'Próximos 15 dias'], ['30', 'Próximos 30 dias'], ['mes', 'Até o fim do mês'], ['prox', 'Próximo mês'], ['livre', 'Escolher datas']];
      const linhaItem = (x) => '<div class="ag-item"><span class="dot g-' + (x.grupo || 'fixa') + '"></span><span class="ag-desc">' + U.esc(x.descricao) + (x.parcial ? ' <span class="pill warn">parcial</span>' : '') + '</span>' +
        '<span class="ag-val">' + U.brl(x.valor) + '</span>' + (x.tipo === 'pago' ? '<span class="pill good">' + ui.icon('check') + ' já pago</span>' : x.tipo !== 'divida' ? '<button class="btn sm" data-pg="' + U.esc(x.chave) + '">' + ui.icon('check') + 'Paga</button>' : '<a class="btn sm" href="#dividas">Registrar</a>') + '</div>';

      view.innerHTML = App.avisosPlanilha() +
        '<section class="panel" style="padding:12px 16px"><div class="chips" role="group" aria-label="Período">' +
        presets.map((p) => '<button class="chip' + (preset === p[0] ? ' on' : '') + '" data-pre="' + p[0] + '">' + p[1] + '</button>').join('') + '</div>' +
        '<div style="display:flex;gap:10px;flex-wrap:wrap;align-items:flex-end;margin-top:10px">' +
        '<label class="field" style="margin:0"><span>De</span><input type="date" id="agDe" value="' + ini + '"></label>' +
        '<label class="field" style="margin:0"><span>Até</span><input type="date" id="agAte" value="' + fim + '"></label>' +
        '<label class="field" style="margin:0"><span>Mostrar por</span>' + ui.select('agAgr', [{ v: 'dia', t: 'Dia' }, { v: 'semana', t: 'Semana' }], agrupar) + '</label></div></section>' +

        '<section class="kpis">' +
        (usaDisp ? ui.kpi({ rotulo: rotIni, valor: U.brl(disp), icone: 'cash', nivel: disp < 0 ? 'bad' : '', sub: subIni, titulo: 'Sobra que vem de antes do período, só dentro do mesmo mês. Contas vencidas não entram (ficam em Pendências).' }) : '') +
        ui.kpi({ rotulo: 'A pagar no período', valor: U.brl(totPagar), icone: 'calendar', sub: pagar.length + ' conta(s) de ' + U.dataBR(ini) + ' a ' + U.dataBR(fim) }) +
        (pagos.length ? ui.kpi({ rotulo: 'Já pago no período', valor: U.brl(totPago), icone: 'check', sub: pagos.length + ' conta(s) já marcada(s) como paga(s) — abatem da sobra' }) : '') +

        ui.kpi({ rotulo: 'A receber no período', valor: U.brl(totRec), icone: 'wallet', sub: receber.length ? receber.length + ' receita(s) ainda não recebida(s)' : 'nenhuma receita prevista' }) +
        ui.kpi({ rotulo: 'Sobra no fim do período', valor: U.brl(saldoFim), icone: 'cash', nivel: saldoFim < 0 ? 'bad' : 'good',
          sub: (usaDisp ? U.brl(disp) + ' de antes + ' : '') + 'a receber − a pagar' + (pagos.length ? ' − já pago' : '') + ' no período',
          titulo: 'Sobra de antes do período (mesmo mês) + receitas ainda não recebidas no período − contas a pagar no período. Saldo de outro mês e contas vencidas não entram.' }) +
        '</section>' +

        painelSugestao(sugerir(U.round2(disp - totPago), receber, pagar, pagos.length ? (rotIni ? rotIni + ' − já pago no período' : 'Já pago no período') : rotIni, ini), linhaItem) +

        '<div class="grid g-2-1"><section class="panel"><h2>Contas por ' + (agrupar === 'semana' ? 'semana' : 'data') + '</h2>' +
        (lista.length ? lista.map((g) => '<div class="ag-dia"><div class="ag-head"><b>' + rotulo(g) + '</b><span>' + (g.total ? '<b>' + U.brl(g.total) + '</b>' : '') +
          (g.receitas ? ' <span class="pos">+ ' + U.brl(g.receitas) + ' a receber</span>' : '') + '</span></div>' +
          g.itens.map(linhaItem).join('') +
          '<div class="ag-foot">acumulado ' + U.brl(g.acum) + ' · <span class="' + (g.saldo < 0 ? 'neg' : 'pos') + '">sobra depois: ' + U.brl(g.saldo) + '</span></div></div>').join('')
          : '<p class="muted">Nada a pagar neste período.</p>') + '</section>' +
        '<section class="panel"><h2>Quanto sai em cada ' + (agrupar === 'semana' ? 'semana' : 'data') + '</h2><div class="chart-box"><canvas id="chAg"></canvas></div>' +
        '<p class="hint">Barras: valor a pagar. Linha: quanto sobra depois de cada pagamento, partindo de ' + (usaDisp ? 'a sobra de antes do período (' + U.brl(disp) + ').' : 'zero.') + '</p></section></div>';

      view.querySelectorAll('[data-pre]').forEach((b) => b.addEventListener('click', () => { preset = b.dataset.pre; if (preset === 'livre') { de = ini; ate = fim; } App.render(); }));
      const datas = () => { preset = 'livre'; de = view.querySelector('#agDe').value || ini; ate = view.querySelector('#agAte').value || fim; if (ate < de) ate = de; App.render(); };
      view.querySelector('#agDe').addEventListener('change', datas);
      view.querySelector('#agAte').addEventListener('change', datas);
      view.querySelector('[name=agAgr]').addEventListener('change', (e) => { agrupar = e.target.value; App.render(); });
      const todos = new Map(pagar.map((x) => [x.chave, x]));
      view.querySelectorAll('[data-rec]').forEach((b) => b.addEventListener('click', () => App.editarLancamento(App.store.state.lancamentos.find((l) => l.id === b.dataset.rec))));
      view.querySelectorAll('[data-pg]').forEach((b) => b.addEventListener('click', () => marcarPago(todos.get(b.dataset.pg))));
      if (lista.length) Ch.render('chAg', { type: 'bar', data: { labels: lista.map((g) => (agrupar === 'semana' ? U.dataBR(g.k).slice(0, 5) : U.dataBR(g.k).slice(0, 5))), datasets: [
        { type: 'bar', label: 'A pagar', data: lista.map((g) => g.total), backgroundColor: Ch.alpha(Ch.cor.bad() || '#c2412d', 0.75), order: 2 },
        { type: 'line', label: 'Sobra depois', data: lista.map((g) => g.saldo), borderColor: Ch.cor.accent(), backgroundColor: Ch.cor.accent(), tension: 0.25, pointRadius: 3, order: 1 }] } });
    },
  };
})(window.App = window.App || {});
