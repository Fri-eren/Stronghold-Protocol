import sys,json,gc
from pathlib import Path
root=Path(__file__).resolve().parents[2];sys.path.insert(0,str(root/'tools/local-extract'));import aklz4,UnityPy
index={};base=Path('E:/Hypergryph Launcher/games/Arknights Game/Arknights_Data');paths={}
for tail in ['StreamingAssets/AB/Windows','PersistentData/Bundles']:
 ab=base/tail
 for p in (ab/'arts/maps').rglob('*.ab'):paths[str(p.relative_to(ab))]=p
for i,p in enumerate(paths.values()):
 try:
  env=UnityPy.load(str(p))
  for cab in env.cabs:index[cab.lower()]=str(p)
 except Exception as e:print('FAIL',p,e)
 if i%50==0:print('indexed',i,flush=True);gc.collect()
(root/'.cache/third-map-cab-index.json').write_text(json.dumps(index),encoding='utf-8');print('done',len(paths),len(index))
