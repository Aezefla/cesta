# Prueba la interfaz en Chrome con tamaño de iPhone, simulando la parte nativa.
# Uso: pip install playwright && python3 tests/navegador.py   (necesita Chrome; CHROME=ruta si no está en el PATH)
import json, os, pathlib, shutil
from playwright.sync_api import sync_playwright
RAIZ = pathlib.Path(__file__).resolve().parent.parent
os.chdir(RAIZ); os.makedirs('capturas', exist_ok=True)
URL = (RAIZ / 'App/www/index.html').as_uri()
CHROME = os.environ.get('CHROME') or shutil.which('google-chrome') or shutil.which('chromium') or shutil.which('chrome')
# Textos con contraste menor de 4,5:1 en la pantalla abierta
AUD="""()=>{const c=document.createElement('canvas').getContext('2d',{willReadFrequently:true});const px=s=>{c.clearRect(0,0,1,1);c.fillStyle=s;c.fillRect(0,0,1,1);return [...c.getImageData(0,0,1,1).data]};
const L=p=>{const f=v=>{v/=255;return v<=.03928?v/12.92:((v+.055)/1.055)**2.4};return .2126*f(p[0])+.7152*f(p[1])+.0722*f(p[2])};const out=new Set;
const root=document.querySelector('dialog[open]')||document.body;for(const e of root.querySelectorAll('*')){if(!e.offsetParent&&e.tagName!=='INPUT')continue;const own=[...e.childNodes].some(n=>n.nodeType===3&&n.textContent.trim());if(!own&&!/INPUT|SELECT/.test(e.tagName))continue;if(e.closest('svg,option,datalist,:disabled,.dim'))continue;const s=getComputedStyle(e);if(s.visibility==='hidden')continue;
let st=[],n=e;while(n){const b=px(getComputedStyle(n).backgroundColor);if(b[3]){st.push(b);if(b[3]===255)break}n=n.parentElement}let bg=[255,255,255];for(const b of st.reverse()){const a=b[3]/255;bg=bg.map((v,i)=>v*(1-a)+b[i]*a)}
const a=L(px(s.color)),b=L(bg),r=(Math.max(a,b)+.05)/(Math.min(a,b)+.05);if(r<4.5)out.add(e.tagName+'.'+e.className+' '+(e.textContent||e.id).trim().slice(0,25)+' '+r.toFixed(1))}return [...out]}"""

T=lambda i,d,its:dict(id=i,at=1,store='Lidl',date=d,total=round(sum(x[1] for x in its),2),items=[dict(raw=n.upper(),name=n,qty=1,unit='ud',total=t,cat='Otros') for n,t in its],photos=[i])
seed=dict(v=1,tickets=[T('a','2026-11-20',[('Pechuga pavo',1.59),('Pan',1.0)]),T('b','2026-12-10',[('Pechuga pavo',1.99),('Pan',1.02)])],list=[],alias={},budget=0)
rows=['LIDL','PECHUGA PAVO|1,99','Desc. Lidl Plus|-0,40','PAN|1,00','TOTAL|2,59','20/11/2026']
ch=[]
for i,r in enumerate(rows):
    p=r.split('|');y=.1+i*.05;ch.append(dict(t=p[0],x=.05,y=y,w=.5,h=.025,s=0))
    if len(p)>1:ch.append(dict(t=p[1],x=.8,y=y,w=.1,h=.025,s=0))
mock="window.__st=%s;window.webkit={messageHandlers:{app:{postMessage:async m=>{if(m.cmd==='load')return __st;if(m.cmd==='save'){__st=m.data;return true}if(m.cmd==='reread')return m.ids[0]==='a'?{pages:[%s]}:{pages:[]};if(m.cmd==='scan')return{pages:[%s],photos:['p']};return true}}}}"%(json.dumps(json.dumps(seed)),json.dumps(ch),json.dumps(ch))
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=CHROME, channel=None if CHROME else 'chrome');errs=[]
    c=b.new_context(viewport=dict(width=390,height=844),device_scale_factor=2,color_scheme='dark',locale='es-ES');c.add_init_script(mock);p=c.new_page();p.on('pageerror',lambda e:errs.append(str(e)));p.goto(URL);p.wait_for_timeout(300)
    p.click('[data-v=gasto]');x=p.inner_text('#main');print('antes, sin confirmar:','Subidas sin confirmar' in x, 'Han subido' in x)
    p.click('[data-v=mas]');p.click('[data-a=reread]');p.wait_for_timeout(300);print(p.inner_text('#toast'));print(p.evaluate("[...products().values()].map(q=>[q.name,Prices.change(q.buys)?.pct])"))
    p.click('[data-v=gasto]');x=p.inner_text('#main');print('despues:',[k for k in('Han subido','Subidas sin confirmar') if k in x], 'Pechuga' in x.split('Cambios')[-1].split('Más barato')[0])
    p.click('.cam');p.wait_for_timeout(300);print(p.locator('.more').first.inner_text().replace(chr(10),' | '));print(p.inner_text('#eN'))
    p.locator('[data-a=more]').first.click();p.locator('[data-a=more]').nth(1).click();p.locator('.od').nth(1).fill('1,20');p.locator('.od').nth(1).press('Tab');p.screenshot(path='capturas/q1.png')
    p.locator('[data-a=isOff]').first.click();print('quitado',p.evaluate("readItems().map(i=>[i.off,i.deal])"));p.locator('[data-a=isOff]').first.click();p.locator('.od').first.fill('1,99');p.click('[data-a=saveT]');p.wait_for_timeout(300);t=json.loads(p.evaluate('__st'))['tickets'][-1];print([(i['total'],i.get('off')) for i in t['items']])
    p.click('[data-v=tickets]');p.locator('[data-a=openT]').last.click();p.screenshot(path='capturas/q6.png');p.click('[data-a=close]')
    p.evaluate("D={store:'Lidl'};editor({isNew:true,store:'Lidl',date:'2026-12-20',total:1.2,photos:[],items:[{raw:'x',name:'Pechuga pavo',qty:1,unit:'ud',total:1.2,cat:'Otros'}]})");print('pista:',p.locator('.more').first.inner_text());p.screenshot(path='capturas/q7.png');p.click('[data-a=close]')
    p.evaluate("prodSheet('pan')");p.locator('[data-a=deal]').first.click();print('marcar',p.locator('.tag.on').count(),errs)
    p.click('[data-a=close]');p.evaluate('demoOn()');p.wait_for_timeout(200)
    p.evaluate("const h=[...document.querySelectorAll('h2')].find(h=>h.textContent.startsWith('Ofertas'));h&&h.scrollIntoView()");p.screenshot(path='capturas/q2.png')
    p.evaluate("[...document.querySelectorAll('h2')].find(h=>h.textContent.startsWith('Cambios')).scrollIntoView()");p.screenshot(path='capturas/q3.png')
    k=p.evaluate("[...products().values()].filter(q=>q.buys.some(b=>b.off)).sort((a,b)=>b.buys.length-a.buys.length)[0].key");p.evaluate(f"prodSheet({json.dumps(k)})");p.wait_for_timeout(100);p.screenshot(path='capturas/q4.png');p.click('[data-a=close]')
    p.click('[data-v=lista]');p.screenshot(path='capturas/q5.png');print(errs)
    malos=[]
    for tema in('dark','light'):
        c=b.new_context(viewport=dict(width=390,height=844),color_scheme=tema,locale='es-ES');c.add_init_script(mock);p=c.new_page();p.on('pageerror',lambda e:errs.append(str(e)));p.goto(URL);p.wait_for_timeout(300);p.evaluate('demoOn()')
        for v in('lista','tickets','gasto','mas'):
            p.click(f'#nav [data-v={v}]');malos+=[(tema,v,x) for x in p.evaluate(AUD)]
        p.click('[data-v=lista]');p.fill('#add','leche');malos+=[(tema,'escribir',x) for x in p.evaluate(AUD)]
    print('contraste bajo:',malos)
    assert not errs and not malos,'HAY FALLOS'
    print('TODO BIEN')
