/* 5. Simulador financeiro — cenários de orçamento que não alteram os dados até serem efetivados. */
(function (App) {
  'use strict';
  const U = App.U, F = App.F, ui = App.ui, Ch = App.charts;
  const TIPOS = {
    renda: { t: 'Nova renda', d: 'Valor que entra todo mês' },
    salario: { t: 'Alteração no salário', d: 'Diferença por mês (use valor negativo para redução)' },
    despesa: { t: 'Despesa adicional', d: 'Valor que sai todo mês' },
    parcelada: { t: 'Compra parcelada', d: 'Valor total dividido em parcelas' },
    emprestimo: { t: 'Novo empréstimo', d: 'Entra o valor no mês e saem as parcelas nos meses seguintes' },
    operadora: { t: 'Parcelamento na operadora (taxa da maquininha)', d: 'Passa no cartão de crédito pela maquininha/app: recebe o valor já com a taxa descontada e as parcelas caem na fatura' },
    extraordinario: { t: 'Gasto extraordinário', d: 'Uma vez só, no mês escolhido' },
  };
  let rascunho = null; // cenário aberto (salvo automaticamente a cada mudança)
  /** Salva o cenário aberto (só no simulador: não entra em nenhuma outra tela até ser efetivado). */
  async function guardar() {
    if (!rascunho) return;
    rascunho.incluirProjecao = false; rascunho.atualizadoEm = Date.now();
    await App.store.put('simulacoes', U.clone(rascunho));
    App.render();
  }

  // Garantia: se o js/finance.js do site ainda for de uma versão antiga, o simulador funciona assim mesmo.
  if (typeof F.calcOperadora !== 'function') {
    F.calcOperadora = (it) => {
      const n = Math.max(1, Math.round(+it.parcelas || 0)), t = (+it.taxaOp || 0) / 100, v = +it.valor;
      if (!(v > 0) || !(it.parcelas >= 1) || !(t >= 0 && t < 1)) return null;
      const total = U.round2(it.base === 'recebe' ? v / (1 - t) : v), recebe = U.round2(it.base === 'recebe' ? v : v * (1 - t));
      const parcela = U.round2(total / n), custo = U.round2(total - recebe);
      let jurosMes = null;
      if (custo > 0.004) { let lo = 0, hi = 5; const pv = (i) => (parcela * (1 - Math.pow(1 + i, -n))) / i; for (let k = 0; k < 80; k++) { const mid = (lo + hi) / 2; if (pv(mid) > recebe) lo = mid; else hi = mid; } jurosMes = (lo + hi) / 2; }
      else if (custo >= -0.004) jurosMes = 0;
      return { n, total, recebe, parcela, custo, jurosMes };
    };
  }
  if (!/operadora/.test(String(F.itensSimulacao))) {
    const original = F.itensSimulacao;
    F.itensSimulacao = (sim, meses) => {
      const linhas = original(Object.assign({}, sim, { itens: (sim.itens || []).filter((it) => it.tipo !== 'operadora') }), meses);
      (sim.itens || []).filter((it) => it.tipo === 'operadora').forEach((it) => {
        const c = F.calcOperadora(it); if (!c) return;
        const nome = it.descricao || 'Parcelamento na operadora', ini = it.inicio || meses[0], ini1 = it.primeira || U.mesAdd(ini, 1);
        if (it.somarReceita !== false && linhas[ini]) linhas[ini].push({ tipo: 'receita', grupo: 'receita', descricao: nome + ' (valor recebido)', valor: c.recebe });
        for (let i = 0; i < c.n; i++) { const m = U.mesAdd(ini1, i); if (linhas[m]) linhas[m].push({ tipo: 'despesa', grupo: 'cartao', descricao: nome + ' (' + (i + 1) + '/' + c.n + ')', valor: i < c.n - 1 ? c.parcela : U.round2(c.total - c.parcela * (c.n - 1)), cartaoId: it.cartaoId || null }); }
      });
      return linhas;
    };
  }

  const novo = () => ({ id: 'sim-' + U.uid(), nome: 'Novo cenário', itens: [], incluirProjecao: false, criadoEm: Date.now() });

  function formItem(it) {
    it = it || { tipo: 'despesa', inicio: U.mesAtual() };
    if (it.tipo === 'operadora' && it.base === 'recebe') { const c = F.calcOperadora(it); if (c) it = Object.assign({}, it, { base: 'total', valor: c.total }); } // itens antigos
    return '<div class="form-grid">' +
      ui.field('Tipo', ui.select('tipo', Object.keys(TIPOS).map((k) => ({ v: k, t: TIPOS[k].t })), it.tipo), '', 'full') +
      ui.field('Descrição', ui.input('descricao', it.descricao, 'placeholder="ex.: Plano de saúde"'), '', 'full') +
      ui.field('Valor (R$)', ui.input('valor', it.valor != null ? U.num2(it.valor) : '', 'inputmode="decimal"'), '<span id="dicaValor"></span>') +
      ui.field('Começa em', ui.input('inicio', it.inicio || U.mesAtual(), 'type="month"')) +
      ui.field('Duração (meses)', ui.input('meses', it.meses, 'type="number" min="0" placeholder="vazio = sem fim"'), 'Para renda, salário e despesa', 'f-meses') +
      '<input type="hidden" name="base" value="total">' +
      ui.field('Parcelas', ui.input('parcelas', it.parcelas, 'type="number" min="1"'), '<span id="dicaParc"></span>', 'f-parc') +
      ui.field('Juros (% ao mês)', ui.input('taxa', it.taxa != null ? String(it.taxa).replace('.', ',') : '', 'inputmode="decimal" placeholder="0"'), '0 = sem juros', 'f-juros') +
      ui.field('Taxa da operadora (%)', ui.input('taxaOp', it.taxaOp != null ? String(it.taxaOp).replace('.', ',') : '', 'inputmode="decimal" placeholder="ex.: 11,06"'), 'Descontada do total na hora', 'f-op') +
      ui.field('Valor que você recebe', ui.input('recebido', (() => { const c = it.tipo === 'operadora' && F.calcOperadora(it); return c ? U.num2(c.recebe) : ''; })(), 'inputmode="decimal"'), 'Preencha este ou a taxa; um calcula o outro', 'f-op') +
      '<label class="check full f-op" style="display:flex;gap:8px;align-items:center"><input type="checkbox" name="somarReceita"' + (it.somarReceita === false ? '' : ' checked') + '> Somar o valor recebido como receita no mês em que entra</label>' +
      ui.field('1ª parcela na fatura de', ui.input('primeira', it.primeira || U.mesAdd(it.inicio || U.mesAtual(), 1), 'type="month"'), 'Normalmente o mês seguinte', 'f-op') +
      ui.field('Cartão usado', ui.select('cartaoId', [{ v: '', t: '— escolha (opcional) —' }].concat(App.store.state.cartoes.filter((c) => !c.encerrado && c.tipo !== 'emprestimo').map((c) => ({ v: c.id, t: c.nome }))), it.cartaoId || ''), 'Ao efetivar, as parcelas entram na fatura dele', 'f-op') +
      '<div class="full f-op" id="prevOp" style="background:var(--accent-soft);border-radius:10px;padding:10px 12px;font-size:13.5px"></div>' +
      ui.field('Tipo da despesa', ui.select('grupo', [{ v: 'fixa', t: 'Despesa fixa' }, { v: 'variavel', t: 'Despesa variável' }], it.grupo || 'fixa'), '', 'f-grupo') + '</div>';
  }
  function editarItem(sim, idx) {
    const it = idx != null ? sim.itens[idx] : null;
    ui.modal({ titulo: it ? 'Editar item' : 'Adicionar ao cenário', corpo: formItem(it), aoAbrir: (m) => {
      const q = (n) => m.body.querySelector('[name=' + n + ']');
      const ajusta = () => { const t = m.body.querySelector('[name=tipo]').value;
        m.body.querySelectorAll('.f-meses').forEach((e) => { e.style.display = ['renda', 'salario', 'despesa'].includes(t) ? '' : 'none'; });
        m.body.querySelectorAll('.f-parc').forEach((e) => { e.style.display = ['parcelada', 'emprestimo', 'operadora'].includes(t) ? '' : 'none'; });
        m.body.querySelectorAll('.f-juros').forEach((e) => { e.style.display = ['parcelada', 'emprestimo'].includes(t) ? '' : 'none'; });
        m.body.querySelectorAll('.f-op').forEach((e) => { e.style.display = t === 'operadora' ? '' : 'none'; }); m.body.querySelector('#dicaParc').textContent = '';
        const lbl = (n, txt) => { const e = m.body.querySelector('[name=' + n + ']'); const s = e && e.closest('.field') && e.closest('.field').querySelector('span'); if (s) s.textContent = txt; };
        lbl('valor', t === 'operadora' ? 'Valor total a pagar' : 'Valor (R$)'); lbl('inicio', t === 'operadora' ? 'Dinheiro entra em' : 'Começa em');
        if (t === 'operadora') { const v = ui.lerForm(m.body); const c = F.calcOperadora({ valor: U.parseValor(v.valor), base: v.base, taxaOp: U.parseValor(v.taxaOp || '0'), parcelas: +v.parcelas });
          m.body.querySelector('#dicaParc').textContent = c ? 'Parcela: ' + U.brl(c.parcela) : '';
          m.body.querySelector('#prevOp').innerHTML = c ? 'Paga <b>' + U.brl(c.total) + '</b> no cartão em <b>' + c.n + '× de ' + U.brl(c.parcela) + '</b> · recebe <b>' + U.brl(c.recebe) + '</b> · a taxa custa <b>' + U.brl(c.custo) + '</b>' +
            (c.jurosMes != null ? ' · equivale a <b>' + U.num2(c.jurosMes * 100) + '% ao mês</b> (' + U.num2((Math.pow(1 + c.jurosMes, 12) - 1) * 100) + '% ao ano) — compare com os juros do empréstimo' : '') : 'Preencha valor, taxa e parcelas para ver a simulação.'; }
        m.body.querySelectorAll('.f-grupo').forEach((e) => { e.style.display = t === 'despesa' ? '' : 'none'; });
        m.body.querySelector('#dicaValor').textContent = TIPOS[t].d; };
      m.body.querySelector('[name=tipo]').addEventListener('change', ajusta);
      // taxa ⇄ valor recebido: um calcula o outro (recebido = total × (1 − taxa))
      const daTaxa = () => { const tot = U.parseValor(q('valor').value), tx = U.parseValor(q('taxaOp').value || ''); if (tot > 0 && tx >= 0 && tx < 100) q('recebido').value = U.num2(U.round2(tot * (1 - tx / 100))); };
      const doRecebido = () => { const tot = U.parseValor(q('valor').value), r = U.parseValor(q('recebido').value || ''); if (tot > 0 && r > 0 && r <= tot) q('taxaOp').value = String(Math.round((1 - r / tot) * 10000) / 100).replace('.', ','); };
      q('taxaOp').addEventListener('input', daTaxa); q('recebido').addEventListener('input', doRecebido);
      q('valor').addEventListener('input', () => { if (q('taxaOp').value) daTaxa(); else doRecebido(); });
      ['valor', 'taxaOp', 'recebido', 'parcelas'].forEach((n) => { const e = q(n); if (e) { e.addEventListener('input', ajusta); e.addEventListener('change', ajusta); } });
      m.body.querySelector('[name=inicio]').addEventListener('change', (e) => { const pr = m.body.querySelector('[name=primeira]'); if (e.target.value && (!pr.value || U.mesDiff(e.target.value, pr.value) < 0)) pr.value = U.mesAdd(e.target.value, 1); });
      ajusta();
    }, botoes: [{ texto: 'Cancelar' }, { texto: it ? 'Salvar' : 'Adicionar', classe: 'primary', acao: (m) => {
      const v = ui.lerForm(m.body); ui.limparErros(m.body);
      const o = { tipo: v.tipo, descricao: v.descricao.trim(), valor: U.parseValor(v.valor), inicio: v.inicio, meses: v.meses ? +v.meses : null,
        parcelas: v.parcelas ? +v.parcelas : null, taxa: v.taxa ? U.parseValor(v.taxa) : 0, grupo: v.grupo };
      if (o.tipo === 'operadora') {
        const tot = o.valor, rec = U.parseValor(v.recebido || '');
        let tx = v.taxaOp ? U.parseValor(v.taxaOp) : NaN;
        if (isNaN(tx) && rec > 0 && tot > 0) tx = Math.round((1 - rec / tot) * 10000) / 100; // só preencheu o recebido
        Object.assign(o, { taxa: 0, base: 'total', taxaOp: tx, primeira: v.primeira || U.mesAdd(v.inicio, 1), cartaoId: v.cartaoId || '', somarReceita: !!v.somarReceita });
        if (rec > tot) { ui.erro(m.body, 'recebido', 'Não pode ser maior que o total.'); ok = false; }
      }
      let ok = true;
      if (isNaN(o.valor) || o.valor === 0 || (o.tipo !== 'salario' && o.valor < 0)) { ui.erro(m.body, 'valor', o.tipo === 'salario' ? 'Informe a diferença (pode ser negativa).' : 'Informe um valor maior que zero.'); ok = false; }
      if (!o.inicio) { ui.erro(m.body, 'inicio', 'Informe o mês.'); ok = false; }
      if (o.tipo === 'operadora' && (isNaN(o.taxaOp) || o.taxaOp < 0 || o.taxaOp >= 100)) { ui.erro(m.body, 'taxaOp', 'Informe a taxa (entre 0 e 99%).'); ok = false; }
      if (['parcelada', 'emprestimo', 'operadora'].includes(o.tipo) && !(o.parcelas >= 1)) { ui.erro(m.body, 'parcelas', 'Informe as parcelas.'); ok = false; }
      if (isNaN(o.taxa) || o.taxa < 0) { ui.erro(m.body, 'taxa', 'Taxa inválida.'); ok = false; }
      if (!ok) return false;
      o.valor = U.round2(o.valor);
      if (idx != null) sim.itens[idx] = o; else sim.itens.push(o);
      guardar();
    } }] });
  }

  function descItem(it) {
    const per = it.meses ? ' por ' + it.meses + ' meses' : '';
    if (it.tipo === 'parcelada') return U.brl(it.valor) + ' em ' + it.parcelas + '× de ' + U.brl(F.pmt(it.valor, (it.taxa || 0) / 100, it.parcelas)) + (it.taxa ? ' (' + U.num2(it.taxa) + '% a.m.)' : ' sem juros') + ' a partir de ' + U.mesLabel(it.inicio);
    if (it.tipo === 'emprestimo') return 'recebe ' + U.brl(it.valor) + ' em ' + U.mesLabel(it.inicio) + ' e paga ' + it.parcelas + '× de ' + U.brl(F.pmt(it.valor, (it.taxa || 0) / 100, it.parcelas));
    if (it.tipo === 'operadora') { const c = F.calcOperadora(it); const cd = App.store.state.cartoes.find((x) => x.id === it.cartaoId);
      return c ? 'recebe ' + U.brl(c.recebe) + ' em ' + U.mesLabel(it.inicio) + (it.somarReceita === false ? ' (não soma como receita)' : '') + ' · paga ' + U.brl(c.total) + ' em ' + c.n + '× de ' + U.brl(c.parcela) + (cd ? ' no ' + U.esc(cd.nome) : '') + ' a partir da fatura de ' + U.mesLabel(it.primeira || U.mesAdd(it.inicio, 1)) +
        ' · taxa ' + U.num2(it.taxaOp) + '% = ' + U.brl(c.custo) + (c.jurosMes != null ? ' (≈ ' + U.num2(c.jurosMes * 100) + '% a.m.)' : '') : ''; }
    if (it.tipo === 'extraordinario') return U.brl(it.valor) + ' em ' + U.mesLabel(it.inicio);
    return (it.valor >= 0 ? '+' : '−') + ' ' + U.brl(Math.abs(it.valor)) + '/mês a partir de ' + U.mesLabel(it.inicio) + per;
  }

  /** Só os itens que ainda não viraram lançamentos (os efetivados já estão no sistema). */
  const pendentes = (sim) => Object.assign({}, sim, { itens: (sim.itens || []).filter((it) => !it.efetivadoEm) });
  App.cenarioPendente = pendentes;

  /** Efetiva o cenário inteiro (idx = null) ou só um item (idx = posição do item). */
  async function efetivar(sim, idx) {
    const meses = U.mesRange(U.mesAtual(), U.mesAdd(U.mesAtual(), 11));
    const alvo = idx == null ? sim.itens.map((it, i) => i).filter((i) => !sim.itens[i].efetivadoEm) : [idx];
    if (!alvo.length) { ui.toast('Todos os itens deste cenário já foram efetivados.'); return; }
    if (idx != null && sim.itens[idx].efetivadoEm && !(await ui.confirmar('Item já efetivado', 'Este item já foi efetivado em ' + new Date(sim.itens[idx].efetivadoEm).toLocaleDateString('pt-BR') + '. Efetivar de novo cria os lançamentos <b>outra vez</b> (duplicados). Continuar?', 'Efetivar de novo', true))) return;
    const linhas = F.itensSimulacao(Object.assign({}, sim, { itens: alvo.map((i) => sim.itens[i]) }), meses);
    const novos = [];
    meses.forEach((m) => (linhas[m] || []).forEach((x) => {
      const deb = x.tipo === 'receita' && /empr|operadora|valor recebido/i.test(x.descricao);
      if (deb) x = Object.assign({}, x, { tipo: 'debito', grupo: 'debito' });
      const cat = deb ? 'Débito (dinheiro emprestado)' : x.tipo === 'receita' ? 'Outras receitas' : ({ fixa: 'Outras despesas fixas', variavel: 'Outras despesas', cartao: 'Cartão de crédito', emprestimo: 'Empréstimos e acordos' }[x.grupo]);
      novos.push({ id: 'lan-' + U.uid(), origem: 'simulacao', simulacaoId: sim.id, descricao: x.descricao, tipo: x.tipo, categoria: cat, grupo: x.grupo, valor: x.valor, mesRef: m,
        data: U.dataNoMes(m, 10), diaVenc: null, formaPagamento: x.grupo === 'cartao' ? 'Cartão de crédito' : '', cartaoId: x.cartaoId || null, situacao: 'pendente', observacoes: 'Criado pelo cenário "' + sim.nome + '"', criadoEm: Date.now(), atualizadoEm: Date.now() });
    }));
    if (!novos.length) { ui.toast('Este cenário não gera lançamentos nos próximos 12 meses.'); return; }
    const nomeAlvo = idx == null ? (alvo.length < sim.itens.length ? 'os ' + alvo.length + ' itens que faltam deste cenário' : 'o cenário inteiro') : '"' + U.esc(sim.itens[idx].descricao || TIPOS[sim.itens[idx].tipo].t) + '"';
    if (!(await ui.confirmar(idx == null ? 'Efetivar cenário' : 'Efetivar só este item', 'Efetivar ' + nomeAlvo + ' cria <b>' + novos.length + ' lançamentos</b> em "Contas e despesas" para os próximos 12 meses (' + U.mesLabel(meses[0]) + ' a ' + U.mesLabel(meses[11]) +
      '). Itens sem fim são lançados só até ' + U.mesLabel(meses[11]) + '. Você pode editar ou excluir depois.', 'Criar lançamentos'))) return;
    await App.store.putMany('lancamentos', novos);
    const agora = Date.now(); alvo.forEach((i) => { sim.itens[i].efetivadoEm = agora; });
    if (sim.itens.every((it) => it.efetivadoEm)) sim.efetivadoEm = agora;
    sim.incluirProjecao = false;
    await App.store.put('simulacoes', U.clone(sim));
    ui.toast(novos.length + ' lançamentos criados.', 'good');
  }

  App.views.simulador = {
    render(view, acoes) {
      const st = App.store.state;
      if (!st.lancamentos.length) { view.innerHTML = ui.semDados(); return; }
      // Cenários antigos marcados "na Projeção anual": agora só valem dentro do simulador
      const marcados = st.simulacoes.filter((s) => s.incluirProjecao);
      if (marcados.length) { App.store.putMany('simulacoes', marcados.map((s) => Object.assign({}, s, { incluirProjecao: false }))); }
      if (!rascunho) { const ult = st.simulacoes.slice().sort((a, b) => (b.atualizadoEm || b.criadoEm || 0) - (a.atualizadoEm || a.criadoEm || 0))[0]; rascunho = ult ? U.clone(ult) : novo(); }
      else { const s0 = st.simulacoes.find((s) => s.id === rascunho.id); if (s0 && (s0.atualizadoEm || 0) > (rascunho.atualizadoEm || 0)) rascunho = U.clone(s0); } // mudou em outro aparelho
      const salvo = st.simulacoes.find((s) => s.id === rascunho.id);
      acoes.innerHTML = '<button class="btn" id="novoCen">' + ui.icon('plus') + 'Novo cenário</button>';
      acoes.querySelector('#novoCen').addEventListener('click', () => { rascunho = novo(); App.render(); });

      const base = F.projecao({ meses: 12 });
      const sim = F.projecao({ meses: 12, simulacoes: [pendentes(rascunho)] });
      const nEf = rascunho.itens.filter((it) => it.efetivadoEm).length;
      const marcos = [3, 6, 12].map((n) => {
        const b = base.slice(0, n), s = sim.slice(0, n);
        return { n, sobraMedia: U.round2(U.sum(s, (x) => x.saldo) / n), acum: U.sum(s, (x) => x.saldo), acumBase: U.sum(b, (x) => x.saldo), deficit: s.filter((x) => x.saldo < 0).length,
          comp: U.sum(s, (x) => x.despesas) / Math.max(1, U.sum(s, (x) => x.receitas)) };
      });
      const m0 = sim[0], b0 = base[0];
      view.innerHTML =
        '<div class="banner info">' + ui.icon('info') + '<div><b>Os cenários ficam guardados só aqui</b>Tudo o que você monta é salvo sozinho (continua aqui ao atualizar a página e aparece para vocês dois), mas não muda nenhuma outra tela. Só quando você clica em <strong>Efetivar</strong> (no cenário todo ou em um item) os lançamentos são criados e o cenário passa a valer no sistema todo. Veja todos em Relatórios → Cenários.</div></div>' +
        '<div class="split"><div class="side-list">' + st.simulacoes.map((s) => '<button data-sim="' + s.id + '" class="' + (s.id === rascunho.id ? 'on' : '') + '"><span class="t">' + U.esc(s.nome) + '</span><span class="s">' + s.itens.length + ' item(ns)' +
          (s.efetivadoEm ? ' · <b class="pos">efetivado</b>' : s.itens.some((it) => it.efetivadoEm) ? ' · ' + s.itens.filter((it) => it.efetivadoEm).length + ' efetivado(s)' : ' · só simulação') + '</span></button>').join('') + (!salvo ? '<button class="on"><span class="t">' + U.esc(rascunho.nome) + '</span><span class="s">vazio — adicione um item</span></button>' : '') + '</div>' +
        '<div style="display:flex;flex-direction:column;gap:16px;min-width:0">' +
        '<section class="panel"><div class="panel-head"><input id="simNome" class="inp" value="' + U.esc(rascunho.nome) + '" aria-label="Nome do cenário" style="font-weight:700;font-size:15px;min-width:220px">' +
        '<div class="actions" style="flex-wrap:wrap"><button class="btn" id="addItem">' + ui.icon('plus') + 'Adicionar</button>' +
        '<span class="muted small" style="align-self:center">' + (salvo ? ui.icon('check') + ' salvo automaticamente' : 'salva ao adicionar o 1º item') + '</span>' +
        '<button class="btn" id="efetivar"' + (rascunho.itens.length > nEf ? '' : ' disabled') + ' title="Efetiva todos os itens que ainda não foram efetivados">' + ui.icon('check') + (nEf && rascunho.itens.length > nEf ? 'Efetivar os que faltam' : 'Efetivar tudo') + '</button>' +
        (salvo ? '<button class="btn danger" id="excluir">' + ui.icon('trash') + '</button>' : '') + '</div></div>' +
        (rascunho.efetivadoEm ? '<div class="banner good" style="margin-bottom:10px">' + ui.icon('check') + '<div>Todos os itens foram efetivados (o último em ' + new Date(rascunho.efetivadoEm).toLocaleDateString('pt-BR') + ') — os lançamentos já estão no sistema. A simulação abaixo não soma mais nada deste cenário.</div></div>' : '') +
        (rascunho.itens.length ? '<div class="list">' + rascunho.itens.map((it, i) => '<div class="list-item"' + (it.efetivadoEm ? ' style="opacity:.75"' : '') + '><span class="stripe ' + (it.efetivadoEm ? 'info' : ['renda'].includes(it.tipo) || (it.tipo === 'salario' && it.valor > 0) ? 'good' : 'bad') + '"></span><div><div class="t">' +
          U.esc(it.descricao || TIPOS[it.tipo].t) + ' <span class="pill">' + TIPOS[it.tipo].t + '</span>' + (it.efetivadoEm ? ' <span class="pill good">' + ui.icon('check') + ' efetivado em ' + new Date(it.efetivadoEm).toLocaleDateString('pt-BR') + '</span>' : '') + '</div><div class="s">' + descItem(it) + (it.efetivadoEm ? ' · <i>já está no sistema; não entra mais na simulação abaixo</i>' : '') + '</div></div><div class="actions">' +
          (it.efetivadoEm ? '' : '<button class="btn sm" data-ef="' + i + '" title="Efetivar só este item">' + ui.icon('check') + 'Efetivar</button><button class="btn sm" data-ed="' + i + '" title="Editar">' + ui.icon('edit') + '</button>') +
          '<button class="btn sm danger" data-rm="' + i + '" title="' + (it.efetivadoEm ? 'Tirar do cenário (os lançamentos criados continuam)' : 'Excluir') + '">' + ui.icon('trash') + '</button></div></div>').join('') + '</div>'
          : '<p class="muted">Adicione uma nova renda, despesa, compra parcelada, empréstimo, mudança de salário ou gasto extraordinário.</p>') +
        '</section>' +
        '<section class="kpis">' +
        ui.kpi({ rotulo: 'Sobra em ' + U.mesLabel(m0.mes), valor: U.brl(m0.saldo), icone: 'wallet', nivel: m0.saldo < 0 ? 'bad' : 'good', sub: 'sem o cenário: ' + U.brl(b0.saldo) }) +
        ui.kpi({ rotulo: 'Renda comprometida em ' + U.mesLabel(m0.mes), valor: m0.receitas ? U.pct(m0.comprometimento) : '—', icone: 'pie', nivel: m0.receitas ? ui.nivelPct(m0.comprometimento) : '', barra: m0.receitas ? m0.comprometimento : null, sub: 'sem o cenário: ' + (b0.receitas ? U.pct(b0.comprometimento) : '—') }) +
        marcos.map((x) => ui.kpi({ rotulo: 'Em ' + x.n + ' meses', valor: U.brl(x.acum), icone: 'calendar', nivel: x.acum < 0 ? 'bad' : x.deficit ? 'warn' : 'good',
          sub: 'saldo acumulado · sem o cenário ' + U.brl0(x.acumBase) + '<br>' + (x.deficit ? '<span class="neg">' + x.deficit + ' mês(es) com déficit</span>' : 'nenhum mês com déficit') + ' · comprometimento médio ' + U.pct(x.comp) })).join('') +
        '</section>' +
        '<section class="panel"><h2>Sobra mês a mês: com e sem o cenário</h2><div class="chart-box"><canvas id="chSim"></canvas></div></section>' +
        '<section class="panel"><h2>Orçamento dos próximos 12 meses com o cenário</h2><div class="table-wrap"><table><thead><tr><th>Mês</th><th class="num">Receitas</th><th class="num">Despesas</th><th class="num">Comprometimento</th><th class="num">Sobra</th><th class="num">Sobra sem o cenário</th><th class="num">Diferença</th></tr></thead><tbody>' +
        sim.map((x, i) => '<tr><td>' + U.mesLabel(x.mes) + (x.estimado ? ' <span class="pill" title="Repete receitas e despesas fixas do último mês com dados">estimado</span>' : '') + '</td><td class="num">' + U.brl(x.receitas) + '</td><td class="num">' + U.brl(x.despesas) + '</td>' +
          '<td class="num heat-' + ui.nivelPct(x.comprometimento) + '">' + (x.receitas ? U.pct(x.comprometimento) : '—') + '</td><td class="num ' + (x.saldo < 0 ? 'neg' : 'pos') + '">' + U.brl(x.saldo) + '</td><td class="num">' + U.brl(base[i].saldo) + '</td>' +
          '<td class="num ' + (x.saldo - base[i].saldo < 0 ? 'neg' : x.saldo - base[i].saldo > 0 ? 'pos' : '') + '">' + U.brl(x.saldo - base[i].saldo) + '</td></tr>').join('') +
        '</tbody></table></div></section></div></div>';

      view.querySelectorAll('[data-sim]').forEach((b) => b.addEventListener('click', async () => {
        rascunho = U.clone(st.simulacoes.find((s) => s.id === b.dataset.sim)); App.render(); }));
      view.querySelector('#simNome').addEventListener('change', (e) => { rascunho.nome = e.target.value.trim() || 'Cenário'; if (salvo || rascunho.itens.length) guardar(); else App.render(); });
      view.querySelector('#addItem').addEventListener('click', () => editarItem(rascunho, null));
      view.querySelectorAll('[data-ed]').forEach((b) => b.addEventListener('click', () => editarItem(rascunho, +b.dataset.ed)));
      view.querySelectorAll('[data-rm]').forEach((b) => b.addEventListener('click', () => { rascunho.itens.splice(+b.dataset.rm, 1); guardar(); }));
      view.querySelector('#efetivar').addEventListener('click', () => efetivar(rascunho));
      view.querySelectorAll('[data-ef]').forEach((b) => b.addEventListener('click', () => efetivar(rascunho, +b.dataset.ef)));
      const ex = view.querySelector('#excluir');
      if (ex) ex.addEventListener('click', async () => { if (await ui.confirmar('Excluir cenário', 'Excluir o cenário "' + U.esc(rascunho.nome) + '"? Lançamentos já efetivados continuam.', 'Excluir', true)) { const id = rascunho.id; rascunho = null; await App.store.remove('simulacoes', id); } });

      Ch.render('chSim', { type: 'bar', data: { labels: sim.map((x) => U.mesLabel(x.mes)), datasets: [
        { label: 'Sobra sem o cenário', data: base.map((x) => x.saldo), backgroundColor: Ch.alpha(Ch.cor.muted(), .35) },
        { label: 'Sobra com o cenário', data: sim.map((x) => x.saldo), backgroundColor: sim.map((x) => (x.saldo < 0 ? Ch.cor.bad() : Ch.cor.good())) },
        { type: 'line', label: 'Acumulado com o cenário', data: sim.map((x) => x.acumulado), borderColor: Ch.cor.accent(), backgroundColor: Ch.cor.accent(), pointRadius: 2, tension: .2 }] } });
    },
  };
})(window.App = window.App || {});
