"""Turn each filmed shot (JPEG frames with times) into an even 30 fps MP4.

    python3 tools/frames_to_mp4.py /tmp/rec /tmp/rec/mp4

Writes <out>/<shot>.mp4 and <out>/shots.json: for each shot, the time of its first frame
(seconds since filming began) and its length, so moments in marks.json can be found in it.
"""
import json
import os
import subprocess
import sys

src, out = sys.argv[1], sys.argv[2]
os.makedirs(out, exist_ok=True)
shots = {}
for shot in sorted(os.listdir(src)):
    folder = os.path.join(src, shot)
    index = os.path.join(folder, "frames.json")
    if not os.path.exists(index):
        continue
    frames = json.load(open(index))
    if not frames:
        continue
    lines = []
    for i, frame in enumerate(frames):
        nxt = frames[i + 1]["t"] if i + 1 < len(frames) else frame["t"] + 1.0
        lines.append(f"file '{os.path.join(folder, frame['file'])}'\nduration {max(nxt - frame['t'], 0.001):.3f}")
    lines.append(f"file '{os.path.join(folder, frames[-1]['file'])}'")
    listing = os.path.join(folder, "list.txt")
    open(listing, "w").write("\n".join(lines) + "\n")
    tmp = os.path.join(out, f".{shot}.tmp.mp4")
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", listing,
                    "-vf", "fps=30,scale=1920:1080:flags=lanczos:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2:color=white,format=yuv420p",
                    "-c:v", "libx264", "-crf", "18", "-preset", "veryfast", "-movflags", "+faststart", tmp], check=True)
    os.replace(tmp, os.path.join(out, f"{shot}.mp4"))
    shots[shot] = {"start": frames[0]["t"], "length": round(frames[-1]["t"] + 1.0 - frames[0]["t"], 2), "frames": len(frames)}
    print(shot, shots[shot])
json.dump(shots, open(os.path.join(out, "shots.json"), "w"), indent=1)
