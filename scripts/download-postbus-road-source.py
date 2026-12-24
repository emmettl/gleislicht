"""Bounded streaming download of a regional OSM extract, with a source receipt."""
import argparse
import hashlib
from datetime import datetime
import json
import re
import os
from pathlib import Path
import shutil
import time
import urllib.request


USER_AGENT = 'Gleislicht-road-refresh/1.0 (+https://github.com/emmettl/gleislicht)'


def dated_source_url(url):
    if not url.endswith('-latest.osm.pbf'):
        return url
    prefix = url[:-len('-latest.osm.pbf')]
    request = urllib.request.Request(prefix + '-updates/state.txt', headers={'User-Agent': USER_AGENT})
    with urllib.request.urlopen(request, timeout=60) as response:
        state = response.read(4097)
    if len(state) > 4096:
        raise ValueError('Oversized road source state')
    match = re.search(rb'^timestamp=(\d{4}-\d{2}-\d{2})T', state, re.MULTILINE)
    if not match:
        raise ValueError('Missing road source timestamp')
    date = datetime.strptime(match[1].decode(), '%Y-%m-%d').strftime('%y%m%d')
    return prefix + '-' + date + '.osm.pbf'


def download(url, output, max_bytes=3 * 1024**3, attempts=3, timeout=600):
    target = Path(output)
    partial = target.with_name(target.name + '.part')
    for attempt in range(attempts):
        started = time.monotonic()
        try:
            request = urllib.request.Request(dated_source_url(url), headers={'User-Agent': USER_AGENT})
            with urllib.request.urlopen(request, timeout=60) as response:
                expected = response.headers.get('Content-Length')
                if expected is not None and int(expected) > max_bytes:
                    raise ValueError('Road extract exceeds byte limit')
                digest = hashlib.sha256()
                size = 0
                with partial.open('wb') as file:
                    while chunk := response.read(1024 * 1024):
                        size += len(chunk)
                        if size > max_bytes:
                            raise ValueError('Road extract exceeds byte limit')
                        if time.monotonic() - started > timeout:
                            raise TimeoutError('Road extract download timed out')
                        digest.update(chunk)
                        file.write(chunk)
                if not size or (expected is not None and size != int(expected)):
                    raise ValueError('Incomplete road extract')
                receipt = {'url': url, 'resolvedUrl': response.geturl(), 'bytes': size,
                           'sha256': digest.hexdigest(), 'lastModified': response.headers.get('Last-Modified')}
            partial.replace(target)
            return receipt
        except Exception:
            partial.unlink(missing_ok=True)
            if attempt == attempts - 1:
                raise
            time.sleep(30 * 2 ** attempt)
    raise AssertionError('Unreachable')


def kept_extract(path, receipt_path):
    """Return the receipt of an intact kept extract, or None."""
    try:
        receipt = json.loads(receipt_path.read_text())
        if path.stat().st_size != receipt['bytes']:
            return None
        with path.open('rb') as file:
            return receipt if hashlib.file_digest(file, 'sha256').hexdigest() == receipt['sha256'] else None
    except (OSError, ValueError, KeyError, TypeError):
        return None


def cached_download(url, output, cache, max_age_days=30, attempts=3):
    """Reuse a kept extract for a month. Roads change slowly, and an older extract beats none when the source is down."""
    directory = Path(cache)
    directory.mkdir(parents=True, exist_ok=True)
    path = directory / (re.sub(r'[^a-z0-9]+', '-', url.lower().split('://', 1)[-1]).strip('-') + '.pbf')
    receipt_path = path.with_suffix('.json')
    receipt = kept_extract(path, receipt_path)
    if receipt is None or time.time() - receipt['retrievedAt'] > max_age_days * 86400:
        try:
            fresh = {**download(url, path, attempts=attempts), 'retrievedAt': int(time.time())}
            receipt_path.write_text(json.dumps(fresh))
            receipt = fresh
        except Exception:
            if receipt is None:
                raise
    if output is None:
        return receipt
    target = Path(output)
    target.unlink(missing_ok=True)
    try:
        os.link(path, target)
    except OSError:
        shutil.copyfile(path, target)
    return receipt


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('url')
    parser.add_argument('output', nargs='?', help='May be left out with --cache, to only keep the extract')
    parser.add_argument('--cache', help='Directory that keeps extracts between runs')
    parser.add_argument('--attempts', type=int, default=3)
    args = parser.parse_args()
    if not args.output and not args.cache:
        parser.error('Give an output path, a --cache directory, or both')
    receipt = (cached_download(args.url, args.output, args.cache, attempts=args.attempts) if args.cache
               else download(args.url, args.output, attempts=args.attempts))
    print(json.dumps(receipt))
