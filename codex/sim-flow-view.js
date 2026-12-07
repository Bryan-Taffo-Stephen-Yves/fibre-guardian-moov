/* Panneau du poteau, suite : les agents de Guardian au travail, l'étape à valider et les messages partis
   (téléphone WhatsApp et mail de recommandations). */
(function (root) {
  'use strict';
  const h = root.React.createElement, {useState, useEffect, useRef} = root.React, F = root.FGSimFlow;

  function useNow(ms) { const [now, setNow] = useState(Date.now()); useEffect(() => { const t = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(t); }, [ms]); return now; }
  const ICONS = {watch: 'M2 12h4l3-8 4 16 3-8h6', cause: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM21 21l-5-5', plan: 'M9 4h6M8 4H5v17h14V4h-3M8 11h8M8 15h5', write: 'M4 5h16v11H8l-4 4z'};
  const icon = (d, size = 20) => h('svg', {viewBox: '0 0 24 24', width: size, height: size, fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true}, h('path', {d}));
  // Mesures qui défilent pendant que l'agent travaille, pour voir qu'il lit vraiment quelque chose.
  function ticker(agent, now, offline, total) {
    const k = Math.floor(now / 380);
    if (agent.id === 'watch') { const box = k % total + 1; return 'Box ' + String(box).padStart(2, '0') + ' · ' + (box <= offline ? 'hors ligne' : 'en ligne'); }
    if (agent.id === 'cause') return ['Courant CIE ?', 'Lumière de la fibre ?', 'Chantier déclaré ?', 'Capteur d’eau ?', 'Boîtier forcé ?', 'Équipement central ?', 'Charge du réseau ?'][k % 7];
    if (agent.id === 'plan') return ['Équipe la plus proche…', 'Matériel à prévoir…', 'Consignes de sécurité…'][k % 3];
    return ['Clients du quartier…', 'Équipe Moov…', 'Technicien…'][k % 3];
  }

  function Agents({incident, segment, technicians, now}) {
    const list = F.agents(incident, segment, technicians, now), offline = Math.max(0, (segment.total || 20) - (segment.online ?? 20));
    const busy = list.find(a => a.state !== 'done');
    return h('section', {className: 'sf-agents', 'aria-label': 'Guardian au travail'},
      h('header', null, h('b', null, busy ? 'Guardian analyse la panne' : 'Analyse terminée'), h('span', {className: 'sf-live', 'aria-live': 'polite'}, busy ? busy.name : 'en ' + Math.round(F.THINK / 1000) + ' s')),
      h('ol', null, list.map(a => h('li', {key: a.id, className: 'sf-agent is-' + a.state},
        h('span', {className: 'sf-agent-icon'}, a.state === 'done' ? icon('M5 12l5 5 9-10') : icon(ICONS[a.id])),
        h('div', null,
          h('strong', null, a.name),
          h('p', null, a.state === 'done' ? a.result : a.state === 'working' ? a.doing : 'En attente'),
          a.state === 'working' && h('small', {className: 'sf-tick'}, ticker(a, now, offline, segment.total || 20)),
          a.state === 'working' && h('span', {className: 'sf-bar'}, h('i', {style: {transform: 'scaleX(' + a.progress.toFixed(3) + ')'}})))))));
  }

  // En démo (barre des rôles en bas), on dit comment passer au rôle qui a le droit d'agir.
  const demoHint = () => typeof document?.querySelector === 'function' && document.querySelector('.rb-bar') ? ' Pour le faire en démo, touchez « Superviseur » en bas de l’écran.' : '';

  // Prochaine décision humaine : UNE étape à la fois, UN bouton qui avance. Chaque bouton passe par le serveur, qui vérifie les droits.
  function NextStep({incident, segment, data, now, run, busy}) {
    const end = F.agents(incident, segment, data.technicians, now).at(-1).end, ready = now >= end, dispatch = incident.plan?.dispatch;
    const [tech, setTech] = useState(''), [dry, setDry] = useState(false), suggested = F.nearest(incident.segment_id, data.technicians);
    useEffect(() => { setTech(''); setDry(false); }, [incident.id, incident.status]);
    const kind = F.kindOf(incident, segment), flood = kind === 'flood';
    // Action à distance (pas de déplacement) : ce que Guardian attend avant de clôturer, et le bouton qui le confirme.
    const remote = {olt: ['Guardian redémarre l’équipement central, puis vérifie les box de toute la commune avant de clôturer.', 'Redémarrer et vérifier'], power: ['Quand le courant CIE revient, Guardian vérifie les box puis clôture.', 'Le courant est revenu'], congestion: ['Quand la capacité est ajoutée, Guardian vérifie le débit puis clôture.', 'Ajouter la capacité et vérifier']}[kind];
    const who = (data.technicians || []).find(t => t.id === incident.technician), first = who ? who.name.split(' ')[0] : 'l’équipe';
    const base = {id: incident.id, version: incident.version};
    // Où en est-on : « Étape 2 sur 6 » (2 étapes seulement quand personne ne se déplace).
    const total = dispatch ? 6 : 2, at = dispatch ? ({proposed: 1, approved: 2, dispatched: 3, en_route: 4, on_site: 5, verifying: 6})[incident.status] : incident.status === 'proposed' ? 1 : 2;
    const go = (label, onClick, off) => h('button', {key: 'b', type: 'button', className: 'sf-primary', disabled: busy || !!off, 'aria-busy': !!busy, onClick}, busy ? 'Un instant…' : label);
    let body = null;
    if (!ready) body = [h('p', {key: 'p', className: 'sf-wait'}, 'Guardian analyse la panne. Vous validez juste après.'), h('button', {key: 'b', type: 'button', className: 'sf-primary', disabled: true}, 'Valider le plan dans ' + Math.max(1, Math.ceil((end - now) / 1000)) + ' s')];
    else if (incident.status === 'proposed') body = data.canApprove
      ? [h('p', {key: 'p'}, dispatch ? 'Guardian propose une intervention. Rien ne part sans votre accord.' : kind === 'olt' ? 'Guardian propose de redémarrer l’équipement central à distance. Rien ne se fait sans votre accord.' : 'Guardian propose une action à distance. Rien ne part sans votre accord.'), go('Valider le plan', () => run({...base, type: 'approve', note: 'Plan validé depuis le simulateur.'}))]
      : h('p', null, 'C’est le superviseur qui valide le plan (ici ou sur WhatsApp).' + demoHint());
    else if (incident.status === 'approved' && dispatch) {
      const free = (data.technicians || []).filter(t => !t.busy), pick = free.find(t => t.id === tech) || suggested, name = pick ? pick.name.split(' ')[0] : '';
      body = !data.canDispatch ? h('p', null, 'C’est le superviseur qui choisit et envoie le technicien.' + demoHint())
        : flood && !dry ? [h('p', {key: 'p'}, 'L’armoire est encore sous l’eau. Personne ne part avant que l’eau se retire.'), go('L’eau s’est retirée, photo reçue', () => setDry(true))]
        : [h('label', {key: 't', className: 'sf-field'}, 'Équipe à envoyer', h('select', {value: tech || suggested?.id || '', onChange: e => setTech(e.target.value)}, free.map(t => h('option', {key: t.id, value: t.id}, t.name + ' · ' + (t.id === suggested?.id ? 'la plus proche' : t.team))))),
          h('p', {key: 'p', className: 'sf-wait'}, 'En envoyant l’équipe, vous confirmez que les consignes de sécurité sont vérifiées.'),
          go(pick ? 'Consignes vérifiées, envoyer ' + name : 'Aucune équipe disponible', () => run({...base, type: 'dispatch', technician: pick.id, safety: true, ...(flood ? {waterCleared: true} : {})}), !pick)];
    }
    else if (['dispatched', 'en_route', 'on_site'].includes(incident.status)) body = [h('p', {key: 'p'}, ({dispatched: first + ' a reçu la mission sur son téléphone.', en_route: first + ' roule vers le quartier. Les clients suivent son trajet.', on_site: first + ' répare sur place.'})[incident.status]),
      go(({dispatched: 'Confirmer le départ ' + (/^[AEIOUYÉ]/i.test(first) ? 'd’' : 'de ') + first, en_route: first + ' est arrivé' + (/a$/.test(first) ? 'e' : '') + ' sur place', on_site: 'Réparation terminée'})[incident.status], () => run({...base, type: 'advance'}))];
    else if (incident.status === 'verifying' || (incident.status === 'approved' && !dispatch)) body = [h('p', {key: 'p'}, incident.status === 'verifying' ? 'Guardian vérifie que toutes les box reviennent avant de clôturer.' : remote ? remote[0] : 'Quand le quartier est rétabli, Guardian vérifie les box puis clôture.'), go(incident.status === 'approved' && remote ? remote[1] : 'Rétablir et vérifier', () => run({...base, type: 'verify'}, {restore: segment.id}))];
    if (!body) return null;
    return h('section', {className: 'sf-next', 'aria-label': 'Étape suivante'}, h('b', null, at ? 'Étape ' + at + ' sur ' + total + ' · à vous de jouer' : 'À vous de jouer'), body);
  }

  function Phone({incident, segment, data, now}) {
    const [tab, setTab] = useState('client'), list = F.messages(incident, segment, data.technicians, now), seen = useRef({}), body = useRef(null);
    const who = (data.technicians || []).find(t => t.id === incident.technician) || F.nearest(incident.segment_id, data.technicians);
    const area = root.FGAbidjan?.SEGMENTS[segment.id]?.area || segment.id;
    const tabs = [['client', 'Client'], ['team', 'Équipe Moov'], ['tech', 'Technicien']];
    const mine = list.filter(m => m.to === tab);
    useEffect(() => { seen.current[tab] = mine.length; if (body.current) body.current.scrollTop = body.current.scrollHeight; }, [tab, mine.length]);
    const r = F.reach(incident, segment, data.segments);
    // Vrais WhatsApp (si le service est branché) : combien sont partis pour ce destinataire, ou pourquoi l'un a échoué.
    const real = (data.whatsapp?.sent || []).filter(x => x.incidentId === incident.id && x.to === tab), sent = real.filter(x => x.status === 'sent').length, failed = real.find(x => x.status === 'failed');
    const contact = {client: [r.names[0] || 'Client de ' + area, r.count > 1 ? 'Envoyé aussi à ' + (r.count - 1) + (r.count > 2 ? ' autres clients' : ' autre client') : area], team: ['Équipe Moov', 'Chaque membre de l’équipe'], tech: [who ? who.name : 'Technicien de garde', who ? who.team : '']}[tab];
    return h('section', {className: 'sf-phone-wrap', 'aria-label': 'Messages envoyés'},
      h('header', {className: 'sf-phone-head'}, h('b', null, 'Messages envoyés'), h('span', null, list.length ? list.length + ' message' + (list.length > 1 ? 's' : '') : 'Aucun pour l’instant')),
      h('div', {className: 'sf-tabs', role: 'tablist'}, tabs.map(([k, label]) => { const n = list.filter(m => m.to === k).length, fresh = Math.max(0, n - (seen.current[k] || 0)); return h('button', {key: k, type: 'button', role: 'tab', 'aria-selected': tab === k, className: tab === k ? 'is-on' : '', onClick: () => setTab(k)}, label, k !== tab && fresh > 0 && h('em', {'aria-label': fresh + ' nouveau' + (fresh > 1 ? 'x' : '')}, fresh)); })),
      h('div', {className: 'sf-phone'},
        h('div', {className: 'sf-phone-bar'}, h('span', {className: 'sf-avatar', 'aria-hidden': true}, contact[0].slice(0, 1)), h('span', null, h('b', null, contact[0]), h('small', null, contact[1])), h('span', {className: 'sf-wa'}, 'WhatsApp')),
        sent > 0 && h('p', {className: 'sf-real', role: 'status'}, icon('M5 12l5 5 9-10', 14), sent > 1 ? sent + ' messages partis aussi sur un vrai téléphone' : 'Parti aussi sur un vrai téléphone'),
        failed && h('p', {className: 'sf-real is-off', role: 'status'}, failed.error),
        h('div', {className: 'sf-thread', ref: body, role: 'log', 'aria-live': 'polite'},
          mine.length ? mine.map(m => m.channel === 'mail' ? h(Mail, {key: m.id, m}) : m.channel === 'app'
            ? h('p', {key: m.id, className: 'sf-note'}, icon('M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8M10 21h4', 14), 'Notification : ' + m.body)
            : h('div', {key: m.id, className: 'sf-msg'}, h('p', null, m.body), h('time', null, F.clock(m.at), ' ✓✓')))
            : h('p', {className: 'sf-empty'}, now < F.agents(incident, segment, data.technicians, now).at(-1).end ? 'Guardian rédige les messages…' : 'Rien pour ce destinataire.'))));
  }

  function Mail({m}) {
    const [open, setOpen] = useState(false);
    return h('article', {className: 'sf-mail' + (open ? ' is-open' : '')},
      h('button', {type: 'button', 'aria-expanded': open, onClick: () => setOpen(!open)}, icon('M3 6h18v12H3zM3 7l9 6 9-6', 18), h('span', null, h('small', null, 'Mail à l’équipe · ' + F.clock(m.at)), h('b', null, m.subject))),
      open && h('dl', null, m.lines.map(([k, v]) => h('div', {key: k}, h('dt', null, k), h('dd', null, v)))));
  }

  // part « next » : seulement l'étape à valider (en haut du panneau) ; part « rest » : les agents et les messages, en dessous.
  function Flow({incident, segment, data, run, busy, part}) {
    const now = useNow(250);
    if (part === 'next') return h(NextStep, {incident, segment, data, now, run, busy});
    return h('div', {className: 'sf'},
      h(Agents, {incident, segment, technicians: data.technicians, now}),
      !part && h(NextStep, {incident, segment, data, now, run, busy}),
      h(Phone, {incident, segment, data, now}));
  }

  root.FGSimFlowView = {Flow};
})(typeof window !== 'undefined' ? window : globalThis);
