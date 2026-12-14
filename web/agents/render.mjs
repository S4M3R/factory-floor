// Copied into a fresh Vercel Sandbox alongside the local Remotion sources.
import {
  existsSync,
  readFileSync,
  writeFileSync,
  readdirSync,
  copyFileSync,
} from "node:fs";
import { bundle } from "@remotion/bundler";
import {
  getVideoMetadata,
  renderMedia,
  selectComposition,
  renderStill,
} from "@remotion/renderer";
import { enableTailwind } from "@remotion/tailwind-v4";
import path from "node:path";

const fonts = {
  MonaSans: "mona-sans",
  GeistMono: "geist-mono",
  JetBrainsMono: "jetbrains-mono",
  Geist: "geist",
  BricolageGrotesque: "bricolage-grotesque",
  InterTight: "inter-tight",
  InstrumentSerif: "instrument-serif",
  PixelifySans: "pixelify-sans",
  Silkscreen: "silkscreen",
  PressStart2P: "press-start-2p",
};
// Bundle the exact Latin font weights rather than depending on network access in Chromium.
for (const file of readdirSync("src/themes").filter((n) =>
  n.endsWith(".tsx"),
)) {
  const target = path.join("src/themes", file);
  const source = readFileSync(target, "utf8");
  const updated = source.replace(
    /import \{ loadFont as (\w+) \} from "@remotion\/google-fonts\/(\w+)";/g,
    (_, loader, name) => {
      const slug = fonts[name];
      if (!slug) throw Error("Unknown font " + name);
      const fontDir = "node_modules/@fontsource/" + slug + "/files";
      for (const f of readdirSync(fontDir).filter(
        (n) => n.startsWith(slug + "-latin-") && n.endsWith(".woff2"),
      ))
        copyFileSync(path.join(fontDir, f), path.join("public/fonts", f));
      return `import {localFont as ${loader}Factory} from "../localFont"; const ${loader}=${loader}Factory("${slug}");`;
    },
  );
  if (source !== updated) writeFileSync(target, updated);
}
writeFileSync(
  "src/localFont.ts",
  `import {loadFont} from "@remotion/fonts";import {staticFile} from "remotion";
export const localFont=(family:string)=>(style:string,opts:{weights:string[]})=>{
 for(const weight of opts.weights)loadFont({family,weight,style,url:staticFile("fonts/"+family+"-latin-"+weight+"-"+style+".woff2")});
 return {fontFamily:family}
}`,
);
const recording = "public/recording.mp4";
const seconds = existsSync(recording)
  ? (await getVideoMetadata(path.resolve(recording))).durationInSeconds
  : null;
if (existsSync(recording) && !seconds)
  throw Error("Cannot read the recording duration");
writeFileSync(
  "src/Floor.tsx",
  `import React from "react";
import {registerRoot,Composition,OffthreadVideo,staticFile,useCurrentFrame} from "remotion";
import {LaunchVideo,calculateLaunchMetadata} from "./launch/LaunchVideo";
import {launchSchema} from "./launch/schema";
import {FPS} from "./brand/tokens";
import {FORMATS} from "./components/layout";
import cut from "../cut.json";
import "./index.css";
const spec=launchSchema.parse(cut);
const size=FORMATS[cut.format as keyof typeof FORMATS];
const seconds=${JSON.stringify(seconds)};
const Recording=()=>{
  const full=useCurrentFrame() >= calculateLaunchMetadata({props:spec}).durationInFrames;
  return <>
    {!full && <LaunchVideo {...spec}/>}
    <OffthreadVideo src={staticFile("recording.mp4")} style={full
      ? {width:"100%",height:"100%",objectFit:"contain",background:"black"}
      : {position:"absolute",right:"5%",bottom:"5%",width:"30%",height:"26%",objectFit:"cover",borderRadius:24}}/>
  </>;
};
registerRoot(()=> <Composition id="FactoryCut" component={seconds ? Recording : LaunchVideo} schema={launchSchema} defaultProps={spec} calculateMetadata={seconds ? ()=>({durationInFrames:Math.ceil(seconds*FPS)}) : calculateLaunchMetadata} durationInFrames={FPS} fps={FPS} width={size.width} height={size.height}/>);
`,
);
console.log("Bundling LaunchVideo with local fonts");
const serveUrl = await bundle({
  entryPoint: path.resolve("src/Floor.tsx"),
  webpackOverride: enableTailwind,
});
const composition = await selectComposition({ serveUrl, id: "FactoryCut" });
console.log(
  composition.width +
    "×" +
    composition.height +
    " · " +
    composition.durationInFrames +
    " frames at " +
    composition.fps +
    " fps",
);
await renderStill({
  composition,
  serveUrl,
  frame: Math.min(
    composition.durationInFrames - 1,
    Math.round(composition.fps * 1.5),
  ),
  output: "/vercel/frame.png",
});
if (process.argv.includes("--still")) process.exit(0);
let last = -1;
await renderMedia({
  composition,
  serveUrl,
  codec: "h264",
  outputLocation: "/vercel/video.mp4",
  concurrency: 1,
  scale: 2 / 3,
  disallowParallelEncoding: true,
  crf: 20,
  onProgress: ({ progress, renderedFrames }) => {
    const pct = Math.floor(progress * 20) * 5;
    if (pct !== last) {
      console.log("H.264 · " + renderedFrames + " frames · " + pct + "%");
      last = pct;
    }
  },
});
