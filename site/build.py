import os,base64,sys,shutil
d=os.path.dirname(os.path.abspath(__file__));sys.path.insert(0,d)
rd=lambda f:open(os.path.join(d,f)).read()
def make(live,out):
    u=lambda f,m:'/art/'+f if live else 'data:%s;base64,%s'%(m,base64.b64encode(open(os.path.join(d,'../art',f),'rb').read()).decode())
    js=('const LIVE='+('true' if live else 'false')+';\n'+rd('app.js')).replace('/*FEED*/',rd('live.js' if live else 'preview.js'))
    h=rd('index.html').replace('/*LENIS*/',rd('lenis.min.js')).replace('/*ENGINE*/',rd('engine.js')).replace('/*THREADS*/',rd('threads.js')).replace('/*JS*/',js).replace('/*FONT*/',u('figtree.woff2','font/woff2')).replace('/*LOGO*/',u('logo.webp','image/webp'))
    h=h.replace('<!--META-->','<meta name="description" content="Launch a coin on pump.fun that reacts to its own chart. It buys the dip, burns at new highs and pays holders, all by itself."><meta property="og:type" content="website"><meta property="og:url" content="https://verso.foidsol12.workers.dev/"><meta property="og:title" content="Verso"><meta property="og:description" content="The chart moves. Your coin moves back."><meta property="og:image" content="https://verso.foidsol12.workers.dev/art/card.jpg"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="Verso"><meta name="twitter:description" content="The chart moves. Your coin moves back."><meta name="twitter:image" content="https://verso.foidsol12.workers.dev/art/card.jpg"><link rel="preload" href="/art/figtree.woff2" as="font" type="font/woff2" crossorigin><link rel="icon" href="/icon.png">' if live else '<meta name="claude:search" content="Preview of Verso, a Solana launchpad where each coin reacts to its own chart. Black page with a folding sheet of fine light threads that closes into a price line, a day of trading played by scrolling, and example coins.">')
    if live:h=h.replace('/art/logo.webp','/art/logo.webp?v=3').replace('/icon.png','/icon.png?v=2')
    p=os.path.join(d,out);os.makedirs(os.path.dirname(p),exist_ok=True);open(p,'w').write(h)
make(False,'../preview.html');make(True,'../public/index.html');a=os.path.join(d,'../public/art');os.makedirs(a,exist_ok=True)
for f in('figtree.woff2','logo.webp','card.jpg'):shutil.copy(os.path.join(d,'../art',f),a)
