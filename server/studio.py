"""Private Developer Studio. Published configs are data, never executable code."""
import copy
import hashlib
import hmac
import json
import os
from pathlib import Path
import re
import secrets
import sqlite3
import time
from collections import defaultdict, deque
from aiohttp import web

ROOT=Path(__file__).resolve().parent
SCHEMA=json.loads((ROOT/'studio-schema.json').read_text())
DEFAULTS={e:json.loads((ROOT/f'{e}-default.json').read_text()) for e in SCHEMA}
# Migrate older multiplayer backups in memory. No existing published decks are replaced.
SCHEMA["multiplayer"]["settings"]["classic"]=copy.deepcopy(SCHEMA["offline"]["settings"]["classic"])
def classic_defaults():
    return {k:copy.deepcopy(f["default"]) for k,f in SCHEMA["multiplayer"]["settings"]["classic"].items()}
DEFAULTS["multiplayer"]["settings"].setdefault("classic",classic_defaults())
GUIDE_OPTIONS = {
    "welcome": "Welcome new devices in the lobby",
    "introductions": "Show the illustrated guide before each match",
    "guided": "Guide each player through new roles",
    "mechanics": "Explain new special cards before play",
}
for key, label in GUIDE_OPTIONS.items():
    SCHEMA["multiplayer"]["settings"]["tutorials"][key]=dict(label=label,type="bool",default=True)
    DEFAULTS["multiplayer"]["settings"]["tutorials"][key]=True
ACTIVE={e:(0,d) for e,d in DEFAULTS.items()}
LEVELS=('Easy','Medium','Hard','Extreme')
OFFLINE_ORIGIN='https://princesszeldor.github.io'
class Invalid(ValueError):pass
def check(ok,msg):
    if not ok:raise Invalid(msg)
def safe_text(v,max_len):
    return isinstance(v,str) and len(v)<=max_len and not re.search(r'[<>"\x00-\x08\x0b-\x1f\x7f]',v)
def field(v,s,path,pack_count):
    t=s['type']
    integer=lambda x,lo,hi:type(x) is int and lo<=x<=hi
    ok=False
    if t=='int':ok=integer(v,s['min'],s['max'])
    elif t=='pack':ok=integer(v,0,pack_count-1)
    elif t=='bool':ok=type(v) is bool
    elif t=='select':ok=isinstance(v,str) and v in s['choices']
    elif t=='text':ok=safe_text(v,s['max'])
    elif t=='color':ok=isinstance(v,str) and re.fullmatch(r'#[0-9a-fA-F]{6}',v)
    elif t=='multi':ok=isinstance(v,list) and all(isinstance(x,str) and x in s['choices'] for x in v) and len(v)==len(set(v))
    elif t=='numbers':ok=isinstance(v,list) and len(v)==s['length'] and all(integer(x,s['min'],s['max']) for x in v)
    elif t=='bounds':ok=isinstance(v,list) and len(v)==3 and all(isinstance(x,list) and len(x)==2 and integer(x[0],1,99) and integer(x[1],2,100) and x[0]<x[1] for x in v)
    check(ok,f'Invalid value: {path}')
def validate(data,edition):
    check(isinstance(data,dict) and data.get('schema')==1 and data.get('edition')==edition,'Wrong edition or file format.')
    spec=SCHEMA[edition]
    keys={'schema','edition','settings','cards'}
    if edition=='offline':keys|={'lessons','shortRules','formats'}
    check(set(data)==keys,'Unknown or missing configuration section.')
    cfg=data['settings'];cards=data['cards']
    if edition=='multiplayer' and isinstance(cfg,dict):
        cfg.setdefault('classic',classic_defaults())
        if isinstance(cfg.get('tutorials'),dict):
            for key in GUIDE_OPTIONS:
                cfg['tutorials'].setdefault(key,True)
    check(isinstance(cfg,dict) and set(cfg)==set(spec['settings']),'Settings sections do not match.')
    check(isinstance(cards,dict) and set(cards)==set(spec['cards']),'Card collections do not match.')
    packs=cards['packs']
    check(isinstance(packs,list) and 1<=len(packs)<=60,'Use 1–60 categories.')
    for group,fields in spec['settings'].items():
        values=cfg[group]
        check(isinstance(values,dict) and set(values)==set(fields),f'Missing settings in {group}')
        for k,f in fields.items():field(values[k],f,f'{group}.{k}',len(packs))
    for collection,fields in spec['cards'].items():
        rows=cards[collection]
        check(isinstance(rows,list) and 1<=len(rows)<=10000,f'{collection} needs 1–10,000 cards.')
        for i,row in enumerate(rows):
            check(isinstance(row,dict) and set(fields)<=set(row),f'{collection} #{i+1}: missing fields')
            # Older Improv metadata (source / idea) is not consumed as markup. Strip unknown fields.
            for k in list(row):
                if k not in fields:
                    if collection=='improv' and k in ('source','idea'):continue
                    raise Invalid(f'{collection} #{i+1}: unknown field')
            for k,f in fields.items():field(row[k],f,f'{collection} #{i+1}: {k}',len(packs))
            for key in ('theme','title','text','topic','line'):
                if key in row:check(row[key].strip(),f'{collection} #{i+1}: {key} cannot be blank')
    names=[p['theme'].strip().casefold() for p in packs]
    check(len(names)==len(set(names)) and all(n not in ('all','__proto__','constructor','prototype','tostring') for n in names),'Category names must be unique and not reserved.')
    check(any(not p['adult'] for p in packs),'At least one family category is required.')
    topics=[c for c in cards['topics'] if c['enabled']]
    for i,p in enumerate(packs):
        for mode in (('classic','challenge','swipe') if edition=='offline' else (None,)):
            check(all(any(c['pack']==i and c['difficulty']==l and (mode is None or mode in c['modes']) for c in topics) for l in LEVELS),f'{p["theme"]}: keep at least one enabled topic per difficulty'+(f' for {mode}' if mode else '')+'.')
    for l in LEVELS:
        for group in (True,False):
            check(any(c['enabled'] and not c['adult'] and c['group']!='After hours' and c['difficulty']==l and (c['group']=='Everyone Knows')==group for c in cards['personal']),f'Keep a family personal card of each difficulty and group ({l}).')
    check(all(c['adult'] for c in cards['personal'] if c['group']=='After hours'),'After Hours templates must remain 18+.')
    check(any(c['enabled'] and c['difficulty']!='Extreme' for c in cards['wild']),'Keep a non-Extreme Wild task.')
    check(all(c['memory']==(c['type']=='🧠 Memory') for c in cards['wild']),'Memory type and hide-list option must match.')
    if edition=='offline':
        check(len(set(cfg['quickfire']['times']))==3,'Quickfire timers must be different.')
        check(any(cfg[g]['enabled'] for g in ('classic','beat','quickfire','improv','kids')),'Enable at least one game mode.')
        check(any(c['enabled'] for c in cards['kids']) and any(c['enabled'] and c['type']!=8 for c in cards['surprises']),'Keep at least one kids card and non-grown-up surprise.')
        check(all(c['adult'] for c in cards['improv'] if c['type']=='After Dark'),'After Dark must remain 18+.')
        check(any(c['enabled'] and not c['adult'] and c['type']!='The Roast' for c in cards['improv']),'Keep at least one family Improv format.')
        # Every existing illustrated page is tied to a real example; preserve its ID and order.
        for name in ('lessons','shortRules','formats'):
            original=DEFAULTS[edition][name];v=data[name]
            check(isinstance(v,dict) and set(v)==set(original),f'Invalid {name} sections.')
            for key,rows in original.items():
                got=v[key]
                check(isinstance(got,list) and len(got)==len(rows),f'{name} / {key}: retain the existing steps.')
                if name=='lessons':
                    for a,z in zip(got,rows):
                        check(isinstance(a,list) and len(a)==len(z) and a[0]==z[0] and all(safe_text(x,2000) for x in a[1:]),f'Invalid lesson {key}.')
                else:check(all(safe_text(x,2000) for x in got),f'Invalid {name} text.')
    else:check(cfg['multiplayer']['hostGrace']<cfg['multiplayer']['seatGrace'],'Host transfer wait must be shorter than reconnect reservation.')
    return data

def active(edition):
    return ACTIVE[edition][1]

class Store:
    def __init__(self,folder):
        self.db=sqlite3.connect(str(folder/'studio.sqlite3'))
        self.db.execute('PRAGMA journal_mode=WAL')
        self.db.execute('CREATE TABLE IF NOT EXISTS versions (edition TEXT, revision INTEGER, created REAL, note TEXT, data TEXT, PRIMARY KEY(edition,revision))')
        self.db.commit()
        for e in SCHEMA:
            row=self.db.execute('SELECT revision,data FROM versions WHERE edition=? ORDER BY revision DESC LIMIT 1',(e,)).fetchone()
            if row:ACTIVE[e]=(row[0],validate(json.loads(row[1]),e))
    def publish(self,e,base,data,note):
        validate(data,e)
        rev=ACTIVE[e][0]
        if type(base) is not int or base!=rev:raise Invalid('Another version was published. Export your draft, reload and try again.')
        check(safe_text(note,160),'Invalid release note.')
        rev+=1
        with self.db:
            self.db.execute('INSERT INTO versions VALUES(?,?,?,?,?)',(e,rev,time.time(),note,json.dumps(data,ensure_ascii=False)))
        ACTIVE[e]=(rev,copy.deepcopy(data))
        return rev
    def history(self,e):
        return [dict(revision=r,created=t,note=n) for r,t,n in self.db.execute('SELECT revision,created,note FROM versions WHERE edition=? ORDER BY revision DESC',(e,))]+[dict(revision=0,created=0,note='Factory settings')]
    def get(self,e,r):
        if r==0:return DEFAULTS[e]
        row=self.db.execute('SELECT data FROM versions WHERE edition=? AND revision=?',(e,r)).fetchone()
        check(row is not None,'That version does not exist.')
        return json.loads(row[0])

def register(app):
    password=os.getenv('STUDIO_PASSWORD','')
    configured=len(password)>=16
    folder=Path(os.getenv('STUDIO_DATA_DIR',str(ROOT/'studio-data')))
    store=None
    if configured or (folder/'studio.sqlite3').is_file():
        folder.mkdir(parents=True,exist_ok=True)
        store=Store(folder)
    sessions={}
    attempts=defaultdict(deque)
    def require_auth(req):
        token=req.cookies.get('boi_studio','')
        key=hashlib.sha256(token.encode()).digest()
        if not configured or sessions.get(key,0)<time.time():raise web.HTTPUnauthorized(text='Sign in to Developer Studio.')
        return key
    def same_origin(req):
        from urllib.parse import urlsplit
        origin=urlsplit(req.headers.get('Origin',''))
        if origin.netloc!=req.host or origin.scheme not in ('http','https'):raise web.HTTPForbidden(text='Invalid request origin.')
    def secure(req):
        return req.secure or os.getenv('TRUST_PROXY')=='1'
    def json_response(obj,status=200):
        return web.json_response(obj,status=status,headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'})
    async def shell(req):
        return web.FileResponse(ROOT/'studio-ui/index.html',headers={'Cache-Control':'no-store','Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",'Referrer-Policy':'no-referrer'})
    async def asset(req):
        name=req.match_info['name']
        if name not in ('studio.js','studio.css','schema.js'):raise web.HTTPNotFound()
        return web.FileResponse(ROOT/'studio-ui'/name,headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'})
    async def status(req):
        try:require_auth(req);logged=True
        except web.HTTPUnauthorized:logged=False
        return json_response({'configured':configured,'logged':logged,'persistentPathConfigured':bool(os.getenv('STUDIO_DATA_DIR'))})
    async def login(req):
        same_origin(req)
        if not configured:raise web.HTTPForbidden(text='Set STUDIO_PASSWORD (at least 16 characters) on the server first.')
        now=time.time()
        for k,q in list(attempts.items()):
            while q and q[0]<now-600:q.popleft()
            if not q:del attempts[k]
        ip=req.remote or 'unknown'
        if os.getenv('TRUST_PROXY')=='1':ip=req.headers.get('X-Forwarded-For',ip).split(',')[-1].strip()
        q=attempts[ip]
        if len(q)>=8:return json_response({'error':'Too many tries. Wait 10 minutes.'},429)
        q.append(now)
        try:body=await req.json()
        except Exception:raise web.HTTPBadRequest(text='Invalid request.')
        candidate=body.get('password') if isinstance(body,dict) else None
        if not isinstance(candidate,str) or not hmac.compare_digest(candidate.encode(),password.encode()):return json_response({'error':'Incorrect password.'},401)
        q.clear()
        for key,until in list(sessions.items()):
            if until<now:del sessions[key]
        token=secrets.token_urlsafe(32)
        sessions[hashlib.sha256(token.encode()).digest()]=now+8*3600
        response=json_response({'ok':True})
        response.set_cookie('boi_studio',token,max_age=8*3600,httponly=True,secure=secure(req),samesite='Strict',path='/studio')
        return response
    async def logout(req):
        same_origin(req)
        sessions.pop(require_auth(req),None)
        r=json_response({'ok':True});r.del_cookie('boi_studio',path='/studio');return r
    async def config(req):
        require_auth(req);e=req.match_info['edition']
        if e not in SCHEMA:raise web.HTTPNotFound()
        rev,data=ACTIVE[e]
        return json_response({'revision':rev,'config':data,'schema':SCHEMA[e],'history':store.history(e)})
    async def write(req):
        same_origin(req);require_auth(req);e=req.match_info['edition']
        if e not in SCHEMA:raise web.HTTPNotFound()
        try:
            body=await req.json()
            check(isinstance(body,dict),'Invalid request.')
            op=body.get('op')
            if op=='publish':
                rev=store.publish(e,body.get('base'),body.get('config'),body.get('note',''))
            elif op=='restore':
                r=body.get('revision');check(type(r) is int and r>=0,'Invalid revision.')
                rev=store.publish(e,body.get('base'),store.get(e,r),f'Restored revision {r}')
            elif op=='validate':
                validate(body.get('config'),e)
                return json_response({'ok':True})
            else:raise Invalid('Unknown action.')
            return json_response({'ok':True,'revision':rev})
        except (Invalid,ValueError,KeyError,TypeError) as ex:return json_response({'error':str(ex)},400)
    async def offline(req):
        # Offline deck is already shipped publicly. Never expose the connected deck here.
        return web.json_response({'revision':ACTIVE['offline'][0],'config':active('offline')},headers={'Cache-Control':'no-store','Access-Control-Allow-Origin':OFFLINE_ORIGIN,'Vary':'Origin'})
    app.router.add_get('/studio',shell)
    app.router.add_get('/studio/assets/{name}',asset)
    app.router.add_get('/studio/api/status',status)
    app.router.add_post('/studio/api/login',login)
    app.router.add_post('/studio/api/logout',logout)
    app.router.add_get('/studio/api/{edition}',config)
    app.router.add_post('/studio/api/{edition}',write)
    app.router.add_get('/studio/offline.json',offline)
    if store:
        async def close(app):store.db.close()
        app.on_cleanup.append(close)
