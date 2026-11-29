/* Lançar só no sistema (sem planilha) + contas fixas que se repetem + encerrar cartões e contas.
 *  - App.planilhaDesligada(): a planilha não é mais lida nem gravada.
 *  - Contas fixas (meta 'recorrentes', compartilhada entre os aparelhos): o sistema cria sozinho os próximos 12 meses.
 *  - Encerrar: tira cartão/conta das telas e apaga só os valores futuros ainda não pagos (o histórico fica). */
(function (App) {
  'use strict';
  const U = App.U, ui = App.ui;
  const HORIZONTE = 12; // meses à frente que ficam criados

  App.planilhaDesligada = () => !!(App.store.getMeta('semPlanilha', null) || {}).desde;

  const R = {};
  R.lista = () => (App.store.getMeta('recorrentes', []) || []).slice();
  const chave = (txt) => U.norm(String(txt || '').replace(/\s*\(\d+\/\d+\)\s*$/, ''));
  R.chave = chave;
  const salvarLista = (lista) => App.store.setMeta('recorrentes', lista);

  /** Lançamentos que uma conta fixa deve ter (do mês de início até 12 meses à frente ou até o fim). */
  function desejados(r) {
    if (!r.ativa || !r.inicio) return [];
    const ate = r.fim && U.mesDiff(r.fim, U.mesAdd(U.mesAtual(), HORIZONTE)) > 0 ? r.fim : U.mesAdd(U.mesAtual(), HORIZONTE);
    const de = U.mesDiff(U.mesAtual(), r.inicio) > 0 ? r.inicio : U.mesAtual(); // não cria meses passados
    if (U.mesDiff(de, ate) < 0) return [];
    return U.mesRange(de, ate).map((m) => ({
      id: 'rec-' + r.id + '-' + m, origem: 'recorrente', recorrenteId: r.id, tipo: r.tipo || 'despesa', descricao: r.descricao, valor: U.round2(+r.valor || 0),
      categoria: r.categoria, mesRef: m, data: U.dataNoMes(m, r.dia || 10), diaVenc: r.dia || null, cartaoId: r.cartaoId || null,
      formaPagamento: r.formaPagamento || (r.cartaoId ? 'Cartão de crédito' : ''), observacoes: 'Conta fixa (criada automaticamente todo mês)',
    }));
  }

  /** Cria/atualiza os meses das contas fixas. Não mexe em mês pago, editado à mão, apagado de propósito, nem duplica o que já veio da planilha. */
  R.gerar = async () => {
    const st = App.store.state, ex = st.meta.excluidos || {}, ops = [];
    const porId = new Map(st.lancamentos.map((l) => [l.id, l]));
    const existentes = new Set(st.lancamentos.filter((l) => l.origem !== 'recorrente').map((l) => l.tipo + '|' + l.mesRef + '|' + chave(l.descricao)));
    const lista = R.lista();
    const queridos = new Set();
    lista.forEach((r) => desejados(r).forEach((n) => {
      queridos.add(n.id);
      if (ex[n.id]) return;
      const a = porId.get(n.id);
      if (!a) {
        if (existentes.has(n.tipo + '|' + n.mesRef + '|' + chave(r.chave || r.descricao))) return; // o mês já existe (veio da planilha)
        ops.push({ store: 'lancamentos', item: Object.assign({ criadoEm: Date.now(), situacao: 'pendente' }, n) }); return;
      }
      const intocavel = a.situacao === 'pago' || (a.pagamentos || []).length || (a.editado && Object.keys(a.editado).length);
      if (!intocavel && ['valor', 'descricao', 'categoria', 'data', 'cartaoId', 'tipo'].some((k) => (a[k] || null) !== (n[k] || null))) ops.push({ store: 'lancamentos', item: Object.assign({}, a, n) });
    }));
    // meses que não deveriam mais existir (conta encerrada / fim antecipado / valor zerado): apaga só os não pagos e de agora em diante
    st.lancamentos.filter((l) => l.origem === 'recorrente' && !queridos.has(l.id) && U.mesDiff(U.mesAtual(), l.mesRef) >= 0 && l.situacao !== 'pago' && !(l.pagamentos || []).length)
      .forEach((l) => ops.push({ store: 'lancamentos', del: true, id: l.id }));
    if (ops.length) await App.store.aplicarLote(ops);
    return ops.length;
  };

  R.salvar = async (r) => {
    const lista = R.lista(); const i = lista.findIndex((x) => x.id === r.id), antes = i > -1 ? lista[i] : null;
    if (i > -1) lista[i] = r; else lista.push(r);
    await salvarLista(lista);
    // mudou valor ou dia: vale também para os meses futuros não pagos que vieram da planilha com o mesmo nome
    if (antes && r.ativa && (antes.valor !== r.valor || antes.dia !== r.dia)) {
      const de = U.mesDiff(U.mesAtual(), r.inicio) > 0 ? r.inicio : U.mesAtual();
      const alvo = App.store.state.lancamentos.filter((l) => l.origem !== 'recorrente' && !l.cartaoId && l.tipo === r.tipo && chave(l.descricao) === chave(r.chave || antes.descricao) &&
        U.mesDiff(U.mesAtual(), l.mesRef) >= 0 && l.situacao !== 'pago' && !(l.pagamentos || []).length);
      void de;
      if (alvo.length) await App.store.putMany('lancamentos', alvo.map((l) => Object.assign({}, l, { valor: U.round2(r.valor), data: U.dataNoMes(l.mesRef, r.dia || +String(l.data).slice(8, 10) || 10) })));
    }
    await R.gerar();
  };

  /** Reativar com um novo identificador: os meses apagados ao encerrar não ficam bloqueados. */
  R.reativar = async (r) => {
    const lista = R.lista().filter((x) => x.id !== r.id);
    lista.push(Object.assign({}, r, { id: U.uid(), ativa: true, fim: null, encerradaEm: null, inicio: U.mesAtual() }));
    await salvarLista(lista); await R.gerar();
  };

  /** Valores futuros ainda não pagos de uma conta (pelo nome), a partir de um mês. */
  R.futurosDe = (tipo, descricao, aPartirDe) => App.store.state.lancamentos.filter((l) => l.tipo === tipo && chave(l.descricao) === chave(descricao) && !l.cartaoId &&
    U.mesDiff(aPartirDe, l.mesRef) >= 0 && l.situacao !== 'pago' && !(l.pagamentos || []).length);

  /** Parar de pagar uma conta: apaga os meses futuros não pagos e encerra a conta fixa (se houver). */
  R.encerrarConta = async (tipo, descricao, aPartirDe) => {
    const fut = R.futurosDe(tipo, descricao, aPartirDe);
    const lista = R.lista().map((r) => (r.tipo === tipo && chave(r.chave || r.descricao) === chave(descricao) ? Object.assign({}, r, { fim: U.mesAdd(aPartirDe, -1), ativa: false, encerradaEm: U.hojeISO() }) : r));
    await salvarLista(lista);
    if (fut.length) await App.store.removeMany('lancamentos', fut.map((l) => l.id));
    await R.gerar();
    return fut.length;
  };
  App.pararDePagar = async (l) => {
    const de = l.mesRef || U.mesAtual();
    const fut = R.futurosDe(l.tipo, l.descricao, de);
    const nome = String(l.descricao).replace(/\s*\(\d+\/\d+\)\s*$/, '');
    if (!await ui.confirmar(l.tipo === 'receita' ? 'Parar de receber' : 'Parar de pagar esta conta',
      '"' + nome + '" sai de ' + U.mesLongo(de) + ' em diante: ' + fut.length + ' mês(es) ainda não pago(s), somando ' + U.brl(U.sum(fut, (x) => x.valor)) + ', serão apagados. Os meses já pagos e os anteriores continuam no histórico.', 'Encerrar')) return false;
    const n = await R.encerrarConta(l.tipo, l.descricao, de);
    ui.toast('"' + nome + '" encerrada: ' + n + ' mês(es) futuro(s) removido(s).', 'good');
    return true;
  };

  /** Encerrar cartão: some das listas e apaga as faturas/parcelas futuras ainda não pagas (do mês atual em diante). */
  App.encerrarCartao = async (c) => {
    const fut = App.store.state.lancamentos.filter((l) => l.cartaoId === c.id && U.mesDiff(U.mesAtual(), l.mesRef) >= 0 && l.situacao !== 'pago' && !(l.pagamentos || []).length);
    if (!await ui.confirmar('Encerrar ' + c.nome, 'O cartão sai das telas e das listas de escolha. ' + (fut.length ? fut.length + ' valor(es) a partir de ' + U.mesLongo(U.mesAtual()) + ' ainda não pago(s), somando ' + U.brl(U.sum(fut, (x) => x.valor)) + ', serão apagados. ' : 'Não há valores futuros a apagar. ') + 'O histórico dos meses passados continua. Dá para reativar depois.', 'Encerrar cartão')) return;
    await App.store.put('cartoes', Object.assign({}, c, { encerrado: U.hojeISO() }));
    if (fut.length) await App.store.removeMany('lancamentos', fut.map((l) => l.id));
    // contas fixas lançadas nesse cartão também param
    const lista = R.lista().map((r) => (r.cartaoId === c.id && r.ativa ? Object.assign({}, r, { ativa: false, fim: U.mesAdd(U.mesAtual(), -1), encerradaEm: U.hojeISO() }) : r));
    await salvarLista(lista);
    ui.toast(c.nome + ' encerrado.', 'good');
  };
  App.reativarCartao = async (c) => { const n = Object.assign({}, c); delete n.encerrado; await App.store.put('cartoes', n); ui.toast(c.nome + ' reativado.', 'good'); };
  App.cartoesAtivos = () => App.store.state.cartoes.filter((c) => !c.encerrado);

  /* ---------- desligar a planilha ---------- */
  /** Sugestões de contas fixas a partir do que veio da planilha: contas e receitas que aparecem nos últimos meses. */
  R.sugestoes = () => {
    const st = App.store.state, atual = U.mesAtual(), grupos = new Map();
    st.lancamentos.filter((l) => l.origem === 'planilha' && !l.cartaoId).forEach((l) => {
      const g = App.Categorias.grupoDe(l); if (g === 'cartao' || g === 'emprestimo') return;
      const k = l.tipo + '|' + chave(l.descricao);
      const x = grupos.get(k) || { tipo: l.tipo, descricao: String(l.descricao).replace(/\s*\(\d+\/\d+\)\s*$/, ''), meses: [], porMes: {} };
      x.meses.push(l.mesRef); x.porMes[l.mesRef] = l; grupos.set(k, x);
    });
    const ja = new Set(R.lista().map((r) => r.tipo + '|' + chave(r.chave || r.descricao)));
    return [...grupos.values()].map((x) => {
      const ult = x.meses.sort().at(-1); const l = x.porMes[ult];
      // só o que ainda está valendo (aparece neste mês ou depois): uma conta que parou antes foi encerrada ou trocada de nome
      const recente = U.mesDiff(atual, ult) >= 0;
      return { tipo: x.tipo, descricao: x.descricao, valor: l.valor, dia: +String(l.data || '').slice(8, 10) || 10, categoria: l.categoria, ultimo: ult, inicio: U.mesAdd(ult, 1), nMeses: x.meses.length, recente,
        jaExiste: ja.has(x.tipo + '|' + chave(x.descricao)) };
    }).filter((s) => s.recente && s.nMeses >= 2 && s.valor > 0 && !s.jaExiste).sort((a, b) => (a.tipo === b.tipo ? b.valor - a.valor : a.tipo === 'receita' ? -1 : 1));
  };

  App.desligarPlanilha = async () => {
    // traz o que ainda estiver diferente na planilha antes de desligar
    try { if (App.nuvem && App.nuvem.ativa()) await App.nuvem.sincronizar(); else if (App.sync && App.sync.ativo()) await App.sync.verificar(true); } catch (e) { console.warn(e); }
    const sug = R.sugestoes();
    const corpo = '<p class="prose small">Depois disso o sistema <b>não lê nem grava mais a planilha</b>; ela fica no Drive como arquivo antigo. Tudo o que já está aqui continua: lançamentos, pagamentos, cartões, dívidas e Open Finance.</p>' +
      '<p class="prose small">Para os próximos meses, as contas que se repetem viram <b>contas fixas</b>: o sistema cria sozinho cada mês (12 meses à frente). Encontrei estas na planilha — desmarque as que vocês não pagam mais:</p>' +
      (sug.length ? '<div class="table-wrap" style="max-height:340px;overflow:auto"><table><thead><tr><th></th><th>Conta</th><th class="num">Valor</th><th>Dia</th><th>Começa em</th></tr></thead><tbody>' +
        sug.map((s, i) => '<tr><td><input type="checkbox" data-sug="' + i + '" checked aria-label="Usar ' + U.esc(s.descricao) + '"></td><td>' + U.esc(s.descricao) + (s.tipo === 'receita' ? ' <span class="pill good">receita</span>' : '') + '<div class="hint">' + U.esc(s.categoria || '') + '</div></td>' +
          '<td class="num">' + U.brl(s.valor) + '</td><td>' + s.dia + '</td><td>' + U.mesLongo(s.inicio) + '</td></tr>').join('') + '</tbody></table></div>'
        : '<p class="muted">Nenhuma conta repetida encontrada. Cadastre as contas fixas depois, na tela "Contas fixas".</p>') +
      '<p class="hint">Cartões e empréstimos não entram aqui: as faturas vêm das compras (Open Finance ou cadastradas) e as parcelas já lançadas continuam. Valores e dias podem ser mudados depois em "Contas fixas".</p>';
    return new Promise((resolve) => {
      ui.modal({ titulo: 'Lançar só no sistema (desligar a planilha)', corpo, botoes: [{ texto: 'Cancelar', acao: () => resolve(false) }, { texto: 'Desligar a planilha', classe: 'primary', acao: async () => {
        const marcadas = [...document.querySelectorAll('.modal [data-sug]')].filter((x) => x.checked).map((x) => sug[+x.dataset.sug]);
        const lista = R.lista().concat(marcadas.map((s) => ({ id: U.uid(), tipo: s.tipo, descricao: s.descricao, chave: s.descricao, valor: s.valor, dia: s.dia, categoria: s.categoria, inicio: s.inicio, fim: null, ativa: true, criadaEm: U.hojeISO() })));
        await App.store.setMeta('recorrentes', lista);
        await App.store.setMeta('semPlanilha', { desde: U.hojeISO() });
        await R.gerar();
        ui.toast('Pronto: a planilha foi desligada' + (marcadas.length ? ' e ' + marcadas.length + ' conta(s) fixa(s) foram criadas' : '') + '. Daqui pra frente, tudo é lançado só aqui.', 'good', 8000);
        resolve(true);
      } }] });
    });
  };
  App.religarPlanilha = async () => {
    if (!await ui.confirmar('Religar a planilha', 'O sistema volta a ler e gravar a planilha. Lançamentos feitos só no sistema continuam aqui, mas a planilha pode estar desatualizada desde que foi desligada. Continuar?', 'Religar')) return;
    await App.store.setMeta('semPlanilha', null);
    ui.toast('Planilha religada. Toque em "Atualizar planilha" para sincronizar.', 'good');
  };

  App.recorrentes = R;
})(window.App = window.App || {});
