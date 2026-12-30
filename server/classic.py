"""Classic uses spoken bids. The server owns the deck, roles, clock and scores."""
import math
import random
import secrets
from beat import Match, require, settings
from studio import LEVELS

TWISTS = {
    "fast": ("Half time", "Bid with half the usual time."),
    "extra": ("Time bonus", "Extra time is already on the clock."),
    "double": ("Double Down", "Double the reward. The usual miss penalty applies."),
    "risk": ("Double or nothing", "Double the reward and the miss penalty."),
    "team": ("Tag Team", "The bidder chooses a helper. Alternate answers. Only the bidder scores."),
    "lock": ("One shot", "One spoken bid each. First bid wins a tie. A miss scores zero."),
    "ban": ("Forbidden word", "The group bans one word. Saying it scores zero."),
    "sudden": ("Sudden death", "The first wrong answer or repeat loses the bid."),
    "blind": ("Blind bid", "Bid on the theme alone. The topic appears at Go."),
    "steal": ("Steal", "If the bidder misses, the next player tries the same target without a penalty."),
    "duel": ("Head to head", "The bidder goes first. The next player tries the same card. Most answers wins. Ties score zero.")
}


class Classic(Match):
    def __init__(self, room, data):
        self.profile = room.profile
        self.opt = opt = self.profile["settings"]["classic"]
        require(opt["enabled"], "Classic is unavailable.")
        require(isinstance(data, dict), "Choose a preset.")
        # Reuse the common pack and family filters with Classic's own defaults.
        profile = dict(self.profile, settings={"beat": opt})
        self.cfg = settings(dict(data, rounds=0), profile)
        self.ids = [s.sid for s in room.seats.values() if not s.watching]
        require(len(self.ids)>=2 and all(room.seats[i].socket is not None for i in self.ids),
                "Wait for all players to connect.")
        self.names = {i:room.seats[i].name for i in self.ids}
        self.cards = self.profile["cards"]
        self.scores = dict.fromkeys(self.ids, 0)
        self.goal = opt["goal"]
        budget = opt["roundBudget"]
        self.limit = len(self.ids)*max(2, math.ceil(budget/len(self.ids))) if budget else 0
        if self.cfg["mode"]=="custom":
            goal = data.get("goal", self.goal)
            require(type(goal) is int and goal in (0,10,20,30,self.goal), "Choose a valid goal.")
            self.goal = self.cfg["goal"] = goal
            self.limit = 0
        self.levels = LEVELS if self.cfg["extreme"] else LEVELS[:3]
        self.bags = {}
        self.turn = 0
        self.last_personal = -2
        self.manual = False
        self.blocked = []
        self.begin()

    def after(self, sid):
        return self.ids[(self.ids.index(sid)+1)%len(self.ids)]

    def token(self):
        self.key = secrets.token_hex(10)

    def take(self, deck, level=None, group=None):
        key = (deck,level,group)
        if not self.bags.get(key):
            choices = [c for c in self.cards[deck] if c["enabled"] and c["difficulty"] in self.levels
                       and (not level or c["difficulty"]==level)
                       and (deck!="topics" or c["pack"] in self.cfg["packs"])
                       and (deck!="personal" or ((self.cfg["adult"] or not c["adult"])
                            and (c["group"]=="Everyone Knows")==group))]
            random.shuffle(choices)
            self.bags[key] = choices
        return self.bags[key].pop() if self.bags[key] else None

    def begin(self):
        self.token()
        self.owner = self.ids[self.turn%len(self.ids)]
        self.player = self.judge = self.owner
        self.helper = self.subject = self.first = None
        self.count = self.target = self.delta = 0
        self.seconds = self.cfg["seconds"]
        self.phase = "pick"
        self.kind = "topics"
        self.twist = self.mod = self.rule = self.word = ""
        self.card = {}
        self.deadline = self.frozen = None
        self.blocked = []
        self.manual = False
        self.follow = False
        self.note = ""
        if random.randrange(100)<self.cfg["wild"]:
            card = self.take("wild")
            if card:
                self.phase = self.kind = "wild"
                self.card = card
                self.mod = card["type"]
                self.rule = "Study the list for six seconds, then repeat it in order." if card["memory"] else "The task appears at Go. Your judge checks it."
                self.judge = self.after(self.player)

    def reveal(self, level, swap=False):
        self.token()
        self.phase = "bid"
        self.kind = "topics"
        self.subject = None
        self.twist = self.mod = self.rule = ""
        self.seconds = self.cfg["seconds"]
        if (not swap and self.cfg["personal"] and self.turn>0 and self.turn-self.last_personal>1
                and random.randrange(100)<self.opt["personalChance"]):
            group = len(self.ids)==2 or random.randrange(5)==0
            card = self.take("personal",level,group)
            if card:
                self.last_personal = self.turn
                self.card = card
                self.kind = "personal"
                if not group:
                    self.subject = random.choice(self.ids)
                self.mod = "Everyone knows" if group else "It’s personal!"
                self.rule = ("Only count answers everyone agrees on." if group else
                             self.names[self.subject]+" judges and sits out the bidding.")
                return
        self.card = self.take("topics",level)
        if not swap and random.randrange(100)<self.cfg["specials"]:
            pool = [x for x in self.opt["modifiers"] if x!="team" or len(self.ids)>=3]
            if pool:
                self.twist = random.choice(pool)
                self.mod,self.rule = TWISTS[self.twist]
                if self.twist=="fast":self.seconds = math.ceil(self.seconds/2)
                if self.twist=="extra":self.seconds += self.opt["bonusSeconds"]

    def prepare(self, player):
        self.player = player
        self.judge = self.subject or (self.owner if player!=self.owner else self.after(player))
        if self.judge==self.helper:
            self.judge = next(i for i in self.ids if i not in (player,self.helper))
        self.count = 0
        self.phase = "ready"
        self.token()

    def sync(self, room, now):
        # During bidding only the controller handles the device.
        before = (self.phase,self.frozen,self.blocked)
        super().sync(room,now)
        self.blocked = list(dict.fromkeys(self.blocked))
        return before!=(self.phase,self.frozen,self.blocked)

    def done(self):
        return bool((self.goal and max(self.scores.values())>=self.goal) or
                    (self.limit and self.turn+1>=self.limit))

    def advance(self):
        if self.done():
            self.finish()
        else:
            self.turn += 1
            self.begin()

    def stakes(self,level):
        i = LEVELS.index(level)
        w = self.opt["win"][i]
        l = self.opt["loss"][i]
        return dict(win=w*(2 if self.twist in ("double","risk") else 1),
                    loss=0 if self.twist in ("lock","duel") or self.first else l*(2 if self.twist=="risk" else 1),
                    gap=self.opt["bonusGaps"][i],bonus=0 if self.twist=="duel" or self.first else self.opt["bonus"])

    def settle(self, m):
        mistake = m.get("mistake",False)
        require(type(mistake) is bool and (not mistake or self.twist in ("ban","sudden")), "Invalid result.")
        self.note = ""
        if self.kind=="wild":
            require(type(m.get("success")) is bool,"Choose the outcome.")
            self.success = m["success"]
            self.delta = self.opt["wildWin"] if self.success else -self.opt["wildLoss"]
        else:
            s = self.stakes(self.card["difficulty"])
            self.success = self.count>=self.target and not mistake
            self.delta = s["win"]+(s["bonus"] if self.count>=self.target+s["gap"] else 0) if self.success else -s["loss"]
            if mistake and self.twist=="ban": self.delta = 0
            if self.twist=="duel":
                self.delta = 0
                if self.first:
                    other,previous = self.first
                    self.success = self.count>previous
                    if self.success:self.delta = s["win"]
                    if self.count<previous:self.scores[other] += s["win"]
                    self.note = ("Tie · no points" if self.count==previous else
                                 self.names[self.player if self.success else other]+f' wins {s["win"]} points')
                else:
                    self.note = "Score to beat"
            self.follow = not self.first and (self.twist=="duel" or self.twist=="steal" and not self.success)
        self.scores[self.player] += self.delta
        self.phase = "result"
        self.deadline = None
        self.token()

    def act(self,room,p,m,now):
        op = m["op"]
        require(m.get("turn")==self.key and self.phase!="final","That step has ended.")
        if op in ("end","pause","skip","check"):
            return super().act(room,p,m,now)
        require(self.frozen is None,"The game is paused.")
        if self.phase in ("pick","bid","wild"):
            require(p.sid==self.owner,"Only the controller can do that.")
            if self.phase=="pick":
                require(op=="difficulty" and m.get("level") in self.levels,"Pick an available difficulty.")
                self.reveal(m["level"])
            elif self.phase=="wild":
                require(op in ("acceptWild","swap"),"Choose the Wild task or pass.")
                if op=="swap":
                    self.kind="topics"
                    self.phase="pick"
                    self.judge=self.owner
                    self.card={}
                    self.mod=self.rule=""
                    self.token()
                else:self.prepare(self.owner)
            elif op=="swap":
                self.reveal(self.card["difficulty"],True)
            else:
                who,n = m.get("bidder"),m.get("target")
                require(op=="lockBid" and who in self.ids and who!=self.subject,"Choose an eligible bidder.")
                require(type(n) is int and 1<=n<=999,"Enter the winning bid from 1 to 999.")
                if self.twist=="team":
                    helper = m.get("helper")
                    require(helper in self.ids and helper!=who,"Choose another player to help.")
                    self.helper = helper
                if self.twist=="ban":
                    word = m.get("word")
                    require(isinstance(word,str) and 1<=len(word.strip())<=30 and word.isprintable(),"Enter the banned word.")
                    self.word = word.strip()
                self.target = n
                self.prepare(who)
            return
        require(p.sid==self.judge,"Only the judge can do that.")
        if self.phase=="ready":
            require(op=="go","Start the countdown first.")
            self.phase="countdown"
            self.deadline=now+self.opt["countdown"]
            self.token()
        elif self.phase=="result":
            require(op=="next","Continue to the next round.")
            if self.follow:
                self.first = (self.player,self.count)
                self.follow = False
                if self.twist=="duel":self.target=self.count+1
                self.prepare(self.after(self.player))
            else:self.advance()
        else:
            require(self.phase in ("live","judge"),"Wait for the countdown.")
            if op=="count":
                change = m.get("change")
                require(type(change) is int and change in (-1,1) and self.kind!="wild","Invalid count.")
                require(self.phase=="live" or m.get("correct") is True,"Time is up. Review the count.")
                self.count=max(0,self.count+change)
            elif op=="mark":
                require(not self.card.get("memory") or self.phase=="judge","Check the list first.")
                require(m.get("expected",self.count)==self.count,"The count changed. Check it again.")
                self.settle(m)
            else:require(False,"Invalid Classic action.")

    def public(self,sid,now):
        g=dict(mode="classic",phase=self.phase,key=self.key,player=self.player,judge=self.judge,
               owner=self.owner,helper=self.helper,round=self.turn+1,rounds=self.limit,goal=self.goal,
               scores=self.scores,names=self.names,paused=self.frozen is not None,manual=self.manual,
               missing=self.blocked,adult=self.cfg["adult"],seconds=self.seconds,
               remaining=round(self.left(now)*1000),countdown=self.opt["countdown"])
        if self.phase=="final" or g["paused"]:return g
        if self.phase=="result":
            return dict(g,delta=self.delta,success=self.success,note=self.note,count=self.count,
                        follow=self.follow,kind=self.kind,upNext=self.after(self.player) if self.follow else
                        None if self.done() else self.after(self.owner))
        if self.phase=="pick":
            return dict(g,levels={level:self.stakes(level) for level in self.levels})
        c=self.card
        g.update(kind=self.kind,modifier=self.mod,rule=self.rule,twist=self.twist,word=self.word,
                 count=self.count,target=self.target,subject=self.subject,level=c["difficulty"])
        if self.kind=="wild":
            g.update(memory=c["memory"],win=self.opt["wildWin"],loss=self.opt["wildLoss"])
            if self.phase in ("study","live","judge"):
                g.update(theme=c["title"],prompt=c["task"],hint=c["instruction"])
                if c["memory"]:
                    if self.phase=="study" and sid==self.player:
                        g.update(hint="Remember the order. The list disappears after six seconds.")
                    elif self.phase=="judge" and sid==self.judge:
                        g.update(hint="Check every item in order.")
                    else:g.update(prompt="Remember the list" if self.phase=="study" else "Repeat the list in order",hint=self.rule)
            return g
        g.update(self.stakes(c["difficulty"]))
        if self.kind=="personal":
            g.update(theme=self.mod,prompt=c["text"].replace("@",self.names.get(self.subject,"Everyone")),hint=self.rule)
        else:
            g["theme"]=self.cards["packs"][c["pack"]]["theme"]
            if self.twist!="blind" or self.phase in ("live","judge"):
                g.update(prompt=c["title"],hint=c["hint"])
        if self.first:g.update(previous=self.first[1],rival=self.first[0])
        return g
