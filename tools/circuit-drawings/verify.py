"""Check generated circuit books and optionally render every PDF page for review.

Usage: python tools/circuit-drawings/verify.py [--render] [--data <docs/electrical/circuit-data.json> ...]
Set PDFTOPPM to override the Windows bundled renderer path.
"""
from pathlib import Path
import argparse
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
import os
import re
import subprocess
import xml.etree.ElementTree as ET
from pypdf import PdfReader
from render import ROOT, W, H, width, load
import chain_sheets

NS={'s':'http://www.w3.org/2000/svg'}
POPPLER=os.environ.get('PDFTOPPM',str(Path.home()/'.cache/codex-runtimes/codex-primary-runtime/dependencies/native/poppler/Library/bin/pdftoppm.exe'))
OUT=ROOT/'TEMP/circuit-review/P02'


def crossings(svg):
    """線或框邊穿過文字的地方（內容區）。後來畫的白底框會蓋掉先畫的線，被蓋住的不算。"""
    els=list(ET.parse(svg).getroot().find('s:g',NS));segs=[];boxes=[];texts=[];found=[]
    for k,e in enumerate(els):
        tag=e.tag.split('}')[1];num=lambda *names:[float(e.attrib[n]) for n in names]
        if tag=='line':segs.append((k,*num('x1','y1','x2','y2')))
        elif tag=='rect':
            x,y,w,h=num('x','y','width','height');boxes.append((k,x,y,x+w,y+h))
            segs+=[(k,x,y,x+w,y),(k,x,y+h,x+w,y+h),(k,x,y,x,y+h),(k,x+w,y,x+w,y+h)]
        elif tag=='text' and (e.text or '').strip():
            x,y,s=num('x','y','font-size');texts.append((k,e.text,x+.5,y-s*.72,x+width(e.text,s)-.5,y+s*.08))
    for kt,value,x0,y0,x1,y1 in texts:
        for ks,ax,ay,bx,by in segs:
            if any(ks<kb<kt and b0<=x0 and x1<=b2 and b1<=y0 and y1<=b3 for kb,b0,b1,b2,b3 in boxes):continue
            t0,t1,dx,dy=0,1,bx-ax,by-ay
            for p,q in [(-dx,ax-x0),(dx,x1-ax),(-dy,ay-y0),(dy,y1-ay)]:
                if p<0:t0=max(t0,q/p)
                elif p>0:t1=min(t1,q/p)
                elif q<0:t0=2
            if t0<t1:found.append({'page':svg.name,'text':value});break
    return found


def check(datafile):
    d,lost=load(datafile);folder=datafile.parent
    pdf=folder.parent/'circuit-diagrams.pdf';pages=PdfReader(pdf).pages
    errors=[];overlaps=[];texts=[];titles=[]
    svgfiles=sorted((f for f in folder.glob('E*.svg') if re.fullmatch(r'E\d{2,}',f.stem)),key=lambda f:int(f.stem[1:]))
    if lost:errors.append('Font has no glyph for '+''.join(lost))
    if len(pages)!=len(svgfiles):errors.append('PDF/SVG page counts differ')
    for i,(page,svg) in enumerate(zip(pages,svgfiles)):
        if abs(float(page.mediabox.width)-W)>.1 or abs(float(page.mediabox.height)-H)>.1:errors.append('Not A3 landscape')
        text=page.extract_text();texts.append(text)
        if str(d.get('revision','P02')) not in text or 'TESTCODE' not in text:errors.append('Missing title block')
        root=ET.parse(svg).getroot();items=[];titles.append(root.findtext('s:title','',NS).removeprefix(d['title']+' / '))
        for group,sy,dy in [(root,1,0),(root.find('s:g',NS),.94,-39)]:
            for t in group.findall('s:text',NS):
                value=t.text or '';x=float(t.attrib['x']);size=float(t.attrib['font-size']);y=float(t.attrib['y'])*sy+dy
                bounds=(x,y-size*sy,x+width(value,size),y)
                if group is not root and bounds[3]>706:errors.append(f'{svg.name}: content touches footer: {value}')
                items.append((value,bounds))
        for a,(value,bounds) in enumerate(items):
            for other,b in items[a+1:]:
                dx=min(bounds[2],b[2])-max(bounds[0],b[0]);dy=min(bounds[3],b[3])-max(bounds[1],b[1])
                if dx>1 and dy>2:overlaps.append({'page':svg.name,'a':value,'b':other})
    # 太長的名稱與用途會換行：去掉空白再比對，換行不算漏畫
    flat=lambda s:re.sub(r'\s+','',str(s))
    raw,texts=texts,[flat(t) for t in texts];full='\n'.join(texts)
    # render.py 產生的資料用 components；杯體量測站另一版產生器（2026-09-29）用 devices，欄位 id／title 相同
    components=d.get('components',d.get('devices',[]))
    for p in components:
        if flat(p['id']) not in full or flat(p['title']) not in full:errors.append('Missing component '+p['id'])
    for p in d['axes']:
        # feedback: false 是沒有編碼器回授的馬達（變頻器開迴路），圖上不畫 W-E-
        if flat('W-M-'+p['id']) not in full or (p.get('feedback') is not False and flat('W-E-'+p['id']) not in full):errors.append('Missing axis wiring '+p['id'])
    for r in d['io']:
        if flat(r['wire']) not in full or flat(r['terminal']) not in full or flat(r['function']) not in full:errors.append('Missing IO '+r['signal'])
        count=sum(flat(r['wire']) in t for t in texts)
        if count<2:errors.append('IO missing drawing or schedule '+r['signal'])
    # 有上下游資料：電源、24 V 分路、安全功能、盤外元件都要畫在對應的頁
    if chain_sheets.has_chain(d):errors+=chain_sheets.missing(d,list(zip(titles,raw)))
    if len(d['io'])!=len({r['signal'] for r in d['io']}):errors.append('Duplicate IO signal')
    result=dict(project=d['project'],revision=d['revision'],pdf_pages=len(pages),svg_pages=len(svgfiles),components=len(components),axes=len(d['axes']),io_points=len(d['io']),pdf_sha256=hashlib.sha256(pdf.read_bytes()).hexdigest(),errors=errors,text_overlap_candidates=overlaps)
    # 有上下游資料的圖面內容長度變化大，另外查文字有沒有壓到線或框（舊站的固定版面不查，結果格式不變）
    if chain_sheets.has_chain(d):result['text_line_candidates']=[c for f in svgfiles for c in crossings(f)]
    (folder/'verification.json').write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    return d,pdf,result


def render(item):
    from PIL import Image,ImageDraw
    d,pdf,_=item;dest=OUT/d['code'];dest.mkdir(parents=True,exist_ok=True)
    subprocess.run([POPPLER,'-r','85','-png',str(pdf),str(dest/'page')],check=True,stdout=subprocess.DEVNULL,stderr=subprocess.PIPE)
    pages=sorted(dest.glob('page-*.png'))
    for start in range(0,len(pages),6):
        sheet=Image.new('RGB',(1500,1660),'#d7d7d7');draw=ImageDraw.Draw(sheet)
        for n,f in enumerate(pages[start:start+6]):
            im=Image.open(f);im.thumbnail((738,512));x=6+(n%2)*750;y=25+(n//2)*550
            sheet.paste(im,(x,y));draw.text((x,y-17),d['code']+' / '+f.stem,fill='black')
        sheet.save(OUT/(d['code']+'-contact-'+str(start//6+1)+'.png'))


def main():
    parser=argparse.ArgumentParser();parser.add_argument('--render',action='store_true');parser.add_argument('--data',action='append',default=[]);args=parser.parse_args()
    # --data：只檢查指定的資料檔（3D工作室的工作區專案）
    results=[check(p) for p in ([Path(f).resolve() for f in args.data] or sorted(ROOT.glob('project-site/*/docs/electrical/circuit-data.json')))]
    if not results:
        # docs/ 只留本機，新 clone 一定沒有；不能默默當成通過
        print('略過：沒有任何 project-site/*/docs/electrical/circuit-data.json（docs/ 只在本機）')
        raise SystemExit(3)
    if args.render:
        with ThreadPoolExecutor(max_workers=4) as pool:list(pool.map(render,results))
    for _,_,r in results:print(json.dumps(r,ensure_ascii=True))
    if any(r['errors'] or r['text_overlap_candidates'] or r.get('text_line_candidates') for _,_,r in results):raise SystemExit('Review checks failed')


if __name__=='__main__':main()
