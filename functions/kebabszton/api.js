// The sprite index is the stable cosmetic ID. Unlocks are derived from finished-game counters.
const winterTasks=[
 [9,'back',0,'Lodowy rożen','first',1,'Ukończ pojedynek'],
 [8,'card',2,'Śnieżna kula','kills',5,'Pokonaj 5 wrogich stronników'],
 [1,'hero',3,'Wiśniowy książę','spells',10,'Zagraj 10 zaklęć'],
 [7,'card',5,'Na stoku','fast',5,'Zagraj 5 stronników z Szarżą'],
 [0,'hero',0,'Wilczy szaman','units',20,'Zagraj 20 stronników'],
 [10,'back',0,'Rubinowe wiśnie','energy',150,'Wydaj 150 energii'],
 [6,'card',4,'Ninja lodowca','kebabs',10,'Zagraj 10 kebabów'],
 [3,'hero',2,'Polarny serwis','attacks',30,'Wykonaj 30 ataków stronnikami'],
 [5,'card',18,'Tarcza zamieci','guards',8,'Zagraj 8 Obrońców'],
 [2,'hero',1,'Mag zorzowy','powers',15,'Użyj mocy bohatera 15 razy'],
 [11,'back',0,'Szmaragdowa korona','games',10,'Ukończ 10 pojedynków'],
 [4,'card',16,'Król mrozu','wins',5,'Wygraj 5 pojedynków']
].map(([id,type,target,name,key,goal,task])=>({id,type,target,name,key,goal,task}));
const winterItem=id=>winterTasks.find(r=>r.id===id);
const winterOwns=(p,r)=>!!(r&&p?.winter&&p.winter[r.key]>=r.goal);
const winterLevel=p=>winterTasks.filter(r=>winterOwns(p,r)).length;
function worn(p){
 return (p?.looks||[]).filter(id=>winterOwns(p,winterItem(id)))
}
function changeLook(p,id){
 const r=winterItem(id);
 if(!winterOwns(p,r))return false;
 const current=worn(p);
 p.looks=current.filter(k=>k!==id&&(r.type!=='back'||winterItem(k).type!=='back'));
 if(!current.includes(id))p.looks.push(id);
 return true
}
// Match state belongs to the server. Never import counters or cosmetic selections from a move.
function progress(g,seat,key,n=1){
 const entry=g.lists[seat^g.swap];
 if(!entry?.season)return;
 const tally=entry.tally??={};
 tally[key]=(tally[key]||0)+n
}
function countPlay(g,seat,c){
 progress(g,seat,'energy',c.cost);
 progress(g,seat,c.atk?'units':'spells');
 if(c.guard)progress(g,seat,'guards');
 if(c.fast)progress(g,seat,'fast');
 if(isKebab(c.id))progress(g,seat,'kebabs')
}
function winterWrite(db,writes,g,seat,guard,args){
 const info=g.lists[seat^g.swap];
 if(!info?.season||!info.account)return;
 // No training progress for abandoned games, no credit to a player who left PvP.
 if(g.reason&&g.p[seat].hp<=0)return;
 progress(g,seat,'games');progress(g,seat,'first');
 if(g.p[seat].hp>0&&g.p[1-seat].hp<=0)progress(g,seat,'wins');
 const tasks=winterTasks.filter(r=>info.tally[r.key]>0);
 const parts=tasks.map(({key,goal})=>"'$.winter."+key+"',min("+goal+",coalesce(json_extract(data,'$.winter."+key+"'),0)+?)");
 writes.push(db.prepare("UPDATE kebab_profiles_v1 SET rev=rev+1,data=json_set(data,"+parts.join(',')+") WHERE id=? AND json_type(data,'$.winter')='object' AND EXISTS ("+guard+")")
 .bind(...tasks.map(r=>info.tally[r.key]),info.account,...args))
}
function classicTargets(p,id,foe){
 if(id==='power')return foe.board.filter(canAimAt);
 let e=foe;
 if(id===12)return offensiveTargets(e);
 if(id===13)return [p,...p.board].filter(t=>canAimAt(t)&&t.hp<t.max);
 if([15,21,23].includes(id))return p.board.filter(canAimAt);
 if(id===17)return e.board.filter(canAimAt);
 let guards=e.board.filter(guardsHero);
 return guards.length?guards:[e,...e.board]
}
function classicBlock(p,id,foe){
 let c=cards[id];
 if(c.cost>p.mana)return 'Brakuje energii.';
 if(c.atk&&p.board.length>=5)return 'Na stole jest już 5 postaci.';
 if(id===17&&!classicTargets(p,id,foe).length)return 'Brak wrogiej postaci, którą możesz wskazać.';
 if(id===13&&!classicTargets(p,id,foe).length)return 'Brak rannego sojusznika, którego możesz wskazać.';
 if([15,21,23].includes(id)&&!p.board.some(canAimAt))return 'Potrzebujesz własnego stronnika, którego można wskazać.';
 return expansionBlock(id,p,foe)
}
function best(a,score){return a.slice().sort((x,y)=>score(y)-score(x))[0]}
function classicChoice(p,foe){
 const e=foe,choices=[];
 
 let legal=classicTargets(p,null,e),ready=p.board.filter(u=>u.ready&&!u.offlineUntil);
 let lethal=legal.includes(e)&&ready.reduce((v,u)=>v+u.atk,0)>=e.hp;
 for(let u of ready){
 for(let t of legal){
 let score=t===e?(lethal?100:2+u.atk*.64+(e.hp<=9?3:0)):(t.hp<=u.atk?4+t.atk:1.6+t.atk*.3)-(retaliation(t)>=u.hp?u.atk*.7:0)-Math.max(0,u.atk-t.hp)*.6;
 choices.push({score,move:{op:'attack',unit:u.key,target:t.key}})
 }}
 p.hand.forEach((id,i)=>{
 if(classicBlock(p,id,e))return;
 let t,score=4+cards[id].cost*.72;
 if(id===12){
 t=best(classicTargets(p,id,e),x=>x===e?(e.hp<=3?120:2):x.hp<=3?4+x.atk:x.atk*.5);
 score=t===e?(e.hp<=3?120:2.6):9
 }
 if(id===15){t=best(classicTargets(p,id,e),x=>(x.ready?5:0)+x.hp);score=t.ready?9:4}
 if(id===13){t=best(classicTargets(p,id,e),x=>x.max-x.hp);score=t.max-t.hp+1}
 if(id===14){score=p.hand.length>4?1:4;if(p.deck.length<2)return}
 if(id===17){t=best(classicTargets(p,id,e),x=>x.id===16?100:x.atk);score=t.id===16?90:t.atk*.8}
 if(id===18&&e.board.some(x=>x.id===16))score=80;
 if(id===16)score=10;
 if(id===10)score+=p.board.length;
 if(id===3&&!p.deck.length)return;
 if(id===20){if(!e.board.length)return;score=2+2*e.board.length}
 if(id===21){t=best(ready.filter(canAimAt),x=>x.hp);if(!t)return;score=11}
 if(id===22){if(!p.board.length&&(!e.board.length||e.pendingDrink))return;score=4+p.board.length*2+ready.length}
 if(id===23){t=best(classicTargets(p,id,e),x=>x.id===16?100:x.atk+(guardsHero(x)?3:0));score=t.id===16?12:5}
 if(id===24){score=eggValue(p,e);if(score<=0)return}
 if(id===KOSEL)score+=e.board.length*1.6-ready.length*5;
 choices.push({score,move:{op:'play',index:i,target:t?.key,choice:id===PAIR?pairStrategy(p,e):id===22?cheer(p,e):undefined}})
 });
 if(!powerBlock(p,e)&&!(p.hero===3&&p.hp<5)){
 const scoreFor=u=>u.hungry?100:p.hero===1?u.atk+u.hp+(guardsHero(u)?4:0):Math.max(0,u.atk-cards[u.id].atk)*2+Math.max(0,u.max-cards[u.id].hp)+(guardsHero(u)?7:0);
 const t=heroes[p.hero].targeted?best(e.board.filter(canAimAt),scoreFor):null;
 if(!t||scoreFor(t)>0)choices.push({score:t?scoreFor(t):3,move:{op:'power',target:t?.key}})
 }
 return best(choices,a=>a.score)?.move||{op:'end'}
}
// Card 19 remains the non-collectible AI Slop token.
const DRIVER=25,driveTime=3150;
const PAIR=26,KOSEL=27,MIA=28,NEO=29,LOVERS=30,gridTime=3450;
const legendary=id=>id===16||id===DRIVER||id===KOSEL;
const cardLimit=id=>legendary(id)?1:2;
const canAimAt=u=>!!u&&(u.id!==DRIVER||!!u.offlineUntil);
const extraCards=[
 ['Stygnące frytki',3,0,0,'Na koniec tej i następnej twojej tury zadaj 1 obrażenie każdemu wrogiemu stronnikowi.'],
 ['Kong Strong',1,0,0,'Daj swojemu stronnikowi +2 ataku do końca tej tury.'],
 ['Snajper wiśniowy',3,0,0,'Daj swoim stronnikom +1/+1. Jako Kondzio dajesz +2/+2 i upijasz się. Przeciw Kondziowi możesz zamiast premii upić go.'],
 ['Żelazna dupa',1,0,0,'Daj swojemu stronnikowi +2 zdrowia. Kalgon dostaje +4.'],
 ['Deszcz jajek',2,0,0,'Zadaj 1 obrażenie wszystkim stronnikom po obu stronach stołu.'],
 ['Spuchlito',5,6,4,'Mam w dupie wszystko. Nie można wskazać go zaklęciem ani mocą bohatera.'],
 ['Neo z kochanką',4,5,6,'Wybierz Mię 3/1 i Neo 1/5 albo Kochanków 5/6 z 25% szans na utratę ataku.'],
 ['Kosel Pogromca',7,6,6,'Do końca następnej tury rywala wyłącza wszystkich pozostałych stronników na stole.','Kosel']
];
const duoTokens=[
 ['Mia',2,3,1,'Jedna z dwóch postaci z karty „Neo z kochanką”.'],
 ['Neo',2,1,5,'Jedna z dwóch postaci z karty „Neo z kochanką”.'],
 ['Kochankowie',4,5,6,'Przy każdym ataku mają 25% szans, że się rozkojarzą i nikogo nie uderzą.']
];
const RTX=31;
const techCards=[
 ['RTX 1650 Rafenkosa',3,5,4,'Rozpada się na koniec twojej drugiej pełnej tury po wystawieniu.','RTX 1650']
];
const isTech=id=>Number.isInteger(id)&&id>=RTX&&id<RTX+techCards.length;
const sourceCard=id=>id>=MIA&&id<=LOVERS?PAIR:id;
const canSplit=p=>p.board.length<=3;
const pairStrategy=(p,e)=>canSplit(p)&&(p.hand.includes(22)||e.board.filter(u=>u.hp<=3).length>=2)?'split':'combo';
function deploy(id,choice,p,e,create){
 if(id===KOSEL){
  for(const u of [...p.board,...e.board]){
   u.offlineUntil=e.id+1;
   u.ready=false
  }
 }
 const ids=id!==PAIR?[id]:choice==='split'?[MIA,NEO]:[LOVERS];
 for(const key of ids){
  const u=create(key);
  if(key===RTX){u.life=2;u.booting=true}
  p.board.push(u)
 }
}
function playName(c,choice){
 if(c.id===PAIR)return c.name+(choice==='split'?' → Mia i Neo':' → Kochankowie');
 if(c.id===KOSEL)return c.name+' • Awaria sieci do końca tury rywala!';
 return c.name
}
const kebabCard=id=>Number.isInteger(id)&&id>=2&&id!==19&&id<20+extraCards.length;
const collectible=id=>kebabCard(id)||isTech(id);
const collectionSize=17+extraCards.length+techCards.length;
const packStock=(p,it)=>it?p.it:p;
const packSize=it=>it?techCards.length:collectionSize-techCards.length;
const inSet=(id,it)=>it?isTech(id):kebabCard(id);
function packPlan(p,it=false){
 const stock=packStock(p,it);
 const fixed=it?(stock.opened<2?[RTX]:[]):stock.opened===0?[16,17,18]:stock.opened===1?[17,18]:[];
 const pool=cards.filter(c=>inSet(c.id,it)&&!p.gold.includes(c.id)).map(c=>c.id);
 return {fixed,pool,count:stock.opened===0?0:Math.min(3-fixed.length,pool.length)}
}
function wearOut(p){
 const broken=[];
 for(const u of p.board){
  if(u.id!==RTX||u.silenced)continue;
  if(u.booting){delete u.booting;continue}
  if(!u.offlineUntil&&--u.life===0)broken.push(u.key)
 }
 if(!broken.length)return null;
 p.board=p.board.filter(u=>!broken.includes(u.key));
 return {id:RTX,side:p.id,broken}
}
const breakLog=x=>x.broken.length>1?'Obie karty RTX 1650 Rafenkosa się rozpadły!':'RTX 1650 Rafenkosa się rozpada!';
const isAimed=id=>[12,13,15,17,21,23].includes(id);
const cherryChoice=(p,e)=>p.hero!==3&&e.hero===3;
function expansionBlock(id,p,e){
 if((id===21||id===23||id===22&&!cherryChoice(p,e))&&!p.board.length)return 'Najpierw wystaw stronnika.';
 if(id===24&&!p.board.length&&!e.board.length)return 'Na stole nie ma stronników.';
 return ''
}
function legalExpansion(id,p,e,t,choice){
 if(expansionBlock(id,p,e)||isAimed(id)&&!canAimAt(t))return false;
 if(id===21||id===23)return p.board.includes(t);
 if(id===PAIR)return choice==='combo'||(choice==='split'&&canSplit(p));
 if(id!==22)return true;
 return cherryChoice(p,e)?choice==='drink'||(choice==='buff'&&p.board.length>0):choice==null
}
function cheer(p,e){
 if(!cherryChoice(p,e))return undefined;
 return !p.board.length||(p.board.length===1&&e.board.length>=3&&!e.pendingDrink)?'drink':'buff'
}
function shieldBonus(t){return t.id===16?4:2}
function expansionEffect(id,p,e,t,choice,say){
 if(id===20){
 (p.fries??=[]).push(2);
 say('Stygnące frytki • dwa uderzenia na koniec twoich tur.')
 }
 if(id===21){t.atk+=2;t.rushBonus=(t.rushBonus||0)+2}
 if(id===22){
 const drink=choice==='drink',amount=p.hero===3?2:1;
 if(!drink)for(const u of p.board){u.atk+=amount;u.hp+=amount;u.max+=amount}
 if(drink||p.hero===3)(drink?e:p).pendingDrink=true;
 say(drink?'Kondzio będzie pijany w swojej następnej turze.':amount===2?'Twoi stronnicy +2/+2. W następnej turze Kondzio będzie pijany.':'Twoi stronnicy +1/+1.')
 }
 if(id===23){const n=shieldBonus(t);t.hp+=n;t.max+=n}
 if(id===24)for(const u of [...p.board,...e.board])u.hp--
}
function waveHit(u,n){return {key:u.key,delta:n,killed:u.hp+n<=0}}
function expansionCue(id,p,e,t,choice){
 const drink=choice==='drink';
 return {choice,bonus:p.hero===3?2:1,
 wave:id===24?[...p.board,...e.board].map(u=>waveHit(u,-1)):
 id===22&&!drink?p.board.map(u=>waveHit(u,p.hero===3?2:1)):undefined}
}
function endEffects(p,e){
 for(const u of [...p.board,...e.board])if(u.offlineUntil===p.id+1)delete u.offlineUntil;
 p.drunk=false;
 for(const u of p.board)if(u.rushBonus){u.atk-=u.rushBonus;delete u.rushBonus}
 const n=p.fries?.length||0;
 if(!n)return null;
 const cue={id:20,side:p.id,pulse:n,wave:e.board.map(u=>waveHit(u,-n))};
 p.fries=p.fries.map(turns=>turns-1).filter(Boolean);
 for(const u of e.board)u.hp-=n;
 e.board=e.board.filter(u=>u.hp>0);
 return cue
}
function beginEffects(p){
 p.drunk=!!p.pendingDrink;
 p.pendingDrink=false
}
function actualTarget(p,e,chosen,roll){
 if(!p.drunk)return chosen;
 const guards=e.board.filter(guardsHero);
 const others=(guards.length?guards:[e,...e.board]).filter(t=>t!==chosen);
 return others.length&&roll(2)===0?others[roll(others.length)]:chosen
}
function hasNewCard(id){return id>=20&&id<DRIVER&&collectible(id)}
function availableCopies(profile,id){return id>=20&&kebabCard(id)?cardLimit(id):profile.copies[id]||0}
function packRoom(p,it=false){
 const {opened}=packStock(p,it);
 const missing=packSize(it)-p.gold.filter(id=>inSet(id,it)).length;
 if(!missing)return 0;
 return (opened===0?1:0)+Math.ceil((missing+(opened<2?(it?1:2):0))/3)
}
function friesLog(x){return 'Stygnące frytki • '+(x.wave.length?'−'+x.pulse+' zdrowia, trafieni stronnicy: '+x.wave.length:'brak celów')}
function eggValue(p,e){
 const loss=board=>board.reduce((sum,u)=>sum+(u.hp===1?4+u.atk:1),0);
 return loss(e.board)-loss(p.board)
}
const heroes=[
 {name:'Chrzanito',power:'Złota porcja',text:'Przywołaj Falafela 2/2.',cost:2,icon:2,color:'#ffb632'},
 {name:'gAi Gracjanusz',power:'Vibe Code',text:'Zamień wybraną wrogą jednostkę w AI Slop 1/1.',cost:5,targeted:true,icon:19,color:'#56daff'},
 {name:'Rafenkos',power:'Wyśmiej chujowy sprzęt',text:'Wycisz wrogą jednostkę. Usuń jej zdolności i wzmocnienia.',cost:2,targeted:true,icon:13,color:'#60ebad'},
 {name:'Kondzio',power:'Zakazany przepis',text:'Dobierz kartę i strać 1 zdrowia.',cost:2,icon:14,color:'#ce8aff'}
];
const guardsHero=u=>!!cards[u.id].guard&&!u.silenced&&!u.offlineUntil;
function powerBlock(p,e){
 const hero=heroes[p.hero];
 if(p.used)return 'Moc wykorzystana w tej turze.';
 if(p.mana<hero.cost)return 'Potrzebujesz '+hero.cost+' energii.';
 if(hero.targeted&&e.board.length&&!e.board.some(canAimAt))return 'Nie możesz wskazać Spuchlito mocą bohatera.';
 if(hero.targeted&&!e.board.length)return 'Na stole nie ma wrogich jednostek.';
 if(p.hero===0&&p.board.length>=5)return 'Na stole brakuje miejsca.';
 if(p.hero===3&&(!p.deck.length||p.hand.length>=7))return 'Potrzebujesz karty w talii i miejsca w ręce.';
 return ''
}
function castPower(p,e,summon,drawCard,target){
 const hero=heroes[p.hero];
 if(!hero||powerBlock(p,e))return false;
 if(hero.targeted&&(!canAimAt(target)||!e.board.includes(target)))return false;
 p.mana-=hero.cost;p.used=true;p.casts=(p.casts||0)+1;
 p.lastTarget=hero.targeted?target.key:null;
 if(p.hero===0)p.board.push(summon());
 if(p.hero===1){
 const {key,owner,ready}=target;
 e.board[e.board.indexOf(target)]={id:19,key,owner,ready,offlineUntil:target.offlineUntil,atk:1,hp:1,max:1}
 }
 if(p.hero===2){
 const base=cards[target.id];
 target.atk=base.atk;target.max=base.hp;target.hp=Math.min(target.hp,base.hp);
 target.silenced=true;delete target.hungry;delete target.rushBonus
 }
 if(p.hero===3){drawCard(p);p.hp--}
 return true
}
function powerLog(p,t){
 const h=heroes[p.hero];
 return h.name+' • '+h.power+(h.targeted?' → '+cards[t.id].name+(p.hero===1?' → AI Slop 1/1':' (wyciszenie)'):'')
}
function offensiveTargets(enemy){
 return (enemy.board.some(guardsHero)?enemy.board:[enemy,...enemy.board]).filter(canAimAt)
}
// Save only public information from before the spell resolves.
function spellCue(id,p,e,t,choice){
 return {...expansionCue(id,p,e,t,choice),id,side:p.id,key:t?.key,unit:t?.atk?t.id:null,hero:t&&!t.atk?t.hero:null,
  delta:id===23?shieldBonus(t):id===12?-3:id===13?Math.min(5,t.max-t.hp):id===15?2:0,
  killed:id===12&&t.hp<=3,banished:id===17&&(t.id===16||e.hand.length>=7),
  drawn:id===14?Math.min(2,p.deck.length,7-p.hand.length+1):0}
}
// Lineups are identified by their sorted card ids, including duplicate copies.
const lineup=list=>JSON.stringify([...list].sort((a,b)=>a-b));
const trainingDeck=[2,25,5,26,17,7,18,27,12,3,31,6,8,16,9,20,21,22,23,24];
// Each row is a completed game from one seat's perspective. No player names or profile keys.
const resultsSchema=`CREATE TABLE IF NOT EXISTS ks_results_07(
 receipt TEXT PRIMARY KEY, mode TEXT NOT NULL, hero INTEGER NOT NULL,
 deck TEXT NOT NULL, label TEXT NOT NULL, played TEXT NOT NULL, outcome INTEGER NOT NULL)`;
function lineupName(profile,list){
 const saved=profile.book, current=saved?.items?.[saved.index],key=lineup(list);
 if(current&&lineup(current.list)===key)return current.name;
 return saved?.items?.find(x=>lineup(x.list)===key)?.name||'Talia własna'
}
function record(db,receipt,mode,hero,deck,label,played,outcome,guard='',args=[]){
 return db.prepare('INSERT OR IGNORE INTO ks_results_07 (receipt,mode,hero,deck,label,played,outcome) SELECT ?,?,?,?,?,?,? '+guard)
 .bind(receipt,mode,hero,lineup(deck),label,JSON.stringify([...new Set(played.filter(collectible))]),outcome,...args)
}
function onlineRecords(db,r,g){
 if(!g.played)return [];
 return [db.prepare(resultsSchema),...g.p.map((p,i)=>{
 const start=g.lists[i^g.swap];
 const outcome=p.hp>0?1:g.p[1-i].hp>0?-1:0;
 return record(db,crypto.randomUUID(),'online',p.hero,start.list,start.label||'Talia własna',g.played[i],outcome,
 'WHERE EXISTS (SELECT 1 FROM kebab_v6 WHERE id=? AND v=? AND a=? AND b=?)',[r.id,r.v,r.a,r.b])
 })]
}
async function recordPractice(db,m){
 // Browser-reported practice is isolated from matchmaking, wins and rewards.
 if(typeof m.run!=='string'||!/^[0-9a-f]{48}$/.test(m.run)||![-1,0,1].includes(m.outcome)||
 ![m.player,m.bot].every(h=>Number.isInteger(h)&&heroes[h])||
 !Array.isArray(m.played)||m.played.length!==2)return {error:'format'};
 const key=await profileHash(m.token);
 const row=await db.prepare('SELECT data FROM kebab_profiles_v1 WHERE id=?').bind(key).first();
 if(!row)return {error:'absent'};
 const profile=JSON.parse(row.data);
 if(!legalDeck(m.deck,profile)||!m.played.every((a,i)=>Array.isArray(a)&&a.length<=20&&a.every(k=>k===2||k===19||k===MIA||k===NEO||(i?trainingDeck:m.deck).includes(k))))return {error:'format'};
 const receipt=await digest('practice/'+key+'/'+m.run);
 await db.batch([db.prepare(resultsSchema),
 record(db,receipt+'/p','practice',m.player,m.deck,lineupName(profile,m.deck),m.played[0],m.outcome),
 record(db,receipt+'/b','bot',m.bot,trainingDeck,'Talia bota',m.played[1],-m.outcome)]);
 return {saved:true}
}
async function readStats(db,m){
 if(!await isOwner(m.secret))return {error:'denied'};
 const summary='COUNT(*) AS n, SUM(CASE WHEN outcome=1 THEN 1 ELSE 0 END) AS wins, SUM(CASE WHEN outcome=0 THEN 1 ELSE 0 END) AS draws';
 const cardQuery=column=>db.prepare(`SELECT mode,c.value AS item,count(DISTINCT r.rowid) AS n,
 count(DISTINCT CASE WHEN outcome=1 THEN r.rowid END) AS wins,
 count(DISTINCT CASE WHEN outcome=0 THEN r.rowid END) AS draws
 FROM ks_results_07 r, json_each(r.${column}) c GROUP BY mode,c.value`);
 const [,byHero,byDeck,inDeck,played]=await db.batch([db.prepare(resultsSchema),
 db.prepare('SELECT mode,hero AS item,'+summary+' FROM ks_results_07 GROUP BY mode,hero'),
 db.prepare('SELECT mode,deck AS item,MIN(label) AS label,'+summary+' FROM ks_results_07 GROUP BY mode,deck ORDER BY n DESC,deck'),
 cardQuery('deck'),cardQuery('played')]);
 return {heroes:byHero.results,decks:byDeck.results,cards:inDeck.results,played:played.results,
 names:cards.map(c=>collectible(c.id)?c.name:null),characters:heroes.map(h=>h.name)}
}
// Public comparison is deliberately restricted to the two computer seats.
async function botRates(db){
 const [, , totals]=await db.batch([
 db.prepare(resultsSchema),
 db.prepare('CREATE INDEX IF NOT EXISTS ks_result_modes ON ks_results_07(mode,outcome)'),
 db.prepare(`SELECT mode,COUNT(*) AS games,SUM(CASE WHEN outcome=1 THEN 1 ELSE 0 END) AS wins
 FROM ks_results_07 WHERE mode IN ('bot','evoBot') GROUP BY mode`)
 ]);
 const forMode=mode=>{
 const row=totals.results.find(row=>row.mode===mode);
 return {games:row?.games??0,wins:row?.wins??0}
 };
 return {classic:forMode('bot'),evo:forMode('evoBot')}
}
// Contextual bandit. Each feature gets one vote per bot loss, regardless of repeats.
// A neutral prior keeps one unlucky game from replacing the tactical evaluation.
function preference(memory,key,prior=7){
 const row=memory[key];
 return row?row[1]/(row[0]+prior):0
}
function evoChance(){return random(10000)/10000}
function evoDeck(memory,opponent){
 // Keep early plays, a guard, removal and one legendary. Learn the remaining slots.
 const deck=[2,5,5,7,11,4,6,12,15,16,17,18];
 const used=id=>deck.filter(k=>k===id).length;
 const options=cards.filter(c=>collectible(c.id)).map(c=>c.id);
 while(deck.length<20){
 const available=options.filter(id=>used(id)<cardLimit(id)&&
 (cards[id].atk||deck.filter(k=>!cards[k].atk).length<7)&&
 (cards[id].cost<4||deck.filter(k=>cards[k].cost>=4).length<7));
 const score=id=>2*preference(memory,'deck/'+id)+1.4*preference(memory,'match/'+opponent+'/'+id)+
 1.15*preference(memory,'card/'+id)+.55*preference(memory,'pair/15/'+id)+
 (used(id)?-.17:.18)+(id===12 ? .32 : 0)+(id===3 ? .2 : 0)+evoChance()*.9;
 const pool=available.map(id=>({id,s:score(id)})).sort((a,b)=>b.s-a.s);
 const pick=evoChance()<.12?pool[random(pool.length)]:pool[0];
 deck.push(pick.id)
 }
 return mix(deck)
}
function rememberChoices(g,keys){
 for(const key of keys)g.evo.trace[key]=true
}
function evoPolicy(p,e,round,memory,last,previousEnemy){
 // e is a public view. Never give the policy the rival hand, deck or upcoming draws.
 const moves=[],own=p.board,enemy=e.board;
 const guards=enemy.filter(guardsHero),legal=guards.length?guards:[e,...enemy];
 const ready=own.filter(x=>x.ready&&!x.offlineUntil),swing=ready.reduce((n,x)=>n+x.atk,0);
 const danger=enemy.reduce((n,u)=>n+u.atk,0);
 const phase=round<=3?'early':round<=6?'mid':'late';
 const state=danger>=p.hp?'danger':own.length<enemy.length?'behind':e.hp<=8?'finish':'level';
 const history=memory['opponent/'+e.hero]?.[0]||0;
 const chance=id=>((memory['faced/'+e.hero+'/'+id]?.[0]||0)+1)/(history+4);
 const risk=p.hp<=danger+3&&!own.some(guardsHero);
 const threat=u=>u.atk+.33*u.hp+(u.hungry?24:0)+(guardsHero(u)?3:0);
 function add(move,base,tag,context=[],winning=false){
 const keys=['move/'+tag,'phase/'+phase+'/'+tag,'state/'+state+'/'+tag,'versus/'+e.hero+'/'+tag,...context];
 if(previousEnemy!=null)keys.push('reply/'+previousEnemy+'/'+tag);
 const bias=keys.reduce((total,k)=>total+preference(memory,k),0);
 const exploration=1/Math.sqrt(1+(memory[keys[0]]?.[0]||0));
 const score=base+Math.max(-3.3,Math.min(3.3,bias*1.35))+exploration*.44+evoChance()*.27;
 moves.push({move,keys,score:winning?10000+base:score})
 }
 for(const u of ready)for(const t of legal){
 const face=t===e,kill=!face&&u.atk>=t.hp,die=!face&&u.hp<=retaliation(t);
 const tag=face?'face':kill?(die?'trade':'clean'):'chip';
 const base=face?3.1+u.atk*.55+(e.hp<=9?2:0):
 (kill?5+threat(t):2+.46*threat(t))-(die ? .81*u.atk:0)-Math.max(0,u.atk-t.hp)*.38;
 add({op:'attack',unit:u.key,target:t.key},base,tag,
 ['attack/'+u.id+'/'+tag],face&&swing>=e.hp)
 }
 const unique=new Set();
 p.hand.forEach((id,index)=>{
 const c=cards[id];
 if(expansionBlock(id,p,e)||unique.has(id)||c.cost>p.mana||(c.atk&&own.length>=5))return;
 unique.add(id);
 const candidates=isAimed(id)?classicTargets(p,id,e):[null];
 for(const t of candidates){
 const action={op:'play',index,target:t?.key};
 const keys=['card/'+id,'matchplay/'+e.hero+'/'+id];
 if(last!=null)keys.push('pair/'+last+'/'+id);
 if(t)keys.push('target/'+id+'/'+(t===p||t===e?'hero':t.id));
 let score=4+c.cost*.75,win=false;
 switch(id){
 case PAIR:action.choice=pairStrategy(p,e);keys.push('pairMode/'+action.choice);break;
 case KOSEL:score+=enemy.length*2-ready.length*5;break;
 case 20:
 if(!enemy.length)continue;
 score=2+enemy.reduce((n,u)=>n+(u.hp<=2?3:1),0);break;
 case 21:
 if(!t.ready)continue;
 win=!guards.length&&swing+2>=e.hp;
 score=10+Number(enemy.some(u=>u.hp>t.atk&&u.hp<=t.atk+2))*3;break;
 case 22:
 action.choice=cheer(p,e);
 if(action.choice==='drink'){
 if(!enemy.length||e.pendingDrink)continue;
 score=2+2*enemy.length
 }else{
 win=!guards.length&&ready.length>0&&swing+ready.length*(p.hero===3?2:1)>=e.hp;
 score=3+2*own.length+ready.length
 }
 keys.push('cherry/'+(action.choice||p.hero));break;
 case 23:score=t.id===16?13:3+.5*t.atk+(guardsHero(t)?4:0);break;
 case 24:score=eggValue(p,e);if(score<=0)continue;break;
 case 12:
 win=t===e&&t.hp<=3;
 score=t===e?(t.hp<=swing+3?22:t.hp<=8?5:1.6):t.hp<=3?6+threat(t):1+.46*threat(t);
 break;
 case 13:
 score=Math.min(5,t.max-t.hp)+(t===p&&risk?13:0)+(t!==p&&guardsHero(t)?2:0);break;
 case 14:
 if(p.hand.length>6||p.deck.length<2)continue;
 score=p.hand.length<=3?8:3;break;
 case 15:
 win=t.ready&&!guards.length&&swing+2>=e.hp;
 score=t.ready?10+t.atk*.24:3+(guardsHero(t)?4:0);break;
 case 17:
 score=t.id===16?80:t.id===19 ? .25 : threat(t)*.77+(guardsHero(t)&&swing>=e.hp?22:0)+
 (e.handCount===7?4:0);break;
 case 18:score=enemy.some(u=>u.id===16)?82:3.6-2*chance(16);break;
 case 16:score=10+enemy.filter(u=>isKebab(u.id)).length*1.8-own.filter(u=>isKebab(u.id)).length*1.5-2*chance(17)-2*chance(18);break;
 case 10:score=4+own.length+ready.length*1.6;win=!guards.length&&ready.length>0&&swing+ready.length>=e.hp;break;
 case 7:score=p.hp<=19?(risk?16:7):3;break;
 case 3:if(!p.deck.length)continue;score=p.hand.length<=3?8:5;break;
 default:
 if(c.fast){score+=1.3;win=!guards.length&&swing+c.atk>=e.hp}
 if(c.guard)score+=risk?12:chance(8)*1.6
 }
 add(action,score,'play'+id,keys,win)
 }
 });
 if(!powerBlock(p,e)){
 const h=heroes[p.hero];
 for(const t of h.targeted?enemy.filter(canAimAt):[null]){
 let score=3.5;
 if(p.hero===1){
 if(t.id===19)continue;
 score=threat(t)-1+(guardsHero(t)&&swing>=e.hp?30:0)
 }
 if(p.hero===2){
 score=t.hungry?45:(guardsHero(t)?(swing>=e.hp?30:4):0)+Math.max(0,t.atk-cards[t.id].atk)*2+Math.max(0,t.max-cards[t.id].hp);
 if(!score)continue
 }
 if(p.hero===3){if(p.hp<=3||risk)continue;score=p.hand.length<3?6:1.5}
 add({op:'power',target:t?.key},score,'power'+p.hero,t?['powerTarget/'+p.hero+'/'+t.id]:[])
 }
 }
 const best=moves.sort((a,b)=>b.score-a.score)[0];
 if(!best||best.score<=0)return {move:{op:'end'},keys:[]};
 // Occasionally explore another competitive move, never pass up a known finishing blow.
 if(best.score<10000&&moves.length>1&&evoChance()<.08){
 const pool=moves.filter(m=>m.score>=best.score-1.6&&m.score>0);
 return pool[random(pool.length)]
 }
 return best
}
// One persistent model, separate server-authoritative practice sessions. A frozen snapshot
// keeps a running game's strategy consistent while other matches update the shared model.
const EVO_TTL=86400000;
const evoModel='CREATE TABLE IF NOT EXISTS ks_evo_model_v1(feature TEXT PRIMARY KEY, n INTEGER NOT NULL, net INTEGER NOT NULL)';
const evoSessions='CREATE TABLE IF NOT EXISTS ks_evo_games_v1(id TEXT PRIMARY KEY, v INTEGER NOT NULL, expires INTEGER NOT NULL, state TEXT NOT NULL, memory TEXT NOT NULL)';
// Match count remains independent of the model, including results before 0.8.2.
const evoCounts=`SELECT COUNT(*) AS games,
 COALESCE((SELECT n FROM ks_evo_model_v1 WHERE feature='lossLessons'),0) AS lessons
 FROM ks_results_07 WHERE mode='evoBot'`;
function evoView(g,v,now){
 return {...view(g,0,v,now),evo:{classic:!!g.evo.classic,games:g.evo.games,completed:!!(g.evo.completed??g.evo.learned),learned:!!g.evo.learned,
 player:g.p[0].hero,bot:g.p[1].hero,decisions:g.evo.decisions}}
}
async function evolutionStart(db,m,id,now){
 const key=await profileHash(m.profileKey);
 if(!key||![m.playerHero,m.botHero].every(k=>Number.isInteger(k)&&heroes[k]))return {status:'invalid'};
 const profileRow=await db.prepare('SELECT data FROM kebab_profiles_v1 WHERE id=?').bind(key).first();
 if(!profileRow)return {status:'invalid'};
 const profile=JSON.parse(profileRow.data);
 if(!legalDeck(m.deck,profile))return {status:'invalid'};
 const classic=m.classic===true;
 const res=await db.batch([db.prepare(evoSessions),db.prepare(evoModel),db.prepare(resultsSchema),
 db.prepare('CREATE INDEX IF NOT EXISTS ks_evo_expiry ON ks_evo_games_v1(expires)'),
 db.prepare('DELETE FROM ks_evo_games_v1 WHERE expires<=?').bind(now),
 db.prepare(evoCounts),db.prepare('SELECT feature,n,net FROM ks_evo_model_v1'+(classic?' WHERE 0':''))]);
 const memory=Object.fromEntries(res.at(-1).results.map(row=>[row.feature,[row.n,row.net]]));
 const botList=classic?mix([...trainingDeck]):evoDeck(memory,m.playerHero);
 const g=start(now,[
 {account:key,season:!!profile.winter,looks:worn(profile),hero:m.playerHero,name:profile.name,portrait:profile.avatar,gold:profile.gold,label:lineupName(profile,m.deck),list:mix([...m.deck])},
 {hero:m.botHero,name:classic?heroes[m.botHero].name:'Ewolucja',portrait:1,gold:[],list:botList}],0);
 g.evo={classic,games:res.at(-2).results[0].games,trace:{},decisions:0};
 const bot=g.p[1];
 replaceHand(g,bot,{op:'choose',indices:bot.hand.flatMap((id,i)=>cards[id].cost>=4||id===13?[i]:[])},now);
 g.deadline=now+EVO_TTL;
 const added=await db.prepare('INSERT OR IGNORE INTO ks_evo_games_v1(id,v,expires,state,memory) VALUES (?,1,?,?,?)')
 .bind(id,g.deadline,JSON.stringify(g),JSON.stringify(memory)).run();
 if(added.meta.changes)return evoView(g,1,now);
 return null
}
function evoBotTurn(g,memory,now){
 const [human,bot]=g.p;
 const publicFoe={key:human.key,hp:human.hp,hero:human.hero,pendingDrink:human.pendingDrink,board:human.board,handCount:human.hand.length};
 if(g.evo.classic){
 const action=classicChoice(bot,publicFoe);
 return step(g,1,action,now)||step(g,1,{op:'end'},now)
 }
 const {move,keys}=evoPolicy(bot,publicFoe,g.round,memory,g.evo.last,g.evo.enemy);
 const played=move.op==='play'?bot.hand[move.index]:null;
 if(!step(g,1,move,now))return step(g,1,{op:'end'},now);
 if(move.op==='end')g.evo.last=null;
 else{
 rememberChoices(g,keys);g.evo.decisions++;
 if(played!==null)g.evo.last=played
 }
 return true
}
function evolutionWrites(db,g,id,v){
 const [human,bot]=g.p;
 const result=human.hp>0?1:bot.hp>0?-1:0;
 const guard='WHERE EXISTS (SELECT 1 FROM ks_evo_games_v1 WHERE id=? AND v=?)';
 const writes=[
 record(db,id+'/evo-player',g.evo.classic?'practice':'evoPlayer',human.hero,g.lists[0].list,g.lists[0].label,g.played[0],result,guard,[id,v]),
 record(db,id+'/evo-bot',g.evo.classic?'bot':'evoBot',bot.hero,g.lists[1].list,g.evo.classic?'Talia bota':'Ewolucja',g.played[1],-result,guard,[id,v])
 ];
 // A human victory is the only result that changes any policy or opponent feature.
 g.evo.completed=true;
 winterWrite(db,writes,g,0,'SELECT 1 FROM ks_evo_games_v1 WHERE id=? AND v=?',[id,v]);
 g.evo.learned=!g.evo.classic&&result===1;
 if(!g.evo.learned)return writes;
 const hero=human.hero;
 rememberChoices(g,['lossLessons','opponent/'+hero,'hero/'+bot.hero,
 ...g.played[0].map(k=>'faced/'+hero+'/'+k)]);
 for(const k of g.lists[1].list)rememberChoices(g,['deck/'+k,'match/'+hero+'/'+k]);
 writes.push(db.prepare(`INSERT INTO ks_evo_model_v1(feature,n,net)
 SELECT value,1,-1 FROM json_each(?) ${guard}
 ON CONFLICT(feature) DO UPDATE SET n=n+1,net=net-1`).bind(JSON.stringify(Object.keys(g.evo.trace)),id,v));
 return writes
}
async function evolutionGame(db,m,id,now){
 if(m.op==='join'){
 const created=await evolutionStart(db,m,id,now);
 if(created)return created
 }
 const read=()=>db.prepare('SELECT v,state,memory FROM ks_evo_games_v1 WHERE id=? AND expires>?').bind(id,now).first();
 const row=await read();
 if(!row)return {status:'gone'};
 const g=JSON.parse(row.state),v=row.v;
 if(g.finished||m.v!==v)return evoView(g,v,now);
 if(m.op==='poll'&&(g.turn!==1||g.opening))return {status:'same',left:g.deadline-now};
 let changed=false;
 if(m.op==='quit'||m.op==='cancel'){
 g.finished=true;g.opening=false;g.reason='Trening przerwany.';g.p[0].hp=0;changed=true
 }else if(g.turn===1&&!g.opening&&m.op==='poll'){
 changed=evoBotTurn(g,JSON.parse(row.memory),now)
 }else if(g.turn===0&&['choose','play','attack','power','end'].includes(m.op)){
 const card=m.op==='play'?g.p[0].hand[m.index]:null;
 changed=step(g,0,m,now);
 if(changed&&card!=null)g.evo.enemy=card
 }
 if(!changed)return evoView(g,v,now);
 g.deadline=now+EVO_TTL;
 const completed=g.finished&&m.op!=='quit'&&m.op!=='cancel';
 const writes=completed?evolutionWrites(db,g,id,v):[];
 if(g.finished)delete g.evo.trace;
 writes.push(db.prepare('UPDATE ks_evo_games_v1 SET state=?,v=v+1,expires=? WHERE id=? AND v=? RETURNING v')
 .bind(JSON.stringify(g),now+(g.finished?RESULT:EVO_TTL),id,v));
 if(completed)writes.push(db.prepare(evoCounts));
 const res=await db.batch(writes);
 if(!res[completed?res.length-2:res.length-1].results.length){
 const latest=await read();return latest?evoView(JSON.parse(latest.state),latest.v,now):{status:'gone'}
 }
 const reply=evoView(g,v+1,now);
 if(completed){
 const counts=res.at(-1).results[0];
 reply.evo.updated=counts.games;
 reply.evo.lessons=counts.lessons
 }
 return reply
}
// Resolve once, before the turn draw. Keep the pre-draw slots for the animation.
function feast(p,e,say){
 const chef=p.board.find(u=>u.id===16&&u.hungry&&!u.offlineUntil&&u.hp>0);
 if(!chef)return null;
 chef.hungry=false;
 const event={chef:chef.key,owner:p.id,table:[],hands:[[],[]],total:0};
 for(const side of [p,e]){
 side.board=side.board.filter(u=>{
 if(!isKebab(u.id))return true;
 event.table.push({key:u.key,id:u.id,owner:side.id});
 return false
 });
 side.hand=side.hand.filter((id,index)=>{
 if(!isKebab(id))return true;
 event.hands[side.id].push({id,index});
 return false
 })
 }
 event.total=event.table.length+event.hands[0].length+event.hands[1].length;
 say('Uczta Kalgona! Zjedzone kebaby – '+event.total+' (stół '+event.table.length+', ręce '+(event.total-event.table.length)+')');
 return event
}
// Never include the opponent's hand identities or positions, even after removal.
function feastView(event,seat){
 if(!event)return null;
 return {chef:event.chef,owner:event.owner^seat,total:event.total,afterSpell:event.afterSpell||0,
 table:event.table.map(u=>({...u,owner:u.owner^seat})),
 mine:event.hands[seat],theirs:event.hands[1-seat].length}
}
function biteGap(n){return Math.max(370,Math.min(590,Math.floor(4100/Math.max(1,n-1))))}
function feastDuration(n){return n?3540+(n-1)*biteGap(n):2400}
// Snapshots contain public combatants only. Capture damage before the server removes casualties.
const distractedLog='Kochankowie się rozkojarzyli! Atak przepada.';
const retaliation=t=>t.offlineUntil?0:t.atk||0;
function strikeCue(u,t,side,roll){
 const distracted=u.id===LOVERS&&!u.silenced&&roll(4)===0;
 const damage=distracted?0:u.atk,counter=distracted?0:retaliation(t);
 return {side,source:u.key,target:t.key,id:u.id,hp:u.hp,distracted,
 damage,counter,falls:u.hp<=counter,lethal:t.hp<=damage}
}
function lastCombatSeq(g){
 return Math.max(g.kalgonExits?.at(-1)?.seq??0,g.strikes?.at(-1)?.seq??0,g.spells?.at(-1)?.seq??0)
}
// A transformation keeps the unit key, so compare only keys that still represent Kalgon.
function kalgonKeys(players){
 return players.flatMap(p=>p.board.filter(u=>u.id===16).map(u=>u.key))
}
function lostKalgon(before,after){
 return before.some(key=>!after.includes(key))
}
// Hero indices stay identical to the saved profiles. Empty slots are intentional.
// Record: [audio file stem under voice/, subtitle, milliseconds].
const gestures=['hi','threat','thanks','well'];
const gestureNames=['Witaj','Groźba','Dziękuję','Pochwała'];
const silentRole=()=>({hi:null,threat:null,thanks:null,well:null,vs:[null,null,null,null]});
const lines=[
 silentRole(), // Chrzanito
 {
 hi:['hi','Witaj, towarzyszu!',1869],
 threat:['threat','Twoja stara.',1277],
 thanks:['thanks','A dziękuję, dziękuję.',2183],
 well:['well','Dobre zagranie, cwelu.',1568],
 vs:[
 ['vs0','Oj, Chrzaniu, lepiej zajmij się Kalgonem. A ja będę zarządzał tokenami.',4969],
 null,
 ['vs2','To co, Rafenko? Szybki wpierdol, a potem idziemy dalej kręcić bekę z Kalgona?',5399],
 ['vs3','Uuu, Kondzio, nie chcesz pożyczyć trochę tokenów?',4412]
 ]
 },
 silentRole(), // Rafenkos
 silentRole()  // Kondzio
];
const speechGap=4000;
function openingLines(players,first){
 const result=[];
 for(const side of [first,1-first]){
 const id=players[side].hero,other=players[1-side].hero;
 const line=lines[id].vs[other]||(id===other&&lines[id].hi);
 if(line&&!result.some(x=>x.line[0]===line[0]))result.push({side,line})
 }
 return result
}
function entranceLength(players,first=0){
 const cues=openingLines(players,first);
 return cues.length?980+cues.reduce((n,x)=>n+x.line[2]+250,0):2430
}
const OWNER_DIGEST='a380c614eb9842f80415b9ac3b33a63babdb982bdecdca8f642284e7f7badde1';
const validAmount=(n,max)=>Number.isInteger(n)&&n>=1&&n<=max;
const normalize=p=>{p.coins??=0;p.wins??=0;p.hero??=0;p.copies[19]=0;p.it??={packs:1,opened:0,lastPack:[]};extraCards.forEach((_,i)=>p.copies[i+20]=cardLimit(i+20));return p};
function remaining(p,it){return packRoom(p,it)}
async function digest(text){
 const raw=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));
 return Array.from(new Uint8Array(raw),n=>n.toString(16).padStart(2,'0')).join('')
}
async function isOwner(secret){
 return typeof secret==='string'&&/^[a-f0-9]{64}$/.test(secret)&&(await digest('ks-owner/'+secret))===OWNER_DIGEST
}
async function coupons(db,key,m){
 const q=(sql,...args)=>db.prepare(sql).bind(...args);
 const owner=m.op==='issue';
 if(owner&&!(await isOwner(m.secret)))return {error:'denied'};
 const raw=typeof m.code==='string'?m.code.trim().toUpperCase():'';
 if(!/^[A-Z0-9_-]{4,32}$/.test(raw))return {error:'format'};
 const hash=await digest('ks-promo/'+raw);
 const tables=[
 'CREATE TABLE IF NOT EXISTS ks_codes (code TEXT PRIMARY KEY, amount INTEGER NOT NULL, quota INTEGER NOT NULL)',
 'CREATE TABLE IF NOT EXISTS ks_claims (code TEXT NOT NULL, player TEXT NOT NULL, receipt TEXT NOT NULL, PRIMARY KEY(code,player))'
 ];
 await db.batch(tables.map(sql=>db.prepare(sql)));
 if(owner){
 // Amount zero is reserved for season one. Legacy codes always contain at least one coin.
 const amount=m.kind==='winter'?0:m.kind==='it'?-1:m.amount;
 if((m.kind!=='winter'&&m.kind!=='it'&&!validAmount(amount,100000))||!validAmount(m.quota,100000))return {error:'limit'};
 const r=await q('INSERT OR IGNORE INTO ks_codes VALUES (?,?,?)',hash,amount,m.quota).run();
 return r.meta.changes?{issued:true}:{error:'duplicate'}
 }
 // -1 credits a pack instead of currency. Guard the stock limit and the claim with the same profile revision.
 const gift=await q('SELECT amount FROM ks_codes WHERE code=?',hash).first();
 if(!gift)return {error:'invalidCode'};
 const receipt=crypto.randomUUID();
 let expected=-1,nextStock=null;
 if(gift.amount===-1){
  if(m.passOnly===true)return {error:'invalidCode'};
  const row=await q('SELECT data,rev FROM kebab_profiles_v1 WHERE id=?',key).first();
  if(!row)return {error:'absent'};
  const p=normalize(JSON.parse(row.data));
  if(p.it.packs>=packRoom(p,true))return {error:'itStock',profile:p,rev:row.rev};
  expected=row.rev;
  nextStock=JSON.stringify({...p.it,packs:p.it.packs+1})
 }
 // Only the transaction that creates this receipt can credit the profile.
 const statements=[
 q(`INSERT OR IGNORE INTO ks_claims(code,player,receipt)
 SELECT code,?,? FROM ks_codes WHERE code=? AND (?=0 OR amount=0)
 AND EXISTS (SELECT 1 FROM kebab_profiles_v1 WHERE id=? AND (ks_codes.amount>0 OR (ks_codes.amount=0 AND json_type(data,'$.winter') IS NULL) OR (ks_codes.amount=-1 AND rev=?)))
 AND quota>(SELECT count(*) FROM ks_claims WHERE code=?)`,key,receipt,hash,m.passOnly===true?1:0,key,expected,hash),
 q(`UPDATE kebab_profiles_v1 SET rev=rev+1,
 data=CASE WHEN ? IS NOT NULL THEN json_set(data,'$.it',json(?))
 WHEN (SELECT amount FROM ks_codes WHERE code=?)=0
 THEN json_set(data,'$.winter',json('{}'))
 ELSE json_set(data,'$.coins',COALESCE(json_extract(data,'$.coins'),0)+(SELECT amount FROM ks_codes WHERE code=?)) END
 WHERE id=? AND EXISTS (SELECT 1 FROM ks_claims WHERE code=? AND player=? AND receipt=?)`,nextStock,nextStock,hash,hash,key,hash,key,receipt),
 q('SELECT amount FROM ks_codes JOIN ks_claims USING(code) WHERE code=? AND player=? AND receipt=?',hash,key,receipt),
 q('SELECT data,rev FROM kebab_profiles_v1 WHERE id=?',key)
 ];
 const result=await db.batch(statements),claim=result[2].results[0],entry=result[3].results[0];
 if(!entry)return {error:'absent'};
 return {profile:normalize(JSON.parse(entry.data)),rev:entry.rev,...(claim?(claim.amount===-1?{itAdded:true}:claim.amount===0?{activated:true}:{added:claim.amount}):{error:'invalidCode'})}
}
// Kebabsztołn • alpha 0.13. Cloudflare Pages Function, D1 binding KEBAB_DB.
const LIMIT=90000, QUEUE=14000, LIVE=900000, RESULT=120000;
const init=[
 "CREATE TABLE IF NOT EXISTS kebab_v6(id INTEGER PRIMARY KEY, a TEXT UNIQUE NOT NULL, b TEXT UNIQUE, untilms INTEGER NOT NULL, v INTEGER DEFAULT 0, data TEXT, speech0 TEXT, speech1 TEXT)",
 "CREATE INDEX IF NOT EXISTS kebab_expiry_v6 ON kebab_v6(untilms)"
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
 ['Podwójny Ser',2,0,0,'Daj postaci +2 ataku i +2 zdrowia.'],
 ['Kalgon',6,8,7,'Na początku twojej następnej tury zjada wszystkie kebaby ze stołu i z rąk obu graczy.'],
 ['Spierdalanie na schodach',1,0,0,'Usuń wrogiego Kalgona lub cofnij inną wrogą postać na rękę.','Schody'],
 ['Natalka',2,2,3,'Po zagraniu usuwa wrogiego Kalgona.'],
 ['AI Slop',1,1,1,'Twór Vibe Code. Bez zdolności.'],...extraCards,...duoTokens,...techCards
].map(([name,cost,atk,hp,desc,short],id)=>({name,cost,atk,hp,desc,short:short||name,id,guard:id===6||id===9,fast:id===5||id===8}))

const isKebab=id=>id===4||id===6||id===9;
function special(id,p,e,t,say){
 if(id===16){
 p.board.at(-1).hungry=true;
 say('Kalgon zje kebaby na początku swojej następnej tury.')
 }
 if(id===17){
 e.board=e.board.filter(x=>x.key!==t.key);
 if(t.id===16)say('Kalgon zwiał po schodach!');
 else if(e.hand.length<7)e.hand.push(t.id===LOVERS?PAIR:t.id);
 else say('Pełna ręka rywala. Karta przepada.')
 }
 if(id===18&&e.board.some(u=>u.id===16)){
 e.board=e.board.filter(u=>u.id!==16);say('Natalka przegania Kalgona!')
 }
}
const baseList=()=>[2,2,5,5,13,7,7,11,12,12,14,15,3,3,4,4,6,8,10,9];
const day=()=>Math.floor(Date.now()/86400000);
function newProfile(){
 return {it:{packs:1,opened:0,lastPack:[]},hero:0,coins:0,wins:0,name:'Kucharz'+(1000+random(9000)),avatar:0,opened:0,packs:3,last:day(),copies:[0,0,...Array(14).fill(2),0,0,0,0,...extraCards.map((_,i)=>cardLimit(i+20))],gold:[],book:{items:[{name:'Klasyk',list:baseList()}],index:0},lastPack:[]}
}
function validBook(b,p){
 return b&&Array.isArray(b.items)&&b.items.length>=1&&b.items.length<=100&&Number.isInteger(b.index)&&!!b.items[b.index]&&b.items.every(x=>typeof x?.name==='string'&&x.name.trim().length>0&&x.name.length<=24&&legalDeck(x.list,p))
}
function cleanBook(b){return {index:b.index,items:b.items.map(({name,list})=>({name,list}))}}
function openPack(p,it=false){
 const stock=packStock(p,it);
 if(stock.packs<=0||!packRoom(p,it))return false;
 const {fixed,pool,count}=packPlan(p,it);
 const rewards=fixed.map(id=>({id,gold:false}));
 for(const id of fixed)p.copies[id]=stock.opened+1;
 for(const id of mix(pool).slice(0,count)){
  p.gold.push(id);rewards.push({id,gold:true})
 }
 stock.lastPack=mix(rewards);stock.opened++;stock.packs--;
 return true
}
async function account(db,key,m){
 const q=(sql,...args)=>db.prepare(sql).bind(...args);
 await db.prepare('CREATE TABLE IF NOT EXISTS kebab_profiles_v1 (id TEXT PRIMARY KEY, rev INTEGER NOT NULL, data TEXT NOT NULL)').run();
 if(m.op==='issue'||m.op==='redeem')return coupons(db,key,m);
 if(m.op==='create'){
 const a=newProfile();
 if(validBook(m.book,a))a.book=cleanBook(m.book);
 await q('INSERT OR IGNORE INTO kebab_profiles_v1 (id,rev,data) VALUES (?,1,?)',key,JSON.stringify(a)).run()
 }
 for(let retry=0;retry<3;retry++){
 const row=await q('SELECT rev,data FROM kebab_profiles_v1 WHERE id=?',key).first();
 if(!row)return {error:'absent'};
 const p=normalize(JSON.parse(row.data));
 let change=false;
 if(!['create','load'].includes(m.op)){
 if(row.rev!==m.rev)return {error:'conflict',profile:p,rev:row.rev};
 const it=m.set==='it',stock=packStock(p,it);
 if(m.op==='open'){if(!openPack(p,it))return {error:'empty'}}
 else if(m.op==='buy'){
 if(stock.packs>=remaining(p,it))return {error:'stock'};
 if(p.coins<100)return {error:'funds'};
 p.coins-=100;stock.packs++
 }else if(m.op==='dress'){
 if(!changeLook(p,m.item))return {error:'locked'};
 }else if(m.op==='hero'){
 if(!Number.isInteger(m.hero)||!heroes[m.hero])return {error:'badHero'};
 p.hero=m.hero
 }else if(m.op==='save'){
 if(typeof m.name!=='string'||!/^([\p{L}\p{N}_ -]){2,16}$/u.test(m.name.trim())||!Number.isInteger(m.avatar)||m.avatar<0||(m.avatar>=2&&!collectible(m.avatar))||(m.avatar>=2&&!p.copies[m.avatar]))return {error:'invalidName'};
 p.name=m.name.trim();p.avatar=m.avatar
 }else if(m.op==='book'){
 if(!validBook(m.book,p))return {error:'invalidBook'};
 p.book=cleanBook(m.book)
 }else return {error:'unknown'};
 change=true
 }
 if(!change)return {profile:p,rev:row.rev};
 const r=await q('UPDATE kebab_profiles_v1 SET data=?,rev=rev+1 WHERE id=? AND rev=?',JSON.stringify(p),key,row.rev).run();
 if(r.meta.changes)return {profile:p,rev:row.rev+1}
 }
 return {error:'busy'}
}
async function profileHash(token){
 if(typeof token!=='string'||!/^[0-9a-f]{48}$/.test(token))return null;
 const buf=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('keb-profile/'+token));
 return Array.from(new Uint8Array(buf),n=>n.toString(16).padStart(2,'0')).join('')
}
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

function legalDeck(list,profile){
 return Array.isArray(list)&&list.length===20&&list.every(id=>collectible(id)&&list.filter(x=>x===id).length<=Math.min(cardLimit(id),availableCopies(profile,id)))
}
function start(now,lists,swap=random(2),number=1){
 const g={round:1,turn:0,uid:0,log:[],deadline:now+45000,swap,number,votes:[false,false],reason:'',finished:false,lists,opening:true,ready:[false,false]};
 return deal(g)
}
function deal(g){
 if(g.p)return g;
 g.played=[[],[]];
 g.p=[0,1].map(id=>{
 const {list,name,portrait,gold,hero=0,looks=[]}=g.lists[id^g.swap],deck=[...list];
 return {id,name,portrait,gold,hero,looks,used:false,casts:0,key:'h'+id,owner:id,hp:22,max:22,mana:1,fatigue:0,hand:deck.splice(0,5),deck,board:[]}
 });
 // The first player can still be polling the queue while the second starts the intro.
 g.deadline+=entranceLength(g.p)+1800;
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
 const beforeKalgon=kalgonKeys(g.p);
 if(m.op==='quit')g.opening=false;
 if(now>=g.deadline||m.op==='quit'){
 let loser=now>=g.deadline?g.turn:seat;
 g.reason=now>=g.deadline?'Upłynął czas na ruch.':'Poddanie pojedynku.';
 g.p[loser].hp=0;say(g.reason,loser);
 }else{
 if(g.turn!==seat)return false;
 let own=[p,...p.board],foes=[e,...e.board],target=[...own,...foes].find(x=>x.key===m.target);
 if(m.op==='end'){
 const failure=wearOut(p);
 if(failure){
  const events=g.spells??=[];
  events.push({...failure,seq:lastCombatSeq(g)+1});
  if(events.length>12)events.shift();
  say(breakLog(failure))
 }
 const tick=endEffects(p,e);
 if(tick){
 const spells=g.spells??=[];
 spells.push({...tick,seq:lastCombatSeq(g)+1});
 if(spells.length>12)spells.shift();
 progress(g,seat,'kills',tick.wave.filter(h=>h.killed).length);
 say(friesLog(tick))
 }
 beginEffects(e);
 say('Koniec tury');g.turn=e.id;if(!g.turn)g.round++;
 e.used=false;e.mana=Math.min(9,g.round);e.board.forEach(u=>u.ready=!u.offlineUntil);
 const meal=feast(e,p,msg=>say(msg,e.id));
 if(meal)progress(g,e.id,'kills',meal.table.filter(u=>u.owner===p.id).length);
 if(meal)g.banquet={...meal,afterSpell:lastCombatSeq(g)};
 if(g.round>1)draw(e);
 g.deadline=now+LIMIT+(failure?950:0)+(meal?feastDuration(meal.total):0);
 }else if(m.op==='power'){
 if(!castPower(p,e,()=>spawn(g,2,seat,false),draw,target))return false;
 progress(g,seat,'powers');progress(g,seat,'energy',heroes[p.hero].cost);
 say(powerLog(p,target))
 }else if(m.op==='attack'){
 const u=p.board.find(x=>x.key===m.unit);
 if(!u?.ready||u.offlineUntil||!foes.includes(target))return false;
 if(e.board.some(guardsHero)&&!guardsHero(target))return false;
 const chosen=target;
 target=actualTarget(p,e,chosen,random);
 const missed=target!==chosen;
 const strikes=g.strikes??=[];
 const hit=strikeCue(u,target,seat,random);
 strikes.push({...hit,missed,seq:lastCombatSeq(g)+1});
 if(strikes.length>12)strikes.shift();
 u.ready=false;damage(target,hit.damage);damage(u,hit.counter);
 progress(g,seat,'attacks');
 if(u.hp<=0)progress(g,e.id,'kills');
 say(hit.distracted?distractedLog:(missed?'Pijany Kondzio! Zmiana celu • ':'')+cards[u.id].name+' → '+cards[target.id].name+' (−'+u.atk+')')
 }else if(m.op==='play'){
 if(!Number.isInteger(m.index))return false;
 const id=p.hand[m.index],c=cards[id];
 if(!c||p.mana<c.cost||(c.atk&&p.board.length>=5))return false;
 if(isAimed(id)&&!classicTargets(p,id,e).includes(target))return false;
 if(!isAimed(id))target=null;
 const choice=id===22||id===PAIR?m.choice:undefined;
 if(!legalExpansion(id,p,e,target,choice))return false;
 if(!c.atk){
 const spells=g.spells??=[];
 spells.push({...spellCue(id,p,e,target,choice),seq:lastCombatSeq(g)+1});
 if(spells.length>12)spells.shift()
 }
 countPlay(g,seat,c);
 if(g.played&&!g.played[seat].includes(id))g.played[seat].push(id);
 p.mana-=c.cost;p.hand.splice(m.index,1);
 say(playName(c,choice)+(target?' → '+cards[target.id].name:''));
 if(c.atk)deploy(id,choice,p,e,k=>spawn(g,k,seat,c.fast));
 if(id===KOSEL){
  g.deadline+=gridTime;
  const events=g.spells??=[];
  events.push({gridDown:true,id,side:seat,seq:lastCombatSeq(g)+1});
  if(events.length>12)events.shift()
 }
 if(id===DRIVER)g.deadline+=driveTime;
 if(id===18)progress(g,seat,'kills',e.board.filter(u=>u.id===16).length);
 if(id===17&&(target.id===16||e.hand.length>=7))progress(g,seat,'kills');
 special(id,p,e,target,say);
 expansionEffect(id,p,e,target,choice,say);
 if(id===7)damage(p,-3);
 if(id===10)p.board.slice(0,-1).forEach(u=>u.atk++);
 if(id===3||id===14)draw(p);
 if(id===14&&p.hp>0)draw(p);
 if(id===12)damage(target,3);
 if(id===13)damage(target,-5);
 if(id===15){target.atk+=2;target.hp+=2;target.max+=2}
 }else return false
 }
 if(m.op==='play'||m.op==='attack')progress(g,seat,'kills',e.board.filter(u=>u.hp<=0).length);
 for(const u of g.p)u.board=u.board.filter(x=>x.hp>0);
 if(lostKalgon(beforeKalgon,kalgonKeys(g.p))){
 const exits=g.kalgonExits??=[];
 exits.push({kalgonOut:true,seq:lastCombatSeq(g)+1});
 if(exits.length>4)exits.shift()
 }
 g.finished=g.p.some(x=>x.hp<=0);g.log.length=Math.min(80,g.log.length);
 return true
}
function view(g,seat,v,now){
 // Remap the current player to the bottom. Never send hidden cards or draw order.
 const players=[seat,1-seat].map((id,i)=>{
 const p=g.p[id];
 return {...p,gold:i?[]:p.gold,id:i,avatar:id,owner:i,board:p.board.map(u=>({...u,owner:i,gilded:p.gold.includes(sourceCard(u.id))})),
 hand:i?Array(p.hand.length).fill(null):p.hand,
 deck:i?Array(p.deck.length).fill(null):[...p.deck].sort((a,b)=>a-b)}
 });
 return {status:'match',kalgonExits:g.kalgonExits||[],strikes:(g.strikes||[]).map(x=>({...x,side:x.side^seat})),banquet:feastView(g.banquet,seat),spells:(g.spells||[]).map(s=>({...s,side:s.side^seat})),seasonResult:g.finished&&g.lists[seat^g.swap].season&&(!g.reason||g.p[seat].hp>0)?g.lists[seat^g.swap].tally:null,reward:g.paid===seat?25:0,opening:g.opening,confirmed:g.ready[seat],players,v,number:g.number,round:g.round,turn:g.turn^seat,left:Math.max(0,g.deadline-now),
 log:g.log.map(([r,s,msg])=>'T'+r+' · '+(s===seat?'Ty':'Rywal')+' — '+msg),finished:g.finished,reason:g.reason,voted:g.votes[seat],invited:g.votes[1-seat]}
}
// Dialogue never advances the match revision or overwrites a move in flight.
function recentLine(r,seat,g,now){
 if(g.opening||g.finished)return null;
 const cue=JSON.parse(r['speech'+(1-seat)]||'null');
 if(!cue||cue.number!==g.number||now-cue.at>6500)return null;
 return cue
}
async function handle(db,m,token,now){
 const stmt=(sql,...args)=>args.length?db.prepare(sql).bind(...args):db.prepare(sql);
 const read=()=>stmt("SELECT * FROM kebab_v6 WHERE (a=? OR b=?) AND untilms>?",token,token,now);
 if(m.op==='join'){
 const key=await profileHash(m.profileKey);
 if(!key)return {status:'invalid'};
 const entry=await stmt('SELECT data FROM kebab_profiles_v1 WHERE id=?',key).first();
 if(!entry)return {status:'invalid'};
 const profile=JSON.parse(entry.data);
 if(!legalDeck(m.deck,profile))return {status:'invalid'};
 const list={account:key,season:!!profile.winter,looks:worn(profile),hero:profile.hero??0,label:lineupName(profile,m.deck),list:mix(m.deck),name:profile.name,portrait:profile.avatar,gold:profile.gold};
 // D1 executes this batch as one transaction, including simultaneous joins.
 const operations=[
 ...init.map(sql=>stmt(sql)),
 stmt("DELETE FROM kebab_v6 WHERE untilms<=?",now),
 stmt("UPDATE kebab_v6 SET b=?, data=json_set(?, '$.lists[0]',json(data)), untilms=?,v=1 WHERE id=(SELECT id FROM kebab_v6 WHERE b IS NULL AND json_extract(data,'$.account')<>? ORDER BY id LIMIT 1) AND NOT EXISTS(SELECT 1 FROM kebab_v6 WHERE a=? OR b=?)",token,JSON.stringify({round:1,turn:0,uid:0,log:[],deadline:now+45000,swap:random(2),number:1,votes:[false,false],reason:"",finished:false,lists:[null,list],opening:true,ready:[false,false]}),now+LIVE,key,token,token),
 stmt("INSERT INTO kebab_v6(a,untilms,data) SELECT ?,?,? WHERE NOT EXISTS(SELECT 1 FROM kebab_v6 WHERE a=? OR b=?)",token,now+QUEUE,JSON.stringify(list),token,token),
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
 if(m.op==='emote')return {status:'unavailable'};
 const cancel=m.op==='cancel';
 const result=await (cancel?stmt("DELETE FROM kebab_v6 WHERE a=? AND b IS NULL",token):
 stmt("UPDATE kebab_v6 SET untilms=? WHERE a=? AND b IS NULL",now+QUEUE,token)).run();
 if(result.meta.changes)return {status:cancel?'gone':'queue'};
 continue
 }
 let g=deal(JSON.parse(r.data)),seat=(r.a===token?0:1)^g.swap;
 if(m.op==='emote'){
 const key=m.line;
 if(g.opening||g.finished||g.number!==m.number||now>=g.deadline||!gestures.includes(key)||!lines[g.p[seat].hero][key])return {status:'unavailable'};
 const field=seat===0?'speech0':'speech1';
 const cue=JSON.stringify({number:g.number,line:key,at:now});
 const update=await stmt(`UPDATE kebab_v6 SET ${field}=? WHERE id=? AND a=? AND b=? AND v=? AND
 (${field} IS NULL OR json_extract(${field},'$.number')<>? OR json_extract(${field},'$.at')<=?)`,cue,r.id,r.a,r.b,r.v,g.number,now-speechGap).run();
 if(update.meta.changes)return {status:'spoken'};
 const old=JSON.parse(r[field]||'null');
 if(old?.number===g.number&&now-old.at<speechGap)return {status:'cooldown'};
 continue
 }
 const wasFinished=g.finished;
 let changed=false;
 if(g.finished&&m.op==='again'&&m.v===r.v&&!g.votes[seat]){
 g.votes[seat]=true;changed=true;
 if(g.votes.every(Boolean)){g=start(now,g.lists.map(a=>({...a,tally:{},list:mix([...a.list])})),1-g.swap,g.number+1);seat=1-seat}
 }else if(!g.finished&&(now>=g.deadline||r.v===m.v||(g.opening&&m.op==='choose'&&m.number===g.number&&m.v===r.v-1)))changed=step(g,seat,m,now);
 if(!changed){
 if(m.op==='poll'&&m.v===r.v)return {status:'same',left:g.deadline-now,speech:recentLine(r,seat,g,now)};
 return {...view(g,seat,r.v,now),speech:recentLine(r,seat,g,now)}
 }
 if(!wasFinished&&g.finished){
 // Record each seat and award any coins only while this revision is current.
 const writes=onlineRecords(db,r,g);
 for(const side of [0,1])winterWrite(db,writes,g,side,'SELECT 1 FROM kebab_v6 WHERE id=? AND v=? AND a=? AND b=?',[r.id,r.v,r.a,r.b]);
 const alive=g.p.filter(p=>p.hp>0);
 if(alive.length===1){
 const winner=alive[0].id;
 const wallet=g.lists[winner^g.swap].account;
 g.paid=winner;
 writes.push(stmt(`UPDATE kebab_profiles_v1 SET rev=rev+1,data=json_set(data,
 '$.coins',COALESCE(json_extract(data,'$.coins'),0)+25,
 '$.wins',COALESCE(json_extract(data,'$.wins'),0)+1)
 WHERE id=? AND EXISTS (SELECT 1 FROM kebab_v6 WHERE id=? AND v=? AND a=? AND b=?)`,wallet,r.id,r.v,r.a,r.b))
 }
 writes.push(stmt('UPDATE kebab_v6 SET data=?,v=v+1,untilms=? WHERE id=? AND v=? AND a=? AND b=? RETURNING v',JSON.stringify(g),now+RESULT,r.id,r.v,r.a,r.b));
 const result=await db.batch(writes);
 if(result.at(-1).results.length)return view(g,seat,r.v+1,now);
 continue
 }
 const update=await stmt("UPDATE kebab_v6 SET data=?,v=v+1,untilms=? WHERE id=? AND v=? AND a=?",JSON.stringify(g),now+(g.finished?RESULT:LIVE),r.id,r.v,r.a).run();
 if(update.meta.changes)return {...view(g,seat,r.v+1,now),speech:recentLine(r,seat,g,now)}
 }
 return {status:'retry'}
}
export async function onRequest({request,env}){
 const send=(obj,status=200)=>Response.json(obj,{status,headers:{'cache-control':'private, no-store'}});
 const db=[env.KEBAB_DB,env.kebab_db,env.kebabszton_alpha,env['kebabszton-alpha']].find(x=>typeof x?.prepare==='function'&&typeof x.batch==='function');
 if(request.method==='GET')return send({version:'0.13.0',d1:!!db});
 if(request.method!=='POST'||!request.headers.get('content-type')?.startsWith('application/json'))return send({error:'POST JSON'},405);
 if(!db)return send({error:'binding'},503);
 const raw=await request.text();if(raw.length>32768)return send({error:'size'},413);
 let m;try{m=JSON.parse(raw)}catch{return send({error:'json'},400)}
 if(m?.op==='botRates'){
 try{return send(await botRates(db))}
 catch{return send({error:'storage'},503)}
 }
 if(m?.op==='stats'){
 try{const data=await readStats(db,m);return send(data,data.error?403:200)}
 catch{return send({error:'storage'},503)}
 }
 if(typeof m?.token!=='string'||!/^[a-f0-9]{48}$/.test(m.token))return send({error:'session'},400);
 if(m.op==='evolution'&&m.protocol===8){
 if(!['join','poll','choose','play','power','attack','end','quit','cancel'].includes(m.action))return send({error:'action'},400);
 try{return send(await evolutionGame(db,{...m,op:m.action},await digest('ks-evolution/'+m.token),Date.now()))}
 catch(e){console.error('evolution',e.message?.slice(0,160));return send({error:'db'},503)}
 }
 if(m.op==='practiceResult'&&m.protocol===6){
 try{return send(await recordPractice(db,m))}
 catch{return send({error:'storage'},503)}
 }
 if([3,4,5,6].includes(m.protocol)&&m.account===true){
 const key=await profileHash(m.token);
 try{return send(await account(db,key,m))}
 catch{return send({error:'storage'},503)}
 }
 const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(m.token)));
 const token=Array.from(hash,x=>x.toString(16).padStart(2,'0')).join('');
 try{return send(await (m.protocol===6?handle:older(m.protocol))(db,m,token,Date.now()))}
 catch(e){console.error('kebab-db',e.message?.slice(0,160));return send({error:'db'},503)}
}
const older=(()=>{
const heroes=[
 {name:'Chrzanito',power:'Złota porcja',text:'Przywołaj Falafela 2/2.',cost:2,icon:2,color:'#ffb632'},
 {name:'gAi Gracjanusz',power:'Vibe Code',text:'Zamień wybraną wrogą jednostkę w AI Slop 1/1.',cost:5,targeted:true,icon:19,color:'#56daff'},
 {name:'Rafenkos',power:'Wyśmiej chujowy sprzęt',text:'Wycisz wrogą jednostkę. Usuń jej zdolności i wzmocnienia.',cost:2,targeted:true,icon:13,color:'#60ebad'},
 {name:'Kondzio',power:'Zakazany przepis',text:'Dobierz kartę i strać 1 zdrowia.',cost:2,icon:14,color:'#ce8aff'}
];
const guardsHero=u=>!!cards[u.id].guard&&!u.silenced;
function powerBlock(p,e){
 const hero=heroes[p.hero];
 if(p.used)return 'Moc wykorzystana w tej turze.';
 if(p.mana<hero.cost)return 'Potrzebujesz '+hero.cost+' energii.';
 if(hero.targeted&&!e.board.length)return 'Na stole nie ma wrogich jednostek.';
 if(p.hero===0&&p.board.length>=5)return 'Na stole brakuje miejsca.';
 if(p.hero===3&&(!p.deck.length||p.hand.length>=7))return 'Potrzebujesz karty w talii i miejsca w ręce.';
 return ''
}
function castPower(p,e,summon,drawCard,target){
 const hero=heroes[p.hero];
 if(!hero||powerBlock(p,e))return false;
 if(hero.targeted&&!e.board.includes(target))return false;
 p.mana-=hero.cost;p.used=true;p.casts=(p.casts||0)+1;
 p.lastTarget=hero.targeted?target.key:null;
 if(p.hero===0)p.board.push(summon());
 if(p.hero===1){
 const {key,owner,ready}=target;
 e.board[e.board.indexOf(target)]={id:19,key,owner,ready,atk:1,hp:1,max:1}
 }
 if(p.hero===2){
 const base=cards[target.id];
 target.atk=base.atk;target.max=base.hp;target.hp=Math.min(target.hp,base.hp);
 target.silenced=true;delete target.hungry
 }
 if(p.hero===3){drawCard(p);p.hp--}
 return true
}
function powerLog(p,t){
 const h=heroes[p.hero];
 return h.name+' • '+h.power+(h.targeted?' → '+cards[t.id].name+(p.hero===1?' → AI Slop 1/1':' (wyciszenie)'):'')
}
const OWNER_DIGEST='a380c614eb9842f80415b9ac3b33a63babdb982bdecdca8f642284e7f7badde1';
const validAmount=(n,max)=>Number.isInteger(n)&&n>=1&&n<=max;
const normalize=p=>{p.coins??=0;p.wins??=0;p.hero??=0;return p};
function remaining(p){
 if(!p.opened)return 8;
 if(p.opened===1)return 7;
 return Math.ceil((17-p.gold.length)/3)
}
async function digest(text){
 const raw=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));
 return Array.from(new Uint8Array(raw),n=>n.toString(16).padStart(2,'0')).join('')
}
async function coupons(db,key,m){
 const q=(sql,...args)=>db.prepare(sql).bind(...args);
 const owner=m.op==='issue';
 if(owner&&(typeof m.secret!=='string'||!/^[a-f0-9]{64}$/.test(m.secret)||await digest('ks-owner/'+m.secret)!==OWNER_DIGEST))return {error:'denied'};
 const raw=typeof m.code==='string'?m.code.trim().toUpperCase():'';
 if(!/^[A-Z0-9_-]{4,32}$/.test(raw))return {error:'format'};
 const hash=await digest('ks-promo/'+raw);
 const tables=[
 'CREATE TABLE IF NOT EXISTS ks_codes (code TEXT PRIMARY KEY, amount INTEGER NOT NULL, quota INTEGER NOT NULL)',
 'CREATE TABLE IF NOT EXISTS ks_claims (code TEXT NOT NULL, player TEXT NOT NULL, receipt TEXT NOT NULL, PRIMARY KEY(code,player))'
 ];
 await db.batch(tables.map(sql=>db.prepare(sql)));
 if(owner){
 if(!validAmount(m.amount,100000)||!validAmount(m.quota,100000))return {error:'limit'};
 const r=await q('INSERT OR IGNORE INTO ks_codes VALUES (?,?,?)',hash,m.amount,m.quota).run();
 return r.meta.changes?{issued:true}:{error:'duplicate'}
 }
 const receipt=crypto.randomUUID();
 // Only the transaction that creates this receipt can credit the profile.
 const statements=[
 q(`INSERT OR IGNORE INTO ks_claims(code,player,receipt)
 SELECT code,?,? FROM ks_codes WHERE code=?
 AND EXISTS (SELECT 1 FROM kebab_profiles_v1 WHERE id=?)
 AND quota>(SELECT count(*) FROM ks_claims WHERE code=?)`,key,receipt,hash,key,hash),
 q(`UPDATE kebab_profiles_v1 SET rev=rev+1,
 data=json_set(data,'$.coins',COALESCE(json_extract(data,'$.coins'),0)+(SELECT amount FROM ks_codes WHERE code=?))
 WHERE id=? AND EXISTS (SELECT 1 FROM ks_claims WHERE code=? AND player=? AND receipt=?)`,hash,key,hash,key,receipt),
 q('SELECT amount FROM ks_codes JOIN ks_claims USING(code) WHERE code=? AND player=? AND receipt=?',hash,key,receipt),
 q('SELECT data,rev FROM kebab_profiles_v1 WHERE id=?',key)
 ];
 const result=await db.batch(statements),claim=result[2].results[0],entry=result[3].results[0];
 if(!entry)return {error:'absent'};
 return {profile:normalize(JSON.parse(entry.data)),rev:entry.rev,...(claim?{added:claim.amount}:{error:'invalidCode'})}
}
// Kebabsztołn • alpha 0.5. Cloudflare Pages Function, D1 binding KEBAB_DB.
const LIMIT=90000, QUEUE=14000, LIVE=900000, RESULT=120000;
const init=[
 "CREATE TABLE IF NOT EXISTS kebab_v5(id INTEGER PRIMARY KEY, a TEXT UNIQUE NOT NULL, b TEXT UNIQUE, untilms INTEGER NOT NULL, v INTEGER DEFAULT 0, data TEXT)",
 "CREATE INDEX IF NOT EXISTS kebab_expiry_v5 ON kebab_v5(untilms)"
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
 ['Podwójny Ser',2,0,0,'Daj postaci +2 ataku i +2 zdrowia.'],
 ['Kalgon',6,8,7,'Na początku twojej następnej tury zjada wszystkie kebaby ze stołu i z rąk obu graczy.'],
 ['Spierdalanie na schodach',1,0,0,'Usuń wrogiego Kalgona lub cofnij inną wrogą postać na rękę.','Schody'],
 ['Natalka',2,2,3,'Po zagraniu usuwa wrogiego Kalgona.'],
 ['AI Slop',1,1,1,'Twór Vibe Code. Bez zdolności.']
].map(([name,cost,atk,hp,desc,short],id)=>({name,cost,atk,hp,desc,short:short||name,id,guard:id===6||id===9,fast:id===5||id===8}))

const isKebab=id=>id===4||id===6||id===9;
const cardLimit=id=>id===16?1:2;
function special(id,p,e,t,say){
 if(id===16){
 p.board.at(-1).hungry=true;
 say('Kalgon zje kebaby na początku swojej następnej tury.')
 }
 if(id===17){
 e.board=e.board.filter(x=>x.key!==t.key);
 if(t.id===16)say('Kalgon zwiał po schodach!');
 else if(e.hand.length<7)e.hand.push(t.id);
 else say('Pełna ręka rywala. Karta przepada.')
 }
 if(id===18&&e.board.some(u=>u.id===16)){
 e.board=e.board.filter(u=>u.id!==16);say('Natalka przegania Kalgona!')
 }
}
function feast(p,e,say){
 const k=p.board.find(u=>u.id===16&&u.hungry&&u.hp>0);
 if(!k)return;
 k.hungry=false;
 let eaten=0;
 for(const side of [p,e]){
 const before=side.board.length+side.hand.length;
 side.board=side.board.filter(u=>!isKebab(u.id));
 side.hand=side.hand.filter(id=>!isKebab(id));
 eaten+=before-side.board.length-side.hand.length
 }
 say('Uczta Kalgona! Zjedzone kebaby – '+eaten)
}
const baseList=()=>[2,2,5,5,13,7,7,11,12,12,14,15,3,3,4,4,6,8,10,9];
const day=()=>Math.floor(Date.now()/86400000);
function newProfile(){
 return {hero:0,coins:0,wins:0,name:'Kucharz'+(1000+random(9000)),avatar:0,opened:0,packs:3,last:day(),copies:[0,0,...Array(14).fill(2),0,0,0],gold:[],book:{items:[{name:'Klasyk',list:baseList()}],index:0},lastPack:[]}
}
function validBook(b,p){
 return b&&Array.isArray(b.items)&&b.items.length>=1&&b.items.length<=100&&Number.isInteger(b.index)&&!!b.items[b.index]&&b.items.every(x=>typeof x?.name==='string'&&x.name.trim().length>0&&x.name.length<=24&&legalDeck(x.list,p))
}
function cleanBook(b){return {index:b.index,items:b.items.map(({name,list})=>({name,list}))}}
function openPack(p){
 if(p.packs<=0||p.gold.length===17)return false;
 const rewards=[];
 if(p.opened===0){
 for(const id of mix([16,17,18])){p.copies[id]=1;rewards.push({id,gold:false})}
 }else{
 if(p.opened===1)for(const id of [17,18]){p.copies[id]=2;rewards.push({id,gold:false})}
 const eligible=mix(cards.slice(2,19).map(c=>c.id).filter(k=>!p.gold.includes(k)));
 while(rewards.length<3&&eligible.length){
 const id=eligible.pop();p.gold.push(id);rewards.push({id,gold:true})
 }
 }
 p.lastPack=mix(rewards);p.opened++;p.packs=p.gold.length===17?0:p.packs-1;return true
}
async function account(db,key,m){
 const q=(sql,...args)=>db.prepare(sql).bind(...args);
 await db.prepare('CREATE TABLE IF NOT EXISTS kebab_profiles_v1 (id TEXT PRIMARY KEY, rev INTEGER NOT NULL, data TEXT NOT NULL)').run();
 if(m.op==='issue'||m.op==='redeem')return coupons(db,key,m);
 if(m.op==='create'){
 const a=newProfile();
 if(validBook(m.book,a))a.book=cleanBook(m.book);
 await q('INSERT OR IGNORE INTO kebab_profiles_v1 (id,rev,data) VALUES (?,1,?)',key,JSON.stringify(a)).run()
 }
 for(let retry=0;retry<3;retry++){
 const row=await q('SELECT rev,data FROM kebab_profiles_v1 WHERE id=?',key).first();
 if(!row)return {error:'absent'};
 const p=normalize(JSON.parse(row.data));
 let change=false;
 if(!['create','load'].includes(m.op)){
 if(row.rev!==m.rev)return {error:'conflict',profile:p,rev:row.rev};
 if(m.op==='open'){if(!openPack(p))return {error:'empty'}}
 else if(m.op==='buy'){
 if(p.packs>=remaining(p))return {error:'stock'};
 if(p.coins<100)return {error:'funds'};
 p.coins-=100;p.packs++
 }else if(m.op==='hero'){
 if(!Number.isInteger(m.hero)||!heroes[m.hero])return {error:'badHero'};
 p.hero=m.hero
 }else if(m.op==='save'){
 if(typeof m.name!=='string'||!/^([\p{L}\p{N}_ -]){2,16}$/u.test(m.name.trim())||!Number.isInteger(m.avatar)||m.avatar<0||m.avatar>18||(m.avatar>=2&&!p.copies[m.avatar]))return {error:'invalidName'};
 p.name=m.name.trim();p.avatar=m.avatar
 }else if(m.op==='book'){
 if(!validBook(m.book,p))return {error:'invalidBook'};
 p.book=cleanBook(m.book)
 }else return {error:'unknown'};
 change=true
 }
 if(!change)return {profile:p,rev:row.rev};
 const r=await q('UPDATE kebab_profiles_v1 SET data=?,rev=rev+1 WHERE id=? AND rev=?',JSON.stringify(p),key,row.rev).run();
 if(r.meta.changes)return {profile:p,rev:row.rev+1}
 }
 return {error:'busy'}
}
async function profileHash(token){
 if(typeof token!=='string'||!/^[0-9a-f]{48}$/.test(token))return null;
 const buf=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('keb-profile/'+token));
 return Array.from(new Uint8Array(buf),n=>n.toString(16).padStart(2,'0')).join('')
}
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

function legalDeck(list,profile){
 return Array.isArray(list)&&list.length===20&&list.every(id=>Number.isInteger(id)&&id>=2&&id<19&&list.filter(x=>x===id).length<=Math.min(cardLimit(id),profile.copies[id]))
}
function start(now,lists,swap=random(2),number=1){
 const g={round:1,turn:0,uid:0,log:[],deadline:now+45000,swap,number,votes:[false,false],reason:'',finished:false,lists,opening:true,ready:[false,false]};
 return deal(g)
}
function deal(g){
 if(!g.p)g.p=[0,1].map(id=>{
 const {list,name,portrait,gold,hero=0}=g.lists[id^g.swap],deck=[...list];
 return {id,name,portrait,gold,hero,used:false,casts:0,key:'h'+id,owner:id,hp:22,max:22,mana:1,fatigue:0,hand:deck.splice(0,5),deck,board:[]}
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
 e.used=false;e.mana=Math.min(9,g.round);e.board.forEach(u=>u.ready=true);
 feast(e,p,msg=>say(msg,e.id));if(g.round>1)draw(e);g.deadline=now+LIMIT;
 }else if(m.op==='power'){
 if(!castPower(p,e,()=>spawn(g,2,seat,false),draw,target))return false;
 say(powerLog(p,target))
 }else if(m.op==='attack'){
 const u=p.board.find(x=>x.key===m.unit);
 if(!u?.ready||!foes.includes(target))return false;
 if(e.board.some(guardsHero)&&!guardsHero(target))return false;
 u.ready=false;damage(target,u.atk);damage(u,target.atk||0);
 say(cards[u.id].name+' → '+cards[target.id].name+' (−'+u.atk+')')
 }else if(m.op==='play'){
 if(!Number.isInteger(m.index))return false;
 const id=p.hand[m.index],c=cards[id];
 if(!c||p.mana<c.cost||(c.atk&&p.board.length>=5))return false;
 if(id===12&&!foes.includes(target))return false;
 if(id===13&&(!own.includes(target)||target.hp>=target.max))return false;
 if(id===15&&!p.board.includes(target))return false;
 if(id===17&&!e.board.includes(target))return false;
 if(![12,13,15,17].includes(id))target=null;
 p.mana-=c.cost;p.hand.splice(m.index,1);
 say(c.name+(target?' → '+cards[target.id].name:''));
 if(c.atk)p.board.push(spawn(g,id,seat,c.fast));
 special(id,p,e,target,say);
 if(id===7)damage(p,-3);
 if(id===10)p.board.slice(0,-1).forEach(u=>u.atk++);
 if(id===3||id===14)draw(p);
 if(id===14&&p.hp>0)draw(p);
 if(id===12)damage(target,3);
 if(id===13)damage(target,-5);
 if(id===15){target.atk+=2;target.hp+=2;target.max+=2}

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
 return {...p,gold:i?[]:p.gold,id:i,avatar:id,owner:i,board:p.board.map(u=>({...u,owner:i,gilded:p.gold.includes(u.id)})),
 hand:i?Array(p.hand.length).fill(null):p.hand,
 deck:i?Array(p.deck.length).fill(null):[...p.deck].sort((a,b)=>a-b)}
 });
 return {status:'match',reward:g.paid===seat?25:0,opening:g.opening,confirmed:g.ready[seat],players,v,number:g.number,round:g.round,turn:g.turn^seat,left:Math.max(0,g.deadline-now),
 log:g.log.map(([r,s,msg])=>'T'+r+' · '+(s===seat?'Ty':'Rywal')+' — '+msg),finished:g.finished,reason:g.reason,voted:g.votes[seat],invited:g.votes[1-seat]}
}
async function handle(db,m,token,now){
 const stmt=(sql,...args)=>args.length?db.prepare(sql).bind(...args):db.prepare(sql);
 const read=()=>stmt("SELECT * FROM kebab_v5 WHERE (a=? OR b=?) AND untilms>?",token,token,now);
 if(m.op==='join'){
 const key=await profileHash(m.profileKey);
 if(!key)return {status:'invalid'};
 const entry=await stmt('SELECT data FROM kebab_profiles_v1 WHERE id=?',key).first();
 if(!entry)return {status:'invalid'};
 const profile=JSON.parse(entry.data);
 if(!legalDeck(m.deck,profile))return {status:'invalid'};
 const list={account:key,hero:profile.hero??0,list:mix(m.deck),name:profile.name,portrait:profile.avatar,gold:profile.gold};
 // D1 executes this batch as one transaction, including simultaneous joins.
 const operations=[
 ...init.map(sql=>stmt(sql)),
 stmt("DELETE FROM kebab_v5 WHERE untilms<=?",now),
 stmt("UPDATE kebab_v5 SET b=?, data=json_set(?, '$.lists[0]',json(data)), untilms=?,v=1 WHERE id=(SELECT id FROM kebab_v5 WHERE b IS NULL AND json_extract(data,'$.account')<>? ORDER BY id LIMIT 1) AND NOT EXISTS(SELECT 1 FROM kebab_v5 WHERE a=? OR b=?)",token,JSON.stringify({round:1,turn:0,uid:0,log:[],deadline:now+45000,swap:random(2),number:1,votes:[false,false],reason:"",finished:false,lists:[null,list],opening:true,ready:[false,false]}),now+LIVE,key,token,token),
 stmt("INSERT INTO kebab_v5(a,untilms,data) SELECT ?,?,? WHERE NOT EXISTS(SELECT 1 FROM kebab_v5 WHERE a=? OR b=?)",token,now+QUEUE,JSON.stringify(list),token,token),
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
 const result=await (cancel?stmt("DELETE FROM kebab_v5 WHERE a=? AND b IS NULL",token):
 stmt("UPDATE kebab_v5 SET untilms=? WHERE a=? AND b IS NULL",now+QUEUE,token)).run();
 if(result.meta.changes)return {status:cancel?'gone':'queue'};
 continue
 }
 let g=deal(JSON.parse(r.data)),seat=(r.a===token?0:1)^g.swap;
 const wasFinished=g.finished;
 let changed=false;
 if(g.finished&&m.op==='again'&&m.v===r.v&&!g.votes[seat]){
 g.votes[seat]=true;changed=true;
 if(g.votes.every(Boolean)){g=start(now,g.lists.map(a=>({...a,list:mix([...a.list])})),1-g.swap,g.number+1);seat=1-seat}
 }else if(!g.finished&&(now>=g.deadline||r.v===m.v||(g.opening&&m.op==='choose'&&m.number===g.number&&m.v===r.v-1)))changed=step(g,seat,m,now);
 if(!changed){
 if(m.op==='poll'&&m.v===r.v)return {status:'same',left:g.deadline-now};
 return view(g,seat,r.v,now)
 }
 if(!wasFinished&&g.finished&&g.p.filter(p=>p.hp>0).length===1){
 const winner=g.p.find(p=>p.hp>0).id;
 const wallet=g.lists[winner^g.swap].account;
 g.paid=winner;
 // Both writes use the same match revision and commit together in one D1 batch.
 const result=await db.batch([
 stmt(`UPDATE kebab_profiles_v1 SET rev=rev+1,data=json_set(data,
 '$.coins',COALESCE(json_extract(data,'$.coins'),0)+25,
 '$.wins',COALESCE(json_extract(data,'$.wins'),0)+1)
 WHERE id=? AND EXISTS (SELECT 1 FROM kebab_v5 WHERE id=? AND v=? AND a=?)`,wallet,r.id,r.v,r.a),
 stmt('UPDATE kebab_v5 SET data=?,v=v+1,untilms=? WHERE id=? AND v=? AND a=? RETURNING v',JSON.stringify(g),now+RESULT,r.id,r.v,r.a)
 ]);
 if(result[1].results.length)return view(g,seat,r.v+1,now);
 continue
 }
 const update=await stmt("UPDATE kebab_v5 SET data=?,v=v+1,untilms=? WHERE id=? AND v=? AND a=?",JSON.stringify(g),now+(g.finished?RESULT:LIVE),r.id,r.v,r.a).run();
 if(update.meta.changes)return view(g,seat,r.v+1,now)
 }
 return {status:'retry'}
}
const older=(()=>{
const heroes=[
 {name:'Rasim',power:'Złota porcja',text:'Przywołaj Falafela 2/2.',icon:2,color:'#ffb632'},
 {name:'Azra',power:'Płomień chili',text:'Zadaj 2 obrażenia wrogiemu bohaterowi.',icon:12,color:'#ff5d37'},
 {name:'Mirabella',power:'Biały balsam',text:'Przywróć swojemu bohaterowi 3 zdrowia.',icon:13,color:'#60ebad'},
 {name:'Wiktor',power:'Zakazany przepis',text:'Dobierz kartę i strać 1 zdrowia.',icon:14,color:'#ce8aff'}
];
function powerBlock(p){
 if(p.used)return 'Moc wykorzystana w tej turze.';
 if(p.mana<2)return 'Potrzebujesz 2 energii.';
 if(p.hero===0&&p.board.length>=5)return 'Na stole brakuje miejsca.';
 if(p.hero===2&&p.hp>=p.max)return 'Masz pełne zdrowie.';
 if(p.hero===3&&(!p.deck.length||p.hand.length>=7))return 'Potrzebujesz karty w talii i miejsca w ręce.';
 return ''
}
function castPower(p,e,summon,drawCard){
 if(powerBlock(p)||!heroes[p.hero])return false;
 p.mana-=2;p.used=true;p.casts=(p.casts||0)+1;
 if(p.hero===0)p.board.push(summon());
 if(p.hero===1)e.hp-=2;
 if(p.hero===2)p.hp=Math.min(p.max,p.hp+3);
 if(p.hero===3){drawCard(p);p.hp--}
 return true
}
const OWNER_DIGEST='a380c614eb9842f80415b9ac3b33a63babdb982bdecdca8f642284e7f7badde1';
const validAmount=(n,max)=>Number.isInteger(n)&&n>=1&&n<=max;
const normalize=p=>{p.coins??=0;p.wins??=0;p.hero??=0;return p};
function remaining(p){
 if(!p.opened)return 8;
 if(p.opened===1)return 7;
 return Math.ceil((17-p.gold.length)/3)
}
async function digest(text){
 const raw=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));
 return Array.from(new Uint8Array(raw),n=>n.toString(16).padStart(2,'0')).join('')
}
async function coupons(db,key,m){
 const q=(sql,...args)=>db.prepare(sql).bind(...args);
 const owner=m.op==='issue';
 if(owner&&(typeof m.secret!=='string'||!/^[a-f0-9]{64}$/.test(m.secret)||await digest('ks-owner/'+m.secret)!==OWNER_DIGEST))return {error:'denied'};
 const raw=typeof m.code==='string'?m.code.trim().toUpperCase():'';
 if(!/^[A-Z0-9_-]{4,32}$/.test(raw))return {error:'format'};
 const hash=await digest('ks-promo/'+raw);
 const tables=[
 'CREATE TABLE IF NOT EXISTS ks_codes (code TEXT PRIMARY KEY, amount INTEGER NOT NULL, quota INTEGER NOT NULL)',
 'CREATE TABLE IF NOT EXISTS ks_claims (code TEXT NOT NULL, player TEXT NOT NULL, receipt TEXT NOT NULL, PRIMARY KEY(code,player))'
 ];
 await db.batch(tables.map(sql=>db.prepare(sql)));
 if(owner){
 if(!validAmount(m.amount,100000)||!validAmount(m.quota,100000))return {error:'limit'};
 const r=await q('INSERT OR IGNORE INTO ks_codes VALUES (?,?,?)',hash,m.amount,m.quota).run();
 return r.meta.changes?{issued:true}:{error:'duplicate'}
 }
 const receipt=crypto.randomUUID();
 // Only the transaction that creates this receipt can credit the profile.
 const statements=[
 q(`INSERT OR IGNORE INTO ks_claims(code,player,receipt)
 SELECT code,?,? FROM ks_codes WHERE code=?
 AND EXISTS (SELECT 1 FROM kebab_profiles_v1 WHERE id=?)
 AND quota>(SELECT count(*) FROM ks_claims WHERE code=?)`,key,receipt,hash,key,hash),
 q(`UPDATE kebab_profiles_v1 SET rev=rev+1,
 data=json_set(data,'$.coins',COALESCE(json_extract(data,'$.coins'),0)+(SELECT amount FROM ks_codes WHERE code=?))
 WHERE id=? AND EXISTS (SELECT 1 FROM ks_claims WHERE code=? AND player=? AND receipt=?)`,hash,key,hash,key,receipt),
 q('SELECT amount FROM ks_codes JOIN ks_claims USING(code) WHERE code=? AND player=? AND receipt=?',hash,key,receipt),
 q('SELECT data,rev FROM kebab_profiles_v1 WHERE id=?',key)
 ];
 const result=await db.batch(statements),claim=result[2].results[0],entry=result[3].results[0];
 if(!entry)return {error:'absent'};
 return {profile:normalize(JSON.parse(entry.data)),rev:entry.rev,...(claim?{added:claim.amount}:{error:'invalidCode'})}
}
// Kebabsztołn • alpha 0.4. Cloudflare Pages Function, D1 binding KEBAB_DB.
const LIMIT=90000, QUEUE=14000, LIVE=900000, RESULT=120000;
const init=[
 "CREATE TABLE IF NOT EXISTS kebab_v4(id INTEGER PRIMARY KEY, a TEXT UNIQUE NOT NULL, b TEXT UNIQUE, untilms INTEGER NOT NULL, v INTEGER DEFAULT 0, data TEXT)",
 "CREATE INDEX IF NOT EXISTS kebab_expiry_v4 ON kebab_v4(untilms)"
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
 ['Podwójny Ser',2,0,0,'Daj postaci +2 ataku i +2 zdrowia.'],
 ['Kalgon',6,8,7,'Na początku twojej następnej tury zjada wszystkie kebaby ze stołu i z rąk obu graczy.'],
 ['Spierdalanie na schodach',1,0,0,'Usuń wrogiego Kalgona lub cofnij inną wrogą postać na rękę.','Schody'],
 ['Natalka',2,2,3,'Po zagraniu usuwa wrogiego Kalgona.']
].map(([name,cost,atk,hp,desc,short],id)=>({name,cost,atk,hp,desc,short:short||name,id,guard:id===6||id===9,fast:id===5||id===8}))

const isKebab=id=>id===4||id===6||id===9;
const cardLimit=id=>id===16?1:2;
function special(id,p,e,t,say){
 if(id===16){
 p.board.at(-1).hungry=true;
 say('Kalgon zje kebaby na początku swojej następnej tury.')
 }
 if(id===17){
 e.board=e.board.filter(x=>x.key!==t.key);
 if(t.id===16)say('Kalgon zwiał po schodach!');
 else if(e.hand.length<7)e.hand.push(t.id);
 else say('Pełna ręka rywala. Karta przepada.')
 }
 if(id===18&&e.board.some(u=>u.id===16)){
 e.board=e.board.filter(u=>u.id!==16);say('Natalka przegania Kalgona!')
 }
}
function feast(p,e,say){
 const k=p.board.find(u=>u.id===16&&u.hungry&&u.hp>0);
 if(!k)return;
 k.hungry=false;
 let eaten=0;
 for(const side of [p,e]){
 const before=side.board.length+side.hand.length;
 side.board=side.board.filter(u=>!isKebab(u.id));
 side.hand=side.hand.filter(id=>!isKebab(id));
 eaten+=before-side.board.length-side.hand.length
 }
 say('Uczta Kalgona! Zjedzone kebaby – '+eaten)
}
const baseList=()=>[2,2,5,5,13,7,7,11,12,12,14,15,3,3,4,4,6,8,10,9];
const day=()=>Math.floor(Date.now()/86400000);
function newProfile(){
 return {hero:0,coins:0,wins:0,name:'Kucharz'+(1000+random(9000)),avatar:0,opened:0,packs:3,last:day(),copies:[0,0,...Array(14).fill(2),0,0,0],gold:[],book:{items:[{name:'Klasyk',list:baseList()}],index:0},lastPack:[]}
}
function validBook(b,p){
 return b&&Array.isArray(b.items)&&b.items.length>=1&&b.items.length<=100&&Number.isInteger(b.index)&&!!b.items[b.index]&&b.items.every(x=>typeof x?.name==='string'&&x.name.trim().length>0&&x.name.length<=24&&legalDeck(x.list,p))
}
function cleanBook(b){return {index:b.index,items:b.items.map(({name,list})=>({name,list}))}}
function openPack(p){
 if(p.packs<=0||p.gold.length===17)return false;
 const rewards=[];
 if(p.opened===0){
 for(const id of mix([16,17,18])){p.copies[id]=1;rewards.push({id,gold:false})}
 }else{
 if(p.opened===1)for(const id of [17,18]){p.copies[id]=2;rewards.push({id,gold:false})}
 const eligible=mix(cards.slice(2).map(c=>c.id).filter(k=>!p.gold.includes(k)));
 while(rewards.length<3&&eligible.length){
 const id=eligible.pop();p.gold.push(id);rewards.push({id,gold:true})
 }
 }
 p.lastPack=mix(rewards);p.opened++;p.packs=p.gold.length===17?0:p.packs-1;return true
}
async function account(db,key,m){
 const q=(sql,...args)=>db.prepare(sql).bind(...args);
 await db.prepare('CREATE TABLE IF NOT EXISTS kebab_profiles_v1 (id TEXT PRIMARY KEY, rev INTEGER NOT NULL, data TEXT NOT NULL)').run();
 if(m.op==='issue'||m.op==='redeem')return coupons(db,key,m);
 if(m.op==='create'){
 const a=newProfile();
 if(validBook(m.book,a))a.book=cleanBook(m.book);
 await q('INSERT OR IGNORE INTO kebab_profiles_v1 (id,rev,data) VALUES (?,1,?)',key,JSON.stringify(a)).run()
 }
 for(let retry=0;retry<3;retry++){
 const row=await q('SELECT rev,data FROM kebab_profiles_v1 WHERE id=?',key).first();
 if(!row)return {error:'absent'};
 const p=normalize(JSON.parse(row.data));
 let change=false;
 if(!['create','load'].includes(m.op)){
 if(row.rev!==m.rev)return {error:'conflict',profile:p,rev:row.rev};
 if(m.op==='open'){if(!openPack(p))return {error:'empty'}}
 else if(m.op==='buy'){
 if(p.packs>=remaining(p))return {error:'stock'};
 if(p.coins<100)return {error:'funds'};
 p.coins-=100;p.packs++
 }else if(m.op==='hero'){
 if(!Number.isInteger(m.hero)||!heroes[m.hero])return {error:'badHero'};
 p.hero=m.hero
 }else if(m.op==='save'){
 if(typeof m.name!=='string'||!/^([\p{L}\p{N}_ -]){2,16}$/u.test(m.name.trim())||!Number.isInteger(m.avatar)||m.avatar<0||m.avatar>18||(m.avatar>=2&&!p.copies[m.avatar]))return {error:'invalidName'};
 p.name=m.name.trim();p.avatar=m.avatar
 }else if(m.op==='book'){
 if(!validBook(m.book,p))return {error:'invalidBook'};
 p.book=cleanBook(m.book)
 }else return {error:'unknown'};
 change=true
 }
 if(!change)return {profile:p,rev:row.rev};
 const r=await q('UPDATE kebab_profiles_v1 SET data=?,rev=rev+1 WHERE id=? AND rev=?',JSON.stringify(p),key,row.rev).run();
 if(r.meta.changes)return {profile:p,rev:row.rev+1}
 }
 return {error:'busy'}
}
async function profileHash(token){
 if(typeof token!=='string'||!/^[0-9a-f]{48}$/.test(token))return null;
 const buf=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('keb-profile/'+token));
 return Array.from(new Uint8Array(buf),n=>n.toString(16).padStart(2,'0')).join('')
}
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

function legalDeck(list,profile){
 return Array.isArray(list)&&list.length===20&&list.every(id=>Number.isInteger(id)&&id>=2&&id<cards.length&&list.filter(x=>x===id).length<=Math.min(cardLimit(id),profile.copies[id]))
}
function start(now,lists,swap=random(2),number=1){
 const g={round:1,turn:0,uid:0,log:[],deadline:now+45000,swap,number,votes:[false,false],reason:'',finished:false,lists,opening:true,ready:[false,false]};
 return deal(g)
}
function deal(g){
 if(!g.p)g.p=[0,1].map(id=>{
 const {list,name,portrait,gold,hero=0}=g.lists[id^g.swap],deck=[...list];
 return {id,name,portrait,gold,hero,used:false,casts:0,key:'h'+id,owner:id,hp:22,max:22,mana:1,fatigue:0,hand:deck.splice(0,5),deck,board:[]}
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
 e.used=false;e.mana=Math.min(9,g.round);e.board.forEach(u=>u.ready=true);
 feast(e,p,msg=>say(msg,e.id));if(g.round>1)draw(e);g.deadline=now+LIMIT;
 }else if(m.op==='power'){
 if(!castPower(p,e,()=>spawn(g,2,seat,false),draw))return false;
 say(heroes[p.hero].name+' • '+heroes[p.hero].power)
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
 if(id===17&&!e.board.includes(target))return false;
 if(![12,13,15,17].includes(id))target=null;
 p.mana-=c.cost;p.hand.splice(m.index,1);
 say(c.name+(target?' → '+cards[target.id].name:''));
 if(c.atk)p.board.push(spawn(g,id,seat,c.fast));
 special(id,p,e,target,say);
 if(id===7)damage(p,-3);
 if(id===10)p.board.slice(0,-1).forEach(u=>u.atk++);
 if(id===3||id===14)draw(p);
 if(id===14&&p.hp>0)draw(p);
 if(id===12)damage(target,3);
 if(id===13)damage(target,-5);
 if(id===15){target.atk+=2;target.hp+=2;target.max+=2}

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
 return {...p,gold:i?[]:p.gold,id:i,avatar:id,owner:i,board:p.board.map(u=>({...u,owner:i,gilded:p.gold.includes(u.id)})),
 hand:i?Array(p.hand.length).fill(null):p.hand,
 deck:i?Array(p.deck.length).fill(null):[...p.deck].sort((a,b)=>a-b)}
 });
 return {status:'match',reward:g.paid===seat?25:0,opening:g.opening,confirmed:g.ready[seat],players,v,number:g.number,round:g.round,turn:g.turn^seat,left:Math.max(0,g.deadline-now),
 log:g.log.map(([r,s,msg])=>'T'+r+' · '+(s===seat?'Ty':'Rywal')+' — '+msg),finished:g.finished,reason:g.reason,voted:g.votes[seat],invited:g.votes[1-seat]}
}
async function handle(db,m,token,now){
 const stmt=(sql,...args)=>args.length?db.prepare(sql).bind(...args):db.prepare(sql);
 const read=()=>stmt("SELECT * FROM kebab_v4 WHERE (a=? OR b=?) AND untilms>?",token,token,now);
 if(m.op==='join'){
 const key=await profileHash(m.profileKey);
 if(!key)return {status:'invalid'};
 const entry=await stmt('SELECT data FROM kebab_profiles_v1 WHERE id=?',key).first();
 if(!entry)return {status:'invalid'};
 const profile=JSON.parse(entry.data);
 if(!legalDeck(m.deck,profile))return {status:'invalid'};
 const list={account:key,hero:profile.hero??0,list:mix(m.deck),name:profile.name,portrait:profile.avatar,gold:profile.gold};
 // D1 executes this batch as one transaction, including simultaneous joins.
 const operations=[
 ...init.map(sql=>stmt(sql)),
 stmt("DELETE FROM kebab_v4 WHERE untilms<=?",now),
 stmt("UPDATE kebab_v4 SET b=?, data=json_set(?, '$.lists[0]',json(data)), untilms=?,v=1 WHERE id=(SELECT id FROM kebab_v4 WHERE b IS NULL AND json_extract(data,'$.account')<>? ORDER BY id LIMIT 1) AND NOT EXISTS(SELECT 1 FROM kebab_v4 WHERE a=? OR b=?)",token,JSON.stringify({round:1,turn:0,uid:0,log:[],deadline:now+45000,swap:random(2),number:1,votes:[false,false],reason:"",finished:false,lists:[null,list],opening:true,ready:[false,false]}),now+LIVE,key,token,token),
 stmt("INSERT INTO kebab_v4(a,untilms,data) SELECT ?,?,? WHERE NOT EXISTS(SELECT 1 FROM kebab_v4 WHERE a=? OR b=?)",token,now+QUEUE,JSON.stringify(list),token,token),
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
 const result=await (cancel?stmt("DELETE FROM kebab_v4 WHERE a=? AND b IS NULL",token):
 stmt("UPDATE kebab_v4 SET untilms=? WHERE a=? AND b IS NULL",now+QUEUE,token)).run();
 if(result.meta.changes)return {status:cancel?'gone':'queue'};
 continue
 }
 let g=deal(JSON.parse(r.data)),seat=(r.a===token?0:1)^g.swap;
 const wasFinished=g.finished;
 let changed=false;
 if(g.finished&&m.op==='again'&&m.v===r.v&&!g.votes[seat]){
 g.votes[seat]=true;changed=true;
 if(g.votes.every(Boolean)){g=start(now,g.lists.map(a=>({...a,list:mix([...a.list])})),1-g.swap,g.number+1);seat=1-seat}
 }else if(!g.finished&&(now>=g.deadline||r.v===m.v||(g.opening&&m.op==='choose'&&m.number===g.number&&m.v===r.v-1)))changed=step(g,seat,m,now);
 if(!changed){
 if(m.op==='poll'&&m.v===r.v)return {status:'same',left:g.deadline-now};
 return view(g,seat,r.v,now)
 }
 if(!wasFinished&&g.finished&&g.p.filter(p=>p.hp>0).length===1){
 const winner=g.p.find(p=>p.hp>0).id;
 const wallet=g.lists[winner^g.swap].account;
 g.paid=winner;
 // Both writes use the same match revision and commit together in one D1 batch.
 const result=await db.batch([
 stmt(`UPDATE kebab_profiles_v1 SET rev=rev+1,data=json_set(data,
 '$.coins',COALESCE(json_extract(data,'$.coins'),0)+25,
 '$.wins',COALESCE(json_extract(data,'$.wins'),0)+1)
 WHERE id=? AND EXISTS (SELECT 1 FROM kebab_v4 WHERE id=? AND v=? AND a=?)`,wallet,r.id,r.v,r.a),
 stmt('UPDATE kebab_v4 SET data=?,v=v+1,untilms=? WHERE id=? AND v=? AND a=? RETURNING v',JSON.stringify(g),now+RESULT,r.id,r.v,r.a)
 ]);
 if(result[1].results.length)return view(g,seat,r.v+1,now);
 continue
 }
 const update=await stmt("UPDATE kebab_v4 SET data=?,v=v+1,untilms=? WHERE id=? AND v=? AND a=?",JSON.stringify(g),now+(g.finished?RESULT:LIVE),r.id,r.v,r.a).run();
 if(update.meta.changes)return view(g,seat,r.v+1,now)
 }
 return {status:'retry'}
}
const older=(()=>{
// Kebabsztołn • alpha 0.3. Cloudflare Pages Function, D1 binding KEBAB_DB.
const LIMIT=90000, QUEUE=14000, LIVE=900000, RESULT=120000;
const init=[
 "CREATE TABLE IF NOT EXISTS kebab_v3(id INTEGER PRIMARY KEY, a TEXT UNIQUE NOT NULL, b TEXT UNIQUE, untilms INTEGER NOT NULL, v INTEGER DEFAULT 0, data TEXT)",
 "CREATE INDEX IF NOT EXISTS kebab_expiry_v3 ON kebab_v3(untilms)"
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
 ['Podwójny Ser',2,0,0,'Daj postaci +2 ataku i +2 zdrowia.'],
 ['Kalgon',6,8,7,'Na początku twojej następnej tury zjada wszystkie kebaby ze stołu i z rąk obu graczy.'],
 ['Spierdalanie na schodach',1,0,0,'Usuń wrogiego Kalgona lub cofnij inną wrogą postać na rękę.','Schody'],
 ['Natalka',2,2,3,'Po zagraniu usuwa wrogiego Kalgona.']
].map(([name,cost,atk,hp,desc,short],id)=>({name,cost,atk,hp,desc,short:short||name,id,guard:id===6||id===9,fast:id===5||id===8}))

const isKebab=id=>id===4||id===6||id===9;
const cardLimit=id=>id===16?1:2;
function special(id,p,e,t,say){
 if(id===16){
 p.board.at(-1).hungry=true;
 say('Kalgon zje kebaby na początku swojej następnej tury.')
 }
 if(id===17){
 e.board=e.board.filter(x=>x.key!==t.key);
 if(t.id===16)say('Kalgon zwiał po schodach!');
 else if(e.hand.length<7)e.hand.push(t.id);
 else say('Pełna ręka rywala. Karta przepada.')
 }
 if(id===18&&e.board.some(u=>u.id===16)){
 e.board=e.board.filter(u=>u.id!==16);say('Natalka przegania Kalgona!')
 }
}
function feast(p,e,say){
 const k=p.board.find(u=>u.id===16&&u.hungry&&u.hp>0);
 if(!k)return;
 k.hungry=false;
 let eaten=0;
 for(const side of [p,e]){
 const before=side.board.length+side.hand.length;
 side.board=side.board.filter(u=>!isKebab(u.id));
 side.hand=side.hand.filter(id=>!isKebab(id));
 eaten+=before-side.board.length-side.hand.length
 }
 say('Uczta Kalgona! Zjedzone kebaby – '+eaten)
}
const baseList=()=>[2,2,5,5,13,7,7,11,12,12,14,15,3,3,4,4,6,8,10,9];
const day=()=>Math.floor(Date.now()/86400000);
function newProfile(){
 return {name:'Kucharz'+(1000+random(9000)),avatar:0,opened:0,packs:3,last:day(),copies:[0,0,...Array(14).fill(2),0,0,0],gold:[],book:{items:[{name:'Klasyk',list:baseList()}],index:0},lastPack:[]}
}
function validBook(b,p){
 return b&&Array.isArray(b.items)&&b.items.length>=1&&b.items.length<=100&&Number.isInteger(b.index)&&!!b.items[b.index]&&b.items.every(x=>typeof x?.name==='string'&&x.name.trim().length>0&&x.name.length<=24&&legalDeck(x.list,p))
}
function cleanBook(b){return {index:b.index,items:b.items.map(({name,list})=>({name,list}))}}
function openPack(p){
 if(p.packs<=0||p.gold.length===17)return false;
 const rewards=[];
 if(p.opened===0){
 for(const id of mix([16,17,18])){p.copies[id]=1;rewards.push({id,gold:false})}
 }else{
 if(p.opened===1)for(const id of [17,18]){p.copies[id]=2;rewards.push({id,gold:false})}
 const eligible=mix(cards.slice(2).map(c=>c.id).filter(k=>!p.gold.includes(k)));
 while(rewards.length<3&&eligible.length){
 const id=eligible.pop();p.gold.push(id);rewards.push({id,gold:true})
 }
 }
 p.lastPack=mix(rewards);p.opened++;p.packs=p.gold.length===17?0:p.packs-1;return true
}
async function account(db,key,m){
 const q=(sql,...args)=>db.prepare(sql).bind(...args);
 await db.prepare('CREATE TABLE IF NOT EXISTS kebab_profiles_v1 (id TEXT PRIMARY KEY, rev INTEGER NOT NULL, data TEXT NOT NULL)').run();
 if(m.op==='create'){
 const a=newProfile();
 if(validBook(m.book,a))a.book=cleanBook(m.book);
 await q('INSERT OR IGNORE INTO kebab_profiles_v1 (id,rev,data) VALUES (?,1,?)',key,JSON.stringify(a)).run()
 }
 for(let retry=0;retry<3;retry++){
 const row=await q('SELECT rev,data FROM kebab_profiles_v1 WHERE id=?',key).first();
 if(!row)return {error:'absent'};
 const p=JSON.parse(row.data);
 let change=false;
 if(p.last<day()){
 p.last=day();if(p.gold.length<17)p.packs=Math.min(9,p.packs+1);change=true
 }
 if(!['create','load'].includes(m.op)){
 if(row.rev!==m.rev)return {error:'conflict',profile:JSON.parse(row.data),rev:row.rev};
 if(m.op==='open'){if(!openPack(p))return {error:'empty'}}
 else if(m.op==='save'){
 if(typeof m.name!=='string'||!/^([\p{L}\p{N}_ -]){2,16}$/u.test(m.name.trim())||!Number.isInteger(m.avatar)||m.avatar<0||m.avatar>18||(m.avatar>=2&&!p.copies[m.avatar]))return {error:'invalidName'};
 p.name=m.name.trim();p.avatar=m.avatar
 }else if(m.op==='book'){
 if(!validBook(m.book,p))return {error:'invalidBook'};
 p.book=cleanBook(m.book)
 }else return {error:'unknown'};
 change=true
 }
 if(!change)return {profile:p,rev:row.rev};
 const r=await q('UPDATE kebab_profiles_v1 SET data=?,rev=rev+1 WHERE id=? AND rev=?',JSON.stringify(p),key,row.rev).run();
 if(r.meta.changes)return {profile:p,rev:row.rev+1}
 }
 return {error:'busy'}
}
async function profileHash(token){
 if(typeof token!=='string'||!/^[0-9a-f]{48}$/.test(token))return null;
 const buf=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('keb-profile/'+token));
 return Array.from(new Uint8Array(buf),n=>n.toString(16).padStart(2,'0')).join('')
}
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

function legalDeck(list,profile){
 return Array.isArray(list)&&list.length===20&&list.every(id=>Number.isInteger(id)&&id>=2&&id<cards.length&&list.filter(x=>x===id).length<=Math.min(cardLimit(id),profile.copies[id]))
}
function start(now,lists,swap=random(2),number=1){
 const g={round:1,turn:0,uid:0,log:[],deadline:now+45000,swap,number,votes:[false,false],reason:'',finished:false,lists,opening:true,ready:[false,false]};
 return deal(g)
}
function deal(g){
 if(!g.p)g.p=[0,1].map(id=>{
 const {list,name,portrait,gold}=g.lists[id^g.swap],deck=[...list];
 return {id,name,portrait,gold,key:'h'+id,owner:id,hp:22,max:22,mana:1,fatigue:0,hand:deck.splice(0,5),deck,board:[]}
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
 feast(e,p,msg=>say(msg,e.id));if(g.round>1)draw(e);g.deadline=now+LIMIT;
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
 if(id===17&&!e.board.includes(target))return false;
 if(![12,13,15,17].includes(id))target=null;
 p.mana-=c.cost;p.hand.splice(m.index,1);
 say(c.name+(target?' → '+cards[target.id].name:''));
 if(c.atk)p.board.push(spawn(g,id,seat,c.fast));
 special(id,p,e,target,say);
 if(id===7)damage(p,-3);
 if(id===10)p.board.slice(0,-1).forEach(u=>u.atk++);
 if(id===3||id===14)draw(p);
 if(id===14&&p.hp>0)draw(p);
 if(id===12)damage(target,3);
 if(id===13)damage(target,-5);
 if(id===15){target.atk+=2;target.hp+=2;target.max+=2}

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
 return {...p,gold:i?[]:p.gold,id:i,avatar:id,owner:i,board:p.board.map(u=>({...u,owner:i,gilded:p.gold.includes(u.id)})),
 hand:i?Array(p.hand.length).fill(null):p.hand,
 deck:i?Array(p.deck.length).fill(null):[...p.deck].sort((a,b)=>a-b)}
 });
 return {status:'match',opening:g.opening,confirmed:g.ready[seat],players,v,number:g.number,round:g.round,turn:g.turn^seat,left:Math.max(0,g.deadline-now),
 log:g.log.map(([r,s,msg])=>'T'+r+' · '+(s===seat?'Ty':'Rywal')+' — '+msg),finished:g.finished,reason:g.reason,voted:g.votes[seat],invited:g.votes[1-seat]}
}
async function handle(db,m,token,now){
 const stmt=(sql,...args)=>args.length?db.prepare(sql).bind(...args):db.prepare(sql);
 const read=()=>stmt("SELECT * FROM kebab_v3 WHERE (a=? OR b=?) AND untilms>?",token,token,now);
 if(m.op==='join'){
 const key=await profileHash(m.profileKey);
 if(!key)return {status:'invalid'};
 const entry=await stmt('SELECT data FROM kebab_profiles_v1 WHERE id=?',key).first();
 if(!entry)return {status:'invalid'};
 const profile=JSON.parse(entry.data);
 if(!legalDeck(m.deck,profile))return {status:'invalid'};
 const list={list:mix(m.deck),name:profile.name,portrait:profile.avatar,gold:profile.gold};
 // D1 executes this batch as one transaction, including simultaneous joins.
 const operations=[
 ...init.map(sql=>stmt(sql)),
 stmt("DELETE FROM kebab_v3 WHERE untilms<=?",now),
 stmt("UPDATE kebab_v3 SET b=?, data=json_set(?, '$.lists[0]',json(data)), untilms=?,v=1 WHERE id=(SELECT id FROM kebab_v3 WHERE b IS NULL ORDER BY id LIMIT 1) AND NOT EXISTS(SELECT 1 FROM kebab_v3 WHERE a=? OR b=?)",token,JSON.stringify({round:1,turn:0,uid:0,log:[],deadline:now+45000,swap:random(2),number:1,votes:[false,false],reason:"",finished:false,lists:[null,list],opening:true,ready:[false,false]}),now+LIVE,token,token),
 stmt("INSERT INTO kebab_v3(a,untilms,data) SELECT ?,?,? WHERE NOT EXISTS(SELECT 1 FROM kebab_v3 WHERE a=? OR b=?)",token,now+QUEUE,JSON.stringify(list),token,token),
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
 const result=await (cancel?stmt("DELETE FROM kebab_v3 WHERE a=? AND b IS NULL",token):
 stmt("UPDATE kebab_v3 SET untilms=? WHERE a=? AND b IS NULL",now+QUEUE,token)).run();
 if(result.meta.changes)return {status:cancel?'gone':'queue'};
 continue
 }
 let g=deal(JSON.parse(r.data)),seat=(r.a===token?0:1)^g.swap;
 let changed=false;
 if(g.finished&&m.op==='again'&&m.v===r.v&&!g.votes[seat]){
 g.votes[seat]=true;changed=true;
 if(g.votes.every(Boolean)){g=start(now,g.lists.map(a=>({...a,list:mix([...a.list])})),1-g.swap,g.number+1);seat=1-seat}
 }else if(!g.finished&&(now>=g.deadline||r.v===m.v||(g.opening&&m.op==='choose'&&m.number===g.number&&m.v===r.v-1)))changed=step(g,seat,m,now);
 if(!changed){
 if(m.op==='poll'&&m.v===r.v)return {status:'same',left:g.deadline-now};
 return view(g,seat,r.v,now)
 }
 const update=await stmt("UPDATE kebab_v3 SET data=?,v=v+1,untilms=? WHERE id=? AND v=? AND a=?",JSON.stringify(g),now+(g.finished?RESULT:LIVE),r.id,r.v,r.a).run();
 if(update.meta.changes)return view(g,seat,r.v+1,now)
 }
 return {status:'retry'}
}
const previousVersion=(()=>{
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
 return {id,key:'h'+id,owner:id,hp:22,max:22,mana:1,fatigue:0,hand:deck.splice(0,5),deck,board:[]}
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
 return {id,key:'h'+id,owner:id,hp:22,max:22,mana:4,fatigue:0,hand,deck:mix(deck),board:ids.map(x=>spawn(g,x,id,true))}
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
return v=>v===2?handle:legacy;})();
return v=>v===3?handle:previousVersion(v)})();
return v=>v===4?handle:older(v)})();
return v=>v===5?handle:older(v)})();