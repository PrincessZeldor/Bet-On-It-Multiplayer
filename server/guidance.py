"""Per-match learning progress. Never include private card data in this state."""
from beat import require


class Guidance:
    def __init__(self, room):
        self.room = room
        self.options = room.profile["settings"]["tutorials"]
        self.intro = set(room.game.ids) if self.options["introductions"] else set()
        self.seen = {sid: set() for sid in room.game.ids}
        self.disabled = set()

    def role(self, sid):
        g = self.room.game
        if g.phase == "pick":
            return "controller" if sid == g.owner else "observer"
        if g.phase == "wild":
            return "wild" if sid == g.owner else "observer"
        if g.phase == "bid":
            if sid == g.subject and sid != g.owner:
                return "subject"
            return "caller" if sid == g.owner else "bidder"
        if sid == g.player:
            return "player"
        if sid == g.judge:
            return "judge"
        if sid == g.helper:
            return "helper"
        return "observer"

    def lessons(self, sid):
        g = self.room.game
        role = self.role(sid)
        keys = {role} if self.options["guided"] else set()
        if self.options["mechanics"] and g.phase != "pick" and g.mod:
            keys.add("special:" + g.mod)
        return keys - self.seen[sid]

    def pending(self):
        g = self.room.game
        if g.frozen is not None or g.phase not in ("pick", "wild", "bid", "ready", "bet"):
            return None, []
        active = [i for i in g.ids if i in self.room.seats and self.room.seats[i].socket is not None]
        reading = [i for i in active if i in self.intro]
        if reading:
            return "intro", reading
        reading = [i for i in active if i not in self.disabled and self.lessons(i)]
        return ("role", reading) if reading else (None, [])

    def public(self, sid):
        step, waiting = self.pending()
        return dict(step=step, waiting=waiting, mine=sid in waiting,
                    role=self.role(sid) if step=="role" and sid in waiting else None,
                    enabled=sid not in self.disabled,
                    available=sid in self.seen and (self.options["guided"] or self.options["mechanics"]))

    def action(self, sid, m):
        require(m.get("turn")==self.room.game.key, "That guide has ended.")
        if m["op"]=="guidance":
            require(sid in self.seen and type(m.get("value")) is bool, "Only players can change their guidance.")
            if m["value"]:
                self.disabled.discard(sid)
                self.seen[sid].clear()
            else:
                self.disabled.add(sid)
            return
        step, waiting = self.pending()
        require(step and m.get("step")==step, "That guide has ended.")
        group = m.get("everyone") is True
        require(sid==self.room.host if group else sid in waiting, "Only the host can skip for everyone.")
        if step=="intro":
            if group:
                self.intro.clear()
            else:
                self.intro.discard(sid)
        else:
            for i in waiting if group else [sid]:
                self.seen[i].update(self.lessons(i))
