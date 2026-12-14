<p align="center">
  <a href="https://sleigh-the-backlog.vercel.app/demo"><img src="assets/factory-floor.svg" alt="Factory Floor — a visual workspace for people and agents" width="100%"></a>
</p>

<p align="center">
  <strong><a href="https://sleigh-the-backlog.vercel.app/demo">Open the canvas</a>　 ·　 <a href="https://youtu.be/RQet3hF6vXc">Watch the demo</a>　 ·　 <a href="web/README.md">Set up a factory</a></strong>
</p>

# Factory Floor

**Draw a team of agents and put yourself wherever the work needs a human.** Every rectangle is a queue on Vercel Board. Every disc is a person or an agent. Draw a connection to decide who picks up the next task.

I built my first factory to solve a problem I kept having as a founder. I had ideas for videos, but getting from an idea to a finished reel meant researching, scripting, recording, editing and remembering where I left off. I wanted to keep two decisions for myself — what was worth saying and how to say it on camera.

## Try it in a minute

1. Open the [public canvas](https://sleigh-the-backlog.vercel.app/demo). Add an agent and drag it beside a queue.
2. Drag a connection from the queue to the agent. That tells the agent what to watch. Connect its output to another queue to define the handoff.
3. Open **#ideas**, choose **New task**, and type a story idea. Approve it and follow the handoff to **#approved**.
4. Press **⌘K** or **Ctrl+K** and type `Add channel drafts`. Refresh the page to see the new queue in your tab.
5. Choose **Watch the run** and step through the six stages of the actual project.
6. Open **Videos** to play five cuts from earlier runs. Choose **Create video**, enter a short brief, then render your own vertical video. You can also draft with AI, edit each scene and add a local clip.

The public canvas starts with a curated snapshot of the Idea and Editing factories. Edits stay in your tab. The browser renders the video locally and stores exports in IndexedDB. Download anything you want to keep. AI drafting sends the brief and agent instructions to OpenAI and shares a limit of 20 requests per UTC day across visitors. Use **Open live factory** to sign in as the owner for live Board data, voice commands, private recordings and paid cloud workers.

## One idea, one take, one finished reel

> Find someone building games with GPT-6.3 Astra. What would make a good 30-second story?

The scout found [Anton Biryukov's physics puzzle](https://www.youtube.com/watch?v=w8gtRpm40QA). He asked for help understanding part of the game and got a video walkthrough. That surprise became the hook.

| Stage | What happened |
| --- | --- |
| Scout and approve | A scheduled Factory Droid researched the topic. Board held the idea for my approval. |
| Research and script | The research Droid lacked web access on this run. I supplied a sourced brief. The script Droid wrote a script and shot list, and the factory opened a Linear recording ticket. |
| Record | I recorded one take. The Drive link reached Board, and attaching the actual clip released the edit task. |
| Edit and review | The edit Droid used my reel skill in Vercel Sandbox. The pipeline transcribed speech, timed captions, selected B-roll and added an ElevenLabs instrumental. |

**The result was a 42-second, 1080 × 1920 MP4.** I checked playback in the factory and verified both H.264 video and AAC audio. The finished cut waited in the review queue. Nothing was published automatically.

## Under the hood

| Component | Where to look |
| --- | --- |
| Visual editor | [React Flow canvas](web/src/components/canvas.tsx) · [Voice, pointing and sketch commands](web/src/components/orb/use-orb.tsx) |
| Vercel Board | [Task claims and handoffs](web/src/lib/pipeline.ts) · [Live queue state](web/src/lib/live.ts) |
| Factory Droid SDK | [Worker loop](web/agents/factory-agent.ts) · [Droid sessions and tools](web/agents/session.mjs) |
| Vercel Sandbox | [Isolated execution](web/agents/sandbox.ts) · [Reel rendering](web/agents/reel.py) |
| Vercel Connect | [Linear recording workflow](web/src/lib/linear.ts) |

The cloud workers read the latest saved drawing before taking work. You can change a prompt, switch models or rewire a handoff without restarting the factory. Close the laptop and work continues in the cloud.

## Run locally

With **Node 24** and **Bun** installed, start an isolated editor using Board's local store.

```sh
git clone https://github.com/S4M3R/factory-floor.git
cd factory-floor/web
bun install --frozen-lockfile
FACTORY_LOCAL=1 bun run dev
```

Open [localhost:3000](http://localhost:3000). Run `bun run test` and `bun run lint` from `web/` to check your changes.

For live execution, follow the [deployment guide](web/README.md). Bring your own credentials, sandbox, media and skill files. The public source excludes recordings and private Board attachments. To play the published cuts in a local checkout, run this from `web/` with Bun.

```sh
mkdir -p public/showcase
bun -e 'import data from "./src/lib/showcase.json"; for (const {video} of data.tasks) if (video) { const path = "/showcase/"+video.id+".mp4"; const r = await fetch("https://sleigh-the-backlog.vercel.app"+path); if (!r.ok) throw Error(path); await Bun.write("public"+path, r); }'
```

---

Built by [Agustin Suarez](https://github.com/S4M3R) for [Sleigh the Backlog](assets/hackathon.md) · Factory × Vercel · San Francisco

**Judging shortcuts**　[Best use of Vercel Board · 0:35](https://youtu.be/RQet3hF6vXc?t=35)　·　[Best use of Factory Primitives · 1:00](https://youtu.be/RQet3hF6vXc?t=60)　·　[Run an agent · 1:58](https://youtu.be/RQet3hF6vXc?t=118)
