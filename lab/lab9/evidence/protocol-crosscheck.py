import json
import os
import socket
import subprocess
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path

root = Path(__file__).resolve().parents[3]
with tempfile.TemporaryDirectory(prefix='travel-lab9-check-') as directory:
    db_path = str(Path(directory) / 'trips.sqlite')
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0))
        port = sock.getsockname()[1]
    base = f'http://127.0.0.1:{port}/api/v1'
    env = {**os.environ, 'PORT': str(port), 'SQLITE_PATH': db_path}

    def start():
        process = subprocess.Popen(['node', '--no-warnings', '--experimental-strip-types', 'server/start.mjs'], cwd=root, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
        for _ in range(60):
            try:
                request('GET', '/trips')
                return process
            except urllib.error.URLError:
                time.sleep(0.05)
        raise RuntimeError('Сервер не запустился')

    def request(method, path, body=None, cookie=None):
        headers = {'Content-Type': 'application/json'}
        if cookie:
            headers['Cookie'] = cookie
        data = json.dumps(body).encode() if body is not None else None
        req = urllib.request.Request(base + path, data=data, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=4) as response:
                return response.status, json.loads(response.read()), response.headers.get('Set-Cookie')
        except urllib.error.HTTPError as error:
            return error.code, json.loads(error.read()), error.headers.get('Set-Cookie')

    def stop(process):
        process.terminate()
        process.wait(timeout=5)
        if process.stderr:
            process.stderr.close()

    process = start()
    try:
        status, trip, header = request('POST', '/trips', {'name': 'альбина', 'startDate': '2026-11-07', 'endDate': '2026-11-09'})
        assert status == 201
        cookie = header.split(';')[0]
        trip_id = trip['id']
        status, result, _ = request('POST', f'/trips/{trip_id}/visits', {'date': '2026-11-08', 'place': {'name': 'альбина'}}, cookie)
        assert status == 201
        place_id = result['place']['id']
        status, result2, _ = request('POST', f'/trips/{trip_id}/visits', {'date': '2026-11-08', 'placeId': place_id}, cookie)
        assert status == 201 and result2['visit']['position'] == 2
        status, detail, _ = request('GET', f'/trips/{trip_id}', cookie=cookie)
        assert status == 200 and len(detail['days'][1]['visits']) == 2
        status, _, _ = request('GET', f'/trips/{trip_id}/places')
        assert status == 404
        print('5/5: trip, new place, reuse place, day projection, session isolation')
    finally:
        stop(process)

    process = start()
    try:
        status, places, _ = request('GET', f'/trips/{trip_id}/places', cookie=cookie)
        assert status == 200 and len(places['places']) == 1
        status, detail, _ = request('GET', f'/trips/{trip_id}', cookie=cookie)
        assert status == 200 and len(detail['days'][1]['visits']) == 2
        print('2/2: persisted place and two visits after process restart')
    finally:
        stop(process)
