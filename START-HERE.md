# Bet On It! Developer Studio — multiplayer v1.2.0

This is the **Multiplayer repository** update. It includes the private Studio which edits both editions independently. Beat the Bet remains the only playable connected game; no further multiplayer milestones were started.

## 1 · Upload multiplayer as usual

1. Extract this archive. Replace the matching files and add the new files in your **existing Multiplayer GitHub repository**. Keep the folders, especially server/studio-ui. Do not put this archive in the single-phone repo.
2. Commit and allow the existing Render web service to redeploy. The multiplayer home continues working without Studio settings. The footer and /health endpoint now show 1.2.0.
3. In Render's service settings, add an environment variable named **STUDIO_PASSWORD** with a unique, private password of at least 16 characters. Do not add the password to GitHub files, the render.yaml, or your game's public JavaScript. Save/redeploy.
4. Visit the same multiplayer address with **/studio** appended. Sign in with that password. There are no player accounts; this password is just for the owner. Do not share it with players.

Studio is disabled online if the password is not configured. The ordinary create/join lobby is unaffected. Sessions expire after eight hours. Do not expose the local launcher over the internet.

## 2 · Upload the single-phone edition once

Extract the separate single-phone v6.3.0 archive into the original Bet-On-It repository. Upload its contents, keeping the assets folder. Refresh the single-phone game. Its existing themes, assets and modes remain available. This is independent of the multiplayer server update.

You have two ways to use Studio with the single-phone game.

- **Manual publishing, works without a live backend:** choose Single-phone game in Studio and Export JSON. Replace studio-config.json in the single-phone GitHub repository with the downloaded file. You need not edit any code. Leave studio-link.json at its original empty URL.
- **Linked publishing:** once Studio is running over HTTPS, choose Single-phone game → Overview → Download connection file. Upload the resulting studio-link.json to the single-phone repository once. Thereafter publish Single-phone changes in Studio. On a fresh launch, the game tries the linked service for the latest published config. If unavailable, it uses the last valid remote configuration or the bundled local file. Offline play still works. If you prefer to disconnect the link, replace studio-link.json with the original empty-url file in the single-phone archive.

The public endpoint only serves the single-phone configuration, which includes publicly downloadable single-phone card content already distributed with that edition. The multiplayer deck is never returned to unauthenticated players. The linked endpoint allows the existing GitHub Pages origin (princesszeldor.github.io). If you change website host later, the permitted origin needs updating.

## 3 · Storage and backups (important)

Studio stores draft edits in your browser and published versions in SQLite on its server. **A hosting filesystem may be temporary.** With the existing basic/free web service configuration, do not assume the database will survive redeployments or service restarts. No paid resource is provisioned by this update.

For genuinely durable live publishing, arrange a persistent disk/directory supported by your hosting plan, and set **STUDIO_DATA_DIR** to its mounted directory before publishing. Merely setting the environment variable does not make a disk persistent. Studio shows a warning when no path is configured. Its history survives restarts only if the underlying directory persists.

Keep versioned Export JSON backups regardless. If the server loses its database, sign in again and import your saved configuration, validate and publish. Existing room sessions use the configuration captured when the room was created; create a new room to pick up the new multiplayer version. Single-phone games use the configuration loaded at page launch; close the game and refresh before testing a published update. No current round is silently rebalanced.

## 4 · Use Studio locally instead (no hosted password needed)

You can run the editor from these extracted files on your own PC or Mac. Use Python 3.12 (the same dependency environment used for the game).

- Windows: double-click Launch-Studio.cmd with Python installed, or run py -3 Launch-Studio.py.
- Mac/Linux: run python3 Launch-Studio.py from the extracted folder.
- The first launch may install the project's two existing Python packages. The launcher prints a private random password and opens http://127.0.0.1:8080/studio. The password changes each launch.
- The local database is in studio-data/ under the extracted folder. Keep this folder private; never upload it to GitHub. Local publishing affects the local test service only.
- For the offline edition, export studio-config.json and upload it to the original repository. For the multiplayer edition, export multiplayer-default.json and replace server/multiplayer-default.json in the multiplayer repository, then redeploy. The bundled file acts as the initial default when there is no stored live publication. If you already have a hosted Studio history, import/publish there instead of replacing defaults.
- To test the full single-phone game locally, extract its archive into another folder, put the exported studio-config.json into that folder, and start a local static server (python -m http.server 8081 from that directory). Open http://127.0.0.1:8081. Do not run the two servers on the same port.

## 5 · What the editor controls

| Area | Controls |
| --- | --- |
| Classic | Standard goal/round budget, timer, scores and penalties by difficulty, bonuses and target gaps, countdown, special/wild/personal chances, special mechanic allow-list, personal and Extreme defaults |
| Beat the Bet | Standard turns, timer, rewards/penalties, Double Down increase, negative scoring, reveal countdown, time bonus, modifiers, wild and personal chances |
| Quickfire | Three timer shortcuts, manual/automatic timer, swipe threshold and exit speed, personal interval |
| Improv | Enable/disable mode and individual cards, solo/paired timers, countdown, cue interval, roles and format instructions |
| Kids | Turn length, default timer, target by age, challenge and grown-up presets, competition stars, naming and surprise decks |
| Card library | Categories, all 1,299 naming prompts, 300 personal templates, 46 Wild tasks, plus 773 Improv prompts, 208 kids topics and 100 surprises in the single-phone edition |
| Appearance | Difficulty accents, optional custom surface/background/primary button, radius, prompt text scale, default theme in the single-phone game |
| Audio | Existing track selection, music/effects settings, volumes and motion defaults |
| Rules | Illustrated guide text, short rules, optional automatic/guided/custom tutorials, editable guided-stage tips and Improv formats |
| Multiplayer | Room player/spectator caps and host/reconnect reservation time, Beat the Bet game balancing |
| Sandbox | Choose a mode, force a particular content card, pick target/starting score, bypass countdown, count/undo, test success/miss and rotate turns |
| Versions | Drafts, JSON import/export, validation, publish revision, rollback as a new revision |

The card CSV exporter includes a header and all editable fields for the chosen collection. Import replaces that collection in your draft only. Array-valued fields such as ranges/modes use JSON within their CSV cells. Do regular exports before major revisions. Pack indexes are references; pack CSV imports must preserve names/order. Use the category editor to rename packs. Adding a category requires at least one enabled card of each difficulty per supported mode before publication. Family and 18+ boundaries, memory flags, all-difficulty coverage, and personal-card coverage are validated. Delete or disable cards freely as long as the remaining decks are playable.

The preview is a sandbox, not a production game or a cross-device simulation. The existing game engines consume the actual supported settings. New types of mechanics, extra player-role algorithms, arbitrary code/CSS, new theme artwork, audio uploads and a dedicated TV application still need development. Existing illustrated tutorial examples are retained; they are examples, not live screenshots of every possible custom setup. The current settings are also shown alongside the illustrated rules.

## 6 · Suggested first test

- Set Classic's Standard goal to 25 in the single-phone draft. Export or publish. Start a NEW Standard Classic game and confirm the goal. Restore the factory version when done.
- In multiplayer, set Accept reward to 3, countdown to 5. Publish. Create a new room with two phones and test both roles. Confirm the scoreboard changes correctly.
- In the card library, search for Countries, edit its instructions, use preview and validate. Export a backup.
- Restore the original revisions and confirm both editions return to their original behaviour. Changes are scoped to the edition selected.

Automated server tests, including authentication, revision persistence, invalid-card rejection, independent editions, role permissions and room rotation, are included in tests/. From the extracted multiplayer folder, run python -m unittest discover -s tests -v. With Node.js 24, sh run-tests.sh also verifies the connected client; node tests/studio-client.cjs exercises the Studio editor with simulated browser elements. Physical phones and the hosted deployment still need a real playtest.
