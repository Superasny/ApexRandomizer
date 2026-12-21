// Cloudflare Pages Function. One canonical timeline, with time and costs validated here.
const cards=[{"cost":4,"spell":false},{"cost":4,"spell":false},{"cost":2,"spell":false},{"cost":5,"spell":false},{"cost":3,"spell":false},{"cost":3,"spell":false},{"cost":4,"spell":false},{"cost":5,"spell":false},{"cost":4,"spell":true},{"cost":2,"spell":true},{"cost":2,"spell":true}];
const isKey=k=>typeof k==='string'&&/^[a-f0-9]{32}$/.test(k);
const deckOK=d=>Array.isArray(d)&&d.length>=1&&d.length<=8&&new Set(d).size===d.length&&d.every(i=>Number.isInteger(i)&&i>=0&&i<cards.length);
const reply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
const fail=(msg,status=400)=>reply({error:msg},status);
const table='starcie_live_v1';
let setup;
async function init(db){
 await db.batch([
 db.prepare('CREATE TABLE IF NOT EXISTS '+table+' (a TEXT PRIMARY KEY, b TEXT UNIQUE, lobby TEXT UNIQUE, expires INTEGER NOT NULL, rev INTEGER NOT NULL, payload TEXT NOT NULL)'),
 db.prepare('CREATE INDEX IF NOT EXISTS starcie_end_v1 ON '+table+'(expires)')])
}
function roomCode(){
 const chars='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
 return Array.from(crypto.getRandomValues(new Uint8Array(6)),x=>chars[x%32]).join('')
}
function allowed(m,seat,move,at){
 const {i,x,y,card}=move;
 if(!Number.isInteger(card)||!Number.isInteger(i)||i<0||i>=4||!Number.isInteger(x)||!Number.isInteger(y)||x<0||x>660||y<0||y>990)return false;
 const deck=m.decks[seat].slice();
 let charge=480,last=0;
 function earn(t){
   // Energy in units of 1/80. One unit per tick, doubled in the last 30 seconds.
   charge=Math.min(800,charge+t-last+Math.max(0,t-3600)-Math.max(0,last-3600));last=t
 }
 for(const [tick,side,slot] of m.moves){
   if(side!==seat)continue;
   earn(tick);
   const id=deck[slot];charge-=cards[id].cost*80;
   deck.push(id);deck[slot]=deck.splice(Math.min(4,deck.length-1),1)[0]
 }
 earn(at);
 return at>=last&&deck[i]===card&&!!cards[card]&&charge>=80*cards[card].cost&&(cards[card].spell||y>=495)
}
async function run(db,p){
 const {key,op}=p;
 if(!isKey(key)||!['search','host','join','sync','move','leave'].includes(op))return fail('Niepoprawne żądanie.');
 const entry=['search','host','join'].includes(op);
 if(entry&&(!deckOK(p.deck)||![0,1,2].includes(p.arena)))return fail('Wybierz talię od 1 do 8 kart i arenę.');
 if(op==='join'&&(typeof p.code!=='string'||!/^[A-HJ-NP-Z2-9]{6}$/.test(p.code)))return fail('Nieprawidłowy kod pokoju.');
 const query=(sql,...args)=>db.prepare(sql).bind(...args);
 if(entry)await query('DELETE FROM '+table+' WHERE expires < ?',Date.now()).run();
 for(let tries=0;tries<6;tries++){
  const now=Date.now();
  let row=await query('SELECT * FROM '+table+' WHERE a=? OR b=?',key,key).first();
  if(!row){
   if(op==='leave')return reply({left:true});
   if(!entry)return fail('Sesja wygasła. Wróć do menu.',410);
   const lobby=op==='host'?roomCode():op==='search'?'public':p.code;
   const candidate=op==='host'?null:await query('SELECT * FROM '+table+' WHERE lobby=? AND expires>?',lobby,now).first();
   if(candidate){
    const m=JSON.parse(candidate.payload);
    m.decks.push(p.deck);m.start=now+3500;m.seen=[now,now];
    const found=await query('UPDATE '+table+' SET b=?,lobby=NULL,rev=rev+1,payload=?,expires=? WHERE a=? AND rev=? AND lobby=? AND b IS NULL RETURNING *',
       key,JSON.stringify(m),now+190000,candidate.a,candidate.rev,lobby).first();
    if(!found)continue;
    row=found
   }else{
    if(op==='join')return fail('Nie znaleziono wolnego pokoju z tym kodem.',404);
    const m={arena:p.arena,decks:[p.deck],moves:[],start:0};
    row=await query('INSERT OR IGNORE INTO '+table+' (a,lobby,expires,rev,payload) VALUES(?,?,?,0,?) RETURNING *',key,lobby,now+18000,JSON.stringify(m)).first();
    if(!row)continue
   }
  }
  if(row.expires<now)return fail('Sesja wygasła.',410);
  if(!row.b){
    if(op==='leave'){
     const del=await query('DELETE FROM '+table+' WHERE a=? AND b IS NULL RETURNING a',key).first();
     if(!del)continue;return reply({left:true})
    }
    if(row.expires-now<12000)await query('UPDATE '+table+' SET expires=? WHERE a=? AND b IS NULL',now+18000,key).run();
    return reply({waiting:true,code:row.lobby==='public'?'':row.lobby})
  }
  const m=JSON.parse(row.payload),seat=row.a===key?0:1;
  const step=Math.floor((now-m.start)/25);
  let change=false,error='';
  if(!m.stop&&step<4800){
   if(now-m.seen[1-seat]>20000||now-m.seen[seat]>20000){
     m.stop={seat:m.seen[0]<m.seen[1]?0:1,reason:'timeout',step:Math.max(0,step)};change=true
   }else if(op==='leave'){
     m.stop={seat,reason:'leave',step:Math.max(0,step)};change=true
   }else if(op==='move'&&isKey(p.nonce)&&!m.moves.some(e=>e[1]===seat&&e[5]===p.nonce)){
     const at=Math.max(step,m.moves.at(-1)?.[0]??0);
     if(step<0||!allowed(m,seat,p,at))error='Nie można zagrać tej karty.';
     else{m.moves.push([at,seat,p.i,p.x,seat?990-p.y:p.y,p.nonce]);change=true}
   }
   if(change||now-m.seen[seat]>4500){change=true;m.seen[seat]=now}
  }
  if(change){
   const saved=await query('UPDATE '+table+' SET payload=?,rev=rev+1 WHERE a=? AND rev=? RETURNING rev',JSON.stringify(m),row.a,row.rev).first();
   if(!saved)continue
  }
  return reply({seat,step,arena:m.arena,decks:m.decks,moves:m.moves.map(([t,s,i,x,y])=>[t,s,i,x,y]),stop:m.stop,away:now-m.seen[1-seat]>9500,error})
 }
 return fail('Ponawiam połączenie…',503)
}
export async function onRequest({request,env}){
 if(request.method!=='POST')return fail('Wymagany POST.',405);
 if(request.headers.get('Origin')&&request.headers.get('Origin')!==new URL(request.url).origin)return fail('Niedozwolone źródło.',403);
 if(!request.headers.get('content-type')?.includes('application/json'))return fail('Wymagany JSON.',415);
 const db=[env.KEBAB_DB,env.kebab_db,env.kebabszton_alpha,env['kebabszton-alpha']].find(x=>x?.prepare&&x.batch);
 if(!db)return fail('Baza gry online jest niedostępna.',501);
 let p;
 try{const body=await request.text();if(body.length>1024)return fail('Żądanie za długie.',413);p=JSON.parse(body)}catch{return fail('Nieprawidłowe dane.')}
 if(!p||typeof p!=='object')return fail('Nieprawidłowe dane.');
 try{await (setup??=init(db).catch(e=>{setup=null;throw e}));return await run(db,p)}
 catch(e){console.error('IS sync',e.message);return fail('Serwer gry chwilowo nie odpowiada.',503)}
}
