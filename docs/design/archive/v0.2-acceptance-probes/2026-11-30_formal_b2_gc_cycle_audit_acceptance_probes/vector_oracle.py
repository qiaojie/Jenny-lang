# B2 复核轮留出探针（claude-acceptance，2026-11-30）：只凭 gc_cycle_audit_cases.json 的 graph + auditorVariant
# 独立重算（不读 Lean）每条用例的 rc 守恒、标记集与逐对象 objects[{id,marked,rc,internalInDeg,balanced}]，
# 与向量 expected 比对，验证 S2.6 消费方能据此重建场景。用法：python3 vector_oracle.py <json 路径>
import json, sys
d = json.load(open(sys.argv[1] if len(sys.argv) > 1 else 'formal/vectors/gc_cycle_audit_cases.json'))
bad = 0
for c in d['cases']:
    g, v = c['graph'], c['auditorVariant']
    objs = {o['id']: o for o in g['gcObjs']}
    boxes = {b['id']: b for b in g['uniqueBoxes']}
    def host(b):
        ow = boxes[b]['owner']
        while ow['kind'] == 'box':
            ow = boxes[ow['id']]['owner']
        return (ow['kind'], ow['id'])
    # rc 守恒：rc == 五类持有位置入度
    indeg = {k: 0 for k in objs}
    for src in (g['gcObjs'], g['uniqueBoxes'], g['handleSlots'], g['compositeRoots']):
        for x in src:
            for t in x['gcEdges']:
                indeg[t] += 1
    for s in g['shadowRoots']:
        if s.get('target'):
            indeg[s['target']] += 1
    if any(objs[k]['rc'] != indeg[k] for k in objs):
        bad += 1; print('RC MISMATCH', c['id'])
    pen = v['kind'] != 'omit_box_penetration'
    def bt(k, i):
        return [t for b in boxes if host(b) == (k, i) for t in boxes[b]['gcEdges']] if pen else []
    roots = set()
    for s in g['shadowRoots']:
        if s.get('target') and s['rooted'] and not (v['kind'] == 'omit_shadow_root' and v['targetId'] == s['id']):
            roots.add(s['target'])
    for cc in g['compositeRoots']:
        if cc['rooted'] and not (v['kind'] == 'omit_composite_root' and v['targetId'] == cc['id']):
            roots |= set(cc['gcEdges']) | set(bt('stackComp', cc['id']))
    for h in g['handleSlots']:
        if v['kind'] == 'omit_all_handles' or (v['kind'] == 'omit_deferred_handles' and h['state'] == 'deferred'):
            continue
        roots |= set(h['gcEdges']) | set(bt('handle', h['id']))
    M, st = set(roots), list(roots)
    while st:
        x = st.pop()
        for t in objs[x]['gcEdges'] + bt('gcObj', x):
            if t not in M:
                M.add(t); st.append(t)
    if v['kind'] == 'overmark':
        M |= set(v['extraMarked'])
    U = [o for o in objs if o not in M]
    def intdeg(o):  # 句柄载荷及句柄所属盒一律不算 U' 内部边
        return (sum(objs[u]['gcEdges'].count(o) for u in U) +
                sum(boxes[b]['gcEdges'].count(o) for b in boxes if host(b)[0] == 'gcObj' and host(b)[1] in U))
    mine = [{'id': o, 'marked': o in M, 'rc': objs[o]['rc'], 'internalInDeg': intdeg(o),
             'balanced': (o in M) or objs[o]['rc'] == intdeg(o)} for o in objs]
    if mine != c['expected']['objects']:
        bad += 1; print('OBJECTS MISMATCH', c['id'], mine, c['expected']['objects'])
print(f"cases={len(d['cases'])} mismatches={bad}")
sys.exit(1 if bad else 0)
