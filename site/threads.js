/* A sheet of fine light threads, folding in the air. Every few seconds a trade lands and a ripple of light runs down it, sparks come off it, and it opens up round the mouse. The path it follows is a price line, always on the move, and small lights run along the threads like trades */
function Threads(cv,PAL){const g=cv.getContext('webgl2',{alpha:false,antialias:false,powerPreference:'high-performance'});if(!g)throw Error('no webgl');
const V=`#version 300 es
precision highp float;uniform vec2 res,C;uniform float T,R,M,N,amt,wide,open,turn,span,back;uniform vec2 mo,mp;uniform vec4 rp[3];uniform vec3 P[5];out vec4 col;out float s;
float hs(float n){return fract(sin(n*127.1)*43758.5453);}float n1(float x){float i=floor(x),f=fract(x);f=f*f*f*(f*(f*6.-15.)+10.);return mix(hs(i),hs(i+1.),f);}
vec3 tint(float a){vec3 c=mix(P[0],P[1],smoothstep(0.,.18,a));c=mix(c,P[2],smoothstep(.15,.40,a));c=mix(c,P[3],smoothstep(.42,.62,a));return mix(c,P[4],smoothstep(.66,.98,a));}
/* a ripple: x where it started, y how old it is, z how strong */float rip(float u,out float g){float o=0.;g=0.;for(int i=0;i<3;i++){float d=abs(u-rp[i].x)-rp[i].y*.30,e=rp[i].z*exp(-rp[i].y*.85)*smoothstep(0.,.12,rp[i].y);o+=e*exp(-d*d*230.)*cos(d*30.);g+=e*exp(-d*d*620.);}return o;}
vec3 at(float u,float v){float t=T*.055+back*9.,x=(u-.5)*span;
 float c=.40*sin(u*4.1-t*2.6+.6)+.20*sin(u*7.3-t*3.7+2.1)+.07*sin(u*12.1-t*5.2);
 float th=turn+back*1.7+u*4.0+1.25*sin(u*3.3-t*3.1+1.)+.45*sin(u*6.9+t*2.3)+t*2.4;
 float w=(.60+.30*sin(u*4.3-t*2.7+2.)+.12*sin(u*8.1+t*3.))*open*(1.+.18*back);
 /* the sheet also curls on itself, so it has depth and not just width */float cu=v*w,be=.55*v*v*w;
 vec3 p=vec3(x+cu*sin(th)*.34,c*mix(.55,1.,open)+cu*cos(th)+be*sin(th),cu*sin(th)*1.55-be*cos(th)-back*1.1);
 p.y+=mo.y*.10*exp(-pow((x-mo.x*span*.5)*.8,2.))*open;float gg;p.y+=rip(u,gg)*(.17+.10*abs(v)*open)*(1.-.6*back);return p;}
vec3 proj(vec3 p){float w=1./(1.-p.z*.24);return vec3(C+p.xy*w*R,w);}
/* threads lean away from the mouse, and catch its light */vec2 lean(vec2 a,out float m){vec2 d=a-mp;float l=length(d)/R;m=exp(-l*l*3.2)*open;return a+d/max(l*R,1.)*m*R*.13*smoothstep(0.,.35,l);}
void main(){int id=gl_VertexID;float i=float(id/2),side=float(id%2)*2.-1.,u=i/M,l=float(gl_InstanceID),v=(l+.5)/N*2.-1.;v=sign(v)*pow(abs(v),.92)+(hs(l+21.)-.5)*1.9/N;
 vec3 a=proj(at(u,v)),b=proj(at(u+.0035,v)),q=proj(at(u,v+.02));float m,m2;a.xy=lean(a.xy,m);b.xy=lean(b.xy,m2);vec2 d=normalize(b.xy-a.xy+1e-4),n=vec2(-d.y,d.x);
 /* where the sheet turns edge on, the threads bunch up and get brighter */float gp=length(q.xy-a.xy)/R/.02,den=exp(-gp*2.3),edge=smoothstep(.93,1.,abs(v));
 float px=wide>1.5?wide*R*.0075*a.z:max(.62,R*.00165*a.z);gl_Position=vec4((a.xy+n*side*px)/res*2.-1.,0,1);s=side;
 float age=clamp(1.-(u-.06)/.88,0.,1.),h=hs(l+3.),run=fract(u*.9-T*(.050+.045*hs(l+8.))+hs(l+1.)),pulse=smoothstep(.93,1.,run)*step(.55,h);
 float gl;rip(u,gl);vec3 c=mix(tint(age),vec3(1.,.985,.95),clamp(den*.16+edge*.14+pulse*.5+gl*.35+m*.10,0.,.62));float e=.19+.34*den+.62*edge+pulse*(.55+den)+gl*(.9+1.3*den)+m*.42;
 col=vec4(c,amt*e*(.28+.72*h)*smoothstep(0.,.13,u)*smoothstep(1.,.90,u)*mix(.45,1.35,smoothstep(.72,1.40,a.z))*(wide>1.5?.052:1.)*(1.-.36*back));}`,
F=`#version 300 es
precision highp float;in vec4 col;in float s;out vec4 o;void main(){o=vec4(col.rgb*col.a*pow(max(0.,1.-abs(s)),1.15),1);}`,
VB=`#version 300 es
in vec2 a;void main(){gl_Position=vec4(a,0,1);}`,
FB=`#version 300 es
precision highp float;uniform vec2 res,C;uniform float T,R,amt,turn;uniform vec3 P[5];out vec4 o;float h2(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
void main(){vec2 f=gl_FragCoord.xy,p=(f-C)/R;vec3 c=vec3(.0105,.0105,.0125);float x=(f.x-C.x)/res.x;vec3 k=mix(mix(P[4],P[3],smoothstep(-.42,-.05,x)),P[2],smoothstep(-.02,.36,x));c+=k*exp(-p.y*p.y*1.5)*exp(-x*x*5.)*.042*amt;
 vec2 sp=f/res.y*13.+vec2(T*.012,-turn*.5);for(int i=0;i<2;i++){float m=1.+float(i)*.9;vec2 g=sp*m+float(i)*31.7,id=floor(g),u=fract(g)-.5;float h=h2(id+3.1);if(h>.60){vec2 of=(vec2(h2(id+1.7),h2(id+5.3))-.5)*.8;float l=length(u-of)/m/13.*res.y,z=h2(id+9.1);c+=mix(vec3(1.,.95,.88),mix(P[2],vec3(1),.55),h2(id+7.7))*smoothstep(1.+1.1*z,.2,l)*(.10+.60*z*z*z)*(.6+.4*sin(T*(.5+2.*h)+h*90.))*amt;}}
 o=vec4(c,1);}`,
/* sparks: they ride the sheet, then let go of it */
SV=V.slice(0,V.indexOf('/* threads lean'))+`void main(){float l=float(gl_VertexID),h=hs(l+2.),sp=.018+.05*hs(l+5.),life=fract(hs(l+9.)+T*sp),u=clamp(mix(.98,.05,life)+(hs(l+13.)-.5)*.10,.02,.98),v=(hs(l+17.)>.45?1.:-1.)*(1.-.5*pow(hs(l+23.),3.));vec3 p=at(u,v);float a=6.283*hs(l+31.)+T*.3,go=pow(hs(l+37.),2.)*.55*smoothstep(.0,.5,life);p+=vec3(cos(a)*.6,sin(a)+.25,sin(a*1.3))*go;vec3 q=proj(p);gl_Position=vec4(q.xy/res*2.-1.,0,1);float big=step(.955,h),gl;rip(u,gl);
 gl_PointSize=max(1.6,R*mix(.0085+.012*hs(l+41.),.085+.09*hs(l+43.),big)*q.z);s=big;float tw=.55+.45*sin(T*(1.+3.*h)+h*60.);col=vec4(mix(tint(clamp(1.-(u-.06)/.88,0.,1.)),vec3(1.,.98,.94),mix(.45,.1,big)),amt*open*smoothstep(0.,.10,life)*smoothstep(1.,.72,life)*mix(tw*.95+gl,.075,big));}`,
SF=`#version 300 es
precision highp float;in vec4 col;in float s;out vec4 o;void main(){float d=length(gl_PointCoord-.5)*2.;o=vec4(col.rgb*col.a*mix(pow(max(0.,1.-d),1.8),smoothstep(1.,.86,d)*(.6+.4*d),s),1);}`,
/* glow: the picture is shrunk a few times, softened, and laid back over itself */
DN=`#version 300 es
precision highp float;uniform sampler2D t;uniform vec2 px;uniform float first;out vec4 o;void main(){vec2 u=gl_FragCoord.xy*px*2.,d=px;vec3 c=texture(t,u).rgb*.25;c+=(texture(t,u+d).rgb+texture(t,u-d).rgb+texture(t,u+vec2(d.x,-d.y)).rgb+texture(t,u+vec2(-d.x,d.y)).rgb)*.125;c+=(texture(t,u+vec2(d.x*2.,0)).rgb+texture(t,u-vec2(d.x*2.,0)).rgb+texture(t,u+vec2(0,d.y*2.)).rgb+texture(t,u-vec2(0,d.y*2.)).rgb)*.0625;if(first>.5){float m=max(c.r,max(c.g,c.b));c*=smoothstep(.10,.75,m);}o=vec4(clamp(c,0.,24.),1);}`,
UP=`#version 300 es
precision highp float;uniform sampler2D t;uniform vec2 px,sz;out vec4 o;void main(){vec2 u=gl_FragCoord.xy/sz,d=px*1.1;vec3 c=texture(t,u).rgb*.25;c+=(texture(t,u+vec2(d.x,0)).rgb+texture(t,u-vec2(d.x,0)).rgb+texture(t,u+vec2(0,d.y)).rgb+texture(t,u-vec2(0,d.y)).rgb)*.125;c+=(texture(t,u+d).rgb+texture(t,u-d).rgb+texture(t,u+vec2(d.x,-d.y)).rgb+texture(t,u+vec2(-d.x,d.y)).rgb)*.0625;o=vec4(c,1);}`,
FN=`#version 300 es
precision highp float;uniform sampler2D t,b;uniform vec2 sz;uniform float T;out vec4 o;float h2(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
void main(){vec2 u=gl_FragCoord.xy/sz,k=(u-.5)*.0011;vec3 c=vec3(texture(t,u+k).r,texture(t,u).g,texture(t,u-k).b)+texture(b,u).rgb*.56;c=max(mix(vec3(dot(c,vec3(.3,.55,.15))),c,1.28),0.);c=1.-exp(-c*1.95);c+=(h2(gl_FragCoord.xy+T)-.5)*.010;o=vec4(c,1);}`;
const mk=(t,x)=>{const o=g.createShader(t);g.shaderSource(o,x);g.compileShader(o);if(!g.getShaderParameter(o,g.COMPILE_STATUS))throw Error(g.getShaderInfoLog(o));return o},pr=(v,f)=>{const P=g.createProgram();g.attachShader(P,mk(g.VERTEX_SHADER,v));g.attachShader(P,mk(g.FRAGMENT_SHADER,f));g.linkProgram(P);if(!g.getProgramParameter(P,g.LINK_STATUS))throw Error(g.getProgramInfoLog(P));const c={};return{P,u:n=>c[n]??=g.getUniformLocation(P,n)}},S=pr(V,F),B=pr(VB,FB),Q=pr(SV,SF),Dn=pr(VB,DN),Up=pr(VB,UP),Fn=pr(VB,FN),hf=!!g.getExtension('EXT_color_buffer_float')||!!g.getExtension('EXT_color_buffer_half_float'),pal=()=>new Float32Array(PAL.flat()),E=g.createVertexArray(),A=g.createVertexArray();g.bindVertexArray(A);g.bindBuffer(g.ARRAY_BUFFER,g.createBuffer());g.bufferData(g.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),g.STATIC_DRAW);for(const p of[B,Dn,Up,Fn]){const al=g.getAttribLocation(p.P,'a');g.enableVertexAttribArray(al);g.vertexAttribPointer(al,2,g.FLOAT,false,0,0)}
let L=[],lw=0,lh=0;const size=(w,h)=>{if(w==lw&&h==lh)return;lw=w;lh=h;for(const l of L){g.deleteTexture(l.t);g.deleteFramebuffer(l.f)}L=[];for(let i=0;i<7;i++){const a=Math.max(2,w>>i),b=Math.max(2,h>>i),t=g.createTexture();g.bindTexture(g.TEXTURE_2D,t);g.texImage2D(g.TEXTURE_2D,0,hf?g.RGBA16F:g.RGBA8,a,b,0,g.RGBA,hf?g.HALF_FLOAT:g.UNSIGNED_BYTE,null);for(const k of[g.TEXTURE_MIN_FILTER,g.TEXTURE_MAG_FILTER])g.texParameteri(g.TEXTURE_2D,k,g.LINEAR);for(const k of[g.TEXTURE_WRAP_S,g.TEXTURE_WRAP_T])g.texParameteri(g.TEXTURE_2D,k,g.CLAMP_TO_EDGE);const f=g.createFramebuffer();g.bindFramebuffer(g.FRAMEBUFFER,f);g.framebufferTexture2D(g.FRAMEBUFFER,g.COLOR_ATTACHMENT0,g.TEXTURE_2D,t,0);L.push({t,f,w:a,h:b})}},to=l=>{g.bindFramebuffer(g.FRAMEBUFFER,l?l.f:null);g.viewport(0,0,l?l.w:lw,l?l.h:lh)},tx=(u,l,P,n)=>{g.activeTexture(g.TEXTURE0+u);g.bindTexture(g.TEXTURE_2D,l.t);g.uniform1i(P.u(n),u)};
return{q:1,/* s: x, y, r (scale), open 0-1 (a line, or a full sheet), turn, span, amt, mo */
draw(s){const cw=cv.clientWidth,ch=cv.clientHeight,d=Math.min(devicePixelRatio||1,2,Math.sqrt(3.2e6/(cw*ch)))*Math.max(.75,this.q),w=Math.round(cw*d),h=Math.round(ch*d);if(!w||!h)return;if(cv.width!=w||cv.height!=h){cv.width=w;cv.height=h}size(w,h);to(L[0]);const pa=pal();
 const set=P=>{g.useProgram(P.P);g.uniform2f(P.u('res'),w,h);g.uniform2f(P.u('C'),s.x*d,h-s.y*d);g.uniform1f(P.u('R'),s.r*d);g.uniform3fv(P.u('P'),pa);for(const n of['T','amt','turn'])g.uniform1f(P.u(n),s[n])};
 g.disable(g.BLEND);set(B);g.bindVertexArray(A);g.drawArrays(g.TRIANGLES,0,3);g.enable(g.BLEND);g.blendFunc(g.ONE,g.ONE);set(S);g.bindVertexArray(E);const M=Math.round(300*this.q),N=Math.round((cw<900?140:250)*this.q);g.uniform1f(S.u('M'),M);const all=P=>{g.uniform1f(P.u('open'),s.open);g.uniform1f(P.u('span'),s.span);g.uniform2f(P.u('mo'),s.mo[0],s.mo[1]);g.uniform2f(P.u('mp'),s.mp?s.mp[0]*d:-1e5,s.mp?h-s.mp[1]*d:-1e5);g.uniform4fv(P.u('rp'),s.rp||new Float32Array(12))};all(S);
 for(const[wd,n,b]of[[1,Math.round(N*.40),2.1],[1,Math.round(N*.48),1],[7,Math.round(N*.32),0],[2.6,Math.round(N*.5),0],[1,N,0]]){g.uniform1f(S.u('wide'),wd);g.uniform1f(S.u('N'),n);g.uniform1f(S.u('back'),b);g.drawArraysInstanced(g.TRIANGLE_STRIP,0,M*2+2,n)}
 set(Q);all(Q);g.uniform1f(Q.u('back'),0);g.drawArrays(g.POINTS,0,Math.round((cw<900?420:1100)*this.q));
 g.disable(g.BLEND);g.bindVertexArray(A);g.useProgram(Dn.P);for(let i=1;i<7;i++){to(L[i]);tx(0,L[i-1],Dn,'t');g.uniform2f(Dn.u('px'),1/L[i-1].w,1/L[i-1].h);g.uniform1f(Dn.u('first'),i==1?1:0);g.drawArrays(g.TRIANGLES,0,3)}
 g.enable(g.BLEND);g.useProgram(Up.P);for(let i=5;i>0;i--){to(L[i]);tx(0,L[i+1],Up,'t');g.uniform2f(Up.u('px'),1/L[i+1].w,1/L[i+1].h);g.uniform2f(Up.u('sz'),L[i].w,L[i].h);g.drawArrays(g.TRIANGLES,0,3)}
 g.disable(g.BLEND);to(null);g.useProgram(Fn.P);tx(0,L[0],Fn,'t');tx(1,L[1],Fn,'b');g.uniform2f(Fn.u('sz'),w,h);g.uniform1f(Fn.u('T'),s.T%97);g.drawArrays(g.TRIANGLES,0,3)}}}

