
/* ---------- The chain's rules, the same ones the server follows. No page code in here. ---------- */
const enc=new TextEncoder(),hex=b=>[...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('');
const sha=async s=>hex(await crypto.subtle.digest('SHA-256',enc.encode(s))),J=JSON.stringify;
const AL='123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const e58=b=>{const d=[];for(const x of b){let c=x;for(let i=0;i<d.length;i++){c+=d[i]*256;d[i]=c%58;c=c/58|0}while(c){d.push(c%58);c=c/58|0}}let s='';for(const x of b){if(x)break;s+='1'}return s+d.reverse().map(x=>AL[x]).join('')};
const d58=s=>{const o=[];for(const c of s){let v=AL.indexOf(c);if(v<0)throw Error('bad');for(let i=0;i<o.length;i++){v+=o[i]*58;o[i]=v&255;v>>=8}while(v){o.push(v&255);v>>=8}}for(const c of s){if(c!=='1')break;o.push(0)}return new Uint8Array(o.reverse())};
const b64=u=>btoa(String.fromCharCode(...u)),u64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
const chainId=key=>sha('verso:'+key);
const words=(c,x)=>`Verso record\n\nCoin: ${c.key}\nRecord: ${x.v}\nNumber: ${x.n}`;
const blockHash=b=>sha(J([b.h,b.t,b.prev,b.w,b.n,b.m,b.sig,...(b.k?[b.k]:[])]));
/* checks a signature. null means this browser is too old to check that kind */
const keys_=new Map();async function signed_(w,msg,sig){const raw=d58(w),P=raw.length===65,A=P?{name:'ECDSA',namedCurve:'P-256'}:{name:'Ed25519'};let k=keys_.get(w);if(!k)try{k=await crypto.subtle.importKey('raw',raw,A,false,['verify']);keys_.set(w,k)}catch(e){return e.name==='NotSupportedError'||!P?null:false}try{return await crypto.subtle.verify(P?{name:'ECDSA',hash:'SHA-256'}:A,k,u64(sig),enc.encode(msg))}catch(e){return false}}
const sigOk=(c,b)=>signed_(b.w,words(c,b),b.sig);
/* ---------- The program each chain runs. The server and the page both use exactly this, so anyone can run it again and check. ---------- */
const HR=36e5,DAY_=24*HR,SOLU=1e9,LEAST_=.005*SOLU,MOST_=.5*SOLU,FEW=1e9; // the least and most SOL one rule spends at a time, and the fewest coins worth moving (1,000)
const ACTS='(buy|burn|pay) (\\d{1,3})%',LINES=[[RegExp('^when price falls (\\d{1,2})% do '+ACTS+'$'),'drop'],[RegExp('^when price hits a new high do '+ACTS+'$'),'high'],[RegExp('^every (1|6|24)h do '+ACTS+'$'),'every'],[RegExp('^when saved reaches (\\d{1,3}(?:\\.\\d{1,2})?) sol do '+ACTS+'$'),'saved']];
/* turns the program's text into rules, or says what's wrong with it */
function compile(src){const L=String(src).split('\n');if(!L.length||L.length>5)throw Error('A coin has one to five reactions.');return L.map((l,i)=>{for(const[re,k]of LINES){const m=re.exec(l);if(!m)continue;const n=k==='high'?0:+m[1],[act,p]=k==='high'?[m[1],+m[2]]:[m[2],+m[3]];if(p<1||p>100||(k==='drop'&&(n<5||n>90))||(k==='saved'&&(n<.05||n>100)))break;return{k,n,act,p}}throw Error(`Move ${i+1} isn't one this chain understands.`)})}
const source=R=>R.map(r=>`${r.k==='drop'?`when price falls ${r.n}%`:r.k==='high'?'when price hits a new high':r.k==='every'?`every ${r.n}h`:`when saved reaches ${r.n} sol`} do ${r.act} ${r.p}%`).join('\n');
const start=(src,at,hour=HR)=>{const rules=compile(src);return{src,rules,hour,from:at,high:0,reads:[],last:rules.map(()=>0),runs:rules.map(()=>0),sol:0,pot:0,jobs:[],bought:0,burned:0,paid:0,spent:0}};
/* one reading of the price and the saved SOL goes in, and the rules that run come out. Each rule runs at most once an hour */
function run(S,{at,price,sol}){const day=S.hour*24,ran=[];S.reads=S.reads.filter(r=>r[0]>at-day);const top=Math.max(price,...S.reads.map(r=>r[1]));
  S.rules.forEach((r,i)=>{if(at-(S.last[i]||(r.k==='every'?S.from:-1/0))<(r.k==='every'?r.n:1)*S.hour)return;if(r.k==='drop'?price>top*(1-r.n/100):r.k==='high'?!S.high||price<=S.high:r.k==='saved'?sol<r.n*SOLU:false)return;
    let s=Math.floor(Math.min(sol*r.p/100,MOST_)),c=r.act==='buy'?0:Math.floor(S.pot*r.p/100);if(s<LEAST_)s=0;if(c<FEW)c=0;if(!s&&!c)return;sol-=s;S.pot-=c;S.last[i]=at;S.runs[i]++;ran.push({i,act:r.act,sol:s,coins:c})});
  S.high=Math.max(S.high,price);S.reads.push([at,price]);S.sol=sol;S.jobs=ran.map(x=>({...x}));return ran}
const portion=(all,held,sum)=>Number(BigInt(all)*BigInt(held)/BigInt(sum));
/* what one block does. Gives back a word if it can't be right */
function enter(S,o){const j=S.jobs[0];
  if(o.t==='read'){if(j||(S.reads.length&&o.at<S.reads.at(-1)[0]))return'order';return JSON.stringify(run(S,o))===JSON.stringify(o.ran)?'':'rules'}
  if(o.t==='lock')return'';if(!j||o.i!==j.i)return'job';
  if(o.t==='buy'){if(!j.sol||j.done||o.sol!==j.sol||!(o.coins>0))return'buy';S.bought+=o.coins;S.spent+=o.sol;j.done=1;if(j.act==='buy'){S.pot+=o.coins;S.jobs.shift()}else j.coins+=o.coins;return''}
  if(o.t==='skip'){S.pot+=j.coins;S.jobs.shift();return''}
  if(o.t!==j.act||(j.sol&&!j.done))return'job';
  if(o.t==='burn'){if(o.coins!==j.coins)return'burn';S.burned+=o.coins;S.jobs.shift();return''}
  if(o.t==='pay'){let t=0,h=0;for(const[,n,held]of o.by){if(n!==portion(j.coins,held,o.sum))return'pay';t+=n;h+=held}if(t!==o.coins||t>j.coins||h>o.sum)return'pay';S.pot+=j.coins-t;S.paid+=t;S.jobs.shift();return''}
  return'kind'}
/* runs the whole chain again from the first block. Every block has to follow the one before it, match its fingerprint, be signed by the
   chain's own wallet, and be exactly what the program says should happen next */
async function replay(c,bl,step){let prev=c.id,S,boss='',skip=0,locks=0;for(let i=0;i<bl.length;i++){const b=bl[i],bad=why=>({h:i+1,why});if(!b||b.h!==i+1||b.prev!==prev)return bad('order');if(b.n!==i+1||b.w!==(boss||=b.w))return bad('writer');if(await sha(b.v)!==b.m)return bad('words');const g=await sigOk(c,b);if(g===false)return bad('signature');if(!g)skip++;
    const o=JSON.parse(b.v);if(o.t!==b.k)return bad('record');if(!i){if(b.k!=='program')return bad('program');try{S=start(o.src,o.at,c.hour||HR)}catch(e){return bad('program')}}else{const why=enter(S,o);if(why)return bad(why);if(b.k==='lock'){if(!bl[o.h-1]||o.h>i||bl[o.h-1].hash!==o.hash)return bad('lock');locks++}}
    if(await blockHash(b)!==b.hash)return bad('fingerprint');prev=b.hash;if(step)await step(i+1)}return{ok:true,S,skip,locks}}
/* ---- only for the preview, where chains live in this browser */
async function newKey(){for(const[a,s]of[[{name:'Ed25519'},{name:'Ed25519'}],[{name:'ECDSA',namedCurve:'P-256'},{name:'ECDSA',hash:'SHA-256'}]])try{const k=await crypto.subtle.generateKey(a,false,['sign','verify']);return{s,k,w:e58(new Uint8Array(await crypto.subtle.exportKey('raw',k.publicKey)))}}catch(e){}throw Error('This browser cannot make a signing key.')}
async function addLocal(c,key,v,t=Date.now(),k){const B=c.blocks,l=B[B.length-1],b={h:B.length+1,t:Math.max(t,l?l.t:0),prev:l?l.hash:c.id,w:key.w,n:B.filter(x=>x.w===key.w).length+1,v,m:await sha(v),...(k?{k}:{})};b.sig=b64(new Uint8Array(await crypto.subtle.sign(key.s,key.k.privateKey,enc.encode(words(c,b)))));b.hash=await blockHash(b);return b}
