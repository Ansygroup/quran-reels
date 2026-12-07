import re, json, sys, os

def inline(s):
    s = s.strip()
    s = re.sub(r'\*\*(.+?)\*\*', r'<b>\1</b>', s)
    s = re.sub(r'(?<!\*)\*([^*]+?)\*(?!\*)', r'<i>\1</i>', s)
    s = re.sub(r'\[([^\]]+)\]\(([^)]+)\)', lambda m: "<a href='%s'>%s</a>" % (m.group(2), m.group(1)), s)
    return s

def parse(path):
    raw = open(path, encoding='utf-8').read()
    assert raw.startswith('---')
    fm, body = raw.split('\n---\n', 1)
    meta = {}
    for line in fm.splitlines()[1:]:
        if ':' in line:
            k, v = line.split(':', 1)
            meta[k.strip()] = v.strip()
    lines = body.splitlines()
    blocks, faq, refs = [], [], []
    dek = None
    mode = None
    i = 0
    para = []
    def flush():
        nonlocal para
        if para:
            blocks.append({'t': 'p', 'x': inline(' '.join(para))})
            para = []
    while i < len(lines):
        ln = lines[i].rstrip()
        s = ln.strip()
        if not s:
            flush(); i += 1; continue
        if s.startswith('# ') and not s.startswith('## '):
            i += 1; continue
        if s.startswith('## FAQ'):
            flush(); mode = 'faq'; i += 1; continue
        if s.startswith('## References'):
            flush(); mode = 'refs'; i += 1; continue
        if s.startswith('### '):
            flush(); blocks.append({'t': 'h3', 'x': inline(s[4:])}); i += 1; continue
        if s.startswith('## '):
            flush(); blocks.append({'t': 'h2', 'x': inline(s[3:])}); i += 1; continue
        if s.startswith('|'):
            flush()
            rows = []
            while i < len(lines) and lines[i].strip().startswith('|'):
                cells = [c.strip() for c in lines[i].strip().strip('|').split('|')]
                if not re.match(r'^[-: ]+$', ''.join(cells)):
                    rows.append([inline(c) for c in cells])
                i += 1
            blocks.append({'t': 'table', 'head': rows[0], 'rows': rows[1:]})
            continue
        if s.startswith('> '):
            flush()
            q = [s[2:]]
            i += 1
            while i < len(lines) and lines[i].strip().startswith('> '):
                q.append(lines[i].strip()[2:]); i += 1
            txt = ' '.join(q)
            if dek is None and not blocks:
                dek = inline(txt)
            else:
                blocks.append({'t': 'callout', 'title': '', 'x': inline(txt), 'kind': 'tip'})
            continue
        if re.match(r'^[-*] ', s):
            flush()
            items = []
            while i < len(lines) and re.match(r'^[-*] ', lines[i].strip()):
                items.append(inline(lines[i].strip()[2:])); i += 1
            blocks.append({'t': 'ul', 'items': items}); continue
        if re.match(r'^\d+\. ', s):
            flush()
            items = []
            while i < len(lines) and re.match(r'^\d+\. ', lines[i].strip()):
                items.append(inline(re.sub(r'^\d+\. ', '', lines[i].strip()))); i += 1
            if mode == 'refs':
                refs.extend(items)
            else:
                blocks.append({'t': 'ol', 'items': items})
            continue
        if mode == 'faq' and s.startswith('**') and s.endswith('**'):
            q = inline(s.strip('*'))
            i += 1
            ans = []
            while i < len(lines) and lines[i].strip() and not (lines[i].strip().startswith('**') and lines[i].strip().endswith('**')):
                ans.append(lines[i].strip()); i += 1
            faq.append([q, inline(' '.join(ans))])
            continue
        para.append(s); i += 1
    flush()
    return meta, dek, blocks, faq, refs

for path in sys.argv[1:]:
    meta, dek, blocks, faq, refs = parse(path)
    slug = meta['slug']
    out = 'content/articles/%s.json' % slug
    try:
        old = json.load(open(out, encoding='utf-8'))
    except FileNotFoundError:
        t = meta.get('title','').split('|')[0].strip()
        old = {'slug': slug, 'lang': meta.get('lang','ar'), 'kicker': t.split(':')[0][:60],
               'title': t, 'h1': meta.get('h1', t), 'desc': meta.get('desc',''), 'kw': meta.get('kw',''),
               'published': meta.get('published','2026-12-07T18:00:00+02:00'), 'publishedHuman': ('December 7, 2026' if meta.get('lang','ar')=='en' else '٧ ديسمبر ٢٠٢٦'),
               'cardTitle': t.split(':')[0][:40], 'cardNote': meta.get('desc','')[:70],
               'hero': {'src':'','og':'','alt':'','caption':''}, 'dek':'', 'blocks':[], 'faq':[], 'refs':[],
               'cta': {'text':'','href':'/en/quran-video-maker/','label':'Open the maker'}, 'related': []}
    old['title'] = meta.get('title', old['title'])
    old['h1'] = meta.get('h1', old['h1'])
    old['desc'] = meta.get('desc', old['desc'])
    old['kw'] = meta.get('kw', old['kw'])
    old['published'] = meta.get('published', old['published'])
    if dek: old['dek'] = dek
    if meta.get('hero'): old['hero']['src'] = meta['hero']
    if meta.get('og'): old['hero']['og'] = meta['og']
    if meta.get('hero_alt'): old['hero']['alt'] = meta['hero_alt']
    if meta.get('hero_caption'): old['hero']['caption'] = meta['hero_caption']
    if meta.get('related'): old['related'] = [x.strip() for x in meta['related'].split(',')]
    if meta.get('cta') and '->' in meta['cta']:
        t, h = meta['cta'].split('->')
        old['cta'] = {'text': t.strip(), 'href': h.strip(), 'label': old.get('cta', {}).get('label', 'افتح الصانع')}
    old['blocks'] = blocks
    old['faq'] = faq
    old['refs'] = refs
    json.dump(old, open(out, 'w', encoding='utf-8'), ensure_ascii=False, indent=2)
    words = len(re.sub(r'<[^>]+>', ' ', json.dumps(blocks, ensure_ascii=False) + ' '.join(q + ' ' + a for q, a in faq)).split())
    print(f'{slug}: blocks={len(blocks)} h2={sum(1 for b in blocks if b["t"]=="h2")} faq={len(faq)} refs={len(refs)} approx_words={words}')
