"""Restore split alpha textures on locally cropped operator portraits, preserving crop coordinates.

Usage: python repair_portrait_alpha.py --bundles <chararts> --crops <crops.json>
       --output <public/assets/char/portrait> --backup <backup-directory>
Requires the local extraction dependencies (UnityPy and Pillow). No downloads.
"""
import argparse
import json
import shutil
from pathlib import Path

import aklz4  # noqa: F401 — registers the game's bundle decompressor
import UnityPy
from PIL import Image


def restore(bundles, crops, output, backup):
    repaired = []
    for cid, variants in crops.items():
        bundle = next((root / (cid + '.ab') for root in bundles if (root / (cid + '.ab')).is_file()), None)
        if bundle is None:
            raise FileNotFoundError(cid + '.ab')
        wanted = {cid + suffix for suffix in variants}
        textures = {}
        for obj in UnityPy.load(str(bundle)).objects:
            if obj.type.name != 'Texture2D':
                continue
            tex = obj.read()
            if tex.m_Name in wanted or tex.m_Name.removesuffix('[alpha]') in wanted:
                textures[tex.m_Name] = tex.image
        for suffix, crop in variants.items():
            stem = cid + suffix
            target = output / (stem + '.png')
            if not target.is_file():
                continue
            rgb, alpha = textures.get(stem), textures.get(stem + '[alpha]')
            if rgb is None:
                raise ValueError('Missing colour texture: ' + stem)
            art = rgb.convert('RGBA')
            if alpha is not None:
                art.putalpha(alpha.convert('L').resize(art.size))
            width, height = art.size
            w = int(crop['w'] * width)
            h = w * 2
            x = max(0, min(width - w, int(crop['x'] * width)))
            y = max(0, min(height - h, int(crop['y'] * height)))
            with Image.open(target) as old:
                result = art.crop((x, y, x + w, y + h)).resize(old.size, Image.Resampling.LANCZOS)
                if result.tobytes() == old.convert('RGBA').tobytes():
                    continue
            backup.mkdir(parents=True, exist_ok=True)
            saved = backup / target.name
            if not saved.exists():
                shutil.copy2(target, saved)
            result.save(target)
            repaired.append(stem)
    return repaired


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--bundles', type=Path, nargs='+', required=True)
    parser.add_argument('--crops', type=Path, required=True)
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--backup', type=Path, required=True)
    args = parser.parse_args()
    with args.crops.open(encoding='utf-8') as stream:
        changed = restore(args.bundles, json.load(stream), args.output, args.backup)
    print(json.dumps({'repaired': len(changed), 'portraits': changed}, ensure_ascii=False))
