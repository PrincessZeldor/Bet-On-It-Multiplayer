import copy
import sys
import unittest
from pathlib import Path
from types import SimpleNamespace as NS

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"server"))
import studio
from classic import Classic
from guidance import Guidance
from beat import Reject


class GuideTests(unittest.TestCase):
    def setUp(self):
        profile=copy.deepcopy(studio.DEFAULTS["multiplayer"])
        seats={i:NS(sid=i,name=i,watching=i=="D",socket=True) for i in "ABCD"}
        self.r=NS(profile=profile,seats=seats,host="A")
        profile["settings"]["classic"].update(specials=0,personalChance=0)
        self.g=self.r.game=Classic(self.r,{"mode":"standard"})
        self.v=Guidance(self.r)

    def ack(self,sid="A",group=True):
        self.v.action(sid,dict(op="learn",turn=self.g.key,step=self.v.pending()[0],everyone=group))

    def test_disconnect(self):
        self.ack("A",False)
        self.ack("B",False)
        self.r.seats["C"].socket=None
        self.assertEqual(self.v.pending(),("role",["A","B"]))
        self.r.seats["C"].socket=True
        self.assertEqual(self.v.pending(),("intro",["C"]))
        self.r.seats["A"].socket=None
        self.g.sync(self.r,100)
        self.assertEqual(self.v.pending(),(None,[]))
        self.r.seats["A"].socket=True
        self.g.sync(self.r,101)
        self.assertEqual(self.v.pending(),("intro",["C"]))

    def test_roles(self):
        self.ack()
        self.assertEqual(self.v.public("A")["role"],"controller")
        self.assertFalse(self.v.public("D")["mine"])
        self.ack()
        key=self.g.key
        self.g.reveal("Easy")
        with self.assertRaises(Reject):
            self.v.action("A",dict(op="learn",step="role",turn=key))
        self.assertEqual(self.v.public("A")["role"],"caller")
        self.assertEqual(self.v.public("B")["role"],"bidder")
        self.ack()
        self.g.helper="C"
        self.g.prepare("B")
        self.assertEqual([self.v.public(i)["role"] for i in "ABC"],["judge","player","helper"])
        self.ack()
        self.assertFalse(self.v.pending()[0])
        self.g.mod="Tag Team"
        self.assertEqual(self.v.pending()[0],"role")
        self.ack()
        self.assertFalse(self.v.pending()[0])
        self.g.phase="live"
        self.v.action("B",dict(op="guidance",turn=self.g.key,value=True))
        self.assertFalse(self.v.pending()[0])

    def test_studio(self):
        cfg=self.r.profile
        for key in studio.GUIDE_OPTIONS:
            del cfg["settings"]["tutorials"][key]
        studio.validate(cfg,"multiplayer")
        for key in studio.GUIDE_OPTIONS:
            self.assertTrue(cfg["settings"]["tutorials"][key])
            cfg["settings"]["tutorials"][key]=False
        self.assertFalse(Guidance(self.r).pending()[0])
