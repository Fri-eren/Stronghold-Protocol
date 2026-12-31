"""Extract the skill and module icons for the five local Regulation DIY operators."""
import argparse
import json
import re
from pathlib import Path

from extract import ROOT, export_bundle


def extract_fever_music(bundles):
    import aklz4  # noqa: F401 (register the local client decoder)
    import UnityPy

    group = {}
    folder = bundles / 'audio/sound_beta_2/music/character'
    sub = 'audio/bgm/fever'
    destination = ROOT / 'public/assets' / sub
    for version in ('mid', 'full'):
        name = f'm_bat_avemujica_{version}'
        for bundle in sorted(folder.glob(f'{name}.*.ab')):
            clips = [ref.read() for ref in UnityPy.load(str(bundle)).objects if ref.type.name == 'AudioClip']
            clip = next((clip for clip in clips if clip.m_Name == name), None)
            sample = clip.samples.get(f'{name}.wav') if clip else None
            if not sample or not sample.startswith(b'RIFF'):
                continue
            destination.mkdir(parents=True, exist_ok=True)
            (destination / f'{name}.wav').write_bytes(sample)
            group[name] = {'path': f'/assets/{sub}/{name}.wav', 'kind': 'AudioClip'}
            print(f'{bundle.name}: {name} ({clip.m_Length:.2f} s)')
            break
        if name not in group:
            raise SystemExit(f'Fever music not found: {name}')
    return group


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('bundles', type=Path, help='Local AssetBundle root')
    args = parser.parse_args()
    prepared = json.loads((ROOT.parent / '_diy-prep/raw_numbers.json').read_text(encoding='utf-8'))['chars']
    forms = [entry['forms']['E2-60-M3'] for entry in prepared.values()]
    jobs = (
        ('skill_icons_*.ab', 'diy/skill', {'skill_icon_' + s['iconId'] for f in forms for s in f['skills']}),
        ('ui_equip_small_img_hub_*.ab', 'diy/module', {m['icon'] for f in forms for m in f['modules']}),
    )
    groups = {}
    for glob, group, names in jobs:
        keep = '^(?:' + '|'.join(map(re.escape, sorted(names))) + ')$'
        paths = sorted((args.bundles / 'spritepack').glob(glob))
        for path in paths:
            export_bundle(args.bundles, (path.relative_to(args.bundles), group, ('Sprite',), keep),
                          ROOT / 'public/assets/local', groups, print)
            if names <= groups.get(group, {}).keys():
                break
        if missing := names - groups.get(group, {}).keys():
            raise SystemExit(f'{group}: missing {", ".join(sorted(missing))}')
    groups['audio/bgm/fever'] = extract_fever_music(args.bundles)
    file = ROOT / 'data/local-assets.json'
    doc = json.loads(file.read_text(encoding='utf-8'))
    for group, entries in groups.items():
        doc['groups'].setdefault(group, {}).update(entries)
    doc['count'] = sum(map(len, doc['groups'].values()))
    file.write_text(json.dumps(doc, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')


if __name__ == '__main__':
    main()
