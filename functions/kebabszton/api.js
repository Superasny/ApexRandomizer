// Kebabsztołn • alpha 0.2. Cloudflare Pages Function, D1 binding KEBAB_DB.
const LIMIT=90000, QUEUE=14000, LIVE=900000, RESULT=120000;
const init=[
 "CREATE TABLE IF NOT EXISTS kebab_v2(id INTEGER PRIMARY KEY, a TEXT UNIQUE NOT NULL, b TEXT UNIQUE, untilms INTEGER NOT NULL, v INTEGER DEFAULT 0, data TEXT)",
 "CREATE INDEX IF NOT EXISTS kebab_expiry_v2 ON kebab_v2(untilms)"
];
const cards=[
 ['Szef Kebaba'],['Sułtan Ostry'],
 ['Falafel',1,2,2,'Mały, ale chrupie.'],
 ['Cebulomag',3,3,2,'Dobierz kartę.'],
 ['Rollo',3,4,3,'Samo mięso.'],
 ['Frytki Turbo',1,2,1,'Atakują od razu.','Frytki'],
 ['Pancerny Pita',4,3,7,'Obrońca','Pita'],
 ['Czosnella',2,2,3,'Leczy szefa o 3.'],
 ['Diabeł Chili',4,4,3,'Atakuje od razu.','Chili'],
 ['Golem Döner',6,6,7,'Obrońca','Döner'],
 ['Król Kurczak',5,4,5,'Daje innym +1 ataku.','Kurczak'],
 ['Kiszeniak',2,3,2,'Prosto z beczki.'],
 ['Sos Ostry',2,0,0,'Zadaj 3 obrażenia wrogowi.'],
 ['Czosnkowy',1,0,0,'Przywróć 5 zdrowia sojusznikowi.'],
 ['Tajny Przepis',2,0,0,'Dobierz 2 karty.'],
 ['Podwójny Ser',2,0,0,'Daj postaci +2 ataku i +2 zdrowia.']
].map(([name,cost,atk,hp,desc,short],id)=>({name,cost,atk,hp,desc,short:short||name,id,guard:id===6||id===9,fast:id===5||id===8}))

function random(n){
 return crypto.getRandomValues(new Uint32Array(1))[0]%n
}
function mix(a){
 for(let i=a.length-1;i>0;i--){const j=random(i+1);[a[i],a[j]]=[a[j],a[i]]}
 return a
}
function spawn(g,id,owner,ready){
 const c=cards[id];
 return {id,key:'u'+(++g.uid),owner,ready,hp:c.hp,max:c.hp,atk:c.atk}
}

function legalDeck(list){
 return Array.isArray(list)&&list.length===20&&list.every(id=>Number.isInteger(id)&&id>=2&&id<cards.length&&list.filter(x=>x===id).length<=2)
}
function start(now,lists,swap=random(2),number=1){
 const g={round:1,turn:0,uid:0,log:[],deadline:now+45000,swap,number,votes:[false,false],reason:'',finished:false,lists,opening:true,ready:[false,false]};
 return deal(g)
}
function deal(g){
 if(!g.p)g.p=[0,1].map(id=>{
 const deck=[...g.lists[id^g.swap]];
 return {id,key:'h'+id,owner:id,hp:22,max:22,mana:1,heat:0,fatigue:0,hand:deck.splice(0,5),deck,board:[]}
 });
 return g
}
function replaceHand(g,p,m,now){
 if(now<g.deadline){
 const idx=m.indices;
 if(m.op!=='choose'||g.ready[p.id]||!Array.isArray(idx)||idx.length>5||new Set(idx).size!==idx.length||!idx.every(i=>Number.isInteger(i)&&i>=0&&i<5))return false;
 const back=idx.map(i=>p.hand[i]);
 for(const i of idx)p.hand[i]=p.deck.pop();
 if(back.length)p.deck=mix(p.deck.concat(back));
 g.ready[p.id]=true
 }
 if(g.ready.every(Boolean)||now>=g.deadline){g.opening=false;g.deadline=now+LIMIT}
 return true
}
function step(g,seat,m,now){
 const p=g.p[seat], e=g.p[1-seat];
 const say=(text,who=seat)=>g.log.unshift([g.round,who,text]);
 const damage=(u,n)=>{u.hp=Math.min(u.max,u.hp-n)};
 function draw(u){
 if(!u.deck.length){damage(u,++u.fatigue);say('Pusta talia. −'+u.fatigue,u.id);return}
 const id=u.deck.pop();
 if(u.hand.length<7)u.hand.push(id);else say('Pełna ręka. Przepada karta „'+cards[id].name+'”.',u.id)
 }
 if(g.finished)return false;
 if(g.opening&&m.op!=='quit')return replaceHand(g,p,m,now);
 if(m.op==='quit')g.opening=false;
 if(now>=g.deadline||m.op==='quit'){
 let loser=now>=g.deadline?g.turn:seat;
 g.reason=now>=g.deadline?'Upłynął czas na ruch.':'Poddanie pojedynku.';
 g.p[loser].hp=0;say(g.reason,loser);
 }else{
 if(g.turn!==seat)return false;
 let own=[p,...p.board],foes=[e,...e.board],target=[...own,...foes].find(x=>x.key===m.target);
 if(m.op==='end'){
 say('Koniec tury');g.turn=e.id;if(!g.turn)g.round++;
 e.mana=Math.min(9,g.round);e.board.forEach(u=>u.ready=true);
 if(g.round>1)draw(e);g.deadline=now+LIMIT;
 }else if(m.op==='attack'){
 const u=p.board.find(x=>x.key===m.unit);
 if(!u?.ready||!foes.includes(target))return false;
 if(e.board.some(x=>cards[x.id].guard)&&!cards[target.id].guard)return false;
 u.ready=false;damage(target,u.atk);damage(u,target.atk||0);
 say(cards[u.id].name+' → '+cards[target.id].name+' (−'+u.atk+')')
 }else if(m.op==='play'){
 if(!Number.isInteger(m.index))return false;
 const id=p.hand[m.index],c=cards[id];
 if(!c||p.mana<c.cost||(c.atk&&p.board.length>=5))return false;
 if(id===12&&!foes.includes(target))return false;
 if(id===13&&(!own.includes(target)||target.hp>=target.max))return false;
 if(id===15&&!p.board.includes(target))return false;
 if(![12,13,15].includes(id))target=null;
 p.mana-=c.cost;p.hand.splice(m.index,1);
 say(c.name+(target?' → '+cards[target.id].name:''));
 if(c.atk)p.board.push(spawn(g,id,seat,c.fast));
 if(id===7)damage(p,-3);
 if(id===10)p.board.slice(0,-1).forEach(u=>u.atk++);
 if(id===3||id===14)draw(p);
 if(id===14&&p.hp>0)draw(p);
 if(id===12)damage(target,3);
 if(id===13)damage(target,-5);
 if(id===15){target.atk+=2;target.hp+=2;target.max+=2}
 if(++p.heat===3){p.heat=0;damage(e,3);say('Na ostro! −3 dla kucharza.')}
 }else return false
 }
 for(const u of g.p)u.board=u.board.filter(x=>x.hp>0);
 g.finished=g.p.some(x=>x.hp<=0);g.log.length=Math.min(80,g.log.length);
 return true
}
function view(g,seat,v,now){
 // Remap the current player to the bottom. Never send hidden cards or draw order.
 const players=[seat,1-seat].map((id,i)=>{
 const p=g.p[id];
 return {...p,id:i,avatar:id,owner:i,board:p.board.map(u=>({...u,owner:i})),
 hand:i?Array(p.hand.length).fill(null):p.hand,
 deck:i?Array(p.deck.length).fill(null):[...p.deck].sort((a,b)=>a-b)}
 });
 return {status:'match',opening:g.opening,confirmed:g.ready[seat],players,v,number:g.number,round:g.round,turn:g.turn^seat,left:Math.max(0,g.deadline-now),
 log:g.log.map(([r,s,msg])=>'T'+r+' · '+(s===seat?'Ty':'Rywal')+' — '+msg),finished:g.finished,reason:g.reason,voted:g.votes[seat],invited:g.votes[1-seat]}
}
async function handle(db,m,token,now){
 const stmt=(sql,...args)=>args.length?db.prepare(sql).bind(...args):db.prepare(sql);
 const read=()=>stmt("SELECT * FROM kebab_v2 WHERE (a=? OR b=?) AND untilms>?",token,token,now);
 if(m.op==='join'){
 if(!legalDeck(m.deck))return {status:'invalid'};
 const list=mix(m.deck);
 // D1 executes this batch as one transaction, including simultaneous joins.
 const operations=[
 ...init.map(sql=>stmt(sql)),
 stmt("DELETE FROM kebab_v2 WHERE untilms<=?",now),
 stmt("UPDATE kebab_v2 SET b=?, data=json_set(?, '$.lists[0]',json(data)), untilms=?,v=1 WHERE id=(SELECT id FROM kebab_v2 WHERE b IS NULL ORDER BY id LIMIT 1) AND NOT EXISTS(SELECT 1 FROM kebab_v2 WHERE a=? OR b=?)",token,JSON.stringify({round:1,turn:0,uid:0,log:[],deadline:now+45000,swap:random(2),number:1,votes:[false,false],reason:"",finished:false,lists:[null,list],opening:true,ready:[false,false]}),now+LIVE,token,token),
 stmt("INSERT INTO kebab_v2(a,untilms,data) SELECT ?,?,? WHERE NOT EXISTS(SELECT 1 FROM kebab_v2 WHERE a=? OR b=?)",token,now+QUEUE,JSON.stringify(list),token,token),
 read()];
 const res=await db.batch(operations);
 const row=res.at(-1).results[0];
 if(!row?.b)return {status:'queue'};
 const game=deal(JSON.parse(row.data));return view(game,row.a===token?game.swap:1-game.swap,row.v,now)
 }
 for(let retry=0;retry<4;retry++){
 const r=await read().first();
 if(!r)return {status:'gone'};
 if(!r.b){
 const cancel=m.op==='cancel';
 const result=await (cancel?stmt("DELETE FROM kebab_v2 WHERE a=? AND b IS NULL",token):
 stmt("UPDATE kebab_v2 SET untilms=? WHERE a=? AND b IS NULL",now+QUEUE,token)).run();
 if(result.meta.changes)return {status:cancel?'gone':'queue'};
 continue
 }
 let g=deal(JSON.parse(r.data)),seat=(r.a===token?0:1)^g.swap;
 let changed=false;
 if(g.finished&&m.op==='again'&&m.v===r.v&&!g.votes[seat]){
 g.votes[seat]=true;changed=true;
 if(g.votes.every(Boolean)){g=start(now,g.lists.map(a=>mix([...a])),1-g.swap,g.number+1);seat=1-seat}
 }else if(!g.finished&&(now>=g.deadline||r.v===m.v||(g.opening&&m.op==='choose'&&m.number===g.number&&m.v===r.v-1)))changed=step(g,seat,m,now);
 if(!changed){
 if(m.op==='poll'&&m.v===r.v)return {status:'same',left:g.deadline-now};
 return view(g,seat,r.v,now)
 }
 const update=await stmt("UPDATE kebab_v2 SET data=?,v=v+1,untilms=? WHERE id=? AND v=? AND a=?",JSON.stringify(g),now+(g.finished?RESULT:LIVE),r.id,r.v,r.a).run();
 if(update.meta.changes)return view(g,seat,r.v+1,now)
 }
 return {status:'retry'}
}
export async function onRequest({request,env}){
 const send=(obj,status=200)=>Response.json(obj,{status,headers:{'cache-control':'private, no-store'}});
 const db=[env.KEBAB_DB,env.kebab_db,env.kebabszton_alpha,env['kebabszton-alpha']].find(x=>typeof x?.prepare==='function'&&typeof x.batch==='function');
 if(request.method==='GET')return send({version:'0.2.0',d1:!!db});
 if(request.method!=='POST'||!request.headers.get('content-type')?.startsWith('application/json'))return send({error:'POST JSON'},405);
 if(!db)return send({error:'binding'},503);
 const raw=await request.text();if(raw.length>1024)return send({error:'size'},413);
 let m;try{m=JSON.parse(raw)}catch{return send({error:'json'},400)}
 if(typeof m?.token!=='string'||!/^[a-f0-9]{48}$/.test(m.token))return send({error:'session'},400);
 const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(m.token)));
 const token=Array.from(hash,x=>x.toString(16).padStart(2,'0')).join('');
 try{return send(await (m.protocol===2?handle:legacy)(db,m,token,Date.now()))}
 catch(e){console.error('kebab-db',e.message?.slice(0,160));return send({error:'db'},503)}
}
const legacy=(()=>{
// Kebabsztołn • alpha 0.2. Cloudflare Pages Function, D1 binding KEBAB_DB.
const LIMIT=90000, QUEUE=14000, LIVE=900000, RESULT=120000;
const init=[
 "CREATE TABLE IF NOT EXISTS kebab_v1(id INTEGER PRIMARY KEY, a TEXT UNIQUE NOT NULL, b TEXT UNIQUE, untilms INTEGER NOT NULL, v INTEGER DEFAULT 0, data TEXT)",
 "CREATE INDEX IF NOT EXISTS kebab_expiry ON kebab_v1(untilms)"
];
const cards=[
 ['Szef Kebaba'],['Sułtan Ostry'],
 ['Falafel',1,2,2,'Mały, ale chrupie.'],
 ['Cebulomag',3,3,2,'Dobierz kartę.'],
 ['Rollo',3,4,3,'Samo mięso.'],
 ['Frytki Turbo',1,2,1,'Atakują od razu.','Frytki'],
 ['Pancerny Pita',4,3,7,'Obrońca','Pita'],
 ['Czosnella',2,2,3,'Leczy szefa o 3.'],
 ['Diabeł Chili',4,4,3,'Atakuje od razu.','Chili'],
 ['Golem Döner',6,6,7,'Obrońca','Döner'],
 ['Król Kurczak',5,4,5,'Daje innym +1 ataku.','Kurczak'],
 ['Kiszeniak',2,3,2,'Prosto z beczki.'],
 ['Sos Ostry',2,0,0,'Zadaj 3 obrażenia wrogowi.'],
 ['Czosnkowy',1,0,0,'Przywróć 5 zdrowia sojusznikowi.'],
 ['Tajny Przepis',2,0,0,'Dobierz 2 karty.'],
 ['Podwójny Ser',2,0,0,'Daj postaci +2 ataku i +2 zdrowia.']
].map(([name,cost,atk,hp,desc,short],id)=>({name,cost,atk,hp,desc,short:short||name,id,guard:id===6||id===9,fast:id===5||id===8}))

function random(n){
 return crypto.getRandomValues(new Uint32Array(1))[0]%n
}
function mix(a){
 for(let i=a.length-1;i>0;i--){const j=random(i+1);[a[i],a[j]]=[a[j],a[i]]}
 return a
}
function spawn(g,id,owner,ready){
 const c=cards[id];
 return {id,key:'u'+(++g.uid),owner,ready,hp:c.hp,max:c.hp,atk:c.atk}
}
function start(now,swap=random(2),number=1){
 const g={round:1,turn:0,uid:0,log:[],deadline:now+LIMIT,swap,number,votes:[false,false],reason:'',finished:false};
 g.p=[0,1].map(id=>{
 const ids=id?[11,6,3]:[2,4,7],hand=id?mix([5,12,4,11,8,7,15,3]).slice(0,5):[5,12,6,...mix([2,3,4,7,8,9,10,11,14,15]).slice(0,2)];
 const deck=cards.slice(2).flatMap(c=>[c.id,c.id]);
 for(const x of [...ids,...hand]) deck.splice(deck.indexOf(x),1);
 return {id,key:'h'+id,owner:id,hp:22,max:22,mana:4,heat:0,fatigue:0,hand,deck:mix(deck),board:ids.map(x=>spawn(g,x,id,true))}
 });
 return g
}
function step(g,seat,m,now){
 const p=g.p[seat], e=g.p[1-seat];
 const say=(text,who=seat)=>g.log.unshift([g.round,who,text]);
 const damage=(u,n)=>{u.hp=Math.min(u.max,u.hp-n)};
 function draw(u){
 if(!u.deck.length){damage(u,++u.fatigue);say('Pusta talia. −'+u.fatigue,u.id);return}
 const id=u.deck.pop();
 if(u.hand.length<7)u.hand.push(id);else say('Pełna ręka. Przepada karta „'+cards[id].name+'”.',u.id)
 }
 if(g.finished)return false;
 if(now>=g.deadline||m.op==='quit'){
 let loser=now>=g.deadline?g.turn:seat;
 g.reason=now>=g.deadline?'Upłynął czas na ruch.':'Poddanie pojedynku.';
 g.p[loser].hp=0;say(g.reason,loser);
 }else{
 if(g.turn!==seat)return false;
 let own=[p,...p.board],foes=[e,...e.board],target=[...own,...foes].find(x=>x.key===m.target);
 if(m.op==='end'){
 say('Koniec tury');g.turn=e.id;if(!g.turn)g.round++;
 e.mana=Math.min(9,3+g.round);e.board.forEach(u=>u.ready=true);
 if(g.round>1)draw(e);g.deadline=now+LIMIT;
 }else if(m.op==='attack'){
 const u=p.board.find(x=>x.key===m.unit);
 if(!u?.ready||!foes.includes(target))return false;
 if(e.board.some(x=>cards[x.id].guard)&&!cards[target.id].guard)return false;
 u.ready=false;damage(target,u.atk);damage(u,target.atk||0);
 say(cards[u.id].name+' → '+cards[target.id].name+' (−'+u.atk+')')
 }else if(m.op==='play'){
 if(!Number.isInteger(m.index))return false;
 const id=p.hand[m.index],c=cards[id];
 if(!c||p.mana<c.cost||(c.atk&&p.board.length>=5))return false;
 if(id===12&&!foes.includes(target))return false;
 if(id===13&&(!own.includes(target)||target.hp>=target.max))return false;
 if(id===15&&!p.board.includes(target))return false;
 if(![12,13,15].includes(id))target=null;
 p.mana-=c.cost;p.hand.splice(m.index,1);
 say(c.name+(target?' → '+cards[target.id].name:''));
 if(c.atk)p.board.push(spawn(g,id,seat,c.fast));
 if(id===7)damage(p,-3);
 if(id===10)p.board.slice(0,-1).forEach(u=>u.atk++);
 if(id===3||id===14)draw(p);
 if(id===14&&p.hp>0)draw(p);
 if(id===12)damage(target,3);
 if(id===13)damage(target,-5);
 if(id===15){target.atk+=2;target.hp+=2;target.max+=2}
 if(++p.heat===3){p.heat=0;damage(e,3);say('Na ostro! −3 dla kucharza.')}
 }else return false
 }
 for(const u of g.p)u.board=u.board.filter(x=>x.hp>0);
 g.finished=g.p.some(x=>x.hp<=0);g.log.length=Math.min(80,g.log.length);
 return true
}
function view(g,seat,v,now){
 // Remap the current player to the bottom. Never send hidden cards or draw order.
 const players=[seat,1-seat].map((id,i)=>{
 const p=g.p[id];
 return {...p,id:i,avatar:id,owner:i,board:p.board.map(u=>({...u,owner:i})),
 hand:i?Array(p.hand.length).fill(null):p.hand,
 deck:i?Array(p.deck.length).fill(null):[...p.deck].sort((a,b)=>a-b)}
 });
 return {status:'match',players,v,number:g.number,round:g.round,turn:g.turn^seat,left:Math.max(0,g.deadline-now),
 log:g.log.map(([r,s,msg])=>'T'+r+' · '+(s===seat?'Ty':'Rywal')+' — '+msg),finished:g.finished,reason:g.reason,voted:g.votes[seat],invited:g.votes[1-seat]}
}
async function handle(db,m,token,now){
 const stmt=(sql,...args)=>args.length?db.prepare(sql).bind(...args):db.prepare(sql);
 const read=()=>stmt("SELECT * FROM kebab_v1 WHERE (a=? OR b=?) AND untilms>?",token,token,now);
 if(m.op==='join'){
 // D1 executes this batch as one transaction, including simultaneous joins.
 const operations=[
 ...init.map(sql=>stmt(sql)),
 stmt("DELETE FROM kebab_v1 WHERE untilms<=?",now),
 stmt("UPDATE kebab_v1 SET b=?, data=?, untilms=?,v=1 WHERE id=(SELECT id FROM kebab_v1 WHERE b IS NULL ORDER BY id LIMIT 1) AND NOT EXISTS(SELECT 1 FROM kebab_v1 WHERE a=? OR b=?)",token,JSON.stringify(start(now)),now+LIVE,token,token),
 stmt("INSERT INTO kebab_v1(a,untilms) SELECT ?,? WHERE NOT EXISTS(SELECT 1 FROM kebab_v1 WHERE a=? OR b=?)",token,now+QUEUE,token,token),
 read()];
 const res=await db.batch(operations);
 const row=res.at(-1).results[0];
 if(!row?.b)return {status:'queue'};
 const game=JSON.parse(row.data);return view(game,row.a===token?game.swap:1-game.swap,row.v,now)
 }
 for(let retry=0;retry<4;retry++){
 const r=await read().first();
 if(!r)return {status:'gone'};
 if(!r.b){
 const cancel=m.op==='cancel';
 const result=await (cancel?stmt("DELETE FROM kebab_v1 WHERE a=? AND b IS NULL",token):
 stmt("UPDATE kebab_v1 SET untilms=? WHERE a=? AND b IS NULL",now+QUEUE,token)).run();
 if(result.meta.changes)return {status:cancel?'gone':'queue'};
 continue
 }
 let g=JSON.parse(r.data),seat=(r.a===token?0:1)^g.swap;
 let changed=false;
 if(g.finished&&m.op==='again'&&m.v===r.v&&!g.votes[seat]){
 g.votes[seat]=true;changed=true;
 if(g.votes.every(Boolean)){g=start(now,1-g.swap,g.number+1);seat=1-seat}
 }else if(!g.finished&&(now>=g.deadline||r.v===m.v))changed=step(g,seat,m,now);
 if(!changed){
 if(m.op==='poll'&&m.v===r.v)return {status:'same',left:g.deadline-now};
 return view(g,seat,r.v,now)
 }
 const update=await stmt("UPDATE kebab_v1 SET data=?,v=v+1,untilms=? WHERE id=? AND v=? AND a=?",JSON.stringify(g),now+(g.finished?RESULT:LIVE),r.id,r.v,r.a).run();
 if(update.meta.changes)return view(g,seat,r.v+1,now)
 }
 return {status:'retry'}
}

return handle;})();

