# Bet On It! Multiplayer · 1.0.0 lobby preview

Milestone 1 ends when two or more players in the room are ready. No game is started. The existing Bet-On-It repository and its offline release are entirely separate.

## Put the preview online

1. Create an empty GitHub repository called **Bet-On-It-Multiplayer**. A private repository is fine. Keep your original game in its existing repository.
2. Extract the ZIP. Upload the contents together and commit. Check that `render.yaml`, `requirements.txt`, `web` and `server` appear at the top level. Keep the folder names. Do not upload the ZIP as a single file.
3. In the [Render dashboard](https://dashboard.render.com/), choose **New → Blueprint** and connect only this new repository. Choose the branch with the files you uploaded. The included configuration uses a single Free Python web service. Check the proposed resources before confirming. If Free is unavailable, stop and review pricing before accepting any paid plan.
4. When the deployment finishes, open the service’s HTTPS URL. Share that address with the playtest group. The host can invite people directly from their room.
5. Verify that the URL followed by `/health` returns an OK response if you need to check the server. A sleeping free instance may take around a minute to start.

Only the organiser needs hosting and repository accounts. Players need a modern browser with an internet connection. No special software, account or local computer is required during a hosted session.

## Test the lobby with friends

- On phone A choose Create a room. Pick a nickname, avatar and colour. The lobby shows a six-digit code.
- On phone B scan the QR code under Invite. Confirm the code is filled in. Join as a player. A shared link or manual code entry should give the same result.
- Try the same nickname on two devices. The second person should be asked to choose another. If a colour is taken, a free one is assigned.
- Have both players tap I'm ready. Both screens should show the lobby test completion message. Change your mind by tapping again.
- On a third phone choose Just watch. Spectators do not affect readiness. They cannot remove people or change the room.
- Open Manage as host. Try locking, unlocking, changing a person to a spectator, transferring host and removing a person. Lock before removal if you want to prevent a new join. A removal is not a permanent ban.
- Refresh one phone. The seat and ready status should return in the same browser tab. A locked room allows valid returning seats.
- Disconnect the host for at least 30 seconds after others see Reconnecting. The server prefers the earliest connected player, then a spectator if necessary. The original host can return as an ordinary participant. A deliberate Leave hands control over immediately.
- Close the room. Everyone should return to the start. The old code should stop working.

## Privacy and limits

Use nicknames. Treat the code and invitation link as private. Anyone with them can enter an unlocked room. The roster is visible to participants. A temporary rejoin token lives in the browser tab’s session storage. A different device, a closed tab or restricted storage may require a fresh join. The service holds room state in memory and creates no account or profile database. The hosting provider can have its own infrastructure logs.

Each room supports 12 players plus eight spectators. Disconnected seats are held for two minutes after the server detects a lost connection. Empty rooms disappear when their last seat expires. Rooms have a six-hour maximum lifetime. A restart, deployment or service shutdown clears all rooms. Avoid deploying during a test. This build is for small invited groups. Keep one instance and one process. Scaling out would require shared room state or routing by room.

## Project layout

- `web/` contains the mobile site and its own copies of the existing artwork.
- `server/main.py` owns room membership, permissions, readiness and reconnects. The QR code is generated here.
- `render.yaml` hosts both folders on the same origin. GitHub Pages alone cannot run the server.
- `tests/` contains integration checks. The client test uses the actual client script with simulated browser elements.

## Optional developer checks

Using Python 3.12, install the dependencies with `python -m pip install -r requirements.txt`. Start locally with `python server/main.py` and open http://127.0.0.1:8080 in two separate browser windows. A local loopback link cannot be scanned from another device. For the server tests use `python -m unittest discover -s tests -v`. With Node 24 available, `sh run-tests.sh` runs the server and client tests.

Hosting references are [Render Blueprints](https://render.com/docs/infrastructure-as-code), [WebSocket support](https://render.com/docs/websocket), [free instance limits](https://render.com/docs/free) and [Railway plans](https://docs.railway.com/pricing/plans).
