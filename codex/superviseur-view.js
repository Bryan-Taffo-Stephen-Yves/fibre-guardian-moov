// Guardian Superviseur : l'agent qui regarde tout le réseau pour l'équipe Moov.
// Bulletin, quartiers en un coup d'œil, problèmes classés avec cause et conseil, agents surveillés, journal, questions.
// Les données viennent de /api/noc/superviseur (réservé aux comptes de l'équipe, vérifié par le serveur) toutes les 3 secondes.
// L'agent ne déclenche rien : ses boutons ouvrent l'écran où un responsable valide, ou transmettent le problème au journal.
(function (root) {
  'use strict';
  const h = React.createElement, {useState: S, useEffect: E, useRef: R} = React;
  const ICONS = {
    eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6',
    radar: 'M12 12 19 5M12 3a9 9 0 1 0 9 9M12 7a5 5 0 1 0 5 5', brain: 'M9 4a3 3 0 0 0-3 3 3 3 0 0 0-2 5 3 3 0 0 0 2 5 3 3 0 0 0 6 1V5a3 3 0 0 0-3-1zM15 4a3 3 0 0 1 3 3 3 3 0 0 1 2 5 3 3 0 0 1-2 5 3 3 0 0 1-6 1',
    pulse: 'M3 12h4l2-6 4 12 2-6h6', truck: 'M3 6h11v10H3zM14 10h4l3 3v3h-7M7 16a2 2 0 1 0 0 4 2 2 0 0 0 0-4M17 16a2 2 0 1 0 0 4 2 2 0 0 0 0-4',
    phone: 'M5 3h4l2 5-3 2a11 11 0 0 0 6 6l2-3 5 2v4a2 2 0 0 1-2 2A17 17 0 0 1 3 5a2 2 0 0 1 2-2', chat: 'M4 5h16v11H9l-5 4zM8 10h8M8 13h5',
    trend: 'M3 17l6-6 4 4 8-8M15 7h6v6', spark: 'm12 2 3 7 7 3-7 3-3 7-3-7-7-3 7-3Z', send: 'M4 12 20 4l-6 16-3-7zM11 13l9-9', arrow: 'M5 12h14M13 6l6 6-6 6', flag: 'M5 21V4h11l-2 4 2 4H5'
  };
  const Icon = ({name, size = 18}) => h('svg', {width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true, focusable: false}, h('path', {d: ICONS[name] || ICONS.spark}));
  const clock = t => new Date(t).toLocaleTimeString('fr-FR', {hour: '2-digit', minute: '2-digit'});
  const seconds = t => new Date(t).toLocaleTimeString('fr-FR', {hour: '2-digit', minute: '2-digit', second: '2-digit'});
  const LEVEL = {critique: 'Grave', majeure: 'À traiter', attention: 'À surveiller', info: 'Pour info'};
  const TONE_WORD = {ok: 'En forme', warn: 'À regarder', bad: 'Problème', info: 'En veille'};
  const SUGGESTIONS = ['Quel quartier va le plus mal ?', 'Fais-moi le point pour le directeur', 'Où sont les techniciens ?', 'Combien d’appels évités ?'];
  const short = zone => String(zone).split(' · ').pop();
  const several = (n, one, many) => n > 1 ? n + ' ' + many : one;
  // Tant qu'une panne est ouverte, on ne dit jamais « le réseau va bien » : on dit combien de box sont coupées et où.
  function headlineOf(b) {
    const n = b.numbers, tone = b.headline.tone;
    if (!n.open || tone === 'bad' || tone === 'warn') return b.headline;
    const cut = b.quartiers.filter(q => q.online < q.total), down = cut.reduce((a, q) => a + q.total - q.online, 0);
    const where = cut.slice(0, 2).map(q => short(q.zone)).join(' et ') + (cut.length > 2 ? ' et ' + several(cut.length - 2, 'un autre quartier', 'autres quartiers') : '');
    return {tone: 'warn', text: down
      ? several(n.open, 'Une panne en cours', 'pannes en cours') + ' : ' + several(down, 'une box coupée', 'box coupées') + ' à ' + where + '.'
      : several(n.open, 'Une panne est encore ouverte', 'pannes sont encore ouvertes') + '. Toutes les box sont revenues : il reste à vérifier et à fermer ' + (n.open > 1 ? 'les dossiers' : 'le dossier') + '.'};
  }
  // Mots simples : les mesures (dBm, erreurs par seconde, seuils) restent derrière « Voir les mesures ».
  const MEASURE = /dBm|par seconde/;
  const isMeasure = x => MEASURE.test(String(x.value)) || /^Seuil/.test(x.label);
  const plain = text => String(text || '').replace(/ avec un réflectomètre/g, '').replace(/une mesure au réflectomètre/g, 'une mesure de la fibre');
  const labMode = () => { try { return new URLSearchParams(location.search).get('mode') === 'lab'; } catch (e) { return false; } };

  function Bulletin({b, error, onAsk}) {
    const n = b.numbers, head = headlineOf(b);
    return h('section', {className: 'gs-bulletin is-' + head.tone, 'aria-labelledby': 'gs-title'},
      h('div', {className: 'gs-who'},
        h('span', {className: 'gs-avatar', 'aria-hidden': true}, h(Icon, {name: 'eye', size: 22})),
        h('div', null, h('h2', {id: 'gs-title'}, 'Guardian Superviseur'), h('p', null, 'Je regarde tout le réseau et toutes les équipes pour vous.')),
        h('span', {className: 'gs-live' + (error ? ' is-stale' : ''), role: 'status'}, h('i', {'aria-hidden': true}), error ? 'Nouvel essai…' : 'En direct', h('b', null, seconds(b.at)))),
      h('p', {className: 'gs-headline', 'aria-live': 'polite'}, head.text),
      h('ul', {className: 'gs-quartiers', 'aria-label': 'Les quartiers en un coup d’œil'},
        b.quartiers.map(q => h('li', {key: q.id}, h('button', {type: 'button', className: 'gs-q is-' + q.tone, onClick: () => onAsk('Comment va ' + short(q.zone) + ' ?'), title: q.zone + ' : ' + q.online + ' box sur ' + q.total + ' en ligne'},
          h('span', null, short(q.zone)), h('small', null, q.online + '/' + q.total),
          h('i', {'aria-hidden': true, style: {'--gs-fill': (q.online / q.total * 100) + '%'}}))))),
      h('dl', {className: 'gs-numbers'},
        [['Box en ligne', n.online + ' / ' + n.total], ['Pannes réseau en cours', n.open], ['À valider', n.pending, n.pending > 0], ['Techniciens libres', n.free + ' / ' + n.technicians, n.free === 0], ['Appels évités · 24 h', n.avoided]]
          .map(([label, value, hot]) => h('div', {key: label, className: hot ? 'is-hot' : ''}, h('dt', null, label), h('dd', null, value)))));
  }

  function Ask({api, onBilan, request}) {
    const [text, setText] = S(''), [busy, setBusy] = S(false), [items, setItems] = S([]), [error, setError] = S('');
    const box = R(null);
    async function ask(question) {
      const q = String(question || '').trim(); if (!q || busy) return;
      setBusy(true); setError(''); setText('');
      try { const r = await api('/noc/superviseur/ask', 'POST', {question: q}); setItems(list => [{q, a: r.answer, at: r.at}, ...list].slice(0, 3)); onBilan(r.bilan); }
      catch (e) { setError(e.message || 'Je n’ai pas pu répondre. Réessayez.'); }
      finally { setBusy(false); }
    }
    E(() => { if (request) { ask(request.text); box.current?.scrollIntoView({block: 'nearest', behavior: 'smooth'}); } }, [request]);
    return h('section', {className: 'gs-ask', ref: box, 'aria-labelledby': 'gs-ask-title'},
      h('h3', {id: 'gs-ask-title'}, 'Posez-moi une question'),
      h('form', {className: 'gs-form', onSubmit: e => { e.preventDefault(); ask(text); }},
        h('label', {className: 'gs-visually-hidden', htmlFor: 'gs-question'}, 'Votre question au superviseur'),
        h('input', {id: 'gs-question', value: text, maxLength: 400, placeholder: 'Par exemple : et Yopougon ?', onChange: e => setText(e.target.value), disabled: busy, autoComplete: 'off'}),
        h('button', {type: 'submit', className: 'gs-send', disabled: busy || !text.trim(), 'aria-label': 'Envoyer la question'}, h(Icon, {name: 'send'}))),
      h('div', {className: 'gs-chips'}, SUGGESTIONS.map(s => h('button', {key: s, type: 'button', className: 'gs-chip', onClick: () => ask(s), disabled: busy}, s))),
      busy && h('p', {className: 'gs-thinking', role: 'status'}, h('i', {'aria-hidden': true}), h('i', {'aria-hidden': true}), h('i', {'aria-hidden': true}), 'Je regarde les quartiers, les dossiers et les équipes…'),
      error && h('p', {className: 'gs-error', role: 'alert'}, error),
      items.map((it, i) => h('div', {key: it.at + ':' + i, className: 'gs-answer' + (i ? ' is-old' : '')},
        h('p', {className: 'gs-q-text'}, it.q),
        h('p', {className: 'gs-a-text'}, h('span', {className: 'gs-mini', 'aria-hidden': true}, h(Icon, {name: 'eye', size: 14})), it.a),
        h('small', null, 'Guardian Superviseur · ' + clock(it.at)))));
  }

  function Finding({f, open, onToggle, onGo, onSignal, busy}) {
    const facts = f.facts.filter(x => !/^Seuil/.test(x.label) && (!MEASURE.test(String(x.value)) || /\(/.test(String(x.value)))).map(x => MEASURE.test(String(x.value)) ? {label: x.label, value: String(x.value).split(' (')[0]} : x);
    const measures = f.facts.filter(isMeasure), go = f.go.page !== 'labo' || labMode();
    return h('li', {className: 'gs-f is-' + f.level + (open ? ' is-open' : '')},
      h('button', {type: 'button', className: 'gs-f-head', onClick: onToggle, 'aria-expanded': open},
        h('span', {className: 'gs-level'}, LEVEL[f.level]),
        h('span', {className: 'gs-f-title'}, f.title),
        h('small', null, f.zone)),
      open && h('div', {className: 'gs-f-body'},
        h('p', {className: 'gs-cause'}, h('b', null, 'Cause probable · '), plain(f.cause)),
        facts.length > 0 && h('dl', {className: 'gs-facts'}, facts.map(x => h('div', {key: x.label}, h('dt', null, x.label), h('dd', null, x.value)))),
        h('p', {className: 'gs-advice'}, h('b', null, 'Mon conseil'), plain(f.advice)),
        measures.length > 0 && h('details', {className: 'gs-measures'}, h('summary', null, 'Voir les mesures'), h('dl', {className: 'gs-facts'}, measures.map(x => h('div', {key: x.label}, h('dt', null, x.label), h('dd', null, x.value))))),
        h('div', {className: 'gs-f-actions'},
          go && h('button', {type: 'button', className: 'gs-btn is-primary', onClick: () => onGo(f), disabled: busy}, f.go.label, h(Icon, {name: 'arrow', size: 16})),
          f.signaled ? h('span', {className: 'gs-signaled'}, h(Icon, {name: 'flag', size: 15}), 'Transmis par ' + f.signaled.by + ' à ' + clock(f.signaled.at) + (f.ref ? ' · dans le dossier n° ' + f.ref + ', en attente de décision' : ''))
            : h('button', {type: 'button', className: 'gs-btn' + (go ? '' : ' is-primary'), onClick: () => onSignal(f), disabled: busy}, h(Icon, {name: 'flag', size: 16}), 'Transmettre au responsable'))));
  }

  function Findings({b, api, onBilan, onNavigate}) {
    const [opened, setOpened] = S(null), [busy, setBusy] = S(false), [error, setError] = S(''), [more, setMore] = S(false);
    // Page courte : ce qui demande une décision d'abord ; les simples « pour info » s'ouvrent d'un toucher.
    const all = b.findings, urgent = all.filter(f => f.level !== 'info'), hidden = urgent.length ? all.length - urgent.length : Math.max(0, all.length - 1);
    const list = more || !hidden ? all : urgent.length ? urgent : all.slice(0, 1), first = list[0]?.key;
    const isOpen = f => opened === null ? f.key === first : opened === f.key;
    async function signal(f) {
      setBusy(true); setError('');
      try { onBilan(await api('/noc/superviseur/signal', 'POST', {key: f.key})); }
      catch (e) { setError(e.message || 'Transmission impossible.'); }
      finally { setBusy(false); }
    }
    // « Valider le plan » valide vraiment ici (le serveur revérifie le droit), puis ouvre le dossier pour envoyer le technicien.
    async function go(f) {
      if (f.go.label === 'Valider le plan' && f.go.incidentId && Number.isInteger(f.go.version)) {
        setBusy(true); setError('');
        try { await api('/noc/action', 'POST', {id: f.go.incidentId, version: f.go.version, type: 'approve', note: 'Plan validé depuis la page Superviseur.'}); }
        catch (e) { setError(e.message || 'Validation impossible. Ouvrez le dossier pour réessayer.'); setBusy(false); return; }
        setBusy(false);
      }
      onNavigate(f.go.page, f.go.incidentId);
    }
    // Les gestes Fair Deal (fair-deal-view.js) sont rangés dans l'onglet « Clients et offres » (7 décembre 2026).
    return h(React.Fragment, null, h('section', {className: 'gs-block', 'aria-labelledby': 'gs-f-title'},
      h('div', {className: 'gs-block-head'}, h('h3', {id: 'gs-f-title'}, 'Ce que j’ai repéré'), h('span', {className: 'gs-count'}, all.length)),
      h('p', {className: 'gs-note'}, 'Classé du plus urgent au moins urgent. Je propose, un responsable décide.'),
      error && h('p', {className: 'gs-error', role: 'alert'}, error),
      list.length ? h('ul', {className: 'gs-findings'}, list.map(f => h(Finding, {key: f.key, f, open: isOpen(f), busy, onToggle: () => setOpened(isOpen(f) ? '' : f.key), onGo: go, onSignal: signal})))
        : h('p', {className: 'gs-empty'}, 'Rien à signaler : toutes les box ont une bonne lumière et aucun dossier n’est ouvert.'),
      hidden > 0 && h('button', {type: 'button', className: 'gs-more', 'aria-expanded': more, onClick: () => setMore(!more)}, more ? 'Montrer seulement l’urgent' : 'Voir aussi ' + several(hidden, 'un signalement pour info', 'signalements pour info'))));
  }

  // Retention Score (thème 6) : les clients qui risquent de partir, pourquoi, et quoi faire. Un conseiller agit, jamais Guardian seul.
  const OUTCOME_WORDS = {reste: 'Rassuré, il reste', hesite: 'Hésite encore', absent: 'Pas de réponse'};
  function Retention({api}) {
    const [r, setR] = S(null), [open, setOpen] = S(null), [asking, setAsking] = S(null), [busy, setBusy] = S(false), [error, setError] = S(''), alive = R(true);
    async function act(client, action, outcome) {
      setBusy(true); setError('');
      try { const x = await api('/noc/retention', 'POST', {client, action, outcome}); if (alive.current) { setR(x); setAsking(null); } }
      catch (e) { setError(e.message || 'Action impossible.'); }
      finally { setBusy(false); }
    }
    E(() => { alive.current = true; const load = () => { if (!document.hidden) api('/noc/retention').then(x => alive.current && setR(x)).catch(() => {}); }; load(); const t = setInterval(load, 8000); return () => { alive.current = false; clearInterval(t); }; }, []);
    if (!r) return null;
    const list = r.clients.filter(c => c.level !== 'faible').slice(0, 6), money = n => n.toLocaleString('fr-FR') + ' F';
    return h('section', {className: 'gs-block gs-ret', 'aria-labelledby': 'gs-r-title'},
      h('div', {className: 'gs-block-head'}, h('h3', {id: 'gs-r-title'}, 'Clients qui risquent de partir'), h('span', {className: 'gs-count'}, r.high + r.watch)),
      h('p', {className: 'gs-ret-sum'}, r.high + r.watch ? h(React.Fragment, null, h('b', null, r.high), ' à risque élevé, ', h('b', null, r.watch), ' à surveiller sur ', r.total, ' clients. Abonnements en jeu : ', h('b', null, money(r.revenueAtRisk) + ' par an'), '.') : 'Aucun client à risque sur les ' + r.windowDays + ' derniers jours. Le score monte avec les pannes subies, les appels, une mauvaise note ou des mots de départ.'),
      list.length > 0 && h('ul', {className: 'gs-ret-list'}, list.map(c => h('li', {key: c.id, className: 'is-' + c.level},
        h('button', {type: 'button', className: 'gs-ret-row', 'aria-expanded': open === c.id, onClick: () => setOpen(open === c.id ? null : c.id)},
          h('span', {className: 'gs-ret-score', 'aria-label': 'Score ' + c.score + ' sur 100'}, c.score),
          h('span', {className: 'gs-ret-who'}, h('strong', null, c.name), h('small', null, (c.zone ? c.zone + ' · ' : '') + c.plan.mbps + ' Mb/s · ' + money(c.plan.price) + '/mois')),
          h('em', {className: 'gs-ret-level'}, c.label)),
        open === c.id && h('div', {className: 'gs-ret-detail'},
          h('ul', null, c.factors.map(f => h('li', {key: f.key}, h('span', null, f.text), h('b', null, '+' + f.points)))),
          h('p', {className: 'gs-ret-action'}, h('b', null, 'À faire : '), c.action.text),
          c.suivi && (c.suivi.calledAt || c.suivi.offerAt) && h('ul', {className: 'gs-ret-done'},
            c.suivi.calledAt && h('li', null, 'Appelé à ' + clock(c.suivi.calledAt) + ' : ' + c.suivi.outcomeText),
            c.suivi.offerAt && h('li', null, 'Offre envoyée à ' + clock(c.suivi.offerAt) + ' : ' + c.suivi.offerLabel)),
          error && h('p', {className: 'gs-error', role: 'alert'}, error),
          asking === c.id
            ? h('div', {className: 'gs-ret-buttons', role: 'group', 'aria-label': 'Résultat de l’appel'}, h('span', null, 'Résultat de l’appel :'),
              Object.entries(OUTCOME_WORDS).map(([k, label]) => h('button', {key: k, type: 'button', className: 'gs-ret-btn', disabled: busy, onClick: () => act(c.id, 'appel', k)}, label)))
            : h('div', {className: 'gs-ret-buttons'},
              h('button', {type: 'button', className: 'gs-ret-btn is-main', disabled: busy, onClick: () => setAsking(c.id)}, 'J’ai appelé ce client'),
              c.suivi && c.suivi.offerAt ? null : h('button', {type: 'button', className: 'gs-ret-btn', disabled: busy, onClick: () => act(c.id, 'offre')}, 'Envoyer l’offre : ' + c.offer.label)))))));
  }

  // Rapport du matin + agent anti-départ : le mail que reçoit la Direction chaque matin, et « Envoyer maintenant ».
  // Les gestes sont des propositions : le conseiller agit dans l'onglet Clients et offres.
  function Rapport({api}) {
    const [r, setR] = S(null), [busy, setBusy] = S(false), [note, setNote] = S(null), alive = R(true);
    E(() => { alive.current = true; const load = () => { if (!document.hidden) api('/noc/rapport').then(x => alive.current && setR(x)).catch(() => {}); }; load(); const t = setInterval(load, 30000); return () => { alive.current = false; clearInterval(t); }; }, []);
    if (!r) return null;
    async function send() {
      setBusy(true); setNote(null);
      try { const x = await api('/noc/rapport/envoyer', 'POST', {}); if (alive.current) { setR(x); setNote({ok: true, text: 'Mail envoyé à ' + x.mail.to.length + (x.mail.to.length > 1 ? ' adresses.' : ' adresse.')}); } }
      catch (e) { if (alive.current) setNote({ok: false, text: e.message || 'Le mail n’est pas parti.'}); }
      finally { if (alive.current) setBusy(false); }
    }
    const a = r.antiDepart, m = r.mail, last = m.last;
    const day = at => new Date(at).toLocaleDateString('fr-FR', {weekday: 'short', day: 'numeric', month: 'short'});
    return h('section', {className: 'gs-block gs-rm', 'aria-labelledby': 'gs-rm-title'},
      h('div', {className: 'gs-block-head'}, h('h3', {id: 'gs-rm-title'}, 'Rapport du matin'), h('span', {className: 'gs-rm-hour'}, h(Icon, {name: 'send', size: 14}), m.hour)),
      h('p', {className: 'gs-note'}, 'Le mail de la Direction : le point des dernières 24 heures et les clients à garder.'),
      h('dl', {className: 'gs-rm-lines'}, r.morning.lines.map(l => h('div', {key: l.key}, h('dt', null, l.label), h('dd', null, l.text)))),
      h('div', {className: 'gs-rm-keep'},
        h('strong', null, 'Clients à garder', h('em', null, a.high + a.watch)),
        a.clients.length
          ? h('ul', null, a.clients.slice(0, 3).map(c => h('li', {key: c.id, className: 'is-' + c.level}, h('b', null, c.name), h('span', null, c.reason), h('small', null, 'Geste proposé : ' + c.gesture))))
          : h('p', null, 'Aucun client à risque de départ sur 30 jours.')),
      h('div', {className: 'gs-rm-foot'},
        h('p', {className: 'gs-rm-status'}, m.ready
          ? (last ? (last.ok ? 'Dernier envoi ' : 'Dernier essai sans succès ') + day(last.at) + ' à ' + clock(last.at) + '. ' : '') + 'Chaque jour à ' + m.hour + ' vers ' + m.to.join(', ') + '.'
          : 'Pour recevoir ce mail chaque matin, la Direction enregistre d’abord son adresse.'),
        note && h('p', {className: 'gs-rm-note ' + (note.ok ? 'is-ok' : 'is-bad'), role: note.ok ? 'status' : 'alert'}, note.text),
        h('button', {type: 'button', className: 'gs-ret-btn is-main gs-rm-send', disabled: busy || !m.ready, onClick: send}, h(Icon, {name: 'send', size: 16}), busy ? 'Envoi…' : 'Envoyer maintenant')));
  }

  function Agents({b}) {
    const watch = b.agents.filter(a => a.tone === 'warn' || a.tone === 'bad').length;
    return h('details', {className: 'gs-block gs-fold'},
      h('summary', null, h('span', {className: 'gs-fold-title'}, 'Ce que Guardian surveille'), h('small', null, watch ? several(watch, 'Un point à regarder', 'points à regarder') : 'Tout est en forme')),
      h('ul', {className: 'gs-agents'}, b.agents.map(a => h('li', {key: a.key, className: 'is-' + a.tone},
        h('span', {className: 'gs-agent-icon', 'aria-hidden': true}, h(Icon, {name: a.icon})),
        h('div', null, h('strong', null, a.name), h('p', null, a.text)),
        h('span', {className: 'gs-dot'}, TONE_WORD[a.tone])))));
  }

  function Journal({b}) {
    return h('section', {className: 'gs-block', 'aria-labelledby': 'gs-j-title'},
      h('div', {className: 'gs-block-head'}, h('h3', {id: 'gs-j-title'}, 'Mon journal')),
      b.journal.length ? h('ol', {className: 'gs-journal'}, b.journal.map((j, i) => h('li', {key: j.at + ':' + i, className: 'is-' + j.tone}, h('time', {dateTime: new Date(j.at).toISOString()}, clock(j.at)), h('p', null, j.text))))
        : h('p', {className: 'gs-empty'}, 'Rien de nouveau depuis six heures.'));
  }

  // Parrainage (thème 5) : combien de clients partagent leur code, combien de filleuls, les derniers arrivés.
  function Parrainage({b}) {
    const p = b.parrainage; if (!p || (!p.filleuls && !p.recent.length)) return null;
    const day = at => new Date(at).toLocaleDateString('fr-FR', {day: 'numeric', month: 'short'});
    return h('section', {className: 'gs-block', 'aria-labelledby': 'gs-p-title'},
      h('div', {className: 'gs-block-head'}, h('h3', {id: 'gs-p-title'}, 'Parrainages'), h('span', {className: 'gs-count'}, p.filleuls)),
      h('dl', {className: 'gs-parr'}, [[p.codes, 'clients avec un code'], [p.filleuls, 'filleuls inscrits'], [p.rewarded, 'mois offerts']].map(([v, l]) => h('div', {key: l}, h('dt', null, v), h('dd', null, l)))),
      p.recent.length ? h('ul', {className: 'gs-parr-list'}, p.recent.map((r, i) => h('li', {key: r.at + ':' + i}, h('span', null, h('b', null, r.parrain), ' a parrainé ', h('b', null, r.filleul)), h('small', null, day(r.at) + ' · mois offert le ' + day(r.rewardAt)))))
        : h('p', {className: 'gs-empty'}, 'Aucun filleul pour l’instant. Chaque client trouve son code dans son compte.'));
  }

  function View({api, onNavigate}) {
    const [b, setB] = S(null), [error, setError] = S(''), [request, setRequest] = S(null);
    const [tab, setTab] = S(() => { try { const v = new URLSearchParams(location.search).get('vue'); return ['clients', 'offres', 'rapport'].includes(v) ? v : 'reseau'; } catch (e) { return 'reseau'; } });
    const flight = R(false), panel = R(null), [nothing, setNothing] = S(false);
    // « Clients et offres » : chaque bloc se cache s'il n'a rien à montrer ; si tout est vide, une seule phrase.
    E(() => { if (!['clients', 'offres'].includes(tab) || !panel.current) return; const check = () => setNothing(!panel.current?.querySelector('.gs-block')); const t = setInterval(check, 1500); return () => clearInterval(t); }, [tab, !b]); E(() => { setNothing(false); }, [tab]);
    async function load() {
      if (flight.current || document.hidden) return; flight.current = true;
      try { setB(await api('/noc/superviseur')); setError(''); }
      catch (e) { setError(e.message || 'Le superviseur ne répond pas.'); }
      finally { flight.current = false; }
    }
    E(() => { load(); const t = setInterval(load, 3000); return () => clearInterval(t); }, []);
    if (!b) return h('div', {className: 'gs gs-loading', role: 'status'}, error ? h('p', {className: 'gs-error', role: 'alert'}, error) : h('p', null, 'Je fais le tour du réseau…'));
    const askAbout = text => setRequest({text, at: Date.now()});
    const pick = key => { setTab(key); try { const u = new URL(location.href); if (key !== 'reseau') u.searchParams.set('vue', key); else u.searchParams.delete('vue'); history.replaceState(history.state, '', u); } catch (e) {} };
    // Quatre onglets courts pour que chaque chose soit à sa place : le réseau, le rapport, les clients (dossiers à traiter)
    // et les offres (fidélité, parrainage, offres solidaires). Les liens ?vue=clients, ?vue=offres et ?vue=rapport ouvrent le bon onglet.
    // Troisième onglet (7 décembre 2026) : le rapport du matin, les agents et le journal, pour que « Réseau » tienne en peu d'écrans.
    const tabs = [['reseau', 'Réseau', b.findings.length], ['rapport', 'Rapport', null], ['clients', 'Clients', null], ['offres', 'Offres', null]];
    return h('div', {className: 'gs'},
      h('div', {className: 'gs-tabs', role: 'tablist', 'aria-label': 'Ce que je regarde'}, tabs.map(([key, label, n]) => h('button', {key, type: 'button', role: 'tab', id: 'gs-tab-' + key, 'aria-selected': tab === key, 'aria-controls': 'gs-panel', className: tab === key ? 'is-on' : '', onClick: () => pick(key)}, label, n > 0 && h('em', {'aria-label': n + ' à regarder'}, n)))),
      tab === 'clients' || tab === 'offres'
        ? h('div', {className: 'gs-clients', id: 'gs-panel', ref: panel, role: 'tabpanel', 'aria-labelledby': 'gs-tab-' + tab},
          nothing && h('p', {className: 'gs-empty gs-nothing', role: 'status'}, 'Rien à traiter pour l’instant.'),
          tab === 'clients' && h('div', {className: 'gs-main'}, root.FGWelcome && h(root.FGWelcome.Block, {api, onlyIfAny: true}), root.FGFairDeal && h(root.FGFairDeal.Block, {api}), root.FGReclamation && h(root.FGReclamation.Block, {api, onlyIfAny: true}), root.FGEchange && h(root.FGEchange.Block, {api, onlyIfAny: true}), root.FGRendezvous && h(root.FGRendezvous.Block, {api, onlyIfAny: true}), root.FGEligibilite && h(root.FGEligibilite.Block, {api, onlyIfAny: true}), root.FGIdees && h(root.FGIdees.Block, {api, onlyIfAny: true}), h(Retention, {api}), root.FGAvis && h(root.FGAvis.Block, {api})),
          tab === 'offres' && h('div', {className: 'gs-main'}, root.FGFidelite && h(root.FGFidelite.Block, {api}), h(Parrainage, {b}), root.FGAcces && h(root.FGAcces.Block, {api}), root.FGFibrePlus && h(root.FGFibrePlus.Block, {api}), root.FGFibreVoice && h(root.FGFibreVoice.Block, {api, onlyIfAny: true}), root.FGDonnees && h(root.FGDonnees.Journal, {api})))
        : tab === 'rapport'
        ? h('div', {className: 'gs-grid', id: 'gs-panel', role: 'tabpanel', 'aria-labelledby': 'gs-tab-rapport'},
          h('div', {className: 'gs-main'}, h(Rapport, {api})),
          h('div', {className: 'gs-side'}, h(Agents, {b}), h(Journal, {b})))
        : h('div', {className: 'gs-reseau', id: 'gs-panel', role: 'tabpanel', 'aria-labelledby': 'gs-tab-reseau'},
          h(Bulletin, {b, error, onAsk: askAbout}),
          h('div', {className: 'gs-grid'},
            h('div', {className: 'gs-main'}, h(Findings, {b, api, onBilan: setB, onNavigate})),
            h('div', {className: 'gs-side'}, h(Ask, {api, onBilan: setB, request})))));
  }

  root.FGSuperviseur = {View};
})(typeof window !== 'undefined' ? window : globalThis);
