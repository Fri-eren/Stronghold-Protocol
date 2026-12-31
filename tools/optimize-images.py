#!/usr/bin/env python3
"""Write WebP copies of the raster art beside the PNGs (the server serves them to clients that accept image/webp).

What it is for: the 干员调配 / shop / settlement screens draw hundreds of operator pictures — avatars (180x180, average
58 KB) and half-body portraits (180x360, average 122 KB; a full roster is tens of MB). WebP at quality 82 is roughly
60-80 % smaller than the PNG for the same pixels (this repository's own local extraction: 89 pairs, 69.7 MB -> 22.4 MB,
68 %), and every browser the game supports decodes it natively. server/http/files.js serves <file>.webp instead of
<file>.png to a client whose Accept lists image/webp (the same URL, Vary: Accept, its own ETag); the asset manifest, the
CDN and the client stay unchanged, and deleting the .webp files goes back to PNG.

Usage:
  python3 tools/optimize-images.py                 # public/assets/char/avatar and char/portrait
  python3 tools/optimize-images.py --check         # encode in memory, report the savings, write nothing
  python3 tools/optimize-images.py --all           # every PNG under public/assets (also items, skills, UI, scenes)
  python3 tools/optimize-images.py --root <dir> --quality 80 --jobs 8 --force --prune
  npm run optimize:images                          # the default directories

Writes <file>.png.webp next to each <file>.png. A copy that exists and is newer than its PNG is kept (--force rewrites
it); a copy that would not be smaller is not written. An orphaned <file>.png.webp whose PNG is gone is reported (and
removed with --prune). Requires Pillow with WebP support — the local-extract dependency
(tools/local-extract/requirements.txt):  python -m pip install -r tools/local-extract/requirements.txt
"""
from __future__ import annotations

import argparse
import io
import os
import sys
import time
from concurrent.futures import ThreadPoolExecutor

DEFAULT_DIRS = (
    'char/avatar', 'char/portrait',
    # the interface art: first screens, loading/entry backdrops, the official autochess sprites, item/skill icons
    'ui', 'ui-share-20261112',
    'enemy', 'skill', 'item', 'band', 'token', 'prof', 'module', 'bond',
)


def python_has_webp():
    try:
        from PIL import Image, features
        return bool(features.check('webp')), Image
    except Exception:
        return False, None


def png_files(root, only):
    out = []
    for rel in only:
        base = os.path.join(root, rel)
        if not os.path.isdir(base):
            continue
        for dirpath, _dirnames, filenames in os.walk(base):
            for name in sorted(filenames):
                if name.lower().endswith('.png'):
                    out.append(os.path.join(dirpath, name))
    return out


def webp_path(src):
    return src + '.webp'


def fresh(dst, src_stat, force):
    if force or not os.path.exists(dst):
        return False
    try:
        d = os.stat(dst)
    except OSError:
        return False
    return d.st_size > 0 and d.st_mtime >= src_stat.st_mtime


def convert_one(src, quality, force, check, Image):
    """(status, before, after) — status: converted | would | fresh | no-gain | failed."""
    dst = webp_path(src)
    try:
        st = os.stat(src)
    except OSError as err:
        return ('failed', 0, 0, str(err))
    if fresh(dst, st, force):
        try:
            return ('fresh', st.st_size, os.stat(dst).st_size, None)
        except OSError:
            pass
    try:
        with Image.open(src) as im:
            im.load()
            alpha = im.mode in ('RGBA', 'LA') or (im.mode == 'P' and 'transparency' in im.info)
            im = im.convert('RGBA' if alpha else 'RGB')
            buf = io.BytesIO()
            im.save(buf, 'WEBP', quality=quality, method=4)
        data = buf.getvalue()
    except Exception as err:  # a corrupt file must not stop the pass
        return ('failed', st.st_size, 0, str(err))
    if len(data) >= st.st_size:
        return ('no-gain', st.st_size, len(data), None)
    if check:
        return ('would', st.st_size, len(data), None)
    tmp = dst + '.tmp'
    try:
        with open(tmp, 'wb') as handle:
            handle.write(data)
        os.replace(tmp, dst)
    except OSError as err:
        try:
            os.unlink(tmp)
        except OSError:
            pass
        return ('failed', st.st_size, 0, str(err))
    return ('converted', st.st_size, len(data), None)


def prune(root, only):
    removed = []
    for rel in only:
        base = os.path.join(root, rel)
        if not os.path.isdir(base):
            continue
        for dirpath, _dirnames, filenames in os.walk(base):
            for name in filenames:
                if not name.lower().endswith('.png.webp'):
                    continue
                dst = os.path.join(dirpath, name)
                if os.path.exists(dst[:-len('.webp')]):
                    continue
                try:
                    size = os.stat(dst).st_size
                    os.unlink(dst)
                    removed.append((dst, size))
                except OSError:
                    pass
    return removed


def human(n):
    return '%.1f MB' % (n / 1024.0 / 1024.0)


def main(argv=None):
    parser = argparse.ArgumentParser(description='Write WebP copies of the PNG art (server/http/files.js serves them).')
    parser.add_argument('--root', default=os.path.join('public', 'assets'), help='art root (default public/assets)')
    parser.add_argument('--all', action='store_true', help='every PNG under the root, not just the operator pictures')
    parser.add_argument('--only', default=None, help='comma-separated subdirectories of the root (default: the operator portraits and the interface art, see DEFAULT_DIRS)')
    parser.add_argument('--quality', type=int, default=82, help='WebP quality 0-100 (default 82)')
    parser.add_argument('--jobs', type=int, default=0, help='threads (default: CPU count)')
    parser.add_argument('--check', action='store_true', help='report the savings, write nothing')
    parser.add_argument('--force', action='store_true', help='rewrite copies that are already fresh')
    parser.add_argument('--prune', action='store_true', help='delete .png.webp copies whose PNG is gone')
    parser.add_argument('--verbose', action='store_true', help='one line per converted file')
    args = parser.parse_args(argv)

    ok, Image = python_has_webp()
    if not ok:
        print('Pillow with WebP support is required: python -m pip install -r tools/local-extract/requirements.txt', file=sys.stderr)
        return 1
    root = os.path.abspath(args.root)
    if not os.path.isdir(root):
        print('art root not found: %s' % root, file=sys.stderr)
        return 1
    if args.all:
        only = ['']
    elif args.only:
        only = [part.strip() for part in args.only.split(',') if part.strip()]
    else:
        only = list(DEFAULT_DIRS)
    if args.prune:
        removed = prune(root, only)
        for path, size in removed:
            print('pruned %s (%s)' % (os.path.relpath(path, root), human(size)))
    files = png_files(root, only)
    if not files:
        print('no PNG under %s' % ', '.join(only), file=sys.stderr)
        return 1
    jobs = args.jobs if args.jobs > 0 else (os.cpu_count() or 4)
    started = time.time()
    counts = {}
    before = after = 0
    problems = []
    with ThreadPoolExecutor(max_workers=jobs) as pool:
        futures = [pool.submit(convert_one, src, args.quality, args.force, args.check, Image) for src in files]
        for src, future in zip(files, futures):
            status, b, a, err = future.result()
            counts[status] = counts.get(status, 0) + 1
            before += b
            after += a if status in ('converted', 'would', 'fresh') else b
            if status in ('converted', 'would') and args.verbose:
                saved = 100.0 * (1 - a / b) if b else 0
                print('%-9s %s  %s -> %s (%.0f%%)' % (status, os.path.relpath(src, root), human(b), human(a), saved))
            if status == 'failed':
                problems.append('%s: %s' % (os.path.relpath(src, root), err))
    elapsed = time.time() - started
    written = counts.get('converted', 0)
    label = 'would convert' if args.check else 'converted'
    print('%s %d of %d file(s); %s -> %s (%.0f%% smaller) in %.1fs (%d fresh, %d no gain)'
          % (label, counts.get('would', 0) + written, len(files), human(before), human(after),
             100.0 * (1 - after / before) if before else 0, elapsed, counts.get('fresh', 0), counts.get('no-gain', 0)))
    if problems:
        print('%d file(s) could not be converted:' % len(problems), file=sys.stderr)
        for line in problems[:20]:
            print('  ' + line, file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
