import sys,io,os
from playwright.sync_api import sync_playwright as P
from PIL import Image
def say(*a):print('\t'.join(str(x).replace('\n',' ') for x in a),flush=True)
i=io.BytesIO();Image.new('RGB',(300,200),'#c414a4').save(i,'PNG')
W='''(()=>{const AL="123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz",e58=b=>{const d=[];for(const x of b){let c=x;for(let i=0;i<d.length;i++){c+=d[i]*256;d[i]=c%58;c=c/58|0}while(c){d.push(c%58);c=c/58|0}}return d.reverse().map(x=>AL[x]).join('')};let k,w,raw;const sg=m=>crypto.subtle.sign('Ed25519',k.privateKey,m).then(b=>new Uint8Array(b)),one=async t=>{if(window.__no)throw new Error('User rejected the request.');const c=t.constructor.deserialize(t.serialize());c.signatures[0]=await sg(c.message.serialize());return c};
window.phantom={solana:{get publicKey(){return w&&{toString:()=>w}},async connect(){k??=await crypto.subtle.generateKey('Ed25519',true,['sign','verify']);raw=new Uint8Array(await crypto.subtle.exportKey('raw',k.publicKey));w=e58(raw);return{publicKey:{toString:()=>w}}},signTransaction:one,signAllTransactions:l=>Promise.all(l.map(one)),async signMessage(m){return{signature:await sg(m)}}}}})()'''
with P() as p:
    b=p.chromium.launch(args=['--disable-gpu','--disable-webgl']);g=b.new_page(viewport={'width':1280,'height':900});g.set_default_timeout(90000);g.emulate_media(reduced_motion='reduce');g.on('pageerror',lambda e:say('ERR',str(e)[:300]));g.add_init_script(W);g.route('**/*',lambda r:r.continue_() if 'localhost' in r.request.url or r.request.url.startswith('data') else r.abort())
    g.goto('http://localhost:8898/');g.wait_for_timeout(3000);say('empty',g.inner_text('#cl'))
    g.goto('http://localhost:8898/#launch');g.wait_for_timeout(500);err=lambda:(g.click('#go'),g.wait_for_function("document.getElementById('er').textContent"),g.inner_text('#er'))[2]
    say('nopic',err());g.set_input_files('#fi',{'name':'a.png','mimeType':'image/png','buffer':i.getvalue()});g.wait_for_function("img.length>100");g.fill('#n1','Night Shift');g.fill('#n2','night');g.evaluate('window.__no=1');say('cancel',err());g.wait_for_timeout(800);g.evaluate('window.__no=0')
    g.click('#go');g.wait_for_function("view=='coin'||document.getElementById('er').textContent");say('mint',g.evaluate("cur?cur.key:'none '+document.getElementById('er').textContent"))
    n=g.evaluate('cur.blocks.length');g.wait_for_function("cur.fees&&cur.fees.paid>0&&cur.fees.burned>0",timeout=200000);say('live',g.evaluate('cur.blocks.length')-n);g.click('#e7');g.wait_for_function("!checking&&/match/.test(document.getElementById('e8').textContent)");say('check',g.inner_text('#e8'));g.screenshot(path='/tmp/live.png')
    g.evaluate("(()=>{const c=cur,b=c.blocks[3],o=JSON.parse(b.v);o.at+=1;c.blocks[3]={...b,v:JSON.stringify(o)}})()");g.click('#e7');g.wait_for_function("!checking&&/doesn't/.test(document.getElementById('e8').textContent)");say('lie',g.inner_text('#e8'))
