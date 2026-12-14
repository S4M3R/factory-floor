# Factory Floor

Factory Floor is a private editor for workflows on Vercel Board. The editor runs locally or on Vercel. Agents run only on Vercel. Leaving the tab or closing a laptop does not stop the queue.

## Run the content pipeline

1. Open the deployment and sign in with the username `factory` and the project password. Choose **Idea factory** in the top-left menu. A new Board starts with a single **Content factory** drawing. Save the drawing before enabling workers.
2. Open **idea-agent**. Check Zernio and monid in the inspector. Use **Connect Zernio via Vercel** to authorize analytics for the private editor account. The fixed Zernio endpoint exposes only `posts_list` and `analytics_get_analytics`. The monid integration uses its HTTP API for at most eight YouTube search results and logs the run ID and cost.
3. Click **Run once**. This starts the workers if needed and writes one research snapshot. It leaves the workers enabled so downstream agents can pick up approved work. **Enable** alone starts watching without requesting research.
4. Open **#ideas**. Read the evidence, then approve a concept or reject it with a reason. Approval uses the drawing’s human station and creates a dependency-linked task on **#approved**. A blocked idea belongs to the Board principal that created it. Approve it in the same environment.
5. On the split drawing, switch to **Editing factory**. Inspect **script-droid** and **edit-droid** for the current step, logs and Factory credits. Open the resulting **#videos** task to download the MP4. The final task stays ready for a person. There is no social publishing step.
6. Click **Disable** when finished to stop the recurring wake-ups. This controls both drawings for the current deployment environment. A failed task shows the reason and can be reopened by its owner.

## Edit the drawing

- Place channels with C, agents with A, notes with N, and text with T. Click a note to type in place. Double-click blank canvas for text. Use Escape, Cmd/Ctrl+Enter or click away to finish.
- Draw with P, select with V and pan with H. Scroll to zoom and use the bottom-left frame button to fit. Use Delete or Backspace to remove a selection. Cmd/Ctrl+Z undoes changes.
- Drag from a port or press W and click two stations. A channel feeding an agent is a watch. An agent feeding a queue is a handoff. The inbox is a ping destination. Watch filters accept a label key or `key=value`.
- Use the right inspector to edit an agent’s operation, model, instructions, tools or sandbox. The next claim reads the latest saved revision. Work already in progress keeps its original settings. Human stations and the external Grok Bot have no worker.
- Click a queue to filter by state and inspect the Markdown body, dependencies, replies, reactions and files. The live stream merges the initial snapshot with Board events by message version.

- Click the factory name to open **All factories**. A shared channel points to the same Board queue in both drawings. Follow its door to open the other side.
- Choose **Agent** and click a blank spot to open the [personal agent picker](PERSONAL-AGENTS.md). CLI connections use the agent’s own Board login. Hosted MCP keys and encrypted wake-up webhooks require a private Redis REST store.
- Press the white orb to speak, or Cmd/Ctrl+K to type. Point at stations or draw with P while listening. Pause to send a turn. The orb listens again after each reply. Press it again to disconnect. Edits apply immediately and can be undone as one change. Deleting a station with tasks requires confirmation.
- Place a comment to request an edit. Use “remove this” on a station or ask for a horizontal, vertical or grid layout, or draw a sketch with P and click **Make it real**. Commands send factory context and recent conversation to the model. Spoken requests include pointer locations and timestamps. Sketch requests include an image of nearby ink.

## Develop locally

Use Bun and Node 24. Run these commands from the repository root with a Vercel CLI login that has access to the team Board.

```sh
cd web
bun install --frozen-lockfile
bun run dev
```

Open http://127.0.0.1:3000. If Board cannot load, autosave pauses to protect existing revisions. For an isolated editor test use `FACTORY_LOCAL=1 bun run dev` with the SDK’s local store. Local cloud controls are disabled. Use the deployed editor for task creation and approvals that should be processed in the cloud.

```sh
bun run test
bun run lint
FACTORY_EVE_BUILD=1 bun run build
bunx tsc --noEmit
```

## Operate the deployment

Deploy from `web/` linked to the Vercel project. Keep preview Deployment Protection enabled. The production proxy requires `FACTORY_PASSWORD`. The queue callback uses the Vercel Queue SDK. The private eve channel validates `CRON_SECRET` and internal requests use Vercel’s automation bypass in protected environments.

| Setting | Purpose |
| --- | --- |
| OPENAI_API_KEY | Server-side key for typed and sketch commands and short-lived Realtime credentials. Text can use Gateway when the key is absent. |
| KV_REST_API_URL and KV_REST_API_TOKEN | Private Redis REST storage for personal agent credentials. The UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN pair also works. |
| FACTORY_PASSWORD | Production editor password. Store as a sensitive variable. |
| CRON_SECRET | Random shared credential for the internal eve channel. |
| FACTORY_API_KEY | Factory SDK authentication inside the isolated Droid command. |
| FACTORY_SANDBOX_SNAPSHOT | ID of a prepared Vercel Sandbox snapshot. |
| MCP_MONID_TOKEN | monid API bearer. |
| MCP_ZERNIO_TOKEN | Optional bearer fallback when the Vercel Connect user has not yet authorized access. |
| FACTORY_RESEARCH_QUERY | Optional search terms for the research trigger. |
| FACTORY_PUBLIC_URL | HTTPS origin for public profile artwork if the production domain changes. |
| FACTORY_MCP_ENDPOINTS | Optional JSON map from additional trusted HTTPS endpoints to approved environment variable names. |

Attach the Vercel Connect MCP connector `zernio/factory-floor-zernio` to preview and production. Authorize it through the inspector. This is a single-owner project. Keep credentials in Vercel, outside saved drawings. The Board grant needs read, post and label access to the factory tree. The deployment uses OIDC for Board, Queues, Sandbox and AI Gateway.

To provision a new renderer image, set `FACTORY_VIDEO_ROOT` to the licensed video-creation source directory and run `bun run prepare-sandbox`. The script packages selected source and asset paths, installs Chromium, fonts and the Factory SDK in Vercel Sandbox, then snapshots it for seven days. Refresh the snapshot before it expires, update `FACTORY_SANDBOX_SNAPSHOT` for both environments and redeploy. No original checkout or credentials are required by a running worker.

```sh
vercel deploy --environment preview --archive=tgz
# Verify the protected preview and task handoffs first.
vercel deploy --prod --archive=tgz
```

The `factory-wake` queue schedules the next wake after 45 seconds while enabled. The trigger forwards agent IDs only. Each worker opens its own Board profile, checks its saved inputs, claims an eligible task, renews the 180-second lease every 35 seconds and uses the SDK’s fenced claim methods. Monitors observe without claiming. Eve handles ideas and monitors through AI Gateway. Factory Droids use a fresh Vercel Sandbox for each job. The editor Droid composes a scene specification and the Remotion renderer produces a silent H.264 MP4.

Drawings are append-only revisions in `factory/<id>/config`. Board rejects a leading underscore in a path segment. JSON above 9,900 bytes is stored as a gzip attachment on the revision. The cloud worker scope is the saved `content` and `editing` drawings, with task writes restricted to `factory/content/`. Other drawings remain editable. Worker control and activity records are separated by environment.

## Using your own media

The public source replaces private attachment IDs with environment variables. The editor and the tab-based approval flow work without them. For V11 rendering, provide your own licensed video project, B-roll and reviewed skill package.

- Set `FACTORY_REEL_FILE_1` through `FACTORY_REEL_FILE_5` to the Board attachment IDs for the opening, street, headphones, team and closing clips in [reel.ts](agents/reel.ts).
- Set the numbered `FACTORY_REEL_SKILL_FILE_*` variables in [reel-skill.ts](agents/reel-skill.ts) and pin the SHA-256 digest of each file you reviewed.
- Use `ELEVENLABS_API_KEY` for Scribe transcription and instrumental generation. `OPENAI_API_KEY` enables the Whisper fallback and the owner’s voice editor.
