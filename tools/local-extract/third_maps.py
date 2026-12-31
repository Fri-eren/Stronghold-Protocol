import sys,json,subprocess
from pathlib import Path
root=Path(__file__).resolve().parents[2];sys.path.insert(0,str(root/'tools/local-extract'))
import aklz4,UnityPy
import scenes
from extract import material_info,dep_bundles
base=Path('E:/Hypergryph Launcher/games/Arknights Game/Arknights_Data/StreamingAssets/AB/Windows');hot=Path('E:/Hypergryph Launcher/games/Arknights Game/Arknights_Data/PersistentData/Bundles')
def save_fast(img,out,stem,sub,lossless=False):
    target=Path(out)/(stem+'.webp');img.save(target,'WEBP',quality=95,lossless=lossless,method=0,exact=True)
    return {'path':f'/assets/local/{sub}/{stem}.webp','w':img.width,'h':img.height,'webp':'lossless' if lossless else 'lossy'}
scenes.save_image=save_fast
if not (root/'.cache/third-map-cab-index.json').is_file():subprocess.check_call([sys.executable,str(root/'tools/local-extract/map_assets_index.py')])
groups={};shaders=dep_bundles(base,{'Material'});cab_index=json.loads((root/'.cache/third-map-cab-index.json').read_text())
for num in [1,2,3,4,5,6,7,8,9,10,11,12]:
    for variant in [1,2,3]:
        stage=f'act3autochess_m{num:02}_sub_{variant:02}';sid='level_'+stage
        # the client appends a content hash to the bundle name (level_act3autochess_m01_sub_01.9c1249.ab): take whichever
        # .ab sits in the scene's own directory, so a hot update that renames it needs no code change here
        scene_dir=hot/f'battle/prefabs/levelprefabs/activities/act3autochess/level_act3autochess_m{num:02}/{sid}'
        cands=sorted(scene_dir.glob('*.ab'))
        if not cands:
            # the art pack is fetched on demand (hot_update_list pid lpack_lart2): a build that never opened the map has
            # no mesh bundle yet. Skip it with a warning so the export of the other arenas still completes.
            print('SKIP', stage, '- prefab bundle not downloaded (', scene_dir, ')', flush=True)
            continue
        source=cands[0]

        probe=UnityPy.load(str(source));pending=[e.path.split('/')[-1].lower() for e in next(iter(probe.objects)).assets_file.externals];resolved=set();deps=[]
        while pending:
            cab=pending.pop();p=cab_index.get(cab)
            if not p or p in resolved:continue
            resolved.add(p);deps.append(p);dep=UnityPy.load(p)
            for obj in dep.objects:
                pending.extend(e.path.split('/')[-1].lower() for e in obj.assets_file.externals);break
        print('DEPENDENCIES',stage,len(deps),flush=True)
        scenes.export_scene(stage,deps,source,base,root/'public/assets/local',groups,print,material_info,shaders)
        (root/'.cache/third-map-scene-groups.json').write_text(json.dumps(groups),encoding='utf-8')
print('EXPORTED',len([g for g in groups if g.startswith('scene/act3')]))
