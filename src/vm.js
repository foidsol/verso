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
export { compile, source, start, run, enter, portion };
