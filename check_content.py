import json, re, sys, collections

path = "henna-nekomikuji/fortunes.js"
txt = open(path, encoding="utf-8").read()
prefix = "window.NEKO_DATA = "
assert txt.startswith(prefix)
body = txt[len(prefix):]
data, end = json.JSONDecoder().raw_decode(body)
assert body[end:].strip() == ";", repr(body[end:end+50])

grades = data["grades"]
topics = data["topics"]
fortunes = data["fortunes"]
errors = []

# weights
total_w = sum(g["weight"] for g in grades.values())
print("weights total:", total_w, {k: v["weight"] for k, v in grades.items()})
if total_w != 100:
    errors.append(f"weights sum {total_w}")

issue_counts = {}
nya_total = 0
sent_total = 0
nya_cell = {}
for t in topics:
    for g in data["gradeOrder"]:
        arr = fortunes[t][g]
        if len(arr) < 5:
            errors.append(f"{t}/{g}: only {len(arr)}")
        issue_counts[f"{t}/{g}"] = len(arr)
        c_nya = 0
        c_sent = 0
        for s in arr:
            n = len(s)
            if n > 60:
                errors.append(f"{t}/{g}: {n} chars: {s}")
            if not s.endswith("。") and not s.endswith("？"):
                errors.append(f"{t}/{g}: no period: {s}")
            sents = [x for x in re.split(r"(?<=[。？])", s) if x.strip()]
            if len(sents) != 2:
                errors.append(f"{t}/{g}: {len(sents)} sentences: {s}")
            c_sent += len(sents)
            for st in sents:
                if "にゃ" in st:
                    c_nya += 1
        nya_cell[f"{t}/{g}"] = (c_nya, c_sent)
        nya_total += c_nya
        sent_total += c_sent

print("counts:", collections.Counter(issue_counts.values()), "min", min(issue_counts.values()), "total", sum(issue_counts.values()))
print("nya ratio overall: %.3f (%d/%d)" % (nya_total / sent_total, nya_total, sent_total))
for k, (c, s) in nya_cell.items():
    print("  %-22s %d/%d = %.2f" % (k, c, s, c / s))

forbidden = ["死", "病", "別れ", "必ず", "儲かる", "儲か", "痩せ", "太る", "老け", "宗教", "神社", "寺", "占い師", "癌", "手術", "離婚", "失恋", "不幸", "災"]
for t in topics:
    for g in data["gradeOrder"]:
        for s in fortunes[t][g]:
            for f in forbidden:
                if f in s:
                    errors.append(f"forbidden '{f}': {s}")

# korean characters anywhere in site files
import glob
for p in glob.glob("henna-nekomikuji/**/*", recursive=True):
    if p.endswith((".html", ".css", ".js", ".md", ".json", ".txt")):
        body = open(p, encoding="utf-8").read()
        hangul = re.findall(r"[\u1100-\u11FF\u3130-\u318F\uAC00-\uD7A3]", body)
        if hangul:
            errors.append(f"Korean chars in {p}: {set(hangul)}")

if errors:
    print("\nERRORS (%d):" % len(errors))
    for e in errors:
        print(" -", e)
    sys.exit(1)
print("\nALL CHECKS PASSED")
