"""Admin authorization, validation, atomic version history and match isolation."""
import copy
import json
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch
from aiohttp import CookieJar
from aiohttp.test_utils import TestClient,TestServer
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"server"))
import main
import studio
from beat import Match

class Studio(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.temp=tempfile.TemporaryDirectory()
        self.env=patch.dict(os.environ,{'STUDIO_PASSWORD':'local-test-password-197349','STUDIO_DATA_DIR':self.temp.name,'TRUST_PROXY':'0'})
        self.env.start()
        studio.ACTIVE.update({e:(0,v) for e,v in studio.DEFAULTS.items()})
        self.client=TestClient(TestServer(main.application()),cookie_jar=CookieJar(unsafe=True))
        await self.client.start_server()
        self.origin=str(self.client.make_url("/")).rstrip("/")
    async def asyncTearDown(self):
        await self.client.close()
        self.env.stop();self.temp.cleanup()
        studio.ACTIVE.update({e:(0,v) for e,v in studio.DEFAULTS.items()})
    async def post(self,path,body,origin=None):
        return await self.client.post('/studio/api/'+path,json=body,headers={'Origin':origin or self.origin})
    async def login(self):
        r=await self.post('login',{'password':'local-test-password-197349'})
        self.assertEqual(r.status,200)
        cookie=r.cookies['boi_studio']
        self.assertTrue(cookie['httponly']);self.assertEqual(cookie['samesite'],'Strict')
    async def test_private_access(self):
        self.assertEqual((await self.client.get('/studio')).status,200)
        for path in ('offline','multiplayer'):
            self.assertEqual((await self.client.get('/studio/api/'+path)).status,401)
        self.assertEqual((await self.post('multiplayer',{'op':'publish'})).status,401)
        self.assertEqual((await self.post('login',{'password':'wrong'})).status,401)
        self.assertEqual((await self.post('login',{'password':'local-test-password-197349'},'https://evil.example')).status,403)
        await self.login()
        self.assertEqual((await self.post('multiplayer',{'op':'publish'},'https://evil.example')).status,403)
        self.assertEqual((await self.client.get('/server/multiplayer-default.json')).status,404)
        self.assertEqual((await self.client.get('/studio/assets/../multiplayer-default.json')).status,404)
        self.assertEqual((await self.client.get('/studio/api/multiplayer')).status,200)
        public=await self.client.get('/studio/offline.json')
        self.assertEqual((await public.json())['config']['edition'],'offline')
        self.assertEqual(public.headers['Access-Control-Allow-Origin'],studio.OFFLINE_ORIGIN)
        self.assertEqual((await self.post('logout',{})).status,200)
        self.assertEqual((await self.client.get('/studio/api/multiplayer')).status,401)
    async def test_publish_validation_and_independence(self):
        await self.login()
        source=await (await self.client.get('/studio/api/offline')).json()
        self.assertEqual(source['revision'],0)
        data=source['config'];data['settings']['classic']['goal']=42
        data['cards']['topics'][0]['title']="Studio sample topic"
        old_room=main.Room(self.origin)
        resp=await self.post('offline',{'op':'publish','base':0,'config':data,'note':'Offline balancing'})
        self.assertEqual(resp.status,200)
        self.assertEqual((await resp.json())['revision'],1)
        self.assertEqual(studio.active('offline')['settings']['classic']['goal'],42)
        self.assertEqual(studio.ACTIVE['multiplayer'][0],0)
        invalid=copy.deepcopy(data);invalid['cards']['topics'][0]['title']='<img src=x onerror=alert(1)>'
        self.assertEqual((await self.post('offline',{'op':'publish','base':1,'config':invalid})).status,400)
        self.assertEqual((await self.post('offline',{'op':'publish','base':0,'config':data})).status,400)
        invalid=copy.deepcopy(data);invalid['cards']['topics']=[c for c in invalid['cards']['topics'] if c['pack']!=0 or c['difficulty']!='Easy']
        self.assertEqual((await self.post('offline',{'op':'publish','base':1,'config':invalid})).status,400)
        mp=copy.deepcopy(studio.active('multiplayer'))
        mp['settings']['beat'].update(acceptWin=7,acceptLoss=3,seconds=45,countdown=5,specials=0,personal=False,negative=False)
        mp['settings']['multiplayer']['players']=4
        self.assertEqual((await self.post('multiplayer',{'op':'publish','base':0,'config':mp,'note':'Multiplayer balance'})).status,200)
        self.assertEqual(old_room.rules['players'],12)
        self.assertEqual(old_room.profile['settings']['beat']['acceptWin'],2)
        r=main.Room(self.origin)
        self.assertEqual(r.rules['players'],4)
        for name in ('Ada','Sam'):
            p=r.add(dict(name=name,avatar=0,colour=0));p.socket=True
        match=Match(r,dict(mode='standard',rounds=1))
        self.assertEqual(match.seconds,45)
        p=r.seats[match.player];j=r.seats[match.judge]
        match.act(r,p,dict(op='bet',turn=match.key,double=False),1000)
        self.assertEqual(match.deadline,1005)
        match.sync(r,1005)
        match.act(r,j,dict(op='mark',turn=match.key,success=True),1006)
        self.assertEqual(match.scores[p.sid],7)
        match.advance();match.act(r,j,dict(op='bet',turn=match.key,double=False),1010);match.sync(r,1015)
        match.act(r,p,dict(op='mark',turn=match.key,success=False),1016)
        self.assertEqual(match.scores[j.sid],0)
        self.assertEqual((await self.post('offline',{'op':'restore','base':1,'revision':0})).status,200)
        self.assertEqual(studio.ACTIVE['offline'][0],2)
        self.assertEqual(studio.active('offline')['settings']['classic']['goal'],20)
        # Persist through a new SQLite connection.
        store=studio.Store(Path(self.temp.name))
        self.assertEqual(store.get('offline',1)['settings']['classic']['goal'],42)
        self.assertEqual(studio.ACTIVE['multiplayer'][0],1)
        store.db.close()
    async def test_reset_deck_guards(self):
        await self.login()
        x=copy.deepcopy(studio.DEFAULTS['offline'])
        x['settings']['quickfire']['times']=[20,20,30]
        self.assertEqual((await self.post('offline',{'op':'validate','config':x})).status,400)
        self.assertEqual((await self.post('offline',{'op':'validate','config':studio.DEFAULTS['offline']})).status,200)
