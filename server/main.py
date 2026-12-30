"""Bet On It multiplayer lobby. One process owns all room state."""
import asyncio
from collections import deque
from dataclasses import dataclass, field
import json
import os
from pathlib import Path
import secrets
import time
import unicodedata
from urllib.parse import urlsplit

from beat import Match, Reject, require, PACKS
import studio
from classic import Classic
from guidance import Guidance
from aiohttp import web, WSMsgType
from reportlab.graphics.barcode.qrencoder import QRCode, QRErrorCorrectLevel

WEB = Path(__file__).resolve().parents[1] / "web"
HOST_GRACE, SEAT_GRACE, EMPTY_TTL, MAX_AGE = 30, 120, 180, 6*3600
clock = time.monotonic
rooms = {}
recent = {}


def rate(key, limit, seconds=60):
    now = clock()
    q = recent.setdefault(key, deque())
    while q and q[0] <= now-seconds:
        q.popleft()
    require(len(q)<limit, "Too many attempts. Wait a moment and try again.")
    q.append(now)


def make_qr(link):
    q = QRCode(None, QRErrorCorrectLevel.M)
    q.addData(link)
    q.make()
    n = q.getModuleCount()
    path = "".join(f"M{x+4},{y+4}h1v1h-1Z" for y in range(n) for x in range(n) if q.isDark(y,x))
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {n+8} {n+8}">'
            f'<rect width="100%" height="100%" fill="white"/><path d="{path}"/></svg>')


@dataclass
class Seat:
    name: str
    avatar: int
    colour: int
    watching: bool
    sid: str = field(default_factory=lambda: secrets.token_hex(6))
    token: str = field(default_factory=lambda: secrets.token_urlsafe(32))
    ready: bool = False
    socket: object = None
    away: float = 0

    def public(self):
        return dict(id=self.sid, name=self.name, avatar=self.avatar, colour=self.colour,
                    watching=self.watching, ready=self.ready, online=self.socket is not None)


class Room:
    def __init__(self, origin):
        require(len(rooms)<200, "All rooms are busy. Please try later.")
        while True:
            self.code = str(100000+secrets.randbelow(900000))
            if self.code not in rooms:
                break
        self.created = clock()
        self.profile=studio.active("multiplayer")
        self.rules=self.profile["settings"]["multiplayer"]
        self.host = None
        self.locked = False
        self.mode = "beat"
        self.stage = "lobby"
        self.game = None
        self.guide = None
        self.seats = {}
        self.revision = 0
        self.link = origin+"/#join="+self.code
        self.qr = make_qr(self.link)
        self.empty = None
        self.lock = asyncio.Lock()

    def add(self, m):
        require(not self.locked, "The host has locked this room.")
        name = m.get("name")
        require(isinstance(name,str), "Enter a nickname.")
        name = " ".join(unicodedata.normalize("NFKC",name).split())
        require(1<=len(name)<=18 and not any(unicodedata.category(c).startswith("C") for c in name),
                "Choose a visible nickname of up to 18 characters.")
        require(all(p.name.casefold()!=name.casefold() for p in self.seats.values()), "That name is taken. Try another.")
        avatar, colour = m.get("avatar"), m.get("colour")
        require(type(avatar) is int and 0<=avatar<6 and type(colour) is int and 0<=colour<12,"Choose an avatar and colour.")
        watching = self.stage!="lobby" or m.get("watching") is True and bool(self.seats)
        self.check_space(watching)
        taken = {s.colour for s in self.seats.values() if not s.watching}
        if not watching and colour in taken:
            colour = next(i for i in range(12) if i not in taken)
        p = Seat(name,avatar,colour,watching)
        self.seats[p.sid] = p
        if not self.host:
            self.host = p.sid
        return p

    def check_space(self, watching):
        require(sum(p.watching==watching for p in self.seats.values()) < (self.rules["spectators"] if watching else self.rules["players"]),
                "No more spectator spaces." if watching else f'All {self.rules["players"]} player spaces are taken. You can still watch.')

    def elect(self, now):
        host = self.seats.get(self.host)
        if host and (host.socket is not None or now-host.away<self.rules["hostGrace"]):
            return
        online = [p for p in self.seats.values() if p.socket is not None]
        if online:
            self.host = min(online, key=lambda p:p.watching).sid
        elif not host:
            self.host = None

    def snapshot(self):
        playing = [p for p in self.seats.values() if not p.watching]
        return dict(stage=self.stage,type="room",code=self.code,host=self.host,locked=self.locked,revision=self.revision,
                    seats=[p.public() for p in self.seats.values()],
                    limits=self.rules,preferences={k:self.profile["settings"][k] for k in ("appearance","audio","tutorials")},
                    mode=self.mode,classic=self.profile["settings"]["classic"],beat=self.profile["settings"]["beat"],allReady=len(playing)>=2 and all(p.ready and p.socket is not None for p in playing))

    async def push(self):
        self.revision+=1
        now=clock()
        if self.game:self.game.sync(self,now)
        base=self.snapshot()
        if self.stage=="setup":base["packs"]=self.profile["cards"]["packs"]
        async def send(p):
            ws=p.socket
            if ws is None:return
            data=json.dumps(dict(base,guide=self.guide.public(p.sid) if self.guide else None,game=self.game.public(p.sid,now) if self.game else None))
            try:
                await asyncio.wait_for(ws.send_str(data),2)
            except (ConnectionError,asyncio.TimeoutError,RuntimeError):
                asyncio.create_task(ws.close())
        await asyncio.gather(*(send(s) for s in self.seats.values() if s.socket is not None))

    async def end(self):
        rooms.pop(self.code,None)
        sockets=[p.socket for p in self.seats.values() if p.socket is not None]
        self.seats.clear()
        for ws in sockets:
            asyncio.create_task(ws.close(code=4002,message=b"Room closed"))

    async def action(self, p, m):
        op=m.get("op")
        if op in ("choose","setup","start","replay","lobby"):
            require(p.sid==self.host,"Only the host can set up a game.")
            if op=="lobby":
                self.game=None
                self.guide=None
                self.stage="lobby"
            elif op=="replay":
                require(self.game and self.game.phase=="final","Finish the match first.")
                self.game=type(self.game)(self,self.game.cfg)
            elif op=="choose":
                require(self.stage in ("lobby","setup") and self.snapshot()["allReady"],"Wait for everyone to be ready.")
                self.stage="choose"
            elif op=="setup":
                mode=m.get("mode","beat")
                require(self.stage=="choose" and mode in ("beat","classic") and self.profile["settings"][mode]["enabled"],"That mode is not available.")
                self.mode=mode
                self.stage="setup"
            else:
                require(self.stage=="setup" and self.snapshot()["allReady"],"Wait for everyone to be ready.")
                self.game=(Classic if self.mode=="classic" else Match)(self,m.get("config"))
                self.stage="play"
            if op in ("start","replay"):
                self.guide=Guidance(self)
        elif op in ("learn","guidance"):
            require(self.guide is not None,"No game running.")
            self.guide.action(p.sid,m)
        elif op in ("difficulty","lockBid","go","acceptWild","bet","count","mark","check","next","pause","skip","end","swap"):
            require(self.game is not None,"No game running.")
            now=clock()
            if self.game.sync(self,now):await self.push()
            if op not in ("pause","skip","end") and self.guide and m.get("turn")==self.game.key:
                require(not self.guide.pending()[0],"Wait for the other players to finish the guide.")
            self.game.act(self,p,m,now)
        elif op=="ready":
            require(self.stage=="lobby","Return to the lobby first.")
            require(not p.watching and type(m.get("value")) is bool,"Only players can mark themselves ready.")
            p.ready=m["value"]
        elif op=="leave":
            self.seats.pop(p.sid)
            if not self.seats:
                return await self.end()
            self.elect(clock())
            asyncio.create_task(p.socket.close(code=4000,message=b"Left"))
        else:
            require(p.sid==self.host,"Only the host can do that.")
            if op=="close":
                return await self.end()
            if op=="lock":
                require(type(m.get("value")) is bool,"Invalid lock setting.")
                self.locked=m["value"]
            elif op in ("transfer","remove","role"):
                target=self.seats.get(m.get("id")) if isinstance(m.get("id"),str) else None
                require(target is not None,"That person has left.")
                if op=="role":
                    require(self.stage=="lobby","Change seats in the lobby.")
                    self.check_space(not target.watching)
                    if target.watching:
                        used={s.colour for s in self.seats.values() if not s.watching}
                        if target.colour in used:
                            target.colour=next(i for i in range(12) if i not in used)
                    target.watching=not target.watching
                    target.ready=False
                else:
                    require(target!=p,"Use Leave to leave the room.")
                    if op=="transfer":
                        require(target.socket is not None,"Choose a connected host.")
                        self.host=target.sid
                    else:
                        self.seats.pop(target.sid)
                        if target.socket is not None:
                            asyncio.create_task(target.socket.close(code=4003,message=b"Removed"))
            else:
                raise Reject("Unknown action.")
        await self.push()


async def sweep():
    now=clock()
    for r in list(rooms.values()):
        async with r.lock:
            if now-r.created>=MAX_AGE or (r.empty is not None and now-r.empty>=EMPTY_TTL):
                await r.end()
                continue
            before=(len(r.seats),r.host)
            for p in list(r.seats.values()):
                if p.socket is None and now-p.away>=r.rules["seatGrace"]:
                    r.seats.pop(p.sid)
            if not r.seats:
                await r.end()
                continue
            r.elect(now)
            if before!=(len(r.seats),r.host) or (r.game and r.game.sync(r,now)):
                await r.push()
    for key,q in list(recent.items()):
        if not q or q[-1]<now-60:
            recent.pop(key,None)


async def channel(req):
    origin=req.headers.get("Origin","")
    if urlsplit(origin).netloc!=req.host or urlsplit(origin).scheme not in ("http","https"):
        raise web.HTTPForbidden()
    ws=web.WebSocketResponse(heartbeat=6,max_msg_size=2048)
    await ws.prepare(req)
    r=p=None
    close_code=1000
    ip=req.remote
    if os.environ.get("TRUST_PROXY")=="1":
        ip=req.headers.get("X-Forwarded-For",ip).split(",")[-1].strip()
    try:
        rate((ip,"connect"),120)
        m=await ws.receive_json(timeout=12)
        require(isinstance(m,dict),"Invalid request.")
        op=m.get("op")
        if op=="create":
            rate((ip,"create"),12)
            r=Room(origin)
            p=r.add(m)
            rooms[r.code]=r
        else:
            require(op in ("join","resume"),"Choose Create or Join.")
            code=m.get("code")
            r=rooms.get(code) if isinstance(code,str) else None
            require(r is not None,"Room unavailable. Check the code or create another room.")
        async with r.lock:
            require(rooms.get(r.code) is r,"Room expired.")
            if op=="join":
                p=r.add(m)
            elif op=="resume":
                key=m.get("token")
                require(isinstance(key,str) and key.isascii(),"Rejoin from the room link.")
                p=next((s for s in r.seats.values() if secrets.compare_digest(s.token,key)),None)
                require(p and (p.socket is not None or clock()-p.away<r.rules["seatGrace"]),"Your seat expired. Join again.")
            old=p.socket
            p.socket=ws
            if old is not None:
                asyncio.create_task(old.close(code=4004,message=b"Seat resumed"))
            r.empty=None
            r.elect(clock())
            await ws.send_json(dict(type="welcome",id=p.sid,code=r.code,token=p.token,link=r.link,qr=r.qr))
            await r.push()
        async for msg in ws:
            if msg.type!=WSMsgType.TEXT:
                break
            try:
                rate((p.sid,"action"),30,5)
                payload=json.loads(msg.data)
                require(isinstance(payload,dict),"Invalid action.")
                async with r.lock:
                    if p.socket is not ws or r.seats.get(p.sid) is not p:
                        break
                    if payload.get("op")=="sync":
                        await r.push()
                        continue
                    if payload.get("op")=="ping":
                        await ws.send_json({"type":"pong"})
                        continue
                    await r.action(p,payload)
                    if p.sid not in r.seats:
                        close_code=4002 if payload.get("op")=="close" else 4000
                        break
            except (ValueError,Reject) as exc:
                await ws.send_json(dict(type="warning",message=str(exc) if isinstance(exc,Reject) else "Invalid message."))
    except (ValueError,TypeError,Reject,asyncio.TimeoutError) as exc:
        if not ws.closed:
            await ws.send_json(dict(type="error",message=str(exc) if isinstance(exc,Reject) else "Please try again."))
    finally:
        async def detach():
            async with r.lock:
                if r.seats.get(p.sid) is p and p.socket is ws:
                    p.socket=None
                    p.away=clock()
                    if not any(s.socket is not None for s in r.seats.values()):
                        r.empty=p.away
                    await r.push()
        if p and r:
            await asyncio.shield(detach())
        await ws.close(code=close_code)
    return ws


async def maintenance(app):
    async def loop():
        while True:
            await asyncio.sleep(.1)
            await sweep()
    task=asyncio.create_task(loop())
    yield
    task.cancel()
    await asyncio.gather(task,return_exceptions=True)
    for room in list(rooms.values()):
        await room.end()


async def health(req):
    return web.json_response({"ok":True,"version":"1.3.5-tutorials"})


async def index(req):
    return web.FileResponse(WEB/"index.html",headers={"Cache-Control":"no-store","Referrer-Policy":"no-referrer"})


def application():
    app=web.Application(client_max_size=4*1024*1024)
    studio.register(app)
    app.cleanup_ctx.append(maintenance)
    app.router.add_get("/health",health)
    app.router.add_get("/live",channel)
    app.router.add_get("/",index)
    app.router.add_static("/",WEB)
    return app


if __name__=="__main__":
    web.run_app(application(),host=os.getenv("HOST","127.0.0.1"),port=int(os.getenv("PORT","8080")),access_log=None)
