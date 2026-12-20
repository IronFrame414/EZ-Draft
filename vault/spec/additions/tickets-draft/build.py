import json,re,sys
SPEC="spec/additions/2026-12-19-model-2-5d-build-spec.md"
AUD="spec/additions/2026-12-19-model-2-5d-audit.md#Decisions after the audit"
PHASES={59:"Sample kitchen and benchmark models",60:"2.5D model shapes",61:"Geometry and height rules",62:"Catalog view data and seeds",63:"Layers and the original layout",64:"Elevation view",65:"Plan and 3D input",66:"Sheets",67:"Vector 3D on sheets",68:"Takeoff",69:"Code checks on the new model",70:"Selections and materials",71:"Blender render worker",72:"AI client renders off",73:"Layout import",74:"Performance budgets"}
parts={}
for p in "ABC": parts.update(json.load(open(f"part-{p}.json")))
rows=[l.rstrip("\n").split("|") for l in open("skeleton.txt") if not l.startswith("#")]
proto=(" Values from the approved prototype's sample model, converted to inside-face positions (subtract 2 1/4\" from its centerline coordinates): "
 "cabinet depths are 24\" for base, drawer base, sink base, dishwasher and tall cabinets, 26\" for RNG30, 30\" for REF36 and 12\" for wall cabinets; box heights 34 1/2\" base, 30\" for W..30, 15\" for W3615, 84\" for T2484, 70\" for the REF36 space. "
 "The north run starts at the wall's west inside end (B18 at 0\", RNG30 at 18\", B18 at 48\", DW24 at 66\", SB36 at 90\", B18 at 126\"); wall cabinets W1830 at 0\", W1830 at 48\", W2430 at 66\", W1830 at 126\"; window centre at 108\". "
 "East wall, measured from its north inside end: REF36 and W3615 start at 24 3/4\", T2484 at 127 3/4\". "
 "The door's centre is 97 3/4\" from the west wall's south inside end. "
 "The island boxes are 24\" deep, unrotated, side by side along the room's width, centred at (49 3/4\", 75 3/4\"), (73 3/4\", 75 3/4\") and (97 3/4\", 75 3/4\") measured from the room's north-west inside corner (x east, y south). "
 "Check: cabinet footprints are 114 x 24 + 30 x 26 + 36 x 30 + 24 x 24 + 72 x 24 = 6,900 sq in = 47.9 SF, and 171.3 - 47.9 = 123.4 SF, the spec's flooring number. "
 "Devices in the prototype (offset along the wall, height): GFCI receptacles on the north wall at 8 3/4\", 56 3/4\", 77 3/4\" and 135 3/4\", all at 42\"; on the west wall, from its south inside end, a switch at 79 3/4\" and 48\", a receptacle at the same offset and 16\", and a receptacle at 37 3/4\" and 16\"; a dedicated receptacle on the east wall at 42 3/4\" from its north inside end and 48\"; on the non-demo south wall, from its east inside end, a 3-way switch at 17 3/4\" and 48\" and a receptacle at 42 3/4\" and 16\"; recessed lights at (29 3/4\", 45 3/4\"), (105 3/4\", 45 3/4\"), (29 3/4\", 132 3/4\") and (105 3/4\", 132 3/4\"); pendants at (61 3/4\", 75 3/4\") and (85 3/4\", 75 3/4\"). Add the devices when the device shapes of this ticket's model allow; these values replace the assumptions the paragraph above asks for.")
parts["EZD-3001"]["spec_ref"]+=proto
split={}  # base number -> [ids]
tickets=[];acrows={}
def mk(id,phase,title,deps,heads,ref,acs,src):
    acids=[f"AC-{id}-{i+1}" for i in range(len(acs))]
    acrows.setdefault(phase,[]).extend((a,f"{id} {title}",c) for a,c in zip(acids,acs))
    return {"id":id,"phase":phase,"title":title,"depends_raw":", ".join(deps),"spec_ref":ref,
     "spec_files":[SPEC+"#"+h.split(">")[-1].strip() for h in heads]+["spec/additions/2026-12-19-model-2-5d-audit.md"],
     "decisions":[AUD],"mockups":[],"phase_file":f"spec/additions/2026-12-19-model-2-5d-audit.md","depends_on":deps,
     "acs":acids,"acs_source":src}
for r in rows:
    if parts["EZD-"+r[0]].get("too_big"): split[r[0]]=["EZD-"+r[0]+"a","EZD-"+r[0]+"b"]
def exp(ds):
    out=[]
    for d in filter(None,ds.split(",")): out+= split.get(d,["EZD-"+d])
    return out
for r in rows:
    num,phase,title,deps,heads,note=r; phase=int(phase); id="EZD-"+num; v=parts[id]
    heads=[h.strip() for h in heads.split(";")]
    src="2.5D model build spec, Josh 2026-12-19; audit and decisions 2026-12-19"
    if num in split:
        sp=v["split"]; assert len(sp)==2,(id,len(sp))
        prev=exp(deps)
        for sid,s in zip(split[num],sp):
            ref=v["spec_ref"]+f" This ticket is one of two parts of \"{title}\" ({split[num][0]} then {split[num][1]}); build only this part: {s['title']}."
            tickets.append(mk(sid,phase,s["title"],prev,heads,ref,s["acs"],src)); prev=exp(deps)+[sid] if sid.endswith("a") else prev
    else:
        tickets.append(mk(id,phase,title,exp(deps),heads,v["spec_ref"],v["acs"],src))
ids=[t["id"] for t in tickets]; assert len(set(ids))==len(ids)
for i,t in enumerate(tickets):
    for d in t["depends_on"]: assert d in ids[:i],(t["id"],d)
    for a,_,c in []: pass
bad=[(a,c[-40:]) for ph in acrows.values() for a,_,c in ph if not re.search(r"\(test\)\.?$|\*\(field check\)\*\.?$",c.strip())]
json.dump({"tickets":tickets,"bad":bad},open("final.json","w"),indent=1)
md=[]
for ph in sorted(acrows):
    md.append(f"\n## Phase {ph}\n\n{PHASES[ph]}. Spec: `vault/spec/additions/2026-12-19-model-2-5d-build-spec.md`; Josh's later answers in the audit beside it override the spec.\n\n| AC | Ticket | Criterion |\n| --- | --- | --- |")
    for a,t,c in acrows[ph]: md.append(f"| {a} | {t.replace('|','/')} | {c.replace('|','/').replace(chr(10),' ')} |")
open("acs.md","w").write("\n".join(md)+"\n")
print(len(tickets),sum(len(v) for v in acrows.values()),"bad endings:",len(bad),bad[:6])
from collections import Counter;print(sorted(Counter(t["phase"] for t in tickets).items()))
