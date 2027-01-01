(function(){
  var KEYS=["utm_source","utm_medium","utm_campaign","utm_term","utm_content","gclid","fbclid","msclkid"];
  var ALL=KEYS.concat(["landing_page","referrer"]);
  var SK="lead_source_v1";
  function cut(v,max){ return String(v||"").replace(/[\u0000-\u001f]/g,"").trim().slice(0,max); }
  function load(){ try { return JSON.parse(sessionStorage.getItem(SK) || "null"); } catch(e) { return null; } }
  function save(o){ try { sessionStorage.setItem(SK, JSON.stringify(o)); } catch(e) {} }
  var src=load();
  if(!src || typeof src!=="object"){
    src={};
    try {
      var q=new URLSearchParams(location.search);
      for(var i=0;i<KEYS.length;i++){ var v=q.get(KEYS[i]); if(v) src[KEYS[i]]=cut(v,200); }
    } catch(e) {}
    src.landing_page=cut(location.pathname+location.search,500);
    var ref="";
    try {
      if(document.referrer){
        var r=new URL(document.referrer);
        if(r.hostname!==location.hostname) ref=r.origin+r.pathname;
      }
    } catch(e) { ref=""; }
    src.referrer=cut(ref,500);
    save(src);
  }
  window.__leadSource=src;
  var FORMS="form#lead-form, form#pilotForm, form.quote-form";
  function addFields(form){
    if(!form) return;
    for(var i=0;i<ALL.length;i++){
      var k=ALL[i];
      var el=form.querySelector('input[type=hidden][name="'+k+'"]');
      if(!el){ el=document.createElement("input"); el.type="hidden"; el.name=k; form.appendChild(el); }
      el.value=src[k] || "";
    }
  }
  function addAll(){ var fs=document.querySelectorAll(FORMS); for(var i=0;i<fs.length;i++) addFields(fs[i]); }
  if(document.readyState==="loading") document.addEventListener("DOMContentLoaded", addAll); else addAll();
  document.addEventListener("submit", function(e){ if(e.target && e.target.matches && e.target.matches(FORMS)) addFields(e.target); }, true);
  function merge(body){
    if(typeof body==="string"){
      var t=body.replace(/^\s+/, "");
      if(t.charAt(0)==="{"){ var o=JSON.parse(body); for(var i=0;i<ALL.length;i++){ if(src[ALL[i]]) o[ALL[i]]=src[ALL[i]]; } return JSON.stringify(o); }
      var p=new URLSearchParams(body); for(var j=0;j<ALL.length;j++){ if(src[ALL[j]]) p.set(ALL[j], src[ALL[j]]); } return p.toString();
    }
    if(window.FormData && body instanceof FormData){ for(var m=0;m<ALL.length;m++){ if(src[ALL[m]]) body.set(ALL[m], src[ALL[m]]); } return body; }
    if(window.URLSearchParams && body instanceof URLSearchParams){ for(var n=0;n<ALL.length;n++){ if(src[ALL[n]]) body.set(ALL[n], src[ALL[n]]); } return body; }
    return body;
  }
  function isLead(u){ try { var x=new URL(u, location.href); return x.pathname==="/api/lead" || /(^|\.)workers\.dev$/.test(x.hostname) && x.pathname==="/lead"; } catch(e) { return false; } }
  if(window.fetch){
    var of=window.fetch;
    window.fetch=function(input, init){
      try {
        var u=typeof input==="string" ? input : (input && input.url) || "";
        if(isLead(u)){
          if(init && init.body){ init=Object.assign({}, init); init.body=merge(init.body); }
          else if(input && typeof Request!=="undefined" && input instanceof Request && !init){ /* leave Request objects alone */ }
        }
      } catch(e) {}
      return of.call(this, input, init);
    };
  }
})();
