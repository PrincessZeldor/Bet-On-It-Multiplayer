"""Server-authoritative Beat the Bet. Never send the deck or a future prompt."""
import json
import random
import secrets
from studio import active
from pathlib import Path

CARDS = json.loads(Path(__file__).with_name("cards.json").read_text())
PACKS = CARDS["packs"]
STANDARD = [i for i,p in enumerate(PACKS) if not p["adult"]]
RULES = {
    "Lightning": "Half the usual time. The target has already been lowered.",
    "Time Bonus": "Ten extra seconds are already on the clock.",
    "Sudden Death": "The first repeat or wrong answer ends the turn. The judge taps No.",
    "Tag Team": "Alternate answers with a helper. Only the player scores."
}


class Reject(Exception):
    pass


def require(ok, message):
    if not ok:
        raise Reject(message)


def settings(data,profile=None):
    profile=profile or active("multiplayer")
    opt=profile["settings"]["beat"]
    packs=profile["cards"]["packs"]
    standard=[i for i,p in enumerate(packs) if not p["adult"]]
    require(isinstance(data,dict),"Choose your game settings.")
    mode=data.get("mode")
    rounds=data.get("rounds")
    require(mode in ("standard","wild","custom"),"Choose a preset.")
    require(type(rounds) is int and 0<=rounds<=10,"Choose 1–10 turns each or Endless.")
    cfg=dict(mode=mode,rounds=rounds,packs=standard,seconds=opt["seconds"],personal=opt["personal"],extreme=opt["extreme"],
             specials=opt["specials"],wild=opt["wilds"] if mode=="wild" else 0)
    if mode=="custom":
        ids=data.get("packs")
        require(isinstance(ids,list) and ids and all(type(i) is int and 0<=i<len(packs) for i in ids),"Pick at least one category.")
        cfg["packs"]=sorted(set(ids))
        require(data.get("adult") is True or all(i in standard for i in ids),"Enable 18+ packs first.")
        for key,options in [("seconds",[30,45,60]),("specials",[0,15,30]),("wild",[0,10,20])]:
            require(type(data.get(key)) is int and data[key] in options,"Invalid "+key)
            cfg[key]=data[key]
        for key in ("personal","extreme"):
            require(type(data.get(key)) is bool,"Invalid option.")
            cfg[key]=data[key]
    cfg["adult"]=any(i not in standard for i in cfg["packs"])
    return cfg


class Match:
    def __init__(self, room, data):
        self.profile=getattr(room,"profile",None) or active("multiplayer")
        self.opt=self.profile["settings"]["beat"]
        require(self.opt["enabled"],"Beat the Bet is temporarily unavailable.")
        self.cards=self.profile["cards"]
        self.cfg=settings(data,self.profile)
        self.ids=[s.sid for s in room.seats.values() if not s.watching]
        require(len(self.ids)>=2 and all(room.seats[i].socket is not None for i in self.ids),"Wait for all players to connect.")
        self.names={i:room.seats[i].name for i in self.ids}
        self.scores=dict.fromkeys(self.ids,0)
        self.queue=self.ids*(self.cfg["rounds"] or 2)
        self.turn=0
        self.previous_personal=False
        self.bags={}
        self.manual=False
        self.blocked=[]
        self.draw()

    def pick(self,deck):
        if not self.bags.get(deck):
            choices=[c for c in self.cards[deck] if c.get("enabled",True) and (self.cfg["extreme"] or c["difficulty"]!="Extreme")
                     and (deck!="topics" or c["pack"] in self.cfg["packs"])
                     and (deck!="personal" or self.cfg["adult"] or not c["adult"])]
            random.shuffle(choices)
            self.bags[deck]=choices
        return self.bags[deck].pop()

    def draw(self,regular=False):
        self.phase="bet"
        self.key=secrets.token_hex(8)
        self.player=self.queue[0]
        self.judge=self.ids[(self.ids.index(self.player)+1)%len(self.ids)]
        self.mod=self.rule=""
        self.helper=None
        self.count=self.delta=self.target=self.base=self.raised=0
        self.seconds=self.cfg["seconds"]
        self.double=False
        self.deadline=self.frozen=None
        self.kind="topics"
        if not regular:
            if (self.cfg["personal"] and self.turn>0
                and not self.previous_personal and random.randrange(100)<self.opt["personalChance"]):
                self.kind="personal"
            elif random.randrange(100)<self.cfg["wild"]:
                self.kind="wild"
            elif random.randrange(100)<self.cfg["specials"]:
                pool=[m for m in self.opt["modifiers"] if m!="Tag Team" or len(self.ids)>=3]
                if pool:
                    self.mod=random.choice(pool)
                    self.rule=RULES[self.mod] if self.mod!="Time Bonus" else f'{self.opt["bonusSeconds"]} extra seconds are on the clock.'
        self.previous_personal=self.kind=="personal"
        c=self.card=self.pick(self.kind)
        if self.kind=="wild":
            self.mod=c["type"]
            self.rule="Remember the list in order after six seconds." if c.get("memory") else "Complete the surprise task before time runs out."
            return
        if self.kind=="personal":
            group=c["group"]=="Everyone Knows"
            self.mod="Everyone Knows" if group else "It’s Personal!"
            self.rule="Only count answers everyone agrees on." if group else "The judge decides what is true about them."
            lo,hi=([ (3,5),(2,4),(2,3),(1,3)] if group else [(3,6),(3,5),(2,4),(1,3)])[["Easy","Medium","Hard","Extreme"].index(c["difficulty"])]
        else:
            lo,hi=c["bounds"][0 if self.seconds<45 else 1 if self.seconds<60 else 2]
        if self.mod=="Lightning":
            self.seconds//=2
            hi=max(2,int(hi*.7))
            lo=min(lo,hi-1)
        if self.mod=="Time Bonus":
            self.seconds+=self.opt["bonusSeconds"]
        if self.mod=="Tag Team":
            self.helper=self.ids[(self.ids.index(self.player)+2)%len(self.ids)]
            self.rule=f"{self.names[self.player]} and {self.names[self.helper]} alternate answers. Only {self.names[self.player]} scores."
        self.base=random.randrange(lo,hi)
        self.raised=min(hi,self.base+max(1,(self.base*self.opt["raisePercent"]+99)//100))

    def left(self,now):
        if self.frozen is not None:return self.frozen
        return max(0,self.deadline-now) if self.deadline is not None else 0

    def finish(self):
        self.phase="final"
        self.blocked=[]
        self.manual=False
        self.frozen=self.deadline=None

    def sync(self,room,now):
        if self.phase=="final":return False
        before=(self.phase,self.frozen,self.blocked)
        if any(i not in room.seats for i in self.ids):
            self.finish()
            return True
        required=[self.player,self.judge]
        if self.helper and self.phase!="result":required.append(self.helper)
        self.blocked=[i for i in required if room.seats[i].socket is None]
        if self.blocked or self.manual:
            if self.frozen is None:self.frozen=self.left(now)
        else:
            if self.frozen is not None:
                if self.deadline is not None:self.deadline=now+self.frozen
                self.frozen=None
            if self.phase=="countdown" and now>=self.deadline:
                self.phase="study" if self.card.get("memory") else "live"
                self.deadline+=self.seconds
            if self.phase=="study" and self.left(now)<=self.seconds-6:
                self.phase="live"
            if self.phase=="live" and now>=self.deadline:
                self.phase="judge"
        return before!=(self.phase,self.frozen,self.blocked)

    def act(self,room,p,m,now):
        op=m["op"]
        require(m.get("turn")==self.key and self.phase!="final","That turn has already ended.")
        host=room.host==p.sid
        if host and op=="end":
            self.finish()
            return
        if host and op=="pause":
            require(type(m.get("value")) is bool,"Invalid pause.")
            self.manual=m["value"]
            self.sync(room,now)
            return
        if host and op=="skip" and self.blocked:
            require(any(room.seats[i].socket is not None for i in self.ids),"Wait for players.")
            self.advance()
            return
        require(self.frozen is None,"The game is paused.")
        if op=="bet":
            require(self.phase=="bet" and self.player==p.sid,"Only the player can choose the bet.")
            require(type(m.get("double")) is bool,"Choose your bet.")
            self.double=m["double"]
            if self.kind=="wild" and self.double:self.seconds//=2
            self.target=self.raised if self.double else self.base
            self.phase="countdown"
            self.deadline=now+self.opt["countdown"]
            return
        if op=="swap":
            require(self.kind=="personal" and p.sid in (self.player,self.judge) and self.phase in ("live","bet"),"Cannot swap this card.")
            self.draw(True)
            return
        require(p.sid==self.judge,"Only the judge can do that.")
        if op=="next":
            require(self.phase=="result","Mark the result first.")
            self.advance()
            return
        require(self.phase in ("live","judge"),"Wait for the challenge.")
        if op=="count":
            n=m.get("change")
            require(self.kind!="wild" and type(n) is int and n in (-1,1),"Invalid count.")
            require(self.phase=="live" or n==-1,"Time’s up.")
            self.count=min(self.target,max(0,self.count+n))
        elif op=="check":
            require(self.card.get("memory") and self.phase=="live","No list to check.")
            self.phase="judge"
            self.deadline=None
        elif op=="mark":
            require(type(m.get("success")) is bool,"Choose Yes or No.")
            require(not self.card.get("memory") or self.phase=="judge","Check the list first.")
            prefix="double" if self.double else "accept"
            self.delta=self.opt[prefix+"Win"] if m["success"] else -self.opt[prefix+"Loss"]
            before=self.scores[self.player]
            self.scores[self.player]=before+self.delta if self.opt["negative"] else max(0,before+self.delta)
            self.delta=self.scores[self.player]-before
            self.success=m["success"]
            self.phase="result"
            self.deadline=None
        else:
            raise Reject("Unknown game action.")

    def advance(self):
        self.turn+=1
        self.queue.pop(0)
        if not self.cfg["rounds"] and len(self.queue)==len(self.ids):self.queue.extend(self.ids)
        if self.queue:self.draw()
        else:self.finish()

    def public(self,sid,now):
        g=dict(phase=self.phase,scores=self.scores,names=self.names,key=self.key,player=self.player,judge=self.judge,
               round=min(self.turn//len(self.ids)+1,self.cfg["rounds"] or self.turn+1),rounds=self.cfg["rounds"],helper=self.helper,
               paused=self.frozen is not None,manual=self.manual,missing=self.blocked,
               seconds=self.seconds,countdown=self.opt["countdown"],stakes={k:self.opt[k] for k in ("acceptWin","acceptLoss","doubleWin","doubleLoss")},remaining=round(self.left(now)*1000),adult=self.cfg["adult"])
        if self.phase=="final":return g
        if self.phase=="result":
            return dict(g,delta=self.delta,success=self.success,upNext=self.queue[1] if len(self.queue)>1 else None)
        g.update(kind=self.kind,modifier=self.mod,rule=self.rule,base=self.base,raised=self.raised,
                 target=self.target,double=self.double,count=self.count)
        if self.phase in ("bet","countdown") or self.frozen is not None:return g
        c=self.card
        g["level"]=c["difficulty"]
        if self.kind=="topics":
            g.update(theme=self.cards["packs"][c["pack"]]["theme"],prompt=c["title"],hint=c["hint"])
        elif self.kind=="personal":
            g.update(theme=self.mod,prompt=c["text"].replace("@",self.names[self.judge]),hint=self.rule)
        else:
            memory=bool(c.get("memory"))
            g.update(memory=memory,theme=c["title"],prompt="Remember the list" if memory else c["task"],hint=c["instruction"])
            if memory:
                if self.phase=="study" and sid==self.player or self.phase=="judge" and sid==self.judge:
                    g["prompt"]=c["task"]
                elif self.phase!="study":
                    g["prompt"]="Say the list in order"
                if self.phase=="study":
                    g["hint"]="Memorise these items in order. The list will disappear." if sid==self.player else f"{self.names[self.player]} is memorising the list."
                elif self.phase=="judge":
                    g["hint"]="Check every item, in order." if sid==self.judge else f"{self.names[self.judge]} is checking the list."
                else:
                    g["hint"]=f"{self.names[self.player]} says the items aloud. {self.names[self.judge]} taps Check list when finished."
        return g
