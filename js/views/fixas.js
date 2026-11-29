/* Contas fixas — contas e receitas que se repetem todo mês. O sistema cria sozinho os próximos 12 meses. */
(function (App) {
  'use strict';
  const U = App.U, ui = App.ui;
  let mostrarEncerradas = false;

  const cats = (tipo) => App.store.state.categorias.filter((c) => (tipo === 'receita' ? c.grupo === 'receita' : c.grupo !== 'receita')).sort((a, b) => a.nome.localeCompare(b.nome)).map((c) => c.nome);

  function form(r) {
    const cartoes = App.cartoesAtivos().filter((c) => c.tipo !== 'emprestimo').sort((a, b) => a.nome.localeCompare(b.nome));
    return '<div class="form-grid">' +
      ui.field('Tipo', ui.select('tipo', [{ v: 'despesa', t: 'Conta a pagar' }, { v: 'receita', t: 'Receita' }], r.tipo)) +
      ui.field('Descrição', ui.input('descricao', r.descricao, 'required maxlength="120"'), '', 'full') +
      ui.field('Valor por mês (R$)', ui.moneyInput('valor', r.valor)) +
      ui.field('Dia do vencimento', ui.input('dia', r.dia || 10, 'type="number" min="1" max="31"')) +
      ui.field('Categoria', ui.select('categoria', cats(r.tipo), r.categoria)) +
      ui.field('Cobrada no cartão', ui.select('cartaoId', [{ v: '', t: '— não (boleto, Pix, débito) —' }].concat(cartoes.map((c) => ({ v: c.id, t: c.nome }))), r.cartaoId || ''), 'Ex.: streaming no cartão entra na fatura') +
      ui.field('Começa em', ui.input('inicio', r.inicio || U.mesAtual(), 'type="month"')) +
      ui.field('Termina em (opcional)', ui.input('fim', r.fim || '', 'type="month"'), 'Deixe vazio se não tem fim') +
      '</div>';
  }
  function editar(r) {
    const novo = !r; r = r || { id: U.uid(), tipo: 'despesa', ativa: true, inicio: U.mesAtual(), dia: 10, categoria: 'Moradia' };
    ui.modal({ titulo: novo ? 'Nova conta fixa' : 'Editar conta fixa', corpo: form(r), aoAbrir: (m) => {
      const t = m.body.querySelector('[name=tipo]'), c = m.body.querySelector('[name=categoria]');
      t.addEventListener('change', () => { c.innerHTML = cats(t.value).map((x) => '<option>' + U.esc(x) + '</option>').join(''); });
    }, botoes: [{ texto: 'Cancelar' }, { texto: 'Salvar', classe: 'primary', acao: async (m) => {
      const v = ui.lerForm(m.body), valor = U.parseValor(v.valor), dia = +v.dia;
      if (!String(v.descricao || '').trim()) { ui.erro(m.body, 'descricao', 'Informe a descrição.'); return false; }
      if (!(valor > 0)) { ui.erro(m.body, 'valor', 'Informe um valor maior que zero.'); return false; }
      if (!(dia >= 1 && dia <= 31)) { ui.erro(m.body, 'dia', 'Dia entre 1 e 31.'); return false; }
      if (v.fim && v.fim < v.inicio) { ui.erro(m.body, 'fim', 'O fim não pode ser antes do começo.'); return false; }
      const n = Object.assign({}, r, { tipo: v.tipo, descricao: v.descricao.trim(), valor: U.round2(valor), dia, categoria: v.categoria, cartaoId: v.cartaoId || null, inicio: v.inicio || U.mesAtual(), fim: v.fim || null, ativa: !v.fim || v.fim >= U.mesAtual() });
      if (!r.chave) n.chave = n.descricao;
      await App.recorrentes.salvar(n);
      ui.toast((novo ? 'Conta fixa criada' : 'Conta fixa atualizada') + ': os meses ainda não pagos foram ' + (novo ? 'criados' : 'ajustados') + '.', 'good');
    } }] });
  }

  App.views.fixas = {
    render(view, acoes) {
      const R = App.recorrentes, lista = R.lista();
      acoes.innerHTML = '<button class="btn primary" id="novaFixa">' + ui.icon('plus') + 'Nova conta fixa</button>';
      acoes.querySelector('#novaFixa').addEventListener('click', () => editar(null));
      const ativas = lista.filter((r) => r.ativa), enc = lista.filter((r) => !r.ativa);
      const mostrar = (mostrarEncerradas ? lista : ativas).slice().sort((a, b) => (a.tipo === b.tipo ? (a.dia || 0) - (b.dia || 0) : a.tipo === 'receita' ? -1 : 1));
      const totDesp = U.sum(ativas.filter((r) => r.tipo !== 'receita'), (r) => +r.valor || 0), totRec = U.sum(ativas.filter((r) => r.tipo === 'receita'), (r) => +r.valor || 0);
      const cartao = (id) => { const c = App.store.state.cartoes.find((x) => x.id === id); return c ? c.nome : ''; };
      const semPl = App.planilhaDesligada();
      // primeiro mês com valor desta conta (de agora em diante): inclui os meses que vieram da planilha
      const desde = (r) => { const ms = App.store.state.lancamentos.filter((l) => !l.cartaoId && l.tipo === r.tipo && R.chave(l.descricao) === R.chave(r.chave || r.descricao) && U.mesDiff(U.mesAtual(), l.mesRef) >= 0).map((l) => l.mesRef).sort(); return ms[0] && ms[0] < r.inicio ? ms[0] : r.inicio; };
      view.innerHTML = App.avisosPlanilha() +
        (!semPl ? '<div class="banner info">' + ui.icon('info') + '<div><b>A planilha ainda está ligada</b>Enquanto ela estiver ligada, os meses que já existem na planilha continuam vindo dela; as contas fixas preenchem só os meses que faltam. Para lançar só no sistema, vá em <a href="#config">Configurações → Lançar só no sistema</a>.</div></div>' : '') +
        '<section class="kpis">' +
        ui.kpi({ rotulo: 'Contas fixas por mês', valor: U.brl(totDesp), icone: 'house', sub: ativas.filter((r) => r.tipo !== 'receita').length + ' conta(s) ativa(s)' }) +
        ui.kpi({ rotulo: 'Receitas fixas por mês', valor: U.brl(totRec), icone: 'wallet', sub: ativas.filter((r) => r.tipo === 'receita').length + ' receita(s)' }) +
        ui.kpi({ rotulo: 'Sobra das fixas', valor: U.brl(totRec - totDesp), icone: 'cash', nivel: totRec - totDesp < 0 ? 'bad' : 'good', sub: 'sem cartões, empréstimos e gastos do dia a dia' }) +
        '</section>' +
        '<section class="panel"><div class="panel-head"><h2 style="margin:0">Contas que se repetem</h2>' +
        (enc.length ? '<label class="check"><input type="checkbox" id="verEnc"' + (mostrarEncerradas ? ' checked' : '') + '> Mostrar encerradas (' + enc.length + ')</label>' : '') + '</div>' +
        '<p class="hint">O sistema cria cada mês sozinho, até 12 meses à frente. Mudar o valor ajusta só os meses ainda não pagos; um mês pago, editado à mão ou apagado não é mexido.</p>' +
        (mostrar.length ? '<div class="table-wrap"><table><thead><tr><th>Conta</th><th class="num">Valor</th><th>Dia</th><th>Período</th><th></th></tr></thead><tbody>' +
          mostrar.map((r) => '<tr' + (r.ativa ? '' : ' class="muted"') + '><td><b>' + U.esc(r.descricao) + '</b>' + (r.tipo === 'receita' ? ' <span class="pill good">receita</span>' : '') + (!r.ativa ? ' <span class="pill">encerrada</span>' : '') +
            '<div class="hint">' + U.esc(r.categoria || '') + (r.cartaoId ? ' · no ' + U.esc(cartao(r.cartaoId)) : '') + '</div></td><td class="num">' + U.brl(r.valor) + '</td><td>' + (r.dia || '—') + '</td>' +
            '<td>' + U.mesLabel(r.ativa ? desde(r) : r.inicio) + ' → ' + (r.fim ? U.mesLabel(r.fim) : 'sem fim') + '</td><td class="actions" style="white-space:nowrap"><button class="btn sm" data-ed="' + r.id + '">' + ui.icon('edit') + '</button>' +
            (r.ativa ? '<button class="btn sm danger" data-enc="' + r.id + '">Encerrar</button>' : '<button class="btn sm" data-reat="' + r.id + '">Reativar</button>') + '</td></tr>').join('') + '</tbody></table></div>'
          : ui.vazio('Nenhuma conta fixa', semPl ? 'Cadastre as contas que se repetem todo mês (aluguel, luz, internet, salário…).' : 'Ao desligar a planilha em Configurações, o sistema sugere as contas fixas a partir dela.')) + '</section>';
      const ach = (id) => lista.find((r) => r.id === id);
      view.querySelectorAll('[data-ed]').forEach((b) => b.addEventListener('click', () => editar(ach(b.dataset.ed))));
      view.querySelectorAll('[data-enc]').forEach((b) => b.addEventListener('click', async () => {
        const r = ach(b.dataset.enc); const de = U.mesAtual(); // para a partir de agora (inclusive os meses que vieram da planilha)
        const ok = await App.pararDePagar({ tipo: r.tipo, descricao: r.chave || r.descricao, mesRef: de });
        if (!ok) return;
      }));
      view.querySelectorAll('[data-reat]').forEach((b) => b.addEventListener('click', async () => {
        const r = ach(b.dataset.reat); await R.reativar(r);
        ui.toast(r.descricao + ' reativada.', 'good');
      }));
      const ve = view.querySelector('#verEnc'); if (ve) ve.addEventListener('change', (e) => { mostrarEncerradas = e.target.checked; App.render(); });
    },
  };
})(window.App = window.App || {});
