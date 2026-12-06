/* La maison d'Awa, le soir : le décor de l'en-tête de l'accueil client.
   Un poteau Moov, la fibre qui arrive (une petite lumière orange y circule), la maison aux fenêtres allumées,
   la box au salon et le Wi-Fi qui rayonne. Purement décoratif (aria-hidden) : l'état se lit aussi en texte.
   Le dessin suit l'état de la ligne par la classe de l'en-tête (.ae-ok, .ae-slow, .ae-wait, .ae-down) :
   panne = fenêtres éteintes, fibre grise, voyant rouge. Couleurs dans eclat.css (variables --moov-* seulement). */
(function(){
 'use strict';
 const h=React.createElement;
 const P=(d,c,extra)=>h('path',Object.assign({d,className:c},extra));
 const G=(c,...k)=>h('g',{className:c},...k);
 const stars=[[28,30,1.4],[74,14,1],[120,40,1.2],[168,18,1.6],[206,46,1],[236,12,1.3],[300,26,1.1],[352,48,1.5],[96,72,1],[150,90,1.1],[22,96,1.2]];
 function Maison(){
  return h('svg',{className:'fs-scene',viewBox:'0 0 390 340',preserveAspectRatio:'xMaxYMax meet','aria-hidden':true,focusable:'false'},
   h('defs',null,
    h('radialGradient',{id:'fs-spill',cx:'50%',cy:'50%',r:'50%'},h('stop',{offset:'0',className:'fs-spill-in'}),h('stop',{offset:'1',className:'fs-spill-out'})),
    h('linearGradient',{id:'fs-glass',x1:'0',y1:'0',x2:'0',y2:'1'},h('stop',{offset:'0',className:'fs-glass-top'}),h('stop',{offset:'1',className:'fs-glass-bottom'})),
    h('linearGradient',{id:'fs-wall',x1:'0',y1:'0',x2:'1',y2:'1'},h('stop',{offset:'0',className:'fs-wall-a'}),h('stop',{offset:'1',className:'fs-wall-b'}))),
   G('fs-stars',...stars.map(([x,y,r],i)=>h('circle',{key:i,cx:x,cy:y,r,style:{animationDelay:(i*0.37%3).toFixed(2)+'s'}}))),
   // La lune, à peine
   P('M322 30 A14 14 0 1 0 336 50 A11 11 0 1 1 322 30Z','fs-moon'),
   // Le sol : deux collines douces
   P('M0 214 C 90 196 170 206 240 204 C 300 202 350 196 390 200 V340 H0Z','fs-hill-back'),
   P('M0 226 C 120 214 250 222 390 214 V340 H0Z','fs-hill'),
   // La lumière des fenêtres posée sur le sol
   h('ellipse',{className:'fs-spill',cx:236,cy:214,rx:92,ry:16,fill:'url(#fs-spill)'}),
   // Le poteau Moov et son boîtier
   G('fs-pole',
    P('M371 62 H377 V214 H371Z','fs-pole-shaft'),
    P('M356 70 H392 V75 H356Z','fs-pole-bar'),
    h('rect',{className:'fs-pole-box',x:364,y:118,width:20,height:28,rx:4}),
    h('circle',{className:'fs-pole-led',cx:374,cy:127,r:2.4})),
   // La fibre : un câble gris, et la petite lumière orange qui y court quand tout marche
   P('M362 72 C 352 96 340 112 330 128','fs-cable'),
   P('M362 72 C 352 96 340 112 330 128','fs-pulse',{pathLength:100}),
   // Le palmier
   G('fs-palm',
    P('M150 214 C 152 186 150 160 160 136','fs-palm-trunk'),
    P('M160 136 C 146 126 130 128 120 140 C 136 132 148 134 160 138Z','fs-leaf'),
    P('M160 136 C 170 122 188 120 198 130 C 184 126 172 130 161 139Z','fs-leaf'),
    P('M160 136 C 156 118 162 104 176 98 C 166 110 164 122 162 137Z','fs-leaf'),
    P('M160 137 C 148 140 138 152 138 166 C 146 152 152 146 161 140Z','fs-leaf fs-leaf-dark'),
    P('M160 137 C 174 140 184 152 184 166 C 176 152 170 146 159 140Z','fs-leaf fs-leaf-dark')),
   // La maison : façade, pignon, toit-terrasse
   G('fs-house',
    P('M200 132 L280 158 L280 218 L200 192Z','fs-front'),
    P('M280 158 L346 132 L346 194 L280 218Z','fs-side'),
    P('M196 128 L264 104 L350 130 L282 156Z','fs-roof'),
    P('M196 128 L282 156 L282 161 L196 133Z','fs-roof-edge'),
    P('M282 156 L350 130 L350 135 L282 161Z','fs-roof-edge fs-roof-edge-side'),
    // Grande baie vitrée du salon, allumée
    P('M210 146 L266 164 L266 200 L210 182Z','fs-window',{fill:'url(#fs-glass)'}),
    P('M238 155 V191','fs-mullion'),
    P('M210 146 L266 164 L266 200 L210 182Z','fs-frame'),
    // La box au salon, posée sur un meuble, et son voyant
    P('M244 186 L262 192 L262 196 L244 190Z','fs-shelf'),
    P('M246 177 L258 181 L258 190 L246 186Z','fs-box'),
    h('circle',{className:'fs-led',cx:252,cy:182.5,r:1.6}),
    // Porte et petite fenêtre du côté
    P('M296 172 L314 165 L314 205 L296 212Z','fs-door'),
    P('M324 150 L338 144 L338 162 L324 168Z','fs-window fs-window-small',{fill:'url(#fs-glass)'})),
   // Le Wi-Fi qui rayonne au-dessus du toit
   G('fs-wifi',
    P('M262 92 a8 8 0 0 1 12 0','fs-arc fs-arc-1'),
    P('M256 86 a16 16 0 0 1 24 0','fs-arc fs-arc-2'),
    P('M250 80 a24 24 0 0 1 36 0','fs-arc fs-arc-3')));
 }
 window.FGScene={Maison};
})();
