import unittest,sys,copy,json
from pathlib import Path
from types import SimpleNamespace as NS
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'server'))
from classic import Classic,TWISTS
from beat import Reject
import studio

class ClassicTests(unittest.TestCase):
    def setUp(self):
        profile=copy.deepcopy(studio.DEFAULTS["multiplayer"])
        seats={str(i):NS(sid=str(i),name="Name "+str(i),watching=i==3,socket=True) for i in range(4)}
        self.room=NS(profile=profile,seats=seats,host="0")
        self.opt=profile["settings"]["classic"]
        self.opt.update(specials=0,personalChance=0)
        self.start()
    def start(self,**cfg):
        self.g=Classic(self.room,dict({"mode":"standard"},**cfg))
    def do(self,op,sid=None,now=100,**kw):
        g=self.g
        g.sync(self.room,now)
        g.act(self.room,self.room.seats[sid or g.judge],dict(op=op,turn=g.key,**kw),now)
    def bid(self,who="1",level="Easy",**kw):
        self.do("difficulty",level=level)
        self.do("lockBid",bidder=who,target=2,**kw)
    def live(self):
        self.do("go")
        self.g.sync(self.room,103)
    def score(self,n):
        self.live()
        for _ in range(n):self.do("count",now=104,change=1)
        self.do("mark",now=105)
    def test_permissions_and_rotation(self):
        g=self.g
        for who in ("1","2","3"):
            with self.assertRaises(Reject):self.do("difficulty",who,level="Easy")
        self.do("difficulty",level="Easy")
        self.assertEqual(g.public("3",100)["prompt"],g.public("0",100)["prompt"])
        for who in ("1","3"):
            with self.assertRaises(Reject):self.do("lockBid",who,bidder="0",target=7)
        for n in (True,-1,0,1.2,1000):
            with self.assertRaises(Reject):self.do("lockBid",bidder="0",target=n)
        self.do("lockBid",bidder="0",target=2)
        self.assertEqual(g.judge,"1")
        with self.assertRaises(Reject):self.do("go","0")
        self.live()
        for who in ("0","2","3"):
            with self.assertRaises(Reject):self.do("count",who,104,change=1)
            with self.assertRaises(Reject):self.do("mark",who,104)
        old=g.key
        self.do("mark",now=105)
        self.assertEqual(g.scores["0"],-1)
        with self.assertRaises(Reject):g.act(self.room,self.room.seats["1"],dict(op="mark",turn=old),106)
        self.do("next")
        self.assertEqual(g.owner,"1")
        self.assertNotIn("3",g.scores)
    def test_full_match_and_goal(self):
        for i in range(12):
            self.assertEqual(self.g.owner,str(i%3))
            self.bid("1");self.score(2);self.do("next")
            if i==9:break
        self.assertEqual(self.g.phase,"final")
        self.assertEqual(self.g.scores["1"],20)
        self.start()
        for i in range(12):
            self.bid();self.score(0);self.do("next")
        self.assertEqual(self.g.phase,"final")
    def test_points_and_bonus(self):
        for level,points,gap in zip(studio.LEVELS,[2,3,4,5],[5,5,4,3]):
            self.start();self.bid(level=level);self.score(2+gap)
            self.assertEqual(self.g.delta,points+1)
    def test_all_specials(self):
        for t in TWISTS:
            with self.subTest(t=t):
                self.opt.update(specials=100,modifiers=[t])
                self.start();g=self.g
                self.do("difficulty",level="Medium")
                if t=="blind":self.assertNotIn("prompt",g.public("3",100))
                self.do("lockBid",bidder="1",target=2,helper="0",word="yes")
                self.assertEqual(g.twist,t)
                if t=="team":self.assertEqual((g.helper,g.judge),("0","2"))
                if t=="fast":self.assertEqual(g.seconds,15)
                if t=="extra":self.assertEqual(g.seconds,40)
                self.live()
                self.assertIn("prompt",g.public("2",104))
                if t in ("ban","sudden"):
                    self.do("mark",now=104,mistake=True)
                    self.assertEqual(g.delta,0 if t=="ban" else -1)
                    continue
                if t not in ("steal","lock"):
                    for _ in range(2):self.do("count",now=104,change=1)
                self.do("mark",now=105)
                if t in ("duel","steal"):
                    self.do("next");self.assertEqual(g.player,"2")
                    self.score(3)
                    self.assertEqual(g.scores["2"],3)
                    self.assertEqual(g.scores["1"],0 if t=="duel" else -1)
                else:self.assertEqual(g.delta,6 if t in ("double","risk") else 0 if t=="lock" else 3)
    def test_pause_reconnect_and_correction(self):
        self.bid();self.live();g=self.g
        self.room.seats[g.player].socket=None;g.sync(self.room,110)
        self.assertTrue(g.public("3",120)["paused"])
        self.assertNotIn("prompt",g.public("3",120))
        self.room.seats[g.player].socket=True;g.sync(self.room,130)
        self.assertEqual(g.left(130),23)
        g.sync(self.room,154)
        with self.assertRaises(Reject):self.do("count",now=154,change=1)
        self.do("count",now=154,change=1,correct=True)
        self.do("mark",now=155);self.assertEqual(g.delta,-1)
    def test_personal_and_swap(self):
        self.opt.update(personalChance=100)
        self.bid();self.score(2);self.do("next")
        with patch('classic.random.randrange',return_value=1):self.do("difficulty",level="Hard")
        g=self.g;self.assertEqual(g.kind,"personal")
        self.assertNotIn("@",g.public("1",100)["prompt"])
        with self.assertRaises(Reject):self.do("lockBid",bidder=g.subject,target=3)
        self.do("swap");self.assertEqual(g.kind,"topics")
    def test_memory_wild(self):
        self.opt.update(wilds=100)
        self.room.profile["cards"]["wild"]=[c for c in self.room.profile["cards"]["wild"] if c["memory"]]
        self.start(mode="wild");g=self.g
        self.do("swap","0");self.assertEqual(g.phase,"pick")
        self.start(mode="wild");g=self.g
        self.do("acceptWild","0");self.live()
        self.assertEqual(g.public("0",103)["prompt"],g.card["task"])
        self.assertNotEqual(g.public("1",103)["prompt"],g.card["task"])
        g.sync(self.room,110)
        self.do("check",now=110)
        self.assertEqual(g.public("1",110)["prompt"],g.card["task"])
        self.assertNotEqual(g.public("3",110)["prompt"],g.card["task"])
        self.do("mark",now=111,success=True);self.assertEqual(g.delta,3)
    def test_custom_and_backup(self):
        cfg=dict(mode="custom",goal=0,seconds=45,personal=False,extreme=False,wild=0,specials=0,packs=[0])
        self.start(**cfg)
        self.assertEqual(self.g.limit,0)
        with self.assertRaises(Reject):self.do("difficulty",level="Extreme")
        self.bid();self.assertEqual(self.g.card["pack"],0)
        cfg["packs"]=[next(i for i,c in enumerate(self.g.cards["packs"]) if c["adult"])]
        with self.assertRaises(Reject):self.start(**cfg)
        cfg["adult"]=True;self.start(**cfg)
        old=copy.deepcopy(self.room.profile);del old["settings"]["classic"]
        studio.validate(old,"multiplayer")
        self.assertEqual(old["settings"]["classic"]["goal"],20)
