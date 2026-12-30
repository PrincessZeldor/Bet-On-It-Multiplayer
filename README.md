# Bet On It! Multiplayer · Developer Studio v1.2.0

**Read START-HERE.md first** for installation, private Studio login, independent editions, storage and publishing instructions. The following is the existing Beat the Bet gameplay and room guide from v1.1.0.

# Bet On It! Multiplayer · v1.1.0
## Milestone 2 — Beat the Bet

This is the standalone connected edition of Bet On It. It includes the working room lobby and the first playable multiplayer mode. It is independent of the original single-phone game. Do not replace the original game's files.

### Update your existing deployment

1. Extract this ZIP. In the **existing Bet-On-It-Multiplayer GitHub repository**, upload the extracted files, including all folders and their contents. Replace the previous versions of files with matching names. The top level should contain `render.yaml`, `requirements.txt`, `web/`, `server/` and `tests/`. Do not upload the ZIP itself.
2. Commit to the branch connected to your existing Render service. Allow the service to redeploy (or use Manual Deploy → Deploy latest commit if automatic deploys are off). No new service or database is required.
3. Open the same multiplayer address once deployment succeeds. If old content appears, refresh the page. `/health` should report version `1.1.0-beat`. The footer should show v1.1.0.
4. Invite friends using the room code, share link or QR code. Test on at least two separate devices. A new deployment resets existing rooms.

Only the organiser needs repository and hosting accounts. Players use any modern browser with an internet connection. They do not need accounts, apps, or installs.

### How to play

- Create a room. Players choose names, avatars and colours and mark themselves ready.
- The host chooses Beat the Bet, then Standard, With Wild cards or Customise. Standard includes the 15 regular categories and Extreme difficulty, 30-second turns, and occasional special rule changes. The wild preset also includes surprise challenges. Custom lets the host select categories, time limits, special and wild frequency, personalised cards and Extreme difficulty. Optional 18+ packs require the host to confirm the group is 18 or over.
- The host picks how many turns each player gets, or Endless for an open-ended party.
- Only the active player sees the Accept and Double Down buttons. They choose before the actual topic or task is revealed. Accept earns two points on success or loses one on failure. Double Down earns four or loses two, but increases the naming target or reduces the time for a wild challenge.
- The server starts a three-second reveal countdown. The judge uses their own phone to count valid answers (optional), undo an accidental count, and decide Yes or No. Repeats do not count. Players say answers out loud in the room. The game does not record microphone audio or decide whether spoken answers are correct.
- The judge moves the game to the next turn after the result. The player and judge rotate automatically through the player list. Everyone else watches. Tag Team designates a third player to help and only appears in rooms with three or more players.
- Memory challenges show the list only to the active player during a six-second study window. When the judge checks the result, only their device is sent the list. Other people should avoid looking at the private screen.
- The host can pause, resume or finish early. Final standings retain the results of completed turns, including ties. Play again resets scores with the same settings, or the host can return to the lobby to change settings, seats or game mode.
- Host-only music and outcome sounds use the game's existing sound assets. Some mobile browsers require a tap before they allow audio. Sound controls are available on the game screen. Role notifications may vibrate on supported devices.

### A short playtest

| Test | Expected behaviour |
| --- | --- |
| Create a room on phone A and join on B | Both show the same roster. |
| Mark both ready, select Beat the Bet, start Standard | A is the first player and B is the first judge. |
| Choose Double Down on A | B has no bet choice. Both show the three-second countdown and the same revealed card. |
| Count an answer or undo on B | Both update to the same count. |
| Mark a win on B and move on | A earns four points. B becomes player and A becomes judge. |
| Join on a third phone after the game starts | The third phone watches only. It cannot change bets or results. |
| Pause as host and wait, then resume | The time remaining freezes, then continues. |
| Disconnect the current player or judge and refresh/rejoin | The clock pauses once the connection loss is detected, then continues from saved time. |
| Finish early, play again, return to lobby | Scores appear, replay resets them, and the same room code remains valid. |

Other modes are shown as Coming soon. They are not playable in this release. The full single-phone edition remains available through its own site.

### Reconnects and room limits

A disconnected seat remains reserved for two minutes after the server detects the disconnect. If the current player, judge, or active Tag Team helper drops out, the game freezes. The host can skip that turn if necessary. A completed result is retained if the judge disconnects before pressing Next. A permanently removed or expired player ends the current match with the scores earned so far, rather than silently changing the rotation or awarding unfair points. The host can return to the lobby and start again. A reconnecting host has 30 seconds before control transfers to the earliest connected player, or a spectator if no player is connected. A deliberate Leave releases the seat immediately.

Each room supports 12 players and eight spectators. Joining after setup begins makes someone a spectator until the host changes their role back in the lobby. Locked rooms allow valid returning seats. The host's management panel supports manual transfer, locking and removal. Treat the invitation link and code as private.

Room state lives in server memory, not a permanent database. Rooms expire after six hours and disappear when their final seat expires. Rejoining in the same browser tab uses temporary session storage; closing the tab, switching device, restarting the service or clearing storage may require joining again. A service restart or deployment clears all rooms. The hosting provider may retain infrastructure logs. This implementation is intended for small invited private groups and one server process. Multi-instance operation needs a shared room store or room-based routing.

### Project structure and checks

- `web/` contains the mobile UI, artwork and audio. It only receives current public game snapshots and cannot choose the next card or award scores itself.
- `server/main.py` owns rooms, readiness, WebSocket membership and permissions.
- `server/beat.py` owns gameplay, card draws, timing, roles, score changes and private memory-list visibility.
- `server/cards.json` contains 1,299 topic cards, 300 personal templates, and 46 wild tasks from the existing game.
- `tests/` exercises the server, actual WebSocket connections and the client script using simulated browser elements.

Using Python 3.12, run `python -m pip install -r requirements.txt` from the project root, then `python server/main.py`. Open http://127.0.0.1:8080 in separate tabs or windows. A loopback address cannot be joined from another phone. Run `python -m unittest discover -s tests -v` to run the Python suite. With Node 24 installed, `sh run-tests.sh` also runs an end-to-end client-script check against the local WebSocket server. This is not a substitute for testing the actual hosted service in Android and iOS browsers.
