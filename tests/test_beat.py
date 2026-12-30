"""Deterministic game tests. No wall-clock delays or external hosting needed."""
from pathlib import Path
from types import SimpleNamespace as NS
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"server"))
from beat import Match, settings, Reject, CARDS, STANDARD, PACKS


def config(**changes):
    return dict(dict(mode="custom",rounds=1,packs=[0],seconds=30,specials=0,wild=0,personal=False,extreme=True),**changes)


def room(n):
    seats={str(i):NS(sid=str(i),name=f"Name {i}",watching=False,socket=True) for i in range(n)}
    seats["watcher"]=NS(sid="watcher",name="Watcher",watching=True,socket=True)
    return NS(seats=seats,host="0")


def play(g,r,who,op,now=1000,**fields):
    g.sync(r,now)
    g.act(r,r.seats[who],dict(turn=g.key,op=op,**fields),now)


class Beat(unittest.TestCase):
    def test_config(self):
        for mode in ("standard","wild"):
            d=settings(dict(mode=mode,rounds=5))
            self.assertEqual(d["packs"],STANDARD)
            self.assertFalse(d["adult"])
            self.assertTrue(d["extreme"])
            self.assertEqual(d["wild"],10 if mode=="wild" else 0)
        adult=next(i for i,p in enumerate(PACKS) if p["adult"])
        for changes in (dict(rounds=-1),dict(rounds=True),dict(packs=[]),dict(packs=[True]),dict(packs=[len(PACKS)]),dict(packs=[adult]),dict(seconds=31),dict(wild=15),dict(extreme=1)):
            with self.subTest(changes=changes),self.assertRaises(Reject):settings(config(**changes))
        self.assertTrue(settings(config(packs=[adult],adult=True))["adult"])
        self.assertEqual(settings(config(packs=[0,0,1]))["packs"],[0,1])

    def test_deck_filter(self):
        for i,p in enumerate(PACKS):
            r=room(2)
            g=Match(r,config(packs=[i],adult=p["adult"],extreme=False))
            cards=[g.card]+[g.pick("topics") for _ in range(len(g.bags["topics"]))]
            self.assertTrue(cards)
            self.assertTrue(all(c["pack"]==i and c["difficulty"]!="Extreme" for c in cards))
            self.assertEqual(len(cards),len([c for c in CARDS["topics"] if c["pack"]==i and c["difficulty"]!="Extreme"]))
        g=Match(room(2),config(personal=True))
        cards=[g.pick("personal") for _ in range(sum(not c["adult"] for c in CARDS["personal"]))]
        self.assertTrue(all(not c["adult"] for c in cards))

    def test_full_rotation_two_to_twelve(self):
        for n in range(2,13):
            with self.subTest(n=n):
                r=room(n)
                g=Match(r,config(rounds=3))
                for i in range(3*n):
                    now=i*100
                    self.assertEqual(g.phase,"bet")
                    self.assertEqual(g.player,str(i%n))
                    self.assertEqual(g.judge,str((i+1)%n))
                    self.assertEqual(g.public("watcher",now)["round"],i//n+1)
                    self.assertNotIn("watcher",g.scores)
                    double=i//n==1
                    success=i//n!=2
                    play(g,r,g.player,"bet",now,double=double)
                    self.assertNotIn("prompt",g.public(g.player,now+2))
                    g.sync(r,now+3)
                    self.assertEqual(g.phase,"live")
                    self.assertEqual(g.public("watcher",now+3)["prompt"],g.card["title"])
                    play(g,r,g.judge,"mark",now+4,success=success)
                    play(g,r,g.judge,"next",now+5)
                self.assertEqual(g.phase,"final")
                self.assertEqual(set(g.scores.values()),{5})
                self.assertNotIn("prompt",g.public("watcher",9999))

    def test_permissions_stale_and_scoring(self):
        r=room(3)
        g=Match(r,config())
        for who in ("1","2","watcher"):
            with self.assertRaises(Reject):play(g,r,who,"bet",double=True)
        play(g,r,"0","bet",double=True)
        with self.assertRaises(Reject):play(g,r,"1","mark",1002,success=True)
        self.assertEqual(g.public("watcher",1002)["remaining"],1000)
        g.sync(r,1003)
        for who in ("0","2","watcher"):
            for action,data in [("mark",dict(success=True)),("count",dict(change=1)),("next",{}),("end",{}),("pause",dict(value=True))]:
                # Host can pause/end, but not act as the judge.
                if who=="0" and action in ("end","pause"):continue
                with self.assertRaises(Reject):play(g,r,who,action,1003,**data)
        with self.assertRaises(Reject):play(g,r,"1","count",1003,change=99)
        for _ in range(g.target+2):play(g,r,"1","count",1004,change=1)
        self.assertEqual(g.count,g.target)
        play(g,r,"1","count",1005,change=-1)
        self.assertEqual(g.count,g.target-1)
        g.sync(r,1033)
        self.assertEqual(g.phase,"judge")
        with self.assertRaises(Reject):play(g,r,"1","count",1033,change=1)
        play(g,r,"1","mark",1034,success=False)
        self.assertEqual(g.scores["0"],-2)
        with self.assertRaises(Reject):play(g,r,"1","mark",1034,success=True)
        old=g.key
        play(g,r,"1","next",1035)
        with self.assertRaises(Reject):g.act(r,r.seats["1"],dict(turn=old,op="bet",double=False),1036)
        self.assertEqual(g.scores["0"],-2)

    def test_pause_and_endless(self):
        r=room(3)
        g=Match(r,config(rounds=0))
        play(g,r,"0","bet",double=False)
        r.seats["1"].socket=None
        g.sync(r,1001)
        self.assertEqual(g.public("0",1050)["remaining"],2000)
        with self.assertRaises(Reject):play(g,r,"1","mark",1050,success=True)
        r.seats["1"].socket=True
        g.sync(r,1050)
        self.assertEqual(g.phase,"countdown")
        g.sync(r,1052)
        self.assertEqual(g.phase,"live")
        play(g,r,"0","pause",1056,value=True)
        self.assertEqual(g.left(1060),26)
        play(g,r,"0","pause",1070,value=False)
        self.assertEqual(g.left(1070),26)
        play(g,r,"1","mark",1075,success=True)
        r.seats["1"].socket=None
        g.sync(r,1076)
        play(g,r,"0","skip",1076)
        self.assertEqual(g.scores["0"],2)
        r.seats["1"].socket=True
        g.sync(r,1077)
        for i in range(1,40):
            t=2000+i*100
            self.assertEqual(g.player,str(i%3))
            play(g,r,g.player,"bet",t,double=False)
            play(g,r,g.judge,"mark",t+4,success=True)
            play(g,r,g.judge,"next",t+5)
        self.assertEqual(g.phase,"bet")
        self.assertLessEqual(len(g.queue),6)
        del r.seats["2"]
        self.assertTrue(g.sync(r,7000))
        self.assertEqual(g.phase,"final")

    def test_memory_privacy_and_wild(self):
        r=room(3)
        g=Match(r,config())
        g.cfg["wild"]=100
        memory=next(c for c in CARDS["wild"] if c.get("memory"))
        g.bags["wild"]=[memory]
        g.draw()
        self.assertEqual(g.kind,"wild")
        for sid in r.seats:self.assertNotIn("prompt",g.public(sid,1000))
        play(g,r,"0","bet",double=True)
        self.assertEqual(g.seconds,15)
        g.sync(r,1003)
        self.assertEqual(g.public("0",1003)["prompt"],memory["task"])
        for sid in ("1","2","watcher"):self.assertNotEqual(g.public(sid,1003)["prompt"],memory["task"])
        with self.assertRaises(Reject):play(g,r,"1","check",1005)
        g.sync(r,1009)
        self.assertEqual(g.phase,"live")
        for sid in r.seats:self.assertNotEqual(g.public(sid,1009)["prompt"],memory["task"])
        with self.assertRaises(Reject):play(g,r,"1","mark",1010,success=True)
        play(g,r,"1","check",1010)
        self.assertEqual(g.public("1",1010)["prompt"],memory["task"])
        for sid in ("0","2","watcher"):self.assertNotEqual(g.public(sid,1010)["prompt"],memory["task"])
        play(g,r,"1","mark",1010,success=True)
        self.assertEqual(g.scores["0"],4)

    def test_personal_and_tag_team(self):
        r=room(3)
        g=Match(r,config())
        g.cfg["personal"]=True
        g.turn=1
        g.bags["personal"]=[next(c for c in CARDS["personal"] if "@" in c["text"] and not c["adult"])]
        def low(a,b=None):return 0 if b is None else a
        with patch("beat.random.randrange",side_effect=low):g.draw()
        self.assertEqual(g.mod,"It’s Personal!")
        play(g,r,"0","bet",double=False)
        g.sync(r,1003)
        self.assertIn("Name 1",g.public("0",1003)["prompt"])
        with self.assertRaises(Reject):play(g,r,"watcher","swap",1003)
        play(g,r,"1","swap",1003)
        self.assertEqual(g.kind,"topics")
        self.assertEqual(g.scores["0"],0)
        g.cfg.update(personal=False,specials=30)
        with patch("beat.random.randrange",side_effect=low),patch("beat.random.choice",return_value="Tag Team"):g.draw()
        self.assertEqual(g.helper,"2")
        r.seats["2"].socket=None
        g.sync(r,1004)
        self.assertEqual(g.blocked,["2"])
        g2=Match(room(2),config())
        g2.cfg.update(specials=30)
        with patch("beat.random.randrange",side_effect=low),patch("beat.random.choice",side_effect=lambda seq:seq[-1]):g2.draw()
        self.assertNotEqual(g2.mod,"Tag Team")
