// Fibre Welcome (thème 1) : le parcours du nouvel abonné (View, côté client) et le suivi des installations (Block, dans le Superviseur).
// Les règles et les droits sont vérifiés par le serveur (welcome.cjs) ; cet écran ne fait qu'afficher et envoyer.
(function (root) {
  'use strict';
  const h = React.createElement, {useState: S, useEffect: E, useRef: R} = React;
  const LAB = typeof location !== 'undefined' && new URLSearchParams(location.search).get('mode') === 'lab';
  const money = n => n.toLocaleString('fr-FR') + ' F';
  const dayName = at => new Date(at).toLocaleDateString('fr-FR', {weekday: 'long', day: 'numeric', month: 'long'});
  const slotText = at => dayName(at) + ', ' + (new Date(at).getHours() < 12 ? 'entre 8 h et 12 h' : 'entre 14 h et 18 h');
  const clock = at => new Date(at).toLocaleString('fr-FR', {weekday: 'long', hour: '2-digit', minute: '2-digit'});
  const PLAN_KEY = 'fg-welcome-plan';
  const remembered = () => { try { return sessionStorage.getItem(PLAN_KEY) || ''; } catch (e) { return ''; } };
  const forget = () => { try { sessionStorage.removeItem(PLAN_KEY); sessionStorage.removeItem('fg-welcome-commune'); } catch (e) {} };
  // La commune déjà donnée sur la page publique (« Quel forfait ? ») n'est pas redemandée.
  const picked = data => { try { const c = sessionStorage.getItem('fg-welcome-commune') || ''; return data.zone.includes(c) || (data.other || []).includes(c) ? c : ''; } catch (e) { return ''; } };

  // Photo réduite sur le téléphone (1000 px, JPEG) avant l'envoi.
  async function shrink(file) {
    if (!file || !/^image\//.test(file.type)) throw new Error('Choisissez une photo.');
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ko(new Error('Cette photo ne s’ouvre pas. Essayez-en une autre.')); i.src = url; });
      for (const [side, q] of [[1000, .72], [800, .6], [640, .5]]) {
        const k = Math.min(1, side / Math.max(img.width, img.height)), c = document.createElement('canvas');
        c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        const out = c.toDataURL('image/jpeg', q); if (out.length < 470000) return out;
      }
      throw new Error('Photo trop lourde. Reprenez-la de plus près.');
    } finally { URL.revokeObjectURL(url); }
  }
  // Mode laboratoire : une photo d'exemple dessinée, pour répéter la démonstration sans vraie pièce d'identité.
  function specimen(kind) {
    const c = document.createElement('canvas'); c.width = 640; c.height = 400; const g = c.getContext('2d'), css = n => getComputedStyle(document.documentElement).getPropertyValue('--moov-' + n).trim();
    g.fillStyle = css(kind === 'id' ? 'primary-50' : 'neutral-100'); g.fillRect(0, 0, 640, 400);
    g.fillStyle = css('primary'); g.font = 'bold 34px sans-serif'; g.fillText(kind === 'id' ? 'SPÉCIMEN · Pièce d’identité' : 'SPÉCIMEN · Façade', 32, 70);
    g.fillStyle = css('neutral-400'); if (kind === 'id') { g.fillRect(32, 110, 170, 220); [130, 180, 230, 280].forEach(y => g.fillRect(230, y, 360, 18)); } else { g.fillRect(140, 150, 360, 220); g.fillStyle = css('neutral-700'); g.fillRect(290, 260, 60, 110); }
    return c.toDataURL('image/jpeg', .7);
  }

  function Steps({order}) {
    const at = order.steps.findIndex(s => s.id === order.step);
    const next = order.steps[at + 1];
    return h(React.Fragment, null, h('ol', {className: 'fw-steps', 'aria-label': 'Étapes de votre installation'}, order.steps.map((s, i) =>
      h('li', {key: s.id, className: i < at ? 'is-done' : i === at ? 'is-now' : '', 'aria-current': i === at ? 'step' : undefined}, h('i', {'aria-hidden': true}, i < at ? '✓' : i + 1), h('span', null, s.label)))),
      at >= 0 && h('p', {className: 'fw-steps-next'}, 'Étape ' + (at + 1) + ' sur ' + order.steps.length + (next ? ' · Ensuite : ' + next.label : '')));
  }

  // Tout en une seule fois : forfait, lieu, deux photos et jour souhaité, puis un seul bouton.
  function Order({data, busy, onSend, onAlert, onError}) {
    const a = data.alerte, pre = remembered(), [plan, P] = S(data.plans.some(p => p.id === pre) ? pre : 'demo-100'), [commune, C] = S(a && a.status === 'arrivee' ? a.commune : picked(data)), [quartier, Q] = S(a && a.status === 'arrivee' ? a.quartier : ''), [call, K] = S(false);
    const [idp, I] = S(null), [home, H] = S(null), [at, T] = S(null);
    // La fibre n'arrive pas encore dans cette commune : « Prévenez-moi » (eligibilite.cjs) au lieu de la commande.
    const away = (data.other || []).includes(commune), place = commune && quartier.trim().length >= 2;
    const missing = [!commune && 'votre commune', quartier.trim().length < 2 && 'votre quartier', !idp && 'la photo de votre pièce d’identité', !home && 'la photo de la façade', !at && 'le jour de l’installation'].filter(Boolean);
    const days = []; for (const s of data.slots || []) { const k = new Date(s).toDateString(), d = days.find(x => x.k === k); d ? d.list.push(s) : days.push({k, at: s, list: [s]}); }
    return h('form', {className: 'j-card fw-card fw-one', onSubmit: e => { e.preventDefault(); if (away) onAlert({commune, quartier, call}); else if (!missing.length) onSend({action: 'demande', plan, commune, quartier, idPhoto: idp, homePhoto: home, at}).then(ok => ok && forget()); }},
      a && a.status === 'arrivee' && h('p', {className: 'fw-news', role: 'status'}, h('b', null, 'La fibre Moov arrive à ' + a.commune + ' !'), ' Vous pouvez la commander maintenant.'),
      !away && h(React.Fragment, null,
        h('h2', null, h('i', {className: 'fw-num', 'aria-hidden': true}, '1'), 'Votre forfait'),
        h('div', {className: 'fw-plans', role: 'radiogroup', 'aria-label': 'Forfait'}, data.plans.map(p => h('label', {key: p.id, className: 'fw-plan' + (p.id === plan ? ' is-picked' : '')},
          h('input', {type: 'radio', name: 'fw-plan', value: p.id, checked: p.id === plan, onChange: () => P(p.id)}), h('b', null, p.mbps + ' Mb/s'), h('small', null, money(p.price) + ' par mois'))))),
      h('h2', null, !away && h('i', {className: 'fw-num', 'aria-hidden': true}, '2'), 'Où installer la fibre ?'),
      h('label', {className: 'fw-field'}, h('span', null, 'Commune'), h('select', {value: commune, required: true, onChange: e => C(e.target.value)}, h('option', {value: ''}, 'Choisissez'),
        h('optgroup', {label: 'La fibre Moov y arrive'}, data.zone.map(z => h('option', {key: z, value: z}, z))),
        (data.other || []).length > 0 && h('optgroup', {label: 'Pas encore de fibre'}, data.other.map(z => h('option', {key: z, value: z}, z))))),
      h('label', {className: 'fw-field'}, h('span', null, 'Quartier ou repère'), h('input', {value: quartier, required: true, minLength: 2, maxLength: 80, placeholder: 'Par exemple : Riviera 3, près de la pharmacie', onChange: e => Q(e.target.value)})),
      away ? h(React.Fragment, null,
        h('p', {className: 'fw-away', role: 'status'}, 'La fibre Moov n’arrive pas encore à ' + commune + '. Laissez-nous votre quartier : nous vous prévenons dès qu’elle arrive, et vous pourrez la commander tout de suite.'),
        h('label', {className: 'fw-check'}, h('input', {type: 'checkbox', checked: call, onChange: e => K(e.target.checked)}), h('span', null, 'Je veux aussi qu’un conseiller m’appelle pour voir une solution en attendant')),
        h('button', {type: 'submit', className: 'j-button primary fw-go', disabled: busy || !place}, 'Prévenez-moi quand elle arrive'))
      : h(React.Fragment, null,
        h('h2', null, h('i', {className: 'fw-num', 'aria-hidden': true}, '3'), 'Deux photos'),
        h(Pick, {label: 'Votre pièce d’identité', hint: 'Recto, bien à plat, sans reflet', value: idp, onPick: I, kind: 'id', onError}),
        h(Pick, {label: 'La façade de votre logement', hint: 'Pour que le technicien vous trouve du premier coup', value: home, onPick: H, kind: 'home', onError}),
        h('h2', null, h('i', {className: 'fw-num', 'aria-hidden': true}, '4'), 'Quel jour pour l’installation ?'),
        h('div', {role: 'radiogroup', 'aria-label': 'Jour de l’installation', className: 'fw-days'}, days.map(d => h('div', {key: d.k, className: 'fw-day'}, h('b', null, dayName(d.at)), h('div', {className: 'fw-row'}, d.list.map(s => h('button', {key: s, type: 'button', role: 'radio', 'aria-checked': s === at, className: 'j-button fw-slot' + (s === at ? ' is-picked' : ''), onClick: () => T(s)}, new Date(s).getHours() < 12 ? 'Matin · 8 h à 12 h' : 'Après-midi · 14 h à 18 h')))))),
        h('button', {type: 'submit', className: 'j-button primary fw-go', disabled: busy || missing.length > 0}, 'Envoyer ma demande'),
        missing.length > 0 && h('p', {className: 'fw-missing', role: 'status'}, 'Il manque : ' + missing.join(', ') + '.'),
        h('p', {className: 'fw-small'}, (data.guardian ? 'Guardian vérifie vos photos tout de suite ; un conseiller Moov peut toujours revoir votre dossier.' : 'Un conseiller vérifie votre dossier sous 24 h.') + ' Le technicien vient le jour choisi ; l’installation dure environ 2 heures. Vos photos sont effacées dès la décision.')));
  }

  // Le client attend la fibre dans sa commune.
  function Waiting({alerte: a, busy, onAlert}) {
    return h('section', {className: 'j-card fw-card fw-wait-zone'},
      h('h2', null, 'Nous vous prévenons dès que la fibre arrive'),
      h('p', null, a.quartier + ', ' + a.commune + (a.others ? ' · ' + a.others + ' autre' + (a.others > 1 ? 's' : '') + ' client' + (a.others > 1 ? 's l’attendent' : ' l’attend') + ' aussi' : '')),
      h('p', {className: 'fw-small'}, a.call ? 'Un conseiller vous appelle pour voir une solution en attendant. Suivez son appel dans « Ma réparation ».' : a.commune === 'Autre ville' ? 'Moov étudie les demandes de toutes les villes. Pour savoir ce qui est possible chez vous, demandez l’appel d’un conseiller : choisissez à nouveau votre commune et cochez la case.' : 'Vous recevrez un message ici. Plus il y a de demandes dans une commune, plus elle passe tôt dans les travaux de Moov.'),
      h('button', {type: 'button', className: 'fw-cancel', disabled: busy, onClick: () => onAlert({action: 'cancel'})}, 'Ne plus attendre'));
  }

  function Pick({label, hint, value, onPick, kind, onError}) {
    const input = R(null);
    return h('div', {className: 'fw-photo' + (value ? ' is-set' : '')},
      value ? h('img', {src: value, alt: label}) : h('span', {className: 'fw-photo-empty', 'aria-hidden': true}, h('svg', {width: 28, height: 28, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round'}, h('path', {d: kind === 'id' ? 'M3 5h18v14H3zM7 10a2 2 0 1 0 4 0 2 2 0 0 0-4 0M5.5 16a3.5 3.5 0 0 1 7 0M14 9h4M14 13h4' : 'M3 11 12 4l9 7M5 10v10h14V10M10 20v-6h4v6'}))),
      h('div', null, h('b', null, label), h('small', null, hint),
        h('div', {className: 'fw-row'},
          h('button', {type: 'button', className: 'j-button', onClick: () => input.current.click()}, value ? 'Changer la photo' : 'Prendre la photo'),
          LAB && h('button', {type: 'button', className: 'j-button', onClick: () => onPick(specimen(kind))}, 'Photo d’exemple'))),
      h('input', {ref: input, type: 'file', accept: 'image/*', capture: 'environment', hidden: true, onChange: e => { const f = e.target.files[0]; e.target.value = ''; shrink(f).then(onPick).catch(err => onError(err.message)); }}));
  }

  function Dossier({order, guardian, busy, onSend, onError}) {
    const [idp, I] = S(null), [home, H] = S(null);
    return h('section', {className: 'j-card fw-card'},
      order.note && h('p', {className: 'fw-note', role: 'alert'}, h('b', null, order.by === 'guardian' ? 'Guardian vous demande : ' : 'Votre conseiller vous demande : '), order.note),
      h('h2', null, 'Deux photos, et c’est tout'),
      h('p', {className: 'fw-small'}, guardian ? 'Guardian vérifie vos photos tout de suite. Un conseiller Moov peut toujours revoir votre dossier. Vos photos sont effacées dès la décision.' : 'Elles servent seulement à vérifier votre dossier, et sont effacées dès la décision du conseiller.'),
      h(Pick, {label: 'Votre pièce d’identité', hint: 'Recto, bien à plat, sans reflet', value: idp, onPick: I, kind: 'id', onError}),
      h(Pick, {label: 'La façade de votre logement', hint: 'Pour que le technicien vous trouve du premier coup', value: home, onPick: H, kind: 'home', onError}),
      h('button', {type: 'button', className: 'j-button primary fw-go', disabled: busy || !idp || !home, onClick: () => onSend({action: 'photos', idPhoto: idp, homePhoto: home})}, 'Envoyer mon dossier'));
  }

  function Slots({order, busy, onSend}) {
    const days = []; for (const at of order.slots) { const k = new Date(at).toDateString(), d = days.find(x => x.k === k); d ? d.list.push(at) : days.push({k, at, list: [at]}); }
    return h('section', {className: 'j-card fw-card'},
      h('h2', null, 'Choisissez votre rendez-vous'),
      h('p', {className: 'fw-small'}, 'Votre dossier est validé. L’installation dure environ 2 heures ; une personne majeure doit être présente.'),
      days.map(d => h('div', {key: d.k, className: 'fw-day'}, h('b', null, dayName(d.at)), h('div', {className: 'fw-row'}, d.list.map(at => h('button', {key: at, type: 'button', className: 'j-button', disabled: busy, onClick: () => onSend({action: 'slot', at})}, new Date(at).getHours() < 12 ? 'Matin · 8 h à 12 h' : 'Après-midi · 14 h à 18 h'))))));
  }

  // Technicien en route : le même suivi en direct que pour une réparation (live-trip.js), sur la carte de son agence.
  function Trip({order}) {
    const t = order.trip, ev = order.events || [];
    const incident = {id: 'installation-' + order.id, status: 'en_route', segment: t.segment, position: {...t},
      technician: {name: t.technician, team: t.team, phone: t.phone, vehicle: t.vehicle, rating: t.rating, missions: t.missions},
      events: [{kind: 'dispatched', at: order.created}, {kind: 'en_route', at: t.departedAt}]};
    return h('div', {className: 'fw-trip'}, h(FGLiveTrip.Card, {incident, job: 'installation', hero: true}));
  }

  function Tech({order}) {
    const t = order.tech, A = window.FGAvatar, road = order.status === 'en_route';
    if (road && order.trip && window.FGLiveTrip && window.FGRideMap) return h(Trip, {order});
    return h('section', {className: 'j-card fw-card fw-tech' + (road ? ' is-road' : '')},
      h('p', {className: 'fw-kicker'}, road ? 'EN ROUTE' : 'RENDEZ-VOUS CONFIRMÉ'),
      h('h2', null, road ? t.name + ' arrive chez vous' : slotText(order.slot)),
      h('div', {className: 'fw-who'}, A ? h(A.Face, {name: t.name, size: 56, role: 'tech'}) : null,
        h('div', null, h('b', null, t.name), h('small', null, t.team + ' · ' + String(t.rating).replace('.', ',') + ' ★ · ' + t.missions + ' installations'))),
      h('p', {className: 'fw-small'}, road ? 'Préparez un endroit près d’une prise pour la box. Le technicien vous appelle s’il ne trouve pas.' : 'La veille, Guardian vous rappelle le rendez-vous. Préparez un endroit près d’une prise pour la box.'));
  }

  function Welcome({order, busy, onSend, onOpen}) {
    const [stars, St] = S(0), [comment, Co] = S('');
    return h('section', {className: 'j-card fw-card fw-welcome'},
      h('span', {className: 'fw-done', 'aria-hidden': true}, h('svg', {width: 34, height: 34, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2.2, strokeLinecap: 'round', strokeLinejoin: 'round'}, h('path', {d: 'm5 12 5 5 9-10'}))),
      h('h2', null, 'Bienvenue chez Moov !'),
      h('p', null, 'Votre ' + order.plan.name + ' est installée. Guardian veille maintenant sur votre connexion, jour et nuit.'),
      h('ol', {className: 'fw-first'},
        h('li', null, h('b', null, 'Mesurez votre débit'), h('small', null, 'Près de la box, en Wi-Fi : vous devriez voir environ ' + order.plan.mbps + ' Mb/s.'), h('a', {className: 'j-button', href: 'test.html'}, 'Tester ma connexion')),
        h('li', null, h('b', null, 'Gardez le mot de passe Wi-Fi'), h('small', null, 'Il est écrit sous la box. Ne le donnez qu’aux personnes de la maison.')),
        h('li', null, h('b', null, 'Un souci ? Demandez à Guardian'), h('small', null, 'Il regarde votre box et vous dit quoi faire, avant même d’appeler.'))),
      order.rating ? h('p', {className: 'fw-thanks'}, order.rating <= 2 ? 'Merci pour votre note, et pardon. Un conseiller Moov vous rappelle sous 24 h.' : 'Merci pour votre note : ' + '★'.repeat(order.rating)) :
        h('div', {className: 'fw-rate'}, h('b', null, 'Comment s’est passée l’installation ?'),
          h('div', {className: 'fw-stars', role: 'radiogroup', 'aria-label': 'Note'}, [1, 2, 3, 4, 5].map(n => h('button', {key: n, type: 'button', role: 'radio', 'aria-checked': n === stars, 'aria-label': n + ' sur 5', className: n <= stars ? 'is-on' : '', onClick: () => St(n)}, '★'))),
          stars > 0 && h('input', {className: 'fw-input', value: comment, maxLength: 300, placeholder: 'Un mot pour le technicien (facultatif)', onChange: e => Co(e.target.value)}),
          stars > 0 && h('button', {type: 'button', className: 'j-button', disabled: busy, onClick: () => onSend({action: 'rate', stars, comment})}, 'Envoyer ma note')),
      h('button', {type: 'button', className: 'j-button primary fw-go', disabled: busy, onClick: onOpen}, 'Ouvrir mon espace Guardian'));
  }

  function View({api, onOpen}) {
    const [data, D] = S(null), [busy, B] = S(false), [error, X] = S(''), alive = R(true);
    const load = () => api('/welcome').then(x => { if (alive.current) { D(x); X(''); } }).catch(e => alive.current && X(e.message));
    E(() => { alive.current = true; load(); const t = setInterval(() => { if (!document.hidden) load(); }, 6000); return () => { alive.current = false; clearInterval(t); }; }, []);
    async function send(body) { B(true); X(''); try { const r = await api('/welcome', 'POST', body); if (alive.current) D(r); return true; } catch (e) { if (alive.current) X(e.message || 'Envoi impossible. Réessayez.'); return false; } finally { if (alive.current) B(false); } }
    async function alert(body) { B(true); X(''); try { await api('/eligibilite', 'POST', body); await load(); } catch (e) { if (alive.current) X(e.message); } finally { if (alive.current) B(false); } }
    async function open() { B(true); try { await api('/welcome/activate', 'POST', {}); onOpen && onOpen(); } catch (e) { X(e.message); } finally { if (alive.current) B(false); } }
    // Pendant que Guardian regarde les photos, l'écran se met à jour plus souvent : la suite s'affiche toute seule.
    const watching = !!(data && data.order && data.order.auto);
    E(() => { if (!watching) return; const t = setInterval(load, 2000); return () => clearInterval(t); }, [watching]);
    if (!data) return h('section', {className: 'j-card fw-page'}, h('p', {role: error ? 'alert' : 'status'}, error || 'Chargement…'));
    const o = data.order && data.order.status !== 'annule' ? data.order : null;
    const title = !o ? 'La fibre Moov chez vous' : o.step === 'bienvenue' ? 'Votre fibre est là' : 'Votre installation';
    return h('div', {className: 'fw-page'},
      h('header', {className: 'fw-head'}, h('p', {className: 'fw-kicker'}, o ? 'SUIVRE LE DOSSIER DE MA FIBRE' : 'NOUVEL ABONNEMENT'), h('h1', null, title),
        h('p', null, !o ? (data.alerte && data.alerte.status === 'attente' ? 'La fibre Moov n’arrive pas encore chez vous.' : 'Une seule demande, en deux minutes. Guardian vous suit jusqu’au premier surf.') : o.plan.name + ' · ' + o.commune + ', ' + o.quartier)),
      o && h(Steps, {order: o}),
      error && h('p', {className: 'fw-error', role: 'alert'}, error),
      !o ? (data.alerte && data.alerte.status === 'attente' ? h(Waiting, {alerte: data.alerte, busy, onAlert: alert}) : h(Order, {data, busy, onSend: send, onAlert: alert, onError: X})) :
        o.step === 'dossier' ? h(Dossier, {order: o, guardian: data.guardian, busy, onSend: send, onError: X}) :
        o.step === 'verification' && o.auto ? h('section', {className: 'j-card fw-card fw-wait', role: 'status', 'aria-live': 'polite'}, h('span', {className: 'fw-pulse', 'aria-hidden': true}), h('h2', null, 'Guardian regarde vos photos…'),
          h('p', null, 'Quelques secondes suffisent. Restez ici : la suite s’affiche toute seule.'),
          o.wish && h('p', {className: 'fw-wish'}, 'Rendez-vous souhaité : ', h('b', null, slotText(o.wish)), '.'),
          h('p', {className: 'fw-small'}, 'Un conseiller Moov peut toujours revoir votre dossier.')) :
        o.step === 'verification' ? h('section', {className: 'j-card fw-card fw-wait'}, h('span', {className: 'fw-pulse', 'aria-hidden': true}), h('h2', null, 'Un conseiller vérifie votre dossier'),
          h('p', null, o.late ? 'Votre dossier prend plus de temps que prévu : un conseiller s’en occupe en priorité.' : 'Réponse au plus tard ' + clock(o.deadline) + '. Vous serez prévenu ici.'),
          o.wish && h('p', {className: 'fw-wish'}, 'Dès que c’est validé, votre rendez-vous est fixé : ', h('b', null, slotText(o.wish)), '.')) :
        o.status === 'rdv' ? h(Slots, {order: o, busy, onSend: send}) :
        o.step === 'installation' ? h(Tech, {order: o}) :
        h(Welcome, {order: o, busy, onSend: send, onOpen: open}),
      o && o.events.length > 0 && h('section', {className: 'j-card fw-card'}, h('h2', null, 'Ce qui s’est passé'),
        h('ul', {className: 'fw-log'}, o.events.slice(-3).reverse().map((e, i) => h('li', {key: i}, h('time', null, new Date(e.at).toLocaleString('fr-FR', {day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'})), h('span', null, e.what))))),
      o && ['dossier', 'verification', 'rdv', 'installation'].includes(o.step) && o.status !== 'en_route' && h('button', {type: 'button', className: 'fw-cancel', disabled: busy, onClick: () => { if (confirm('Annuler votre commande ?')) send({action: 'cancel'}); }}, 'Annuler ma commande'));
  }

  // Côté équipe Moov : vérifier les dossiers, suivre les rendez-vous et les installations du jour.
  const STATUS = {verification: 'À vérifier', a_corriger: 'Photo redemandée', rdv: 'Rendez-vous à choisir', planifie: 'Rendez-vous fixé', en_route: 'Technicien en route', installe: 'Installée'};
  const ASKS = ['La pièce d’identité est floue : reprenez-la à la lumière, bien à plat.', 'La pièce d’identité est coupée : on doit voir les quatre coins.', 'On ne voit pas l’entrée du logement : reprenez la façade avec la porte.'];
  // Qui doit agir maintenant : le conseiller (true) ou quelqu'un d'autre.
  const WHO = {verification: [true, 'À vous : regardez les deux photos, puis validez. Le rendez-vous se fixe tout seul au jour choisi par le client.'], a_corriger: [false, 'En attente du client : il doit reprendre une photo.'], rdv: [false, 'En attente du client : il choisit un nouveau jour dans son appli.'], planifie: [false, 'Le technicien confirme son départ depuis son appli. Vous pouvez aussi le faire ici.'], en_route: [false, 'Le technicien est en route. Il confirme la fin depuis son appli.'], installe: [false, 'Terminé : la fibre est posée.']};
  const photoCache = {};
  function Item({it, busy, onAct, api, asks}) {
    const [ask, A] = S(false), [note, N] = S(asks[0]), G = it.guardian || {}, [ph, PH] = S(photoCache[it.id] || null);
    E(() => { if (!it.toCheckPhotos) { delete photoCache[it.id]; PH(null); return; } if (photoCache[it.id]) return; let alive = true; api('/noc/welcome/photos?id=' + encodeURIComponent(it.id)).then(r => { photoCache[it.id] = r; if (alive) PH(r); }).catch(() => {}); return () => { alive = false; }; }, [it.id, it.toCheckPhotos]);
    return h('li', {className: 'fw-item'},
      h('div', {className: 'fw-item-head'}, h('div', null, h('b', null, it.client + ' · ' + it.plan.mbps + ' Mb/s'), h('small', null, it.commune + ', ' + it.quartier)), h('div', {className: 'fw-chips'}, h('span', {className: 'fw-chip is-' + it.status}, STATUS[it.status] || it.status), G.checked && h('span', {className: 'fw-chip is-guardian'}, 'Vérifié par Guardian'))),
      ph && h('div', {className: 'fw-thumbs'}, h('figure', null, h('img', {src: ph.id, alt: 'Pièce d’identité de ' + it.client}), h('figcaption', null, 'Pièce d’identité')), h('figure', null, h('img', {src: ph.home, alt: 'Façade du logement de ' + it.client}), h('figcaption', null, 'Façade'))),
      it.status === 'verification' && it.wish && h('p', {className: 'fw-wish'}, 'Jour souhaité par le client : ', h('b', null, slotText(it.wish))),
      G.advice && h('p', {className: 'fw-advice'}, G.advice),
      h('p', {className: 'fw-who-acts' + (WHO[it.status] && WHO[it.status][0] ? ' is-you' : '')}, WHO[it.status] ? WHO[it.status][1] : ''),
      it.status === 'verification' && (ask ? h('div', {className: 'fw-ask'}, h('b', null, 'Que doit refaire le client ? Touchez la raison, la demande part tout de suite.'),
          asks.map(a => h('button', {key: a, type: 'button', className: 'fw-btn fw-reason', disabled: busy, onClick: () => onAct(it, 'ask', a)}, a)),
          h('button', {type: 'button', className: 'fw-btn', onClick: () => A(false)}, 'Annuler')) :
        h('div', {className: 'fw-row'}, h('button', {type: 'button', className: 'fw-btn is-main', disabled: busy, onClick: () => onAct(it, 'validate')}, it.wish ? 'Valider et fixer le rendez-vous' : 'Valider le dossier'), h('button', {type: 'button', className: 'fw-btn', disabled: busy, onClick: () => A(true)}, 'Demander une autre photo'))),
      it.status === 'verification' && h('small', {className: 'fw-due' + (it.late ? ' is-late' : '')}, (it.late ? 'En retard : réponse promise ' : 'Réponse promise ') + clock(it.deadline)),
      (it.status === 'planifie' || it.status === 'en_route') && h('div', {className: 'fw-row'}, h('small', null, it.tech.name + ' · ' + slotText(it.slot)),
        h('button', {type: 'button', className: 'fw-btn is-main', disabled: busy, onClick: () => onAct(it, it.status === 'planifie' ? 'depart' : 'done')}, it.status === 'planifie' ? 'Le technicien part' : 'Installation terminée')),
      it.status === 'installe' && it.rating && h('small', null, 'Note du client : ' + '★'.repeat(it.rating) + (it.comment ? ' · « ' + it.comment + ' »' : '')));
  }

  function Block({api, onlyIfAny}) {
    const [d, D] = S(null), [busy, B] = S(false), [error, X] = S(''), alive = R(true);
    E(() => { alive.current = true; const load = () => { if (!document.hidden) api('/noc/welcome').then(x => alive.current && D(x)).catch(() => {}); }; load(); const t = setInterval(load, 6000); return () => { alive.current = false; clearInterval(t); }; }, []);
    if (!d || (onlyIfAny && !d.items.length)) return null;
    async function act(it, action, note) { B(true); X(''); try { const r = await api('/noc/welcome', 'POST', {id: it.id, action, note}); if (alive.current) D(r); } catch (e) { if (alive.current) X(e.message || 'Action impossible.'); } finally { if (alive.current) B(false); } }
    return h('section', {className: 'gs-block fw-block', 'aria-labelledby': 'fw-title'},
      h('div', {className: 'gs-block-head'}, h('h3', {id: 'fw-title'}, 'Nouveaux abonnés'), h('span', {className: 'gs-count'}, d.items.length)),
      h('p', {className: 'gs-note'}, (d.toCheck ? d.toCheck + ' dossier' + (d.toCheck > 1 ? 's' : '') + ' à vérifier par vous. ' : 'Aucun dossier à vérifier pour l’instant. ') + 'Ensuite : rendez-vous, puis installation.'),
      error && h('p', {className: 'gs-error', role: 'alert'}, error),
      d.items.length ? h('ul', {className: 'fw-items'}, d.items.map(it => h(Item, {key: it.id, it, busy, onAct: act, api, asks: d.asks && d.asks.length ? d.asks : ASKS})))
        : h('p', {className: 'gs-empty'}, 'Aucune nouvelle installation en cours.'));
  }

  // Accueil d'un abonné dont la fibre n'est pas encore posée : où en est son installation, en tête de page.
  const NOW = {dossier: 'Envoyez vos deux photos pour continuer', a_corriger: 'Une photo est à refaire', verification: 'Un conseiller vérifie votre dossier', rdv: 'Dossier validé : choisissez votre rendez-vous', planifie: 'Rendez-vous fixé', en_route: 'arrive chez vous', installe: 'Votre fibre est installée'};
  function Banner({api, onOpen}) {
    const [o, O] = S(null);
    E(() => { let alive = true; const load = () => { if (!document.hidden) api('/welcome').then(r => { if (alive) O(r.order && r.order.status !== 'annule' ? r.order : null); }).catch(() => {}); }; load(); const t = setInterval(load, 6000); return () => { alive = false; clearInterval(t); }; }, []);
    if (!o) return null;
    const road = o.status === 'en_route', name = o.tech && o.tech.name ? o.tech.name.split(' ')[0] : '';
    const title = road ? name + ' ' + NOW.en_route : o.status === 'planifie' ? NOW.planifie + ' : ' + slotText(o.slot) : NOW[o.status] || 'Votre installation fibre';
    const cta = road ? 'Suivre son trajet' : o.status === 'installe' ? 'Ouvrir mon espace' : o.status === 'rdv' ? 'Choisir mon rendez-vous' : o.status === 'dossier' || o.status === 'a_corriger' ? 'Envoyer mes photos' : 'Suivre mon installation';
    const at = Math.max(0, o.steps.findIndex(x => x.id === o.step));
    return h('button', {type: 'button', className: 'fw-banner' + (road ? ' is-road' : ''), onClick: onOpen},
      h('span', {className: 'fw-banner-top'}, h('span', {className: 'fw-kicker'}, 'VOTRE INSTALLATION FIBRE · ÉTAPE ' + (at + 1) + ' SUR ' + o.steps.length), road && h('span', {className: 'fw-live'}, h('i'), 'En direct')),
      h('strong', null, title), h('span', {className: 'fw-banner-cta'}, cta, ' →'));
  }

  root.FGWelcome = {View, Block, Banner, PLAN_KEY};
})(typeof window !== 'undefined' ? window : globalThis);
