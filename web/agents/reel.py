"""Render the V11 Droid's bounded shot plan. All paths are local and fixed."""
import json
import math
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, ".factory/skills/agustin-reels-v11/scripts")
from captions import event, clean, strip

cut = json.loads(Path("result.json").read_text())["cut"]
words = json.loads(Path("words.json").read_text())
for correction in cut.get("corrections", []):
    position, word = correction["index"], correction["word"].strip()
    if isinstance(position,int) and 0 <= position < len(words) and len(word) <= 28:
        words[position]["word"] = word
end = float(sys.argv[1])
if not 1 < end <= 120:
    raise ValueError("Reels need a recording between 1 and 120 seconds")

# Preserve the original voice and clock through every camera change.
args = ["./ffmpeg", "-nostdin", "-v", "error", "-y", "-protocol_whitelist", "file", "-i", "public/recording.mp4"]
base = "fps=30,setsar=1"
filters = [f"[0:v]{base},split=2[full][top]",
           "[full]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,setsar=1[main]",
           "[top]scale=1080:960:force_original_aspect_ratio=increase,crop=1080:960,setsar=1[face]"]
split = min(1.65, end/3)
allowed = {"Opening","San-Francisco","Team","Headphones","Closing"}
shots = [dict(clip="San-Francisco",start=0,end=split)] + cut["shots"][:6]
last = 0
current = "main"
for i, shot in enumerate(shots):
    name = shot["clip"]
    start = max(float(shot["start"]), last)
    stop = min(float(shot["end"]), end-1.5 if i else end, start+4)
    if name not in allowed or stop-start < .25:
        continue
    args += ["-i", name+".mp4"]
    idx = args.count("-i")-1
    filters.append(f"[{idx}:v]{base},trim=duration={stop-start},scale=1080:1920,setsar=1,setpts=PTS-STARTPTS+{start}/TB[b{i}]")
    src = f"b{i}"
    if not i:
        filters.extend(["[b0]crop=1080:960:0:480[street]","[face][street]vstack=shortest=1[hook]"])
        src = "hook"
    filters.append(f"[{current}][{src}]overlay=enable='between(t,{start},{stop})':eof_action=pass:repeatlast=0[v{i}]")
    current = f"v{i}"
    last = stop

def question(text, start, stop, y, width):
    try:
        return strip(text.strip(), start, stop, y, width) if text.strip() else ""
    except ValueError:
        return ""

# Use V11's own caption generator with corrected, monotonic word boundaries.
timed = []
for w in words:
    start = max(float(w["start"]), timed[-1]["end"] if timed else 0)
    stop = min(end,float(w["end"]))
    text = w["word"].strip()
    if stop > start and text:
        if start < split < stop:
            if split-start>.03:
                timed.append(dict(word=text,start=start,end=split,y=770,size=min(96,1500//len(text))))
            start=split
        timed.append(dict(word=text,start=start,end=stop,y=770 if stop<=split else 1340,size=min(96,1500//len(text))))
Path("timed.json").write_text(json.dumps(timed))
subprocess.run([sys.executable, ".factory/skills/agustin-reels-v11/scripts/captions.py",
                "timed.json", "captions.ass", "--duration", str(end), "--split", str(split)], check=True)
ass = Path("captions.ass").read_text()
ass += question(cut["hook"],0,split,1034,940)
ass += question(cut["close"],end-1.65,end,1540,810)

# A two-part signal diagram illustrates the interruption and the later pause.
for index, signal in enumerate(cut["signals"][:2]):
    t = float(signal["start"])
    finish = min(end-1.7,t+2.3)
    if t<split or finish-t<1:
        continue
    label = clean(signal["label"][:22])
    ass += event(4,t,finish,r"{\an7\pos(150,1430)\bord0\shad0\1c&H221609&\1a&H22&\p1}m 0 0 l 780 0 780 212 0 212")
    ass += event(5,t,finish,r"{\pos(540,1481)\fs49\bord0\shad0}"+label)
    for j in range(63):
        x = 194+11*j
        wave = 14+int(35*abs(math.sin(j*.44)*math.cos(j*.27)))
        if 20<j<27 or (index and 36<j<45):
            wave = 3
        color = "FFA957" if j < (45 if index else 27) else ("B0F675" if index else "6384FF")
        a = t+min(1.45,finish-t-.15)*j/63
        ass += event(5,a,finish,rf"{{\an7\pos({x},{1573-wave})\bord0\shad0\1c&H{color}&\p1}}m 0 0 l 6 0 6 {2*wave} 0 {2*wave}")
Path("captions.ass").write_text(ass.replace("Verdana","Liberation Sans").replace("Georgia","Liberation Serif"))
filters.append(f"[{current}]ass=captions.ass,format=yuv420p[out]")
voice = "highpass=f=75,loudnorm=I=-17:TP=-2:LRA=9,aresample=48000"
if Path("music.mp3").is_file():
    track = args.count("-i")
    args += ["-stream_loop", "-1", "-i", "music.mp3"]
    filters.extend([
        f"[0:a:0]{voice},asplit=2[voice][trigger]",
        f"[{track}:a]atrim=duration={end},aresample=48000,volume=0.075,afade=t=in:d=0.35,afade=t=out:st={end-1.2}:d=1.2[bed]",
        "[bed][trigger]sidechaincompress=threshold=0.035:ratio=3:attack=12:release=320[duck]",
        "[voice][duck]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.85:level=0[mix]"
    ])
else:
    filters.append(f"[0:a:0]{voice}[mix]")
subprocess.run(args+["-filter_complex",";".join(filters),"-map","[out]","-map","[mix]",
    "-ar","48000","-c:v","libx264","-preset","veryfast",
    "-crf","18","-colorspace","bt709","-color_trc","bt709","-color_primaries","bt709","-c:a","aac",
    "-b:a","192k","-t",str(end),"-movflags","+faststart","video.mp4"],check=True)
