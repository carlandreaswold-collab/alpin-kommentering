/* Forside «Neste renn»: det ene rennet som venter nå, med hvem/hva/hvor, FIS' statistikk-ark (Media Stats) for rennet,
   poeng sjekket mot resultatene i basen, og vinklinger. Ark limes/dras inn og huskes i nettleseren (localStorage);
   ark som lå i mappen er bygget inn i neste.js (bygg/neste.py). Logikk som kan testes uten skjerm ligger øverst. */
(function(){
'use strict';
const N = window.ALPIN_NESTE || {kal:[],mstat:{},vink:{}};
const LSK='alpinMstat', LSTAR='alpinForsideStar';
let USER={}, STAR={};
try{ USER=JSON.parse(localStorage.getItem(LSK)||'{}'); }catch(e){}
try{ STAR=JSON.parse(localStorage.getItem(LSTAR)||'{}'); }catch(e){}
const saveUser=()=>localStorage.setItem(LSK,JSON.stringify(USER));
const saveStar=()=>localStorage.setItem(LSTAR,JSON.stringify(STAR));
const E = s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const DN={DH:'utfor',SG:'super-G',GS:'storslalåm',SL:'slalåm',AC:'kombinasjon'};
const DEN={Downhill:'DH','Super G':'SG','Giant Slalom':'GS',Slalom:'SL','Alpine Combined':'AC',Combined:'AC'};
const SEXN={K:'Kvinner',M:'Menn'};
const UKEDAG=['søndag','mandag','tirsdag','onsdag','torsdag','fredag','lørdag'];
const MAANED=['januar','februar','mars','april','mai','juni','juli','august','september','oktober','november','desember'];
const NAT={Switzerland:'SUI',Austria:'AUT',Italy:'ITA',Norway:'NOR',France:'FRA',Germany:'GER',Canada:'CAN',Sweden:'SWE',Slovenia:'SLO',Croatia:'CRO',Slovakia:'SVK',Liechtenstein:'LIE',USA:'USA','Great Britain':'GBR',Finland:'FIN',Albania:'ALB',Brazil:'BRA',Czechia:'CZE',Poland:'POL'};
const translit=s=>String(s||'').toLowerCase().replace(/[øö]/g,'oe').replace(/[äæ]/g,'ae').replace(/ü/g,'ue').replace(/å/g,'aa');
const norm=s=>translit(s).normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,'');
const samePlace=(a,b)=>{ const x=norm(String(a).split(',')[0]), y=norm(String(b).split(',')[0]); return x===y||(Math.min(x.length,y.length)>=5&&(x.startsWith(y)||y.startsWith(x))); };
const ymd=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
const todayOslo=()=>new Date().toLocaleDateString('sv-SE',{timeZone:'Europe/Oslo'});
function datoNo(iso,medUkedag){ const [y,m,d]=iso.split('-').map(Number), dt=new Date(Date.UTC(y,m-1,d)); return (medUkedag?UKEDAG[dt.getUTCDay()]+' ':'')+d+'. '+MAANED[m-1]; }
const kortDato=iso=>iso.slice(8)+'.'+iso.slice(5,7)+'.';

/* ---------- PDF → tekst (egen lesing: pdf.js legger «rd/th» over tallet på egen linje, her festes de til tallet) ---------- */
async function pdfText(buf, firstOnly){
  const pdfjs=await import('./vendor/pdf.min.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc='./vendor/pdf.worker.min.mjs';
  const doc=await pdfjs.getDocument({data:new Uint8Array(buf),isEvalSupported:false,disableFontFace:true,useSystemFonts:false}).promise;
  const pages=[], n=firstOnly?1:doc.numPages, ORD=/^\s*(st|nd|rd|th)\s*$/;
  for(let p=1;p<=n;p++){
    const tc=await (await doc.getPage(p)).getTextContent();
    const all=tc.items.filter(i=>i.str&&i.str.trim()).map(i=>({s:i.str,x:i.transform[4],y:i.transform[5],w:i.width||0}));
    const sup=all.filter(i=>ORD.test(i.s)), it=all.filter(i=>!ORD.test(i.s));
    for(const s of sup){
      let best=null,bd=1e9;
      for(const r of it){ const d=Math.abs((r.x+r.w)-s.x); if(r.y<s.y && s.y-r.y<14 && d<bd){ bd=d; best=r; } }
      if(best && bd<4 && /\d\s*$/.test(best.s)) best.s=best.s.replace(/\s*$/,'')+s.s.trim()+' ';
      else it.push({s:s.s,x:s.x,y:s.y-4,w:s.w});
    }
    it.sort((a,b)=>b.y-a.y||a.x-b.x);
    const lines=[]; let cur=null;
    for(const i of it){ if(!cur||Math.abs(i.y-cur.y)>2.5){ cur={y:i.y,items:[]}; lines.push(cur); } cur.items.push(i); }
    pages.push(lines.map(l=>{ l.items.sort((a,b)=>a.x-b.x); let t='',end=null;
      for(const i of l.items){ t+=(end!==null&&i.x-end>1?' ':'')+i.s; end=i.x+i.w; }
      return t.replace(/\s+/g,' ').trim(); }).join('\n'));
  }
  return pages.join('\n');
}
const isMstat=t=>/MEDIA STATS/.test(t)&&/Stat Sheet/i.test(t);

/* ---------- Tolk arket: seksjoner og nummererte poeng ---------- */
const SECHEAD=/^(Last Season \(\d{4}\/\d{2}\) Key Stats|Potential Milestones|Others to Watch|Around the Nations|Notable [Ss]tarts|[\p{Lu}][\p{L}'’.\- ()]{1,50} [Ss]tats)$/u;
const SECNO={'Last Season':'Forrige sesong','Potential Milestones':'Mulige milepæler','Others to Watch':'Andre å følge med på','Around the Nations':'Nasjonene','Notable Starts':'Merkverdige start'};
function parseMstat(text,file){
  const raw=text.replace(/\r/g,'').split('\n').map(l=>l.replace(/\s+/g,' ').trim()).filter(Boolean);
  let gen=null; const lines=[];
  for(const l of raw){ const g=l.match(/Generated \w{3}, (\d{1,2} \w{3} \d{4} \d\d:\d\d)/); if(g) gen=g[1]; if(/^FIS [–-] International Ski and Snowboard Federation/.test(l)) continue; lines.push(l); }
  const sexL=lines.find(l=>/Alpine Skiing ·/.test(l))||'', sex=/Women/i.test(sexL)?'K':'M';
  const pl=lines.map(l=>l.match(/^(.+?) \((\w{3})\) · (.+)$/)).find(Boolean);
  const ti=lines.findIndex(l=>/^Audi FIS Alpine Skiing World Cup/.test(l));
  let title='', start=lines.length;
  if(ti>=0) for(let i=ti;i<lines.length;i++){ title+=(title?' ':'')+lines[i]; if(/Stat\s+Sheet/i.test(title)){ start=i+1; break; } }
  title=title.replace(/\s*Stat\s+Sheet\s*$/i,'');
  const dm=title.match(/(Super G|Downhill|Giant Slalom|Slalom|Alpine Combined|Combined)/);
  const sections=[]; let sec=null, pt=null, exp=1;
  for(let i=start;i<lines.length;i++){
    const l=lines[i];
    if(!/^\d/.test(l)&&SECHEAD.test(l)){ sec={name:l,points:[]}; sections.push(sec); pt=null; exp=1; continue; }
    if(!sec) continue;
    const m=l.match(/^(\d{1,2}) (\S.*)$/);
    if(m&&+m[1]===exp){ pt={n:exp,t:m[2]}; sec.points.push(pt); exp++; continue; }
    if(pt) pt.t+=(/-$/.test(pt.t)?'':' ')+l;
  }
  const fm=String(file||'').match(/(\d{4})AL(\d{4})MSTAT/i);
  return {file:file||'', season:fm?fm[1]:null, codex:fm?fm[2]:null, sex, disc:dm?DEN[dm[1]]:null, place:pl?pl[1]:'', nat:pl?pl[2]:'', window:pl?pl[3]:'', title, generated:gen, sections,
          n:sections.reduce((s,x)=>s+x.points.length,0)};
}
const secLabel=n=>{ for(const k of Object.keys(SECNO)) if(n.startsWith(k)) return SECNO[k]+(k==='Last Season'?' ('+(n.match(/\((\d{4}\/\d{2})\)/)||[])[1]+')':''); return n.replace(/ stats$/i,'')+': sted og historikk'; };

/* ---------- Kalender og «renn som venter» ---------- */
const KAL=(N.kal||[]).slice();
const kalBy=Object.fromEntries(KAL.map(r=>[r.id,r]));
const hasRes=r=>((typeof D!=='undefined'&&D.wc&&D.wc.races)||[]).some(x=>String(x.id)===String(r.id)&&x.res&&x.res.length);
function waiting(today){
  today=today||todayOslo();
  return KAL.filter(r=>!r.avlyst&&r.date>=today&&!hasRes(r)).sort((a,b)=>a.date.localeCompare(b.date)||(a.time||'').localeCompare(b.time||'')||a.codex.localeCompare(b.codex));
}
function raceOfSheet(sh,taken){
  if(sh.codex){ const k=KAL.find(r=>r.codex===sh.codex&&r.sex===sh.sex&&(!sh.season||true)); if(k) return k; }
  const c=KAL.filter(r=>r.sex===sh.sex&&r.disc===sh.disc&&samePlace(r.place,sh.place)&&!r.avlyst).sort((a,b)=>a.date.localeCompare(b.date));
  return c.find(r=>!(taken||{})[r.id])||c[0]||null;
}

/* ---------- Ark: innebygde (neste.js) + limt/dratt inn (localStorage) ---------- */
let _sheets=null;
function allSheets(){
  if(_sheets) return _sheets;
  const out={}, taken={};
  const put=(file,text,kind,saved)=>{ const sh=parseMstat(text,file); const r=raceOfSheet(sh,taken); if(!r) return null; taken[r.id]=1; sh.race=r; sh.kind=kind; sh.saved=saved||null; sh.text=text; out[r.id]=sh; return sh; };
  for(const [f,t] of Object.entries(N.mstat||{})) put(f,t,'innebygd');
  for(const [id,u] of Object.entries(USER)){ const sh=put(u.file,u.text,'lagret',u.saved); if(sh&&sh.race.id!==id){ /* ny kobling vinner */ } }
  return _sheets=out;
}
function addSheet(file,text){
  const sh=parseMstat(text,file);
  if(!sh.n) return {ok:false,feil:'Fant ingen poeng i arket.'};
  const r=raceOfSheet(sh,{}); if(!r) return {ok:false,feil:'Fant ikke rennet i kalenderen ('+SEXN[sh.sex]+', '+sh.disc+', '+sh.place+'). Kjør bygg/neste.py på nytt.'};
  USER[r.id]={file:file||'',text,saved:new Date().toISOString()}; saveUser(); _sheets=null;
  return {ok:true,race:r,n:sh.n};
}
async function takeMstat(files){   // fjerner statistikk-ark fra filene og lagrer dem; returnerer det som ikke er ark
  const rest=[], got=[];
  for(const f of files){
    try{
      const buf=await f.arrayBuffer();
      const isPdf=new TextDecoder().decode(new Uint8Array(buf,0,5))==='%PDF-';
      if(isPdf&&(/MSTAT/i.test(f.name)||isMstat(await pdfText(buf,true)))){ const r=addSheet(f.name,await pdfText(buf)); got.push({name:f.name,...r}); continue; }
    }catch(e){ got.push({name:f.name,ok:false,feil:String(e&&e.message||e)}); continue; }
    rest.push(f);
  }
  return {rest,got};
}

/* ---------- Oppslag i basen ---------- */
function wcRaces(){ return (typeof D!=='undefined'&&D.wc&&D.wc.races)||[]; }
let _nm=null;
function nameIndex(){
  if(_nm) return _nm; _nm=new Map();
  for(const a of D.athletes){ const k=a.sex+'|'+norm(String(a.name).split(/\s+/).sort().join(' ')); if(!_nm.has(k)||(_nm.get(k).gjest&&!a.gjest)) _nm.set(k,a); }
  return _nm;
}
const key=(sex,nm)=>sex+'|'+norm(nm.split(/\s+/).filter(Boolean).sort().join(' '));
function findCard(sex,name,nat){
  const parts=name.split(/\s+/);
  for(let i=0;i<Math.max(1,parts.length-1);i++){ const nm=parts.slice(i).join(' ');
    const a=nameIndex().get(key(sex,nm))||nameIndex().get(key(sex==='K'?'M':'K',nm)); if(a&&(!nat||!a.land||a.land===nat)) return {a,nm}; }
  return null;
}
const PART='(?:von|van|de|di|da|del|dal|la|le|der|den|du|dos)', CAP="[\\p{Lu}][\\p{L}'’.\\-]*";
const MENTION=new RegExp('((?:'+CAP+'|'+PART+')(?: (?:'+CAP+'|'+PART+')){0,4}) \\(([A-Z]{3})(?:/[^)]*)?\\)','gu');
function mentions(text,sex){   // [{name,nat,a}] i rekkefølge
  const out=[]; let m; MENTION.lastIndex=0;
  while((m=MENTION.exec(text))){ const c=findCard(sex,m[1],m[2]); out.push({raw:m[1],nat:m[2],a:c&&c.a,nm:c?c.nm:m[1]}); }
  return out;
}
const placeOf=(r,fid)=>{ const x=r.res.find(y=>String(y[0])===String(fid)); return x?x[1]:null; };
const winnerOf=r=>{ const x=r.res.find(y=>y[1]===1); return x?fidToAthSafe(x[0]):null; };
const fidToAthSafe=fid=>(typeof fidToAth!=='undefined'&&fidToAth[fid])||null;
const podiumOf=r=>[1,2,3].map(p=>{ const x=r.res.find(y=>y[1]===p); return x?fidToAthSafe(x[0]):null; });
const nm=a=>a?a.name:'?';

/* ---------- Sjekker mot basen ---------- */
function racesBetween(sh){   // samme disiplin, fra arrangementets start til rett før dette rennet
  const r=sh.race; return wcRaces().filter(x=>x.sex===r.sex&&x.disc===r.disc&&x.date>=r.evstart&&x.date<r.date).sort((a,b)=>a.date.localeCompare(b.date));
}
function checkStale(sh,txt,ment){
  const B=racesBetween(sh); if(!B.length) return null;
  const notes=[]; const seen=new Set();
  for(const m of ment){ if(!m.a||!m.a.fid||seen.has(m.a.id)) continue; seen.add(m.a.id);
    for(const x of B){ const p=placeOf(x,m.a.fid); if(p!=null) notes.push(`${m.a.name} kjørte ${DN[x.disc]} i ${x.place} ${kortDato(x.date)}: ${typeof p==='number'?p+'. plass':p}`); } }
  const nats=new Set(ment.map(m=>m.nat)); for(const [w,c] of Object.entries(NAT)) if(new RegExp('\\b'+w+'\\b').test(txt)) nats.add(c);
  for(const x of B){ const pod=podiumOf(x); const hit=[...nats].filter(c=>pod.some(a=>a&&a.land===c)); if(hit.length) notes.push(`${hit.join('/')} på pallen i ${DN[x.disc]} ${x.place} ${kortDato(x.date)} (${pod.map(nm).join(', ')})`); }
  return notes.length?{s:'old',t:'Kan være utdatert: '+[...new Set(notes)].join('; ')+'. Tallet i arket gjelder før dette.'}:null;
}
function cupRow(sex,season,disc,a){ if(!a||!a.fid) return null; const c=cupCalc(sex,season).T[disc]; return c&&c.by.get(a.fid)||null; }
function finalePts(sex,ssn,disc,a,diff){   // er differansen akkurat poengene fra siste renn i sesongen (finalen)?
  const R=wcRaces().filter(x=>x.sex===sex&&x.disc===disc&&x.season===ssn).sort((p,q)=>p.date.localeCompare(q.date)); const f=R[R.length-1]; if(!f||!a.fid) return null;
  const v=placeOf(f,a.fid); return typeof v==='number'&&v<=30&&PTS[v-1]===diff?`${v}. plass i siste ${DN[disc]}-renn (${f.place} ${kortDato(f.date)}${f.date.slice(0,4)})`:null; }
function checkCup(sh,txt,ment){   // «won his 3rd Downhill Crystal Globe, scoring 706 points … runner-up … (SUI/Head, 515) … 3rd place with 441 points»
  const g=txt.match(/(Downhill|Super G|Giant Slalom|Slalom) Crystal Globe, scoring (\d+) points/); if(!g) return null;
  const disc=DEN[g[1]], season=String((sh.sections.find(s=>/^Last Season/.test(s.name))||{}).name||'').match(/\((\d{4})\/(\d{2})\)/);
  if(!season) return null; const ssn=season[1].slice(2)+'/'+season[2];
  const claims=[]; const w=ment[0]; if(w) claims.push([w,+g[2]]);
  const ru=txt.match(/runner-up was (.+?) \(([A-Z]{3})\/[^,)]*, (\d+)\)/); if(ru){ const c=findCard(sh.sex,ru[1],ru[2]); if(c) claims.push([{a:c.a},+ru[3]]); }
  const th=txt.match(/(?:\. |^)(.+?) \(([A-Z]{3})\/[^)]*\) finished in 3rd place with (\d+) points/); if(th){ const c=findCard(sh.sex,th[1],th[2]); if(c) claims.push([{a:c.a},+th[3]]); }
  const rep=[]; let bad=0, expl=0;
  for(const [m,p] of claims){ const row=cupRow(sh.sex,ssn,disc,m.a); const nmv=m.a?m.a.name:'?'; if(!row){ rep.push(`${nmv}: ingen poeng i basen`); bad++; } else if(row.pts===p) rep.push(`${nmv} ${p}`); else { const ex=finalePts(sh.sex,ssn,disc,m.a,row.pts-p); if(ex){ rep.push(`${nmv}: arket ${p}, basen ${row.pts} (differansen ${row.pts-p} er ${ex})`); expl++; } else { rep.push(`${nmv}: arket ${p}, basen ${row.pts}`); bad++; } } }
  return bad?{s:'bad',t:`Cupstilling ${ssn} ${DN[disc]} avviker: ${rep.join('; ')}.`}:expl?{s:'note',t:`Cupstilling ${ssn} ${DN[disc]}, små avvik som er forklart: ${rep.join('; ')}. Arket teller ikke finalerennets poeng for disse.`}:{s:'ok',t:`Stemmer med basens cupstilling ${ssn} ${DN[disc]}: ${rep.join(', ')}.`};
}
function checkVenue(sh,txt,ment){   // fjorårets pall på stedet
  let m=txt.match(/The (\d{4})\/(\d{2}) World Cup (Downhill|Super G|Giant Slalom|Slalom) in (.+?) saw a win from/);
  let disc,place,ssn;
  if(m){ disc=DEN[m[3]]; place=m[4]; ssn=m[1].slice(2)+'/'+m[2]; }
  else { m=txt.match(/won the (.+?) (Downhill|Super G|Giant Slalom|Slalom) last season ahead of/); if(!m) return null; disc=DEN[m[2]]; place=m[1]; const lr=(sh.sections.find(s=>/^Last Season/.test(s.name))||{}).name||''; const s2=lr.match(/\((\d{4})\/(\d{2})\)/); ssn=s2?s2[1].slice(2)+'/'+s2[2]:'25/26'; }
  const r=wcRaces().find(x=>x.sex===sh.sex&&x.disc===disc&&x.season===ssn&&samePlace(x.place,place)); if(!r) return {s:'bad',t:`Fant ikke ${DN[disc]} i ${place} ${ssn} i basen.`};
  const base=podiumOf(r), claim=ment.slice(0,3).map(x=>x.a);
  const ok=claim.every((a,i)=>a&&base[i]&&a.id===base[i].id);
  return ok?{s:'ok',t:`Stemmer med basen (${DN[disc]} ${place} ${kortDato(r.date)}${r.date.slice(0,4)}): ${base.map((a,i)=>(i+1)+'. '+nm(a)).join(', ')}.`}
           :{s:'bad',t:`Avviker fra basen (${DN[disc]} ${place} ${kortDato(r.date)}${r.date.slice(0,4)}): basen har ${base.map((a,i)=>(i+1)+'. '+nm(a)).join(', ')}; arket nevner ${claim.map(a=>a?a.name:'?').join(', ')}.`};
}
function checkDrought(sh,txt,ment){   // «hasn't had a World Cup Downhill win for 24 races since X's victory in Val Gardena in December 2023»
  const m=txt.match(/hasn.t had a World Cup (Downhill|Super G|Giant Slalom|Slalom) win for (\d+) races since (.+?) \(([A-Z]{3})[^)]*\)['’]s victory in (.+?) in (\w+) (\d{4})/); if(!m) return null;
  const disc=DEN[m[1]], mo=['January','February','March','April','May','June','July','August','September','October','November','December'].indexOf(m[6])+1;
  const R=wcRaces().filter(x=>x.sex===sh.sex&&x.disc===disc).sort((a,b)=>a.date.localeCompare(b.date));
  const win=R.find(x=>samePlace(x.place,m[5])&&+x.date.slice(0,4)===+m[7]&&+x.date.slice(5,7)===mo&&winnerOf(x)&&norm(winnerOf(x).name).includes(norm(m[3].split(' ').pop())));
  if(!win) return {s:'bad',t:`Fant ikke seieren (${m[3]}, ${m[5]} ${m[6]} ${m[7]}) i basen.`};
  const after=R.filter(x=>x.date>win.date&&x.date<sh.race.date&&!x.avlyst);
  const wins=after.filter(x=>{ const w=winnerOf(x); return w&&w.land===m[4]; });
  if(wins.length) return {s:'bad',t:`Basen har ny seier for ${m[4]} etter dette: ${wins.map(x=>x.place+' '+kortDato(x.date)).join(', ')}.`};
  return after.length===+m[2]?{s:'ok',t:`Stemmer: ${after.length} ${DN[disc]}-renn siden ${win.place} ${kortDato(win.date)}${win.date.slice(0,4)}, ingen seier for ${m[4]}.`}
    :{s:'bad',t:`Arket sier ${m[2]} renn; basen har ${after.length} ${DN[disc]}-renn siden ${win.place} ${kortDato(win.date)}${win.date.slice(0,4)} (ingen seier for ${m[4]}).`};
}
function checkFinale(sh,txt,ment){   // «Odermatt’s 19th place in the 2025/26 season finale in Kvitfjell …»: er finalen der arket sier?
  const m=txt.match(/(\d{1,2})(?:st|nd|rd|th) place in the (\d{4})\/(\d{2}) season finale in ([\p{Lu}][\p{L} .'’-]*?) (?:ended|was|saw|made|came|which)/u); if(!m) return null;
  const ssn=m[2].slice(2)+'/'+m[3], disc=sh.race.disc;
  const R=wcRaces().filter(x=>x.sex===sh.sex&&x.disc===disc&&x.season===ssn).sort((p,q)=>p.date.localeCompare(q.date)), f=R[R.length-1]; if(!f) return null;
  const a=ment[0]&&ment[0].a, v=a&&a.fid?placeOf(f,a.fid):null, same=samePlace(f.place,m[4]);
  return same?{s:'ok',t:`Finalen stemmer: siste ${DN[disc]}-renn ${ssn} var i ${f.place} ${kortDato(f.date)}${f.date.slice(0,4)}.`}
    :{s:'bad',t:`Arket sier finalen var i ${m[4]}, men basens siste ${DN[disc]}-renn ${ssn} er ${f.place} ${kortDato(f.date)}${f.date.slice(0,4)}${a&&v!=null?` (${a.name}: ${typeof v==='number'?v+'. plass':v})`:''}${a&&v===+m[1]?' – plassen stemmer, stedet ikke':''}. Sjekk mot FIS.`};
}
function checkPoint(sh,p){
  const ment=mentions(p.t,sh.sex), out=[];
  for(const f of [checkCup,checkFinale,checkVenue,checkDrought]){ try{ const r=f(sh,p.t,ment); if(r) out.push(r); }catch(e){ out.push({s:'bad',t:'Sjekken feilet: '+e.message}); } }
  try{ const r=checkStale(sh,p.t,ment); if(r) out.push(r); }catch(e){}
  return {ment,checks:out,base:baseLine(sh,ment)};
}
function baseLine(sh,ment){   // hva basen (2009/10→) sier om de nevnte utøverne i denne disiplinen, til å sammenligne med tallene i arket
  const seen=new Set(), out=[];
  for(const m of ment){ if(!m.a||!m.a.fid||seen.has(m.a.id)||out.length>=3) continue; seen.add(m.a.id);
    const rs=(wcBy[m.a.fid]||[]).filter(x=>x.disc===sh.race.disc&&x.date<sh.race.date&&!x.prelim); if(!rs.length) continue;
    const w=rs.filter(x=>x.v===1).length, p=rs.filter(x=>typeof x.v==='number'&&x.v<=3).length;
    out.push(`${m.a.name}: ${w} seire, ${p} pall, ${rs.filter(x=>x.v!=='DNS').length} start (uten DNS) i ${DN[sh.race.disc]}`); }
  return out.length?'Basen (2009/10→, før dette rennet): '+out.join(' · '):''; }
function checkSheet(sh){
  const res={}; let ok=0,bad=0,old=0,none=0;
  for(const s of sh.sections) for(const p of s.points){ const c=checkPoint(sh,p); res[s.name+'#'+p.n]=c;
    const st=c.checks.map(x=>x.s); if(st.includes('bad')) bad++; else if(st.includes('old')) old++; else if(st.includes('ok')||st.includes('note')) ok++; else none++; }
  return {res,ok,bad,old,none};
}

/* ---------- Fakta fra basen om rennet (regnes live; samme data som resten av appen) ---------- */
const lbl=r=>`${DN[r.disc]} ${r.place} ${kortDato(r.date)}${r.date.slice(0,4)}`;
function podText(r){ return podiumOf(r).map((a,i)=>(i+1)+'. '+(a?`<a class="mnm" data-id="${E(a.id)}">${E(a.name)}</a> <small>${E(a.land||'')}</small>`:'?')).join(' · '); }
function facts(R){
  const ssn=seasonOf(R.date), prev=(([a,b])=>String(+a-1).padStart(2,'0')+'/'+String(+b-1).padStart(2,'0'))(ssn.split('/'));
  const dd=new Date(R.date+'T12:00:00'); dd.setDate(dd.getDate()-1); const prevDay=ymd(dd);   // faktaene regnes som de sto dagen før rennet
  const out=[], all=wcRaces(), cup=(sx,s)=>s===ssn?cupCalc(sx,s,null,prevDay):cupCalc(sx,s);
  const ev=KAL.filter(r=>r.event===R.event&&!r.avlyst).sort((a,b)=>a.date.localeCompare(b.date)||a.codex.localeCompare(b.codex));
  out.push(['Program',ev.map(r=>`${r.id===R.id?'<b>':''}${UKEDAG[new Date(r.date+'T12:00:00').getDay()].slice(0,3)}. ${+r.date.slice(8)}.${+r.date.slice(5,7)}. ${SEXN[r.sex].toLowerCase()} ${DN[r.disc]}${r.id===R.id?'</b>':''}`).join(' · ')+' (FIS-kalenderen)']);
  const gone=all.filter(x=>x.sex===R.sex&&x.disc===R.disc&&x.season===ssn&&x.date<R.date);
  const T=cup(R.sex,ssn).T[R.disc]; const top=T&&T.rows.slice(0,5);
  out.push([`Sesongen i ${DN[R.disc]} (${SEXN[R.sex].toLowerCase()})`, gone.length
    ? `${gone.length} ${DN[R.disc]}-renn kjørt i ${ssn}. Cup: ${top.map(o=>{ const a=fidToAthSafe(o.fid); return `${o.rank}. <a class="mnm" data-id="${E(a?a.id:'')}">${E(nm(a))}</a> ${o.pts}`; }).join(' · ')}`
    : `Ingen ${DN[R.disc]}-renn for ${SEXN[R.sex].toLowerCase()} kjørt i ${ssn} ennå: dette er sesongens første ${DN[R.disc]}.`]);
  const sp=all.filter(x=>x.sex===R.sex&&x.season===ssn&&x.date<R.date).sort((a,b)=>b.date.localeCompare(a.date))[0];
  if(sp) out.push(['Sist kjørt (samme kjønn)',`${E(lbl(sp))}: ${podText(sp)}`]);
  const Tp=cup(R.sex,prev).T[R.disc]; if(Tp&&Tp.rows.length) out.push([`Fjorårets ${DN[R.disc]}-cup (${prev})`,Tp.rows.slice(0,3).map(o=>{ const a=fidToAthSafe(o.fid); return `${o.rank}. <a class="mnm" data-id="${E(a?a.id:'')}">${E(nm(a))}</a> ${o.pts}`; }).join(' · ')]);
  const here=all.filter(x=>x.sex===R.sex&&x.disc===R.disc&&samePlace(x.place,R.place)&&x.date<R.date).sort((a,b)=>b.date.localeCompare(a.date));
  out.push([`${R.place}: tidligere ${DN[R.disc]} (${SEXN[R.sex].toLowerCase()})`, here.length?`<small>(basen dekker 2009/10→, ${here.length} renn)</small><br>`+here.slice(0,3).map(x=>`${E(lbl(x))}: ${podText(x)}`).join('<br>'):`Ingen i basen (2009/10→).`]);
  const nyl=all.filter(x=>x.sex!==R.sex&&samePlace(x.place,R.place)&&x.date<R.date&&x.date>=R.evstart.slice(0,8)+'01'&&x.season===ssn).sort((a,b)=>a.date.localeCompare(b.date));
  if(nyl.length) out.push([`Samme bakke nylig (${SEXN[R.sex==='K'?'M':'K'].toLowerCase()})`,nyl.map(x=>`${E(lbl(x))}: ${podText(x)}`).join('<br>')]);
  // norske
  const nor=D.athletes.filter(a=>a.sex===R.sex&&a.land==='NOR'&&a.fid&&wcBy[a.fid]);
  const rows=nor.map(a=>{ const rs=wcBy[a.fid].filter(x=>x.disc===R.disc&&x.date<R.date&&(x.season===ssn||x.season===prev)).sort((p,q)=>p.date.localeCompare(q.date)); return {a,rs}; }).filter(o=>o.rs.length).sort((p,q)=>q.rs.length-p.rs.length);
  if(rows.length) out.push([`Norske i ${DN[R.disc]} (${prev}–${ssn})`,rows.slice(0,6).map(o=>`<a class="mnm" data-id="${E(o.a.id)}">${E(o.a.name)}</a> <small>siste ${Math.min(5,o.rs.length)}: ${o.rs.slice(-5).map(x=>(typeof x.v==='number'?x.v+'.':x.v)+' '+E(String(x.race))).join(', ')}${(()=>{ const b=o.rs.filter(x=>typeof x.v==='number').sort((p,q)=>p.v-q.v||q.date.localeCompare(p.date))[0]; return b?'. Beste: '+b.v+'. '+E(String(b.race))+' '+kortDato(b.date)+b.date.slice(0,4):''; })()}</small>`).join('<br>')]);
  else out.push([`Norske i ${DN[R.disc]}`,`Ingen norske ${SEXN[R.sex].toLowerCase()} med ${DN[R.disc]}-resultat i ${prev}–${ssn} i basen.`]);
  return out;
}

/* ---------- Visning ---------- */
const BADGE={ok:['✔','Stemmer med basen','ok'],bad:['⚠','Avviker fra basen','bad'],old:['⏳','Kan være utdatert','old'],note:['ℹ','Forklart avvik','note']};
function pointHtml(sh,s,p,ck,rid){
  const k=rid+'|'+s.name+'|'+p.n, star=!!STAR[k];
  const b=ck.checks.map(c=>`<div class="fchk ${c.s}"><span class="fb">${BADGE[c.s][0]} ${BADGE[c.s][1]}</span> ${E(c.t)}</div>`).join('');
  const chips=ck.ment.filter(m=>m.a).filter((m,i,a)=>a.findIndex(x=>x.a.id===m.a.id)===i).map(m=>`<a class="mnm" data-id="${E(m.a.id)}">${E(m.a.name)}</a>`).join(' ');
  return `<li class="fpt ${star?'star':''}"><div class="ftx">${E(p.t)}</div>${b}${ck.base?`<div class="fbas">${E(ck.base)}</div>`:''}${chips?`<div class="fcr">${chips}</div>`:''}
    <div class="fact"><button data-fcopy="${E(k)}" title="Kopierer punktet">kopier</button> <button data-fstar="${E(k)}" title="Merk at du bruker dette">${star?'★ bruker':'☆ bruker'}</button></div></li>`;
}
function sheetHtml(sh){
  const C=checkSheet(sh), rid=sh.race.id;
  const sum=`<div class="fsum"><b>${sh.n} punkter</b> · ✔ ${C.ok} stemmer med basen · ⚠ ${C.bad} avviker · ⏳ ${C.old} kan være utdatert · ${C.none} ikke sjekket mot basen (gjelder f.eks. rekorder før 2009/10, aldre og rangeringer over tid)</div>`;
  return sum+sh.sections.map(s=>`<div class="fsec"><h4>${E(secLabel(s.name))}</h4><ol class="fpts">${s.points.map(p=>pointHtml(sh,s,p,C.res[s.name+'#'+p.n],rid)).join('')}</ol></div>`).join('')
   +`<div class="note">Arkfil: ${E(sh.file||'(ukjent)')} · ${sh.kind==='lagret'?'lagt inn av deg'+(sh.saved?' '+E(sh.saved.slice(0,16).replace('T',' ')):''):'fulgte med mappen'} · «Generated» i arket (${E(sh.generated||'?')}) er nedlastingstidspunktet, ikke datagrunnlaget. Datagrunnlaget er fra før ${E(datoNo(sh.race.evstart))}.${sh.kind==='lagret'?` <button data-fdel="${E(rid)}">Fjern dette arket</button>`:''}</div>`;
}
function vinkHtml(R){
  const V=[...(N.vink['race:'+R.id]||[]),...(N.vink['event:'+R.event]||[])].filter(v=>!v.disc||v.disc===R.disc); if(!V.length) return '';
  return `<div class="card"><h3 style="margin:0 0 6px">Vinklinger og poeng (forslag)</h3><p class="note">Skrevet av Claude ut fra det som ligger i basen og Alpin Monitor. Tall er regnet fra basen 8.12.2026 (ikke uavhengig kontrollert mot FIS); merket viser kilden. Sjekk og vurder selv hva som passer.</p>
    <ul class="fvk">${V.map((v,i)=>{ const k=R.id+'|vink|'+(v.id||i); const star=!!STAR[k]; return `<li class="${star?'star':''}"><span class="ftag ${E(v.tag||'')}">${E(v.tag||'Poeng')}</span> ${E(v.tekst)} <small class="note">[${E(v.kilde||'')}]</small> <span class="fact"><button data-fcopy="${E(k)}">kopier</button> <button data-fstar="${E(k)}">${star?'★ bruker':'☆ bruker'}</button></span></li>`; }).join('')}</ul></div>`;
}
function css(){ if(document.getElementById('fscss')) return; const s=document.createElement('style'); s.id='fscss'; s.textContent=`
.fs h2{margin:0 0 2px}.fs .hdr{display:flex;gap:10px;flex-wrap:wrap;align-items:baseline}.fs .when{color:var(--gul);font-weight:700}
.fs .grid{display:grid;grid-template-columns:230px 1fr;gap:6px 14px;margin-top:10px}.fs .grid .k{color:var(--mut)}
.fs .card{margin-bottom:14px}.fsec h4{margin:14px 0 6px;color:var(--gul)}.fpts,.fvk{padding-left:0;list-style:none;margin:0}
.fpt,.fvk li{padding:8px 10px;margin:6px 0;border:1px solid var(--line);border-radius:8px;background:var(--panel2)}.fpt.star,.fvk li.star{border-color:var(--gul);background:rgba(255,213,79,.08)}
.fchk{font-size:12.5px;margin-top:4px;padding:4px 8px;border-radius:5px}.fchk.ok{background:rgba(102,217,138,.12)}.fchk.bad{background:rgba(255,107,107,.16)}.fchk.old{background:rgba(255,213,79,.14)}.fchk.note{background:rgba(120,170,255,.14)}.fbas{font-size:12px;color:var(--mut);margin-top:3px}
.fchk .fb{font-weight:700}.fcr{margin-top:4px;font-size:12.5px}.fcr a{margin-right:8px}.fact{margin-top:4px;font-size:12px}.fact button{background:var(--panel);color:var(--tx);border:1px solid var(--line);border-radius:6px;padding:1px 8px;cursor:pointer;font-size:12px}
.fsum{margin:6px 0 10px;padding:6px 10px;border-radius:6px;background:var(--panel2)}.ftag{display:inline-block;font-size:11px;font-weight:700;border-radius:10px;padding:1px 8px;background:var(--acc);color:#04202e;margin-right:4px}
.ftag.Kuriosa{background:#c792ea}.ftag.Tall{background:#7fdbca}.ftag.Norge{background:#ff8b8b}
.fdrop{border:2px dashed var(--line);border-radius:10px;padding:14px;margin:10px 0;text-align:center}.fdrop button{background:var(--acc);color:#04202e;border:0;border-radius:8px;padding:6px 12px;font:inherit;font-weight:600;cursor:pointer}
.fs textarea{width:100%;min-height:90px;background:var(--panel2);color:var(--tx);border:1px solid var(--line);border-radius:8px;padding:8px;font:inherit}
.fs details{margin:8px 0}.fs summary{cursor:pointer;padding:4px 0}`; document.head.appendChild(s); }

const ymdMinus=iso=>{ const d=new Date(iso+'T12:00:00'); d.setDate(d.getDate()-1); return ymd(d); };
function resultHtml(R){ const r=wcRaces().find(x=>String(x.id)===String(R.id)); if(!r) return '';
  return `<div class="grid" style="margin-top:10px;border-top:1px solid var(--line);padding-top:8px"><div class="k">Slik gikk det</div><div>${podText(r)} · <a data-goto="${E(r.id)}" style="cursor:pointer;text-decoration:underline">hele resultatlisten</a></div></div>`; }
function selector(R,next,sheets){   // rullgardin: velg et annet renn og se hva som sto da (ark, notater og vinklinger ligger igjen per renn)
  const notes=id=>!!localStorage.getItem('alpinForsideNote:'+id);
  const opt=r=>`<option value="${E(r.id)}" ${R&&r.id===R.id?'selected':''}>${E(kortDato(r.date))} ${E(SEXN[r.sex])} ${E(DN[r.disc])} ${E(r.place)}${next&&r.id===next.id?' ◀ neste':''}${sheets[r.id]?' · ark':''}${notes(r.id)?' · notat':''}</option>`;
  const live=KAL.filter(r=>!r.avlyst).sort((a,b)=>a.date.localeCompare(b.date)||a.codex.localeCompare(b.codex));
  const kom=live.filter(r=>!hasRes(r)), kj=live.filter(r=>hasRes(r)).reverse();
  return `<div class="card" style="padding:8px 14px"><label><b>Velg renn:</b> <select id="fsel" style="background:var(--panel2);color:var(--tx);border:1px solid var(--line);border-radius:6px;padding:4px 8px;font:inherit;max-width:100%">${kom.length?`<optgroup label="Kommende">${kom.map(opt).join('')}</optgroup>`:''}${kj.length?`<optgroup label="Kjørt (nyeste først)">${kj.map(opt).join('')}</optgroup>`:''}</select></label> <span class="note">Her ligger alle rennene i kalenderen. Ark du har limt inn, notater og stjerner huskes per renn.</span></div>`; }
function html(){
  css();
  if(!KAL.length) return '<div class="card">Ingen kalender (neste.js mangler). Kjør <code>python3 -I bygg/neste.py</code>.</div>';
  const Wn=waiting(), sheets=allSheets();
  const sel=S.fsRace&&kalBy[S.fsRace]?kalBy[S.fsRace]:null, R=sel||Wn[0], isNext=!sel||(Wn[0]&&sel.id===Wn[0].id);
  const W=R?KAL.filter(r=>!r.avlyst&&(r.date>R.date||(r.date===R.date&&r.codex>R.codex))).sort((a,b)=>a.date.localeCompare(b.date)||a.codex.localeCompare(b.codex)):[];
  let h='<div class="fs">'+selector(R,Wn[0],sheets);
  if(!R) h+='<div class="card"><h2>Ingen kommende renn i kalenderen</h2><p class="note">Alt i kalenderen er kjørt eller avlyst. Legg inn ny kalender (bygg/neste.py) etter at FIS-sidene er hentet på nytt.</p></div>';
  else{
    const sh=sheets[R.id];
    h+=`<div class="card"><div class="hdr"><h2>${SEXN[R.sex]} · ${DN[R.disc][0].toUpperCase()+DN[R.disc].slice(1)} · ${E(R.place)} (${E(R.nat)})</h2><span class="when">${E(datoNo(R.date,true))}${R.time?', start kl. '+E(R.time)+' lokal tid':''}</span></div>
      ${isNext?'<p class="note">Rennet som venter nå (første ikke-avlyste renn i FIS-kalenderen uten resultater i basen). Fakta under er regnet fra basen, ikke fra arket.</p>':`<p class="note"><b>Du ser ${hasRes(R)?'et renn som er kjørt':'et kommende renn'}, ikke rennet som venter nå.</b> Fakta er regnet slik de sto dagen før rennet (resultater til og med ${E(datoNo(ymdMinus(R.date)))}). <button data-fnext="1">◀ Tilbake til rennet som venter</button></p>`}
      <div class="grid">${facts(R).map(([k,v])=>`<div class="k">${E(k)}</div><div>${v}</div>`).join('')}</div>
      ${hasRes(R)?resultHtml(R):''}
      ${W.length>0?`<p class="note" style="margin-top:10px">Deretter: ${W.slice(0,4).map(r=>`${datoNo(r.date)} ${SEXN[r.sex].toLowerCase()} ${DN[r.disc]} ${E(r.place)}`).join(' · ')}</p>`:''}</div>`;
    h+=vinkHtml(R);
    if(window.WA) h+=WA.forsideBox(R);   // lokale meldinger fra kommentator-gruppene (om stedet/nasjoner)
    h+=`<div class="card"><h3 style="margin:0 0 6px">FIS-arket (Media Stats) for dette rennet</h3>${sh?sheetHtml(sh):`<div class="fdrop"><b>Ingen analyse-ark er lagt inn for dette rennet.</b><br>Lim inn filen (Ctrl+V) eller dra PDF-en hit. Filnavnet er vanligvis <code>2027AL${E(R.codex)}MSTAT.pdf</code>.<br><button data-fpick="1">velg fil</button></div>`}
      <div class="fdrop" style="margin-top:12px"><small>Nytt ark for et annet renn? Dra eller lim inn her: arket kobles til riktig renn, og de gamle ligger igjen under.</small> <button data-fpick="1">velg fil</button><input type="file" id="ffile" accept="application/pdf,.pdf" multiple hidden></div></div>`;
    h+=`<div class="card"><h3 style="margin:0 0 6px">Mine notater til dette rennet</h3><textarea id="fnote" data-rid="${E(R.id)}" placeholder="Egne poeng, hva du vil få med…">${E(localStorage.getItem('alpinForsideNote:'+R.id)||'')}</textarea></div>`;
  }
  const old=Object.values(sheets).filter(s=>!R||s.race.id!==R.id).sort((a,b)=>b.race.date.localeCompare(a.race.date)||b.race.codex.localeCompare(a.race.codex));
  if(old.length) h+=`<div class="card"><h3 style="margin:0 0 6px">Tidligere statistikk-ark (${old.length})</h3><p class="note">Alle ark du har lagt inn huskes her og sjekkes mot resultatene slik de står nå.</p>`+
    old.map(s=>`<details><summary><b>${E(datoNo(s.race.date))}</b> · ${E(SEXN[s.sex])} ${E(DN[s.disc]||s.disc)} · ${E(s.race.place)} <small class="note">(${s.n} punkter${hasRes(s.race)?'':', ikke kjørt ennå'})</small></summary>${sheetHtml(s)}</details>`).join('')+'</div>';
  return h+'</div>';
}

/* ---------- Hendelser (delegert på #app; index.html håndterer data-id for navnelenker) ---------- */
function findPoint(k){ const [rid,sec,n]=k.split('|'); const sh=allSheets()[rid]; if(sec==='vink'){ const V=[...(N.vink['race:'+rid]||[]),...(N.vink['event:'+(kalBy[rid]||{}).event]||[])].filter(v=>!v.disc||v.disc===(kalBy[rid]||{}).disc); const v=V.find((x,i)=>String(x.id||i)===n); return v&&v.tekst; }
  if(!sh) return ''; const s=sh.sections.find(x=>x.name===sec); const p=s&&s.points.find(x=>String(x.n)===n); return p?p.t:''; }
function install(){
  const app=document.getElementById('app'); if(!app||install.done) return; install.done=true; S.fsRace=null;   // åpner alltid på rennet som venter
  app.addEventListener('click',async e=>{
    const t=e.target;
    const cp=t.closest&&t.closest('[data-fcopy]'); if(cp){ const tx=findPoint(cp.dataset.fcopy); try{ await navigator.clipboard.writeText(tx); cp.textContent='kopiert'; }catch(_){ const ta=document.createElement('textarea'); ta.value=tx; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); cp.textContent='kopiert'; } return; }
    const st=t.closest&&t.closest('[data-fstar]'); if(st){ const k=st.dataset.fstar; if(STAR[k]) delete STAR[k]; else STAR[k]=1; saveStar(); render(); return; }
    const fd=t.closest&&t.closest('[data-fdel]'); if(fd){ if(confirm('Fjerne dette arket fra denne nettleseren?')){ delete USER[fd.dataset.fdel]; saveUser(); _sheets=null; render(); } return; }
    if(t.closest&&t.closest('[data-fnext]')){ S.fsRace=null; render(); window.scrollTo(0,0); return; }
    if(t.closest&&t.closest('[data-fpick]')){ const i=document.getElementById('ffile'); if(i) i.click(); return; }
  });
  app.addEventListener('change',async e=>{ if(e.target.id==='fsel'){ const nx=waiting()[0]; S.fsRace=(nx&&e.target.value===nx.id)?null:e.target.value; render(); window.scrollTo(0,0); return; }
    if(e.target.id==='ffile'){ const fs=[...e.target.files]; if(fs.length) await handle(fs); } });
  app.addEventListener('input',e=>{ if(e.target.id==='fnote') localStorage.setItem('alpinForsideNote:'+e.target.dataset.rid,e.target.value); });
}
async function handle(files){   // returnerer filene som ikke var statistikk-ark
  const {rest,got}=await takeMstat(files);
  if(got.length){ S.tab='forside'; render();
    const bad=got.filter(g=>!g.ok); if(bad.length) alert('Kunne ikke bruke: '+bad.map(g=>g.name+' ('+g.feil+')').join('; '));
    else { const s=got.map(g=>`${g.name}: ${g.n} poeng → ${SEXN[g.race.sex].toLowerCase()} ${DN[g.race.disc]} ${g.race.place} ${datoNo(g.race.date)}`).join('\n'); const el=document.querySelector('.fs'); if(el) el.insertAdjacentHTML('afterbegin',`<div class="card" style="border-color:#66d98a">✔ Lagt inn og husket:<br>${E(s).replace(/\n/g,'<br>')}</div>`); } }
  return rest;
}
window.Forside={html,install,handle,takeMstat,pdfText,isMstat,parseMstat,addSheet,allSheets,waiting,checkSheet,checkPoint,mentions,facts,raceOfSheet,_reset(){ _sheets=null; USER={}; }};
})();
