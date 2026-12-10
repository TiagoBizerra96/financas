/* Compras dos cartões pelo Open Finance (Meu Pluggy).
 * O script do Google (integracao/PluggyFinancas.gs) salva no Drive um arquivo com as compras; a versão online lê esse arquivo
 * e lança cada compra (e as parcelas futuras) na fatura do cartão associado, sem duplicar.
 * Regra: só entram compras feitas a partir da data de início escolhida para o cartão — o que é anterior já está nos valores da planilha.
 * Quando a fatura fecha, o painel compara com o valor oficial do banco e mostra a diferença. */
(function (App) {
  'use strict';
  const U = App.U, ui = App.ui;
  const OF = {};
  OF.NOME_ARQUIVO = 'FINANÇAS IASMYM E TIAGO - compras dos cartões (Open Finance).json';

  OF.dados = () => App.store.getMeta('ofDados', null);
  OF.mapa = () => App.store.getMeta('ofMapa', {}) || {};
  const dia = (iso) => (iso ? +String(iso).slice(8, 10) : null);

  // Alguns bancos (ex.: Nubank) escrevem a parcela no próprio texto: "PAGUE MENOS 3/4", "LOJA - Parcela 3 de 4".
  const RE_PARC = /\s*(?:-\s*)?(?:parcela\s*)?(\d{1,2})\s*(?:\/|de)\s*(\d{1,2})\s*\)?\s*$/i;
  function parcelaNoTexto(txt) {
    const m = RE_PARC.exec(txt || ''); if (!m) return null;
    if (/^0/.test(m[1]) || /^0/.test(m[2])) return null; // "05/11" é data, não parcela
    const j = +m[1], n = +m[2];
    return j >= 1 && n >= 2 && j <= n && n <= 48 ? { j, n } : null;
  }
  const semParcela = (txt) => (parcelaNoTexto(txt) ? String(txt || '').replace(RE_PARC, '').replace(/[\s(-]+$/, '') : String(txt || '')).trim();
  OF._parcelaNoTexto = parcelaNoTexto; OF._semParcela = semParcela;
  function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); }

  /** Dias de fechamento e vencimento do cartão (cadastro do painel, senão o que o banco informou). */
  const diasEntre = (a, b) => Math.round((Date.parse(b + 'T12:00:00') - Date.parse(a + 'T12:00:00')) / 864e5);
  const memo = new Map();
  /** O que as faturas já fechadas do banco ensinam sobre o cartão: dia do vencimento, quantos dias antes ele fecha e qual a última fatura fechada. */
  function aprendido(conta) {
    const d = OF.dados(), k = conta.id + '|' + ((d && d.geradoEm) || '');
    if (memo.has(k)) return memo.get(k);
    // só faturas já FECHADAS: o banco às vezes já lista a fatura em aberto com total zero (ex.: Nubank, R$ 0,0004)
    const fats = (conta.faturas || []).filter((f) => f.vencimento && Math.abs(+f.total || 0) >= 1).sort((a, b) => (a.vencimento < b.vencimento ? -1 : 1));
    const ult = fats[fats.length - 1];
    const tx = ((d && d.transacoes) || []).filter((t) => t.contaId === conta.id && t.tipo === 'DEBIT' && !(t.parcela > 1) && !parcelaNoTexto(t.descricao));
    // dias entre a última compra que entrou em cada fatura e o vencimento: o menor deles é o mais perto do fechamento real
    const gaps = fats.map((f) => { const ds = tx.filter((t) => t.billId === f.id).map((t) => t.data).sort(); return ds.length ? diasEntre(ds[ds.length - 1], f.vencimento) : null; }).filter((g) => g != null && g > 0);
    const gap = gaps.length ? Math.max(4, Math.min(10, Math.min(...gaps))) : null;
    const r = { venc: ult ? dia(ult.vencimento) : dia(conta.vencimento), gap, ultimaFatura: ult ? U.mesDeData(ult.vencimento) : null };
    memo.set(k, r); return r;
  }
  OF._aprendido = aprendido;
  function dias(conta, card) {
    const a = aprendido(conta);
    // vencimento: o que o banco cobra de verdade (última fatura); fechamento: o informado no cartão, o do banco, ou o aprendido das faturas
    const venc = a.venc || (card && card.diaVencimento) || null;
    let fech = (card && card.diaFechamento) || dia(conta.fechamento) || null, estimado = false;
    if (!fech && venc) { fech = ((venc - (a.gap || 7) - 1 + 30) % 30) + 1; estimado = true; }
    return { fech, venc, estimado, aberta: a.ultimaFatura ? U.mesAdd(a.ultimaFatura, 1) : null };
  }
  /** Fatura em aberto de um cartão do painel: a seguinte à última que o banco fechou. */
  OF.diasDoCartao = (cartaoId) => {
    const d = OF.dados(), mapa = OF.mapa(); if (!d) return null;
    const conta = (d.contas || []).find((c) => mapa[c.id] && mapa[c.id].cartaoId === cartaoId); if (!conta) return null;
    const card = App.store.state.cartoes.find((c) => c.id === cartaoId);
    return dias(conta, card);
  };
  /** Em que fatura (mês do vencimento) cai uma compra feita nesta data. */
  function mesDaFatura(iso, d) {
    const m = U.mesDeData(iso);
    if (!d.fech) return U.mesAdd(m, 1);
    const mesFech = dia(iso) < d.fech ? m : U.mesAdd(m, 1);
    return d.venc && d.venc > d.fech ? mesFech : U.mesAdd(mesFech, 1);
  }
  OF._mesDaFatura = mesDaFatura;
  /** Primeira fatura ainda não paga: a que já fechou mas vence hoje ou depois, senão a que está aberta. */
  /** A partir de qual fatura o total vem do banco: fixo desde que o modo foi ligado (as faturas já fechadas e pagas continuam aparecendo). */
  function inicioDoBanco(conta, d, mp) {
    if (mp && mp.inicioBanco) return mp.inicioBanco;
    if (mp && mp.desde) return mesDaFatura(mp.desde, d);
    const hoje = U.hojeISO(); let m = d.aberta || mesDaFatura(hoje, d);
    (conta.faturas || []).forEach((f) => { if (f.vencimento && f.vencimento >= hoje) { const fm = U.mesDeData(f.vencimento); if (U.mesDiff(fm, m) > 0) m = fm; } });
    return m;
  }
  OF.inicioDoBanco = (conta) => { const mp = OF.mapa()[conta.id] || {}; const card = App.store.state.cartoes.find((c) => c.id === mp.cartaoId); return inicioDoBanco(conta, dias(conta, card), mp); };

  /** Calcula o que deve existir no painel a partir do arquivo do Open Finance. Não grava nada. */
  function planejar(dados) {
    const st = App.store.state, mapa = OF.mapa(), hoje = U.hojeISO();
    const desejados = new Map(), cartoesOps = [];
    const catCartao = (App.store.state.categorias.find((c) => c.grupo === 'cartao') || { nome: 'Cartão de crédito' }).nome;
    (dados.contas || []).forEach((conta) => {
      const mp = mapa[conta.id]; if (!mp || !mp.cartaoId) return;
      const card = st.cartoes.find((c) => c.id === mp.cartaoId); if (!card) return;
      const d = dias(conta, card);
      // fatura em aberto = a seguinte à última que o banco já fechou (não depende de adivinhar o dia de fechamento)
      const faturaAtual = d.aberta || mesDaFatura(hoje, d), faturaInicio = mesDaFatura(mp.desde, d);
      const banco = mp.modo === 'banco', inicioBanco = banco ? inicioDoBanco(conta, d, mp) : null;
      const contas = new Map((conta.faturas || []).map((f) => [f.id, f]));
      // atualiza limite e dias do cartão com o que o banco informa
      const lim = conta.limite != null ? U.round2(conta.limite) : card.limite;
      const usado = conta.limite != null && conta.disponivel != null ? U.round2(conta.limite - conta.disponivel) : card.limiteUsado;
      const novoCard = Object.assign({}, card, { limite: lim, limiteUsado: usado, diaFechamento: card.diaFechamento || dia(conta.fechamento) || null, diaVencimento: card.diaVencimento || dia(conta.vencimento) || null });
      if (['limite', 'limiteUsado', 'diaFechamento', 'diaVencimento'].some((k) => novoCard[k] !== card[k])) cartoesOps.push({ store: 'cartoes', item: novoCard });

      // compras (DEBIT) e estornos/créditos que abatem a fatura (CREDIT que não é pagamento da fatura)
      (dados.transacoes || []).filter((t) => t.contaId === conta.id && t.valor > 0 && (t.tipo === 'DEBIT' || (t.tipo === 'CREDIT' && !OF._ehPagamento(t)))).forEach((t) => {
        const estorno = t.tipo === 'CREDIT';
        const pt = !estorno && (!t.parcelas || t.parcelas < 2) ? parcelaNoTexto(t.descricao) || parcelaNoTexto(t.loja) : null;
        const j = estorno ? 1 : pt ? pt.j : (t.parcela || 1), n = estorno ? 1 : pt ? pt.n : Math.max(t.parcelas || 1, j);
        let mes, inicioCompra;
        const bill = t.billId && contas.get(t.billId);
        if (bill && bill.vencimento) mes = U.mesDeData(bill.vencimento);
        else if (t.dataCompra && n > 1) { inicioCompra = mesDaFatura(t.dataCompra, d); mes = U.mesAdd(inicioCompra, j - 1); }
        else {
          mes = mesDaFatura(t.data, d);
          // parcela ainda não faturada cuja data já ficou para trás: o banco mandou a data da COMPRA (ex.: Nubank repete a data em todas as parcelas)
          if (n > 1 && j > 1 && U.mesDiff(mes, faturaAtual) > 0) mes = U.mesAdd(mes, j - 1);
        }
        if (!inicioCompra) inicioCompra = U.mesAdd(mes, -(j - 1)); // mês da 1ª parcela: identifica a compra (não muda com o ajuste abaixo)
        if (t.status !== 'POSTED' && !bill && U.mesDiff(mes, faturaAtual) > 0) mes = faturaAtual; // ainda não faturada: não pode estar numa fatura que já fechou
        const dataCompra = t.dataCompra || (n > 1 ? null : t.data);
        // só compras novas (a partir da data de início); o que é anterior já está na planilha
        if (!banco && (dataCompra ? dataCompra < mp.desde : U.mesDiff(faturaInicio, inicioCompra) <= 0)) return;
        if (banco && U.mesDiff(inicioBanco, U.mesAdd(mes, (n > 1 ? n : j) - j)) < 0) return; // modo banco: só o que cai da primeira fatura não paga em diante
        // nome e grupo SEM o "3/4" do banco: assim as parcelas 1/4, 2/4… da mesma compra caem no mesmo grupo e não se repetem
        const nome = (estorno ? 'Estorno/crédito: ' : '') + (semParcela(t.loja || t.descricao) || 'Compra');
        // grupo da compra parcelada: só a 1ª palavra do nome (o banco às vezes corta o texto de um jeito em cada parcela: "INFPAY IASMYM FERREIRA SA" / "INFPAY IASMYM FER")
        const grupo = n > 1 ? 'of-' + hash(conta.id + '|' + (U.slug(semParcela(t.descricao)).split('-')[0] || '') + '|' + t.valor.toFixed(2) + '|' + n + '|' + inicioCompra) : null;
        for (let k = j; k <= (n > 1 ? n : 1); k++) {
          const id = n > 1 ? grupo + '-' + k : 'of-' + t.id;
          const ja = desejados.get(id);
          if (k > j && ja && (!ja.projetado || ja._srcJ >= j)) continue; // a parcela real já veio do banco (ou uma previsão mais recente)
          const mesK = U.mesAdd(mes, k - j);
          if (banco && U.mesDiff(inicioBanco, mesK) < 0) continue;
          desejados.set(id, {
            id, origem: 'openfinance', tipo: 'despesa', descricao: nome + (n > 1 ? ' (' + k + '/' + n + ')' : ''), valor: U.round2(estorno ? -t.valor : t.valor), categoria: catCartao,
            mesRef: mesK, data: U.dataNoMes(mesK, d.venc || 10), diaVenc: d.venc || null, cartaoId: card.id, formaPagamento: 'Cartão de crédito',
            grupoCompra: grupo, dataCompra: dataCompra || t.data, ofConta: conta.id, ofModo: banco ? 'banco' : 'novas', ofTx: k === j ? t.id : null, ofData: t.data, projetado: k > j,
            _srcJ: j,
            observacoes: 'Open Finance · compra em ' + U.dataBR(dataCompra || t.data) + (n > 1 ? ' em ' + n + '×' + (k > j ? ' · parcela prevista' : '') : '') + (t.categoria ? ' · ' + t.categoria : ''),
          });
        }
      });
      // Fatura paga que o banco ainda não mostra como fechada: se o pagamento informado deixou de fora exatamente
      // uma ou duas compras do fim do período, elas ficaram para a fatura seguinte (o banco fechou antes delas).
      {
        const fechadas = new Set((conta.faturas || []).filter((f) => f.vencimento && Math.abs(+f.total || 0) >= 1).map((f) => U.mesDeData(f.vencimento)));
        const pagos = {};
        (dados.transacoes || []).filter((t) => t.contaId === conta.id && OF._ehPagamento(t)).forEach((t) => { const m = faturaDoPagamento(t.data, d); pagos[m] = U.round2((pagos[m] || 0) + t.valor); });
        Object.keys(pagos).forEach((m) => {
          if (fechadas.has(m)) return;
          const doMes = []; desejados.forEach((x) => { if (x.cartaoId === card.id && x.mesRef === m) doMes.push(x); });
          const total = U.round2(U.sum(doMes, (x) => x.valor)), sobra = U.round2(total - pagos[m]);
          if (sobra < 0.01 || sobra > total * 0.15) return;
          const candidatos = doMes.filter((x) => x.valor > 0 && !x.projetado && !x.grupoCompra).sort((a, b) => ((b.dataCompra || '') < (a.dataCompra || '') ? -1 : 1)).slice(0, 6);
          let achou = null;
          for (let i = 0; i < candidatos.length && !achou; i++) {
            if (Math.abs(candidatos[i].valor - sobra) < 0.01) achou = [candidatos[i]];
            for (let j = i + 1; j < candidatos.length && !achou; j++) if (Math.abs(candidatos[i].valor + candidatos[j].valor - sobra) < 0.01) achou = [candidatos[i], candidatos[j]];
          }
          (achou || []).forEach((x) => { x.mesRef = U.mesAdd(m, 1); x.data = U.dataNoMes(x.mesRef, d.venc || 10); x.observacoes += ' · ficou para a fatura seguinte (o banco fechou antes desta compra)'; });
        });
      }
      // Modo banco: fatura que o banco já FECHOU tem de bater com o valor oficial. O que faltar (parcelas de compras antigas,
      // juros, tarifas, IOF) entra como um ajuste automático.
      if (banco) {
        (conta.faturas || []).filter((f) => f.vencimento && Math.abs(+f.total || 0) >= 1 && U.mesDiff(inicioBanco, U.mesDeData(f.vencimento)) >= 0).forEach((f) => {
          const mes = U.mesDeData(f.vencimento);
          let soma = 0; desejados.forEach((x) => { if (x.cartaoId === card.id && x.mesRef === mes) soma += x.valor; });
          const dif = U.round2(+f.total - soma);
          if (Math.abs(dif) < 0.5) return;
          const id = 'of-ajb-' + hash(conta.id) + '-' + mes;
          desejados.set(id, { id, origem: 'openfinance', tipo: 'despesa', descricao: 'Outros valores da fatura (ajuste para o valor oficial do banco)', valor: dif, categoria: catCartao,
            mesRef: mes, data: f.vencimento, diaVenc: d.venc || null, cartaoId: card.id, formaPagamento: 'Cartão de crédito', ofConta: conta.id, ofModo: 'banco', ofTx: null, ofData: f.vencimento, projetado: false, _srcJ: 1,
            observacoes: 'Fatura fechada pelo banco: ' + U.brl(+f.total) + '. Diferença para as compras recebidas (parcelas de compras antigas, juros, tarifas, IOF).' });
        });
      }
    });
    // Modo "fatura inteira pelo banco": zera o valor da planilha desse cartão a partir da primeira fatura não paga
    // (o valor original fica guardado e volta se o modo for desligado).
    const zerar = new Map();
    (dados.contas || []).forEach((conta) => { const mp = mapa[conta.id]; if (!mp || mp.modo !== 'banco' || !mp.cartaoId) return;
      const card = st.cartoes.find((c) => c.id === mp.cartaoId); if (card) zerar.set(card.id, inicioDoBanco(conta, dias(conta, card), mp)); });
    const planilhaOps = [];
    st.lancamentos.filter((l) => l.origem === 'planilha' && l.tipo === 'despesa' && l.cartaoId).forEach((l) => {
      const ini = zerar.get(l.cartaoId), deveZerar = ini && U.mesDiff(ini, l.mesRef) >= 0;
      if (deveZerar && l.ofZerado == null) planilhaOps.push({ store: 'lancamentos', item: Object.assign({}, l, { ofZerado: l.valor, valor: 0, editado: Object.assign({}, l.editado || {}, { valor: true }) }) });
      // volta o valor guardado; continua marcado como editado para a próxima leitura da planilha não apagar a linha
      // (a célula ainda tem o valor do banco até o painel regravar a planilha)
      else if (!deveZerar && l.ofZerado != null) { const it = Object.assign({}, l, { valor: l.ofZerado, editado: Object.assign({}, l.editado || {}, { valor: true }) }); delete it.ofZerado; planilhaOps.push({ store: 'lancamentos', item: it }); }
    });
    return { desejados, cartoesOps: cartoesOps.concat(planilhaOps) };
  }

  /** Soma dos limites dos cartões ligados ao Open Finance (o que o banco informou; nos dois aparelhos). */
  OF.limites = () => {
    const st = App.store.state, mapa = OF.mapa(), d = OF.dados();
    const contas = new Map(((d && d.contas) || []).map((c) => [c.id, c]));
    const vistos = new Set(), itens = [];
    Object.keys(mapa).forEach((cid) => {
      const mp = mapa[cid]; if (!mp || !mp.cartaoId || vistos.has(mp.cartaoId)) return;
      const card = st.cartoes.find((c) => c.id === mp.cartaoId); if (!card) return;
      vistos.add(card.id);
      const co = contas.get(cid);
      const limite = co && co.limite != null ? +co.limite : card.limite;
      if (limite == null) return;
      const disp = co && co.disponivel != null ? +co.disponivel : (card.limiteUsado != null ? limite - card.limiteUsado : null);
      itens.push({ nome: card.nome, limite: U.round2(limite), disponivel: disp != null ? U.round2(disp) : null });
    });
    const total = U.round2(U.sum(itens, (x) => x.limite));
    const disponivel = U.round2(U.sum(itens.filter((x) => x.disponivel != null), (x) => x.disponivel));
    return { n: itens.length, total, disponivel, usado: U.round2(total - disponivel), itens, quando: d && d.geradoEm };
  };

  /* ---------- pagamentos de fatura informados pelo banco ---------- */
  const RE_PAGTO = /pagamento|pagto|pgto|pag\.? ?fatura|payment/i, RE_NAO_PAGTO = /estorno|reembolso|cashback|devolu|cancel|juros|iof|tarifa|anuidade/i;
  OF._ehPagamento = (t) => t.tipo === 'CREDIT' && t.valor > 0 && RE_PAGTO.test((t.descricao || '') + ' ' + (t.loja || '')) && !RE_NAO_PAGTO.test(t.descricao || '');
  /** Qual fatura um pagamento feito nesta data quita: a primeira que vence a partir de 10 dias antes do pagamento. */
  function faturaDoPagamento(iso, d) {
    const base = mesDaFatura(iso, d);
    if (!d.venc) return U.mesAdd(base, -1);
    const limite = new Date(Date.parse(iso) - 10 * 864e5).toISOString().slice(0, 10);
    for (let k = -2; k <= 1; k++) { const m = U.mesAdd(base, k); if (U.dataNoMes(m, d.venc) >= limite) return m; }
    return base;
  }
  OF._faturaDoPagamento = faturaDoPagamento;
  /** Marca como pagas (ou com pagamento parcial) as faturas que o banco informa que foram pagas. Não mexe no que foi marcado à mão. */
  function planejarPagamentos(dados) {
    const st = App.store.state, mapa = OF.mapa(), ops = [], quitadas = [];
    const ehOF = (p) => p && p.origem === 'openfinance';
    (dados.contas || []).forEach((conta) => {
      const mp = mapa[conta.id]; if (!mp || !mp.cartaoId) return;
      const card = st.cartoes.find((c) => c.id === mp.cartaoId); if (!card) return;
      const d = dias(conta, card);
      const porMes = {};
      (dados.transacoes || []).filter((t) => t.contaId === conta.id && OF._ehPagamento(t)).forEach((t) => {
        const m = faturaDoPagamento(t.data, d); (porMes[m] = porMes[m] || []).push(t);
      });
      // meses a recalcular: os que têm pagamento do banco + os que já tinham marcação automática (o pagamento pode ter sumido)
      const meses = new Set(Object.keys(porMes));
      st.lancamentos.forEach((l) => { if (l.cartaoId === card.id && (l.ofPagoAuto || (l.pagamentos || []).some(ehOF))) meses.add(l.mesRef); });
      meses.forEach((m) => {
        const pags = (porMes[m] || []).sort((a, b) => (a.data < b.data ? -1 : 1));
        let resta = U.round2(U.sum(pags, (t) => t.valor));
        const itens = st.lancamentos.filter((l) => l.cartaoId === card.id && l.mesRef === m && l.tipo === 'despesa')
          .sort((a, b) => (a.origem === 'planilha' ? -1 : b.origem === 'planilha' ? 1 : (a.data || '') < (b.data || '') ? -1 : 1));
        const total = U.round2(U.sum(itens, (l) => l.valor));
        let mudouParaPaga = false;
        const novos = itens.map((l) => {
          if (l.valor < 0) return l; // estornos: tratados no fim (acompanham o resto da fatura)
          const manualPago = l.situacao === 'pago' && !l.ofPagoAuto;
          const outros = (l.pagamentos || []).filter((p) => !ehOF(p));
          const jaPago = manualPago ? l.valor : Math.min(l.valor, U.sum(outros, (p) => +p.valor || 0));
          const v = manualPago ? 0 : U.round2(Math.min(resta, Math.max(0, l.valor - jaPago)));
          resta = U.round2(resta - v);
          if (manualPago) return l;
          const ultimo = pags[pags.length - 1];
          const pagamentos = outros.concat(v > 0.004 ? [{ id: 'ofpag-' + l.id, valor: v, data: ultimo ? ultimo.data : U.hojeISO(), origem: 'openfinance', obs: 'Pagamento da fatura informado pelo banco (Open Finance)' }] : []);
          const quitada = pags.length > 0 && jaPago + v >= l.valor - 0.004 && (v > 0.004 || l.valor <= 0.004 || jaPago > 0.004);
          const n = Object.assign({}, l, { pagamentos, situacao: quitada ? 'pago' : (l.ofPagoAuto ? 'pendente' : l.situacao), ofPagoAuto: quitada, situacaoPresumida: false });
          if (quitada && l.situacao !== 'pago') mudouParaPaga = true;
          return n;
        });
        novos.forEach((n, i) => {
          const a = itens[i]; if (n === a) return;
          if (JSON.stringify([a.situacao, a.pagamentos || [], !!a.ofPagoAuto]) !== JSON.stringify([n.situacao, n.pagamentos, !!n.ofPagoAuto])) ops.push({ store: 'lancamentos', item: n });
        });
        if (mudouParaPaga && pags.length && novos.every((n) => n.situacao === 'pago')) quitadas.push(card.nome + ' (' + U.mesLongo(m) + ')');
        void total;
      });
    });
    // estornos/créditos (valores negativos) ficam pagos só quando o resto da fatura está pago
    const ja = new Map(ops.map((o) => [o.item.id, o.item]));
    const atual = (l) => ja.get(l.id) || l;
    const porFatura = new Map();
    st.lancamentos.filter((l) => l.origem === 'openfinance' && l.valor < 0 && l.cartaoId).forEach((l) => { const k = l.cartaoId + '|' + l.mesRef; if (!porFatura.has(k)) porFatura.set(k, []); porFatura.get(k).push(l); });
    porFatura.forEach((negs, k) => {
      const [cid, m] = k.split('|');
      const positivos = st.lancamentos.filter((l) => l.cartaoId === cid && l.mesRef === m && l.tipo === 'despesa' && l.valor > 0).map(atual);
      const quitada = positivos.length > 0 && positivos.every((l) => l.situacao === 'pago');
      negs.forEach((l) => { const sit = quitada ? 'pago' : 'pendente'; if (l.situacao !== sit || (l.pagamentos || []).length) ops.push({ store: 'lancamentos', item: Object.assign({}, l, { situacao: sit, pagamentos: [], ofPagoAuto: quitada, situacaoPresumida: false }) }); });
    });
    return { ops, quitadas };
  }

  /** Opção desligada: tira as marcações que o Open Finance tinha feito (as feitas à mão ficam). */
  function desfazerPagamentos() {
    return App.store.state.lancamentos.filter((l) => l.ofPagoAuto || (l.pagamentos || []).some((p) => p.origem === 'openfinance')).map((l) => ({ store: 'lancamentos',
      item: Object.assign({}, l, { pagamentos: (l.pagamentos || []).filter((p) => p.origem !== 'openfinance'), situacao: l.ofPagoAuto ? 'pendente' : l.situacao, ofPagoAuto: false }) }));
  }

  /** Aplica o arquivo: cria/atualiza/remove os lançamentos do Open Finance. Retorna o resumo. */
  OF.aplicar = async (dados) => {
    dados = dados || OF.dados(); if (!dados) return null;
    const st = App.store.state, mapa = OF.mapa(), ex = st.meta.excluidos || {};
    const { desejados, cartoesOps } = planejar(dados);
    const auto = App.store.getMeta('ofRemovidosAuto', {}) || {}, migrado = !!App.store.getMeta('ofMigracao14', false);
    // ao trocar o modo, compras que não devem mais existir saem logo abaixo (fora de "desejados")
    const ops = cartoesOps.slice(); let novos = 0, alterados = 0, removidos = 0;
    desejados.forEach((n, id) => {
      delete n._srcJ;
      // apagado de propósito no painel? Remoções feitas pelo próprio Open Finance (compra que mudou de mês, fatura que fechou…)
      // não contam: se o banco volta a mandar a compra, ela volta. Versões antigas não anotavam isso: na 1ª vez, tudo volta.
      if (ex[id] && migrado && !(auto[id] && auto[id] >= ex[id].t - 60000)) return;
      const a = st.lancamentos.find((l) => l.id === id);
      // compra nova entra pendente; quem marca a fatura como paga é o pagamento informado pelo banco (ou vocês, à mão)
      if (!a) { ops.push({ store: 'lancamentos', item: Object.assign({ criadoEm: Date.now(), situacao: 'pendente' }, n) }); novos++; return; }
      if (a.editado && Object.keys(a.editado).length) return; // editado à mão: mantém
      if (['valor', 'mesRef', 'descricao', 'projetado', 'cartaoId', 'ofTx', 'ofModo'].some((k) => a[k] !== n[k])) { ops.push({ store: 'lancamentos', item: Object.assign({}, a, n, { situacao: a.situacao, pagamentos: a.pagamentos }) }); alterados++; }
    });
    const contasNoArquivo = new Set((dados.contas || []).map((c) => c.id));
    const txNoArquivo = new Set((dados.transacoes || []).map((t) => t.id));
    const limiteJanela = new Date(Date.parse(dados.geradoEm || Date.now()) - 100 * 864e5).toISOString().slice(0, 10);
    st.lancamentos.filter((l) => l.origem === 'openfinance' && l.ofConta && !desejados.has(l.id) && !(l.editado && Object.keys(l.editado).length)).forEach((l) => {
      const semMapa = !mapa[l.ofConta] || !mapa[l.ofConta].cartaoId;
      // compra cancelada, parcela prevista que mudou, ou compra que agora está com outro identificador (correção das parcelas repetidas)
      const sumiu = contasNoArquivo.has(l.ofConta) && (l.projetado || (l.ofTx && txNoArquivo.has(l.ofTx)) || (l.ofData && l.ofData >= limiteJanela)); // compra cancelada / parcela prevista que mudou
      const trocouModo = mapa[l.ofConta] && (mapa[l.ofConta].modo || 'novas') !== (l.ofModo || 'novas');
      if (semMapa || sumiu || trocouModo || (mapa[l.ofConta] && mapa[l.ofConta].cartaoId !== l.cartaoId)) { ops.push({ store: 'lancamentos', del: true, id: l.id }); removidos++; }
    });
    const autoRemovidos = ops.filter((o) => o.del && o.store === 'lancamentos').map((o) => o.id);
    if (ops.length) await App.store.aplicarLote(ops);
    if (autoRemovidos.length) {
      const agora = Date.now(), limite = agora - 150 * 864e5, novo = {};
      Object.keys(auto).forEach((k) => { if (auto[k] > limite) novo[k] = auto[k]; });
      autoRemovidos.forEach((id) => { novo[id] = agora; });
      await App.store.setMeta('ofRemovidosAuto', novo);
    }
    if (!migrado) await App.store.setMetaSilencioso('ofMigracao14', true); // cada aparelho faz a conferência uma vez
    // depois das compras: pagamentos de fatura que o banco informou
    const pg = App.store.getMeta('ofMarcarPagas', true) !== false ? planejarPagamentos(dados) : { ops: desfazerPagamentos(), quitadas: [] };
    if (pg.ops.length) await App.store.aplicarLote(pg.ops);
    const r = { novos, alterados, removidos, pagas: pg.quitadas, quando: Date.now() };
    await App.store.setMetaSilencioso('ofUltimaAplicacao', r);
    return r;
  };

  /** Recebe o conteúdo novo do arquivo (vindo do Drive) e aplica. */
  OF.receber = async (dados) => {
    if (!dados || dados.fonte !== 'pluggy') return null;
    await App.store.setMetaSilencioso('ofDados', dados);
    const r = await OF.aplicar(dados);
    if (r && r.novos) ui.toast('Open Finance: ' + r.novos + ' compra(s) nova(s) lançada(s) nas faturas.', 'good', 6000);
    if (r && r.pagas && r.pagas.length) ui.toast('Open Finance: fatura paga — ' + r.pagas.join(', ') + '.', 'good', 7000);
    return r;
  };

  /** Comparação com as faturas oficiais do banco. */
  OF.conferencia = (conta) => {
    const mp = OF.mapa()[conta.id]; if (!mp || !mp.cartaoId) return [];
    const st = App.store.state, card = st.cartoes.find((c) => c.id === mp.cartaoId); if (!card) return [];
    const d = dias(conta, card), atual = mesDaFatura(U.hojeISO(), d), inicio = mesDaFatura(mp.desde, d);
    const soma = (mes) => U.round2(U.sum(st.lancamentos.filter((l) => l.cartaoId === card.id && l.mesRef === mes && l.tipo === 'despesa'), (l) => l.valor));
    const doOF = (mes) => U.round2(U.sum(st.lancamentos.filter((l) => l.cartaoId === card.id && l.mesRef === mes && l.origem === 'openfinance'), (l) => l.valor));
    const linhas = (conta.faturas || []).filter((f) => f.vencimento && f.total != null && Math.abs(+f.total) >= 1 && U.mesDiff(inicio, U.mesDeData(f.vencimento)) >= 0)
      .map((f) => { const mes = U.mesDeData(f.vencimento); const s = soma(mes); return { mes, oficial: U.round2(f.total), sistema: s, compras: doOF(mes), diferenca: U.round2(f.total - s), fechada: true }; });
    if (!linhas.some((x) => x.mes === atual)) linhas.push({ mes: atual, oficial: null, sistema: soma(atual), compras: doOF(atual), diferenca: null, fechada: false });
    return linhas.sort((a, b) => (a.mes < b.mes ? -1 : 1)).slice(-4);
  };
  OF.ajustar = async (conta, mes, dif) => {
    const mp = OF.mapa()[conta.id]; const id = 'of-ajuste-' + conta.id.slice(0, 8) + '-' + mes;
    const a = App.store.state.lancamentos.find((l) => l.id === id);
    const valor = U.round2((a ? a.valor : 0) + dif);
    if (valor <= 0.004) { if (a) await App.store.remove('lancamentos', id); return; }
    const card = App.store.state.cartoes.find((c) => c.id === mp.cartaoId);
    await App.store.put('lancamentos', Object.assign({}, a || { criadoEm: Date.now(), situacao: 'pendente' }, { id, origem: 'manual', tipo: 'despesa', descricao: 'Ajuste da fatura ' + (card ? card.nome : '') + ' (valor oficial do banco)', valor,
      categoria: (App.store.state.categorias.find((c) => c.grupo === 'cartao') || { nome: 'Cartão de crédito' }).nome, mesRef: mes, data: U.dataNoMes(mes, (card && card.diaVencimento) || 10), diaVenc: card && card.diaVencimento, cartaoId: mp.cartaoId, formaPagamento: 'Cartão de crédito',
      observacoes: 'Diferença entre a fatura oficial (Open Finance) e o que estava no painel.' }));
  };

  /** Sugestão de cartão do painel para uma conta do banco (pelo nome do banco). */
  function sugerir(conta) {
    const n = U.norm(conta.banco + ' ' + conta.nome);
    const chaves = ['NUBANK', 'MERCADO PAGO', 'AMERICANAS', 'INFINIT', 'ITAU', 'BRADESCO', 'SANTANDER', 'INTER', 'CAIXA', 'NEON', 'PAN', 'C6', 'PICPAY', 'BANCO DO BRASIL'];
    const k = chaves.find((x) => n.indexOf(x) > -1); if (!k) return '';
    const c = App.store.state.cartoes.filter((x) => U.norm(x.nome).indexOf(k) > -1);
    if (c.length <= 1) return c[0] ? c[0].id : '';
    // mais de um cartão do mesmo banco: o que tiver mais palavras em comum com o nome da conta (ex.: o nome do titular)
    const pts = (x) => U.norm(x.nome).split(' ').filter((w) => w.length > 2 && w !== k && n.indexOf(w) > -1).length;
    const ord = c.map((x) => ({ x, p: pts(x) })).sort((a, b) => b.p - a.p);
    return ord[0].p > ord[1].p ? ord[0].x.id : '';
  }

  /* ---------- painel na tela Cartões ---------- */
  OF.painel = () => {
    const dados = OF.dados(), mapa = OF.mapa(), st = App.store.state;
    const N = App.nuvem, online = N && N.ativa();
    let h = '<section class="panel" id="ofPainel"><div class="panel-head"><h2 style="margin:0">Compras automáticas (Open Finance)</h2>' +
      (dados ? '<span class="pill">dados do banco de ' + U.dataHoraBR(Date.parse(dados.geradoEm)) + '</span>' : '') + '</div>';
    if (!dados) {
      return h + '<p class="prose small">As compras dos cartões podem entrar sozinhas aqui, pelo Open Finance (Meu Pluggy, grátis). ' +
        (online ? 'Ainda não encontrei no seu Drive o arquivo de compras. Siga o guia <b>INTEGRAR-CARTOES.txt</b> (que veio no pacote) para ligar.' : 'Isso funciona na versão online (entre com o Google). Veja o guia <b>INTEGRAR-CARTOES.txt</b>.') + '</p></section>';
    }
    const ult = App.store.getMeta('ofUltimaAplicacao', null);
    h += '<p class="prose small">Cada compra nova vai para a fatura certa do cartão (parceladas: todas as parcelas). Compras feitas antes da data de início não entram, porque já estão nos valores da planilha. ' +
      'O banco atualiza o Open Finance cerca de uma vez por dia.' + (ult ? ' Última leitura: ' + ult.novos + ' novas, ' + ult.alterados + ' atualizadas, ' + ult.removidos + ' removidas.' : '') + '</p>';
    h += '<label class="check" style="margin:4px 0 8px"><input type="checkbox" id="ofMarcarPagas"' + (App.store.getMeta('ofMarcarPagas', true) !== false ? ' checked' : '') + '> Marcar a fatura como paga quando o banco informar o pagamento (pagamento menor que a fatura fica como parcial)</label>';
    if ((dados.erros || []).length) h += '<div class="banner warn">' + ui.icon('alert') + '<div><b>Avisos da última busca no banco</b>' + dados.erros.map(U.esc).join('<br>') + '</div></div>';
    const opts = [{ v: '', t: '— escolher —' }, { v: 'ignorar', t: 'Não lançar (ignorar este cartão)' }].concat(st.cartoes.filter((c) => !c.encerrado).sort((a, b) => a.nome.localeCompare(b.nome)).map((c) => ({ v: c.id, t: c.nome })));
    (dados.contas || []).forEach((c) => {
      const mp = mapa[c.id] || {};
      const sel = mp.cartaoId || (mp.ignorar ? 'ignorar' : '');
      const sug = !sel ? sugerir(c) : '';
      h += '<div class="of-conta" style="border-top:1px solid var(--line);padding-top:12px;margin-top:12px">' +
        '<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;flex-wrap:wrap"><div><b>' + U.esc(c.banco) + ' — ' + U.esc(c.nome) + '</b>' + (c.numero ? ' <span class="hint">final ' + U.esc(c.numero) + '</span>' : '') +
        '<div class="hint">' + (c.limite != null ? 'limite ' + U.brl(c.limite) + (c.disponivel != null ? ' · disponível ' + U.brl(c.disponivel) : '') : '') + (c.fechamento ? ' · fecha ' + U.dataBR(c.fechamento) : '') + (c.vencimento ? ' · vence ' + U.dataBR(c.vencimento) : '') + '</div></div>' +
        (c.desatualizado ? '<span class="pill warn" title="O banco não respondeu na última busca; vale a leitura anterior até a próxima busca dar certo.">última leitura (banco não respondeu)</span> ' : '') + (sel && sel !== 'ignorar' ? '<span class="pill good">lançando</span>' : sel === 'ignorar' ? '<span class="pill">ignorado</span>' : '<span class="pill warn">associe a um cartão</span>') + '</div>' +
        '<div class="form-grid" style="margin-top:8px"><label class="field"><span>Cartão no painel</span>' + ui.select('ofCard-' + c.id, opts, sel || sug) + '</label>' +
        '<label class="field"><span>Lançar compras a partir de</span><input type="date" name="ofDesde-' + c.id + '" value="' + (mp.desde || U.hojeISO()) + '"' + (mp.modo === 'banco' ? ' disabled' : '') + '></label>' +
        '<label class="field" style="grid-column:1/-1"><span>Valor da fatura</span>' + ui.select('ofModo-' + c.id, [{ v: 'novas', t: 'Planilha + compras novas do banco (a partir da data acima)' }, { v: 'banco', t: 'Fatura inteira pelo banco (substitui o valor da planilha a partir da fatura em aberto)' }], mp.modo || (App.planilhaDesligada && App.planilhaDesligada() ? 'banco' : 'novas')) + '</label></div>' +
        (mp.modo === 'banco' && mp.cartaoId ? '<p class="hint">Desde a fatura de ' + U.mesLongo(OF.inicioDoBanco(c)) + ', o total deste cartão é a soma das compras e parcelas informadas pelo banco. O valor que estava na planilha fica guardado e volta se você mudar esta opção.</p>' : '') +
        '<div class="actions" style="justify-content:flex-start"><button class="btn sm primary" data-of-salvar="' + c.id + '">' + (sel ? 'Salvar' : 'Começar a lançar') + '</button></div>';
      if (mp.cartaoId) {
        const conf = OF.conferencia(c);
        if (conf.length) h += '<div class="table-wrap" style="margin-top:8px"><table><thead><tr><th>Fatura</th><th class="num">Compras do Open Finance</th><th class="num">Total no painel</th><th class="num">Oficial do banco</th><th class="num">Diferença</th><th></th></tr></thead><tbody>' +
          conf.map((x) => '<tr><td>' + U.mesLongo(x.mes) + (x.fechada ? '' : ' <span class="hint">(aberta)</span>') + '</td><td class="num">' + U.brl(x.compras) + '</td><td class="num">' + U.brl(x.sistema) + '</td><td class="num">' + (x.oficial != null ? U.brl(x.oficial) : '—') + '</td>' +
            '<td class="num ' + (x.diferenca && Math.abs(x.diferenca) > 0.5 ? (x.diferenca > 0 ? 'neg' : 'pos') : '') + '">' + (x.diferenca != null ? (Math.abs(x.diferenca) <= 0.5 ? 'confere' : U.brl(x.diferenca)) : '—') + '</td>' +
            '<td>' + (x.diferenca != null && x.diferenca > 0.5 ? '<button class="btn sm" data-of-ajustar="' + c.id + '|' + x.mes + '|' + x.diferenca + '">Ajustar</button>' : '') + '</td></tr>').join('') + '</tbody></table></div>';
      }
      h += '</div>';
    });
    return h + '</section>';
  };
  OF.ligar = (view) => {
    const mp = view.querySelector('#ofMarcarPagas');
    if (mp) mp.addEventListener('change', async (e) => { await App.store.setMeta('ofMarcarPagas', e.target.checked); const r = await OF.aplicar(); ui.toast(e.target.checked ? 'Pagamentos do banco ligados' + (r && r.pagas && r.pagas.length ? ': ' + r.pagas.join(', ') + ' paga(s).' : '.') : 'As faturas não serão mais marcadas como pagas automaticamente.', 'good', 6000); });
    view.querySelectorAll('[data-of-salvar]').forEach((b) => b.addEventListener('click', async () => {
      const id = b.dataset.ofSalvar, v = view.querySelector('[name="ofCard-' + id + '"]').value, desde = view.querySelector('[name="ofDesde-' + id + '"]').value || U.hojeISO();
      const modo = view.querySelector('[name="ofModo-' + id + '"]').value;
      if (!v) { ui.toast('Escolha o cartão do painel (ou "Não lançar").', 'bad'); return; }
      const mapa = Object.assign({}, OF.mapa()); const antes = OF.mapa()[id] || {};
      mapa[id] = v === 'ignorar' ? { ignorar: true } : { cartaoId: v, desde, modo };
      if (modo === 'banco' && v !== 'ignorar') {
        const conta = (OF.dados().contas || []).find((c) => c.id === id), card = App.store.state.cartoes.find((c) => c.id === v);
        mapa[id].inicioBanco = antes.modo === 'banco' && antes.cartaoId === v && antes.inicioBanco ? antes.inicioBanco : (conta ? inicioDoBanco(conta, dias(conta, card), { desde }) : null);
      }
      await App.store.setMeta('ofMapa', mapa);
      const r = await OF.aplicar();
      ui.toast(v === 'ignorar' ? 'Esse cartão não será lançado.' : modo === 'banco' ? 'Pronto: a fatura deste cartão agora vem do banco (' + (r ? r.novos : 0) + ' compra(s)/parcela(s) lançada(s)).' : 'Pronto: ' + (r ? r.novos : 0) + ' compra(s) lançada(s) a partir de ' + U.dataBR(desde) + '.', 'good', 6000);
    }));
    view.querySelectorAll('[data-of-ajustar]').forEach((b) => b.addEventListener('click', async () => {
      const [id, mes, dif] = b.dataset.ofAjustar.split('|'); const conta = (OF.dados().contas || []).find((c) => c.id === id);
      if (await ui.confirmar('Ajustar fatura', 'Lança ' + U.brl(+dif) + ' na fatura de ' + U.mesLongo(mes) + ' para o total ficar igual ao valor oficial do banco (compras anteriores à data de início, juros, tarifas…). Continuar?', 'Ajustar')) { await OF.ajustar(conta, mes, +dif); ui.toast('Fatura ajustada.', 'good'); }
    }));
  };
  App.openfinance = OF;
})(window.App = window.App || {});
