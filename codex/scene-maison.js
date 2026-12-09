/* La maison d'Awa, le soir : le décor de l'en-tête de l'accueil client (version « Nuit », décembre 2026).
   De droite à gauche : le poteau Moov, le câble de la fibre qui descend jusqu'à la box Wi-Fi posée dehors
   (une petite lumière orange y court), la box qui clignote quand la lumière arrive, puis les ondes du Wi-Fi
   qui partent vers la maison aux fenêtres allumées. Un palmier derrière, la lune et quelques étoiles.
   Purement décoratif (aria-hidden) : l'état se lit aussi en texte.
   Le dessin suit l'état de la ligne par la classe de l'en-tête (.ae-ok, .ae-slow, .ae-wait, .ae-down, .ae-jour) :
   panne = fenêtres éteintes, plus de lumière ni d'ondes, voyants rouges.
   Couleurs et mouvements dans nuit.css (variables --moov-* seulement). */
(function(){
 'use strict';
 const h=React.createElement;
 const P=(d,c,extra)=>h('path',Object.assign({d,className:c},extra));
 const G=(c,...k)=>h('g',{className:c},...k);
 const stars=[[18,22,1.2],[62,8,1],[104,30,1.3],[196,14,1],[8,64,1],[214,48,1.2],[-40,18,1.1],[-96,40,1.3],[-150,12,1]];
 const FIBRE='M233 70 C 222 86 217 102 214 121';
 function Maison(){
  return h('svg',{className:'fs-scene',viewBox:'0 0 260 180',preserveAspectRatio:'xMaxYMax meet','aria-hidden':true,focusable:'false'},
   h('defs',null,
    h('radialGradient',{id:'fs-spill',cx:'50%',cy:'50%',r:'50%'},h('stop',{offset:'0',className:'fs-spill-in'}),h('stop',{offset:'1',className:'fs-spill-out'})),
    h('linearGradient',{id:'fs-glass',x1:'0',y1:'0',x2:'0',y2:'1'},h('stop',{offset:'0',className:'fs-glass-top'}),h('stop',{offset:'1',className:'fs-glass-bottom'}))),
   G('fs-stars',...stars.map(([x,y,r],i)=>h('circle',{key:i,cx:x,cy:y,r,style:{animationDelay:(i*0.7%3.6).toFixed(2)+'s'}}))),
   // La lune, à peine
   P('M150 12 A9 9 0 1 0 159 25 A7 7 0 1 1 150 12Z','fs-moon'),
   // Le sol : deux collines douces qui filent vers la gauche, sous le texte
   P('M-700 150 C -480 140 -200 146 0 150 C 60 136 120 146 170 143 C 210 140 238 136 260 138 V260 H-700Z','fs-hill-back'),
   P('M-700 160 C -400 152 -120 166 0 160 C 90 150 180 156 260 149 V260 H-700Z','fs-hill'),
   // La lumière des fenêtres posée sur le sol
   h('ellipse',{className:'fs-spill',cx:120,cy:149,rx:70,ry:9,fill:'url(#fs-spill)'}),
   // Le palmier, derrière la maison
   h('g',{transform:'translate(0 -12.8) scale(.55)'},
    G('fs-palm',
     P('M150 214 C 152 186 150 160 160 136','fs-palm-trunk'),
     P('M160 136 C 146 126 130 128 120 140 C 136 132 148 134 160 138Z','fs-leaf'),
     P('M160 136 C 170 122 188 120 198 130 C 184 126 172 130 161 139Z','fs-leaf'),
     P('M160 136 C 156 118 162 104 176 98 C 166 110 164 122 162 137Z','fs-leaf'),
     P('M160 137 C 148 140 138 152 138 166 C 146 152 152 146 161 140Z','fs-leaf fs-leaf-dark'),
     P('M160 137 C 174 140 184 152 184 166 C 176 152 170 146 159 140Z','fs-leaf fs-leaf-dark'))),
   // La maison : façade, pignon, toit-terrasse, grande baie allumée
   h('g',{className:'fs-house',transform:'translate(-65.4 4.1) scale(.66)'},
    P('M200 132 L280 158 L280 218 L200 192Z','fs-front'),
    P('M280 158 L346 132 L346 194 L280 218Z','fs-side'),
    P('M196 128 L264 104 L350 130 L282 156Z','fs-roof'),
    P('M196 128 L282 156 L282 161 L196 133Z','fs-roof-edge'),
    P('M282 156 L350 130 L350 135 L282 161Z','fs-roof-edge fs-roof-edge-side'),
    P('M210 146 L266 164 L266 200 L210 182Z','fs-window',{fill:'url(#fs-glass)'}),
    P('M238 155 V191','fs-mullion'),
    P('M210 146 L266 164 L266 200 L210 182Z','fs-frame'),
    P('M296 172 L314 165 L314 205 L296 212Z','fs-door'),
    P('M324 150 L338 144 L338 162 L324 168Z','fs-window fs-window-small',{fill:'url(#fs-glass)'})),
   // Le poteau Moov et son boîtier
   G('fs-pole',
    h('rect',{className:'fs-pole-shaft',x:236,y:14,width:5,height:138,rx:1.5}),
    h('rect',{className:'fs-pole-bar',x:224,y:20,width:29,height:4,rx:1.5}),
    h('rect',{className:'fs-pole-box',x:231.5,y:56,width:14,height:20,rx:3}),
    h('circle',{className:'fs-pole-led',cx:238.5,cy:62,r:1.8})),
   // La fibre : du poteau à la box, et la petite lumière orange qui y court quand tout marche
   P(FIBRE,'fs-cable'),
   P(FIBRE,'fs-pulse',{pathLength:100}),
   // La box Wi-Fi, dehors entre le poteau et la maison : socle, antennes, bande orange, voyants
   G('fs-router',
    P('M180 147 L214 147 L220 143 L186 143Z','fs-router-base'),
    P('M187 122 L185 108 M207 122 L209 108','fs-ant'),
    h('circle',{className:'fs-ant-tip',cx:185,cy:107.5,r:1.8}),h('circle',{className:'fs-ant-tip',cx:209,cy:107.5,r:1.8}),
    P('M182 126 L188 121 L218 121 L212 126Z','fs-router-top'),
    P('M212 126 L218 121 L218 137 L212 142Z','fs-router-side'),
    h('rect',{className:'fs-router-front',x:182,y:126,width:30,height:16,rx:2.5}),
    h('rect',{className:'fs-router-stripe',x:182,y:138.5,width:30,height:3.5,rx:1.5}),
    h('circle',{className:'fs-led',cx:188,cy:132.5,r:1.7}),h('circle',{className:'fs-led fs-led-2',cx:193.5,cy:132.5,r:1.7})),
   // Le Wi-Fi : des ondes qui partent de la box vers la maison
   G('fs-wifi',
    P('M173.6 121.6 A9 9 0 0 0 173.6 134.4','fs-arc fs-arc-1'),
    P('M168 116 A17 17 0 0 0 168 140','fs-arc fs-arc-2'),
    P('M162.3 110.3 A25 25 0 0 0 162.3 145.7','fs-arc fs-arc-3')));
 }
 window.FGScene={Maison};
})();
