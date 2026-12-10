/* Apparence choisie par le client : Clair (par défaut), Sombre ou Automatique (suit le téléphone).
   Chargé dans le <head>, avant les feuilles de style, pour poser data-theme sur <html> sans flash.
   Ce fichier ne contient aucune couleur : les règles [data-mode=dark] sont dans design-system.css. */
(function(){
 'use strict';
 var KEY='fg-apparence',CHOICES=['light','dark','auto'];
 function valid(v){return CHOICES.indexOf(v)>=0?v:'light';}
 function read(){try{return valid(localStorage.getItem(KEY));}catch(_){return 'light';}}
 var media=null;try{media=window.matchMedia('(prefers-color-scheme: dark)');}catch(_){}
 // data-theme = le choix (light, dark, auto) ; data-mode = ce qui s'affiche vraiment (light ou dark).
 function mode(v){return v==='dark'||(v==='auto'&&!!(media&&media.matches))?'dark':'light';}
 function apply(v){v=valid(v);try{var r=document.documentElement;r.setAttribute('data-theme',v);r.setAttribute('data-mode',mode(v));}catch(_){}queueBar();return v;}
 // Barre du haut d'Android et des anciens iPhone (balise theme-color) : la couleur du haut de l'écran client,
 // c'est-à-dire la couleur de fond du body posée par nuit.css. Hors espace client, la couleur d'origine revient.
 var bar=null,base=null,last=null,queued=false,pen=null;
 function rgb(c){try{if(!pen){var k=document.createElement('canvas');k.width=k.height=1;pen=k.getContext('2d',{willReadFrequently:true});}pen.clearRect(0,0,1,1);pen.fillStyle=c;pen.fillRect(0,0,1,1);var d=pen.getImageData(0,0,1,1).data;return 'rgb('+d[0]+','+d[1]+','+d[2]+')';}catch(_){return c;}}
 function syncBar(){queued=false;try{
  if(!bar){bar=document.querySelector('meta[name="theme-color"]');if(!bar)return;base=bar.getAttribute('content');}
  var client=document.body&&document.querySelector('.journey[data-espace=client]');
  var c=client?getComputedStyle(document.body).backgroundColor:null;if(c===last)return;last=c;
  bar.setAttribute('content',c?rgb(c):base);}catch(_){}}
 function queueBar(){try{if(queued||!document.body)return;queued=true;(window.requestAnimationFrame||setTimeout)(syncBar);}catch(_){}}
 // Espace Moov : l'écran de chargement reste clair, comme l'espace lui-même.
 try{if(/[?&]portal=moov(&|$)/.test(location.search))document.documentElement.setAttribute('data-portail','moov');}catch(_){}
 function save(v){v=valid(v);try{localStorage.setItem(KEY,v);}catch(_){}return apply(v);}
 window.FGApparence={KEY:KEY,CHOICES:CHOICES,read:read,save:save,apply:apply,mode:mode};
 // Automatique : on suit le téléphone s'il change de mode pendant que l'app est ouverte.
 if(media){var follow=function(){if(read()==='auto')apply('auto');};if(media.addEventListener)media.addEventListener('change',follow);else if(media.addListener)media.addListener(follow);}
 apply(read());
 try{if(window.MutationObserver&&document.addEventListener)document.addEventListener('DOMContentLoaded',function(){new MutationObserver(queueBar).observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['class','data-view']});queueBar();});}catch(_){}
})();
