import asyncio
import unittest
import sys
import json
import re
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"server"))
import main as app
from aiohttp.test_utils import TestClient,TestServer
from aiohttp import WSMsgType


class Lobby(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        app.rooms.clear()
        app.recent.clear()
        self.now=1000
        app.clock=lambda:self.now
        self.client=TestClient(TestServer(app.application()))
        await self.client.start_server()
        self.origin=str(self.client.make_url("/")).rstrip("/")

    async def asyncTearDown(self):
        await self.client.close()

    async def read(self,w,kind="room",test=lambda x:True):
        async with asyncio.timeout(4):
            while True:
                msg=await w.receive()
                self.assertEqual(msg.type,WSMsgType.TEXT,msg)
                d=msg.json()
                if d["type"]==kind and test(d):
                    return d

    async def join(self,name,code=None,fail=False,**kwargs):
        w=await self.client.ws_connect("/live",origin=self.origin)
        d=dict(op="join" if code else "create",name=name,avatar=0,colour=1,code=code)
        d.update(kwargs)
        await w.send_json(d)
        if fail:
            return (await self.read(w,"error"))["message"]
        hello=await self.read(w,"welcome")
        state=await self.read(w)
        self.assertIn(hello["id"],[p["id"] for p in state["seats"]])
        self.assertNotIn("token",json.dumps(state))
        return w,hello,state

    async def test_frontend(self):
        r=await self.client.get("/")
        html=await r.text()
        js=await (await self.client.get("/app.js")).text()
        self.assertFalse(set(re.findall(r'\$\("([^"]+)"\)',js))-set(re.findall('id="([^"]+)"',html)))
        for path in ["style.css","assets/logo.png"]+["assets/"+i+".png" for i in re.findall(r'"(1\d{12})"',js)]:
            self.assertEqual((await self.client.get("/"+path)).status,200)
        self.assertEqual((await self.client.get("/server/main.py")).status,404)

    async def test_full_room(self):
        w,h,state=await self.join("Host")
        code=h["code"]
        self.assertRegex(code,r"^\d{6}$")
        self.assertEqual(h["link"],self.origin+"/#join="+code)
        self.assertIn("svg",h["qr"])
        clients=await asyncio.gather(*(self.join(f"P{i}",code) for i in range(11)))
        self.assertIn("12",await self.join("Extra",code,True))
        watchers=await asyncio.gather(*(self.join(f"Watch{i}",code,watching=True) for i in range(8)))
        self.assertIn("spectator",await self.join("Extra",code,True,watching=True))
        await watchers[0][0].send_json({"op":"ready","value":True})
        await self.read(watchers[0][0],"warning")
        allclients=[(w,h,state)]+clients
        await asyncio.gather(*(s.send_json({"op":"ready","value":True}) for s,_,_ in allclients))
        states=await asyncio.gather(*(self.read(s,test=lambda m:m["allReady"]) for s,_,_ in allclients+watchers))
        self.assertTrue(all(x==states[0] for x in states))
        self.assertEqual(len({p["colour"] for p in states[0]["seats"] if not p["watching"]}),12)

    async def test_permissions(self):
        w,h,_=await self.join("Host")
        v,g,_=await self.join("Guest",h["code"])
        for op in ["lock","transfer","remove","close","role"]:
            await v.send_json(dict(op=op,id=h["id"],value=True))
            self.assertIn("host",(await self.read(v,"warning"))["message"])
        await w.send_json(dict(op="role",id=g["id"]))
        self.assertTrue((await self.read(v))["seats"][1]["watching"])
        await w.send_json(dict(op="transfer",id=g["id"]))
        self.assertEqual((await self.read(v))["host"],g["id"])
        await v.send_json(dict(op="remove",id=h["id"]))
        self.assertEqual(len((await self.read(v))["seats"]),1)
        await self.join("",h["code"],True,op="resume",token=h["token"])
        await v.send_json(dict(op="close"))
        close=await v.receive()
        self.assertEqual(close.data,4002)
        self.assertNotIn(h["code"],app.rooms)

    async def test_resume_and_timeout(self):
        w,h,_=await self.join("Host")
        v,g,_=await self.join("Guest",h["code"])
        await w.send_json(dict(op="lock",value=True))
        self.assertTrue((await self.read(v))["locked"])
        self.assertIn("locked",await self.join("Extra",h["code"],True))
        await w.close()
        self.assertFalse((await self.read(v))["seats"][0]["online"])
        self.now+=20
        await app.sweep()
        w2,a,s=await self.join("",h["code"],op="resume",token=h["token"])
        self.assertEqual(a["id"],h["id"])
        self.assertEqual(s["host"],h["id"])
        await w2.close()
        await self.read(v,test=lambda d:not d["seats"][0]["online"])
        self.now+=32
        await app.sweep()
        self.assertEqual((await self.read(v))["host"],g["id"])
        self.now+=92
        await app.sweep()
        self.assertEqual(len((await self.read(v))["seats"]),1)
        await v.close()
        await asyncio.sleep(.05)
        self.now+=200
        await app.sweep()
        self.assertFalse(app.rooms)

    async def test_isolation(self):
        w,h,_=await self.join("A")
        v,g,_=await self.join("B")
        self.assertNotEqual(h["code"],g["code"])
        await self.join("",h["code"],True,op="resume",token=g["token"])
        self.assertIn("taken",await self.join(" a ",h["code"],True))
        await self.join("guest",h["code"],True,avatar=10)
        await self.join(" ",h["code"],True)
        self.assertEqual(len(app.rooms[h["code"]].seats),1)
        await w.send_json(dict(op="leave"))
        await w.receive()
        self.assertNotIn(h["code"],app.rooms)
        self.assertIn(g["code"],app.rooms)

    async def test_leaving_host(self):
        w,h,_=await self.join("Host")
        v,g,_=await self.join("Watcher",h["code"],watching=True)
        b,a,_=await self.join("Player",h["code"])
        await w.send_json(dict(op="leave"))
        self.assertEqual((await self.read(b))["host"],a["id"])
        self.now+=21601
        await app.sweep()
        self.assertFalse(app.rooms)
