# Multiplayer v1.3.0 · Classic

This patch is for the multiplayer repository running the Developer Studio release. It also includes the multiplayer chooser and Studio bulk editor from the two previous updates.

## Install

1. Export the Studio settings you want to keep for both editions. Keep copies of any published settings as well as local drafts. A Render instance with temporary storage can lose its published database on redeploy.
2. When rooms are empty, extract the ZIP. Merge the server, web and tests folders into their existing counterparts in the multiplayer repository. Keep all other files, including the decks, assets and Render settings. Commit everything together. No changes are needed in the single-phone repository.
3. After deployment, open /health and check for 1.3.0-classic. Reload the game on every phone. If settings are missing, import your backups into the corresponding Studio editions. Older multiplayer files receive Classic defaults.
4. Visit /studio and choose Multiplayer game, then Classic to adjust scoring, time, round limit and modifiers. Changes apply to newly created rooms.

## First match

Create a room, join it from a second phone and mark both players ready. The host chooses Classic. Try Customise with Wild and special cards off and personal prompts disabled to test an ordinary bid first.

The controller picks a difficulty. Bid aloud. Only the controller taps the highest bidder, enters the number and locks it in. The controller usually judges. If they win the bid, the next player judges. Personal subjects judge their own cards and cannot bid. Tag Team keeps the helper separate from the judge.

The judge starts the countdown, taps each valid answer and can undo mistakes. Keep counting past the target for a bonus. At time up the judge can correct the total before confirming. The judge advances the round. Control moves in seating order regardless of who won. Other players can view the scores and rules. Host controls remain available.

Standard uses all family packs. Defaults are 30 seconds, first to 20 points or highest score at the round limit. The default limit is 12 rounds rounded up to complete rotations, with at least two turns in control per player. Tied leaders share first place. Custom games use a score goal or Endless without a round cap.

Wild cards replace the usual round if the controller accepts. On memory tasks only the performer sees the list during study and only the judge sees it at the check. Personal topics can be changed before the bid is locked. Blind bids hide the prompt until Go. One Shot bids are spoken, so the group enforces the one-bid rule. The controller records the bidder's choice of helper or the group's banned word. A Steal or Head to Head second attempt stays in the same round.

A missing player or judge pauses their attempt. If a player permanently leaves or their reserved seat expires, the current match ends with the recorded scores. Return to the lobby to continue with the remaining players.

## Checks

Run sh run-tests.sh in the multiplayer repository with the original Python dependencies and Node 24. The tests exercise the actual server and scripted clients with a simulated browser interface. Check layout, tap handling and audio on real devices after deployment.
