import json
import os
import re
import socket
import subprocess
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[2]
HTML = (ROOT / 'web/index.html').read_text(encoding='utf-8')
STYLE = (ROOT / 'web/style.css').read_text(encoding='utf-8')
SCRIPT = (ROOT / 'web/app.js').read_text(encoding='utf-8')


def unused_port():
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', 0))
        return sock.getsockname()[1]


def start_server(directory, port):
    env = dict(os.environ, PORT=str(port), SQLITE_PATH=str(directory / 'trips.sqlite'))
    proc = subprocess.Popen(['node', '--experimental-strip-types', 'server/start.mjs'], cwd=ROOT, env=env,
                            stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    for _ in range(100):
        try:
            urllib.request.urlopen(f'http://127.0.0.1:{port}/', timeout=1).close()
            return proc
        except Exception:
            if proc.poll() is not None:
                raise RuntimeError(f'Server exited with {proc.returncode}')
            time.sleep(.1)
    raise RuntimeError('Server did not start')


def mount_ui(page, client):
    page.expose_function('httpBridge', client)
    html = re.sub(r'<link rel="stylesheet"[^>]*>', '', HTML)
    html = re.sub(r'<script src="/app.js" defer></script>', '', html)
    page.set_content(html)
    page.add_style_tag(content=STYLE)
    page.evaluate('''window.fetch = async (path, options = {}) => {
      const answer = await window.httpBridge(path, options.method || 'GET', options.body || null);
      return new Response(answer.status === 204 ? null : answer.body, { status: answer.status, headers: { 'content-type': 'application/json' } });
    }''')
    page.add_script_tag(content=SCRIPT)


def exercise_ui(page, client):
    mount_ui(page, client)
    expect(page.get_by_text('Пока нет поездок')).to_be_visible()
    page.get_by_role('button', name='Новая поездка').first.click()
    page.get_by_label('Название поездки (обязательно)').fill('Выходные в Казани')
    page.get_by_label('Направление (необязательно)').fill('Казань')
    page.get_by_label('Дата начала').fill('2026-11-07')
    page.get_by_label('Дата окончания').fill('2026-11-09')
    page.get_by_role('button', name='Создать поездку').click()
    expect(page.get_by_role('heading', name='Выходные в Казани')).to_be_visible()
    expect(page.locator('.day-button')).to_have_count(3)
    page.get_by_role('button', name='Добавить место').first.click()
    page.get_by_label('Название места (обязательно)').fill('Казанский кремль')
    page.get_by_label('Адрес (необязательно)').fill('Казань, Кремлёвская улица, 2')
    page.get_by_role('button', name='Добавить посещение').click()
    expect(page.locator('.visit-item')).to_have_count(1)
    page.get_by_role('button', name='Добавить место').click()
    page.get_by_label('Название места (обязательно)').fill('Улица Баумана')
    page.get_by_role('button', name='Добавить посещение').click()
    expect(page.locator('.visit-item')).to_have_count(2)
    page.get_by_role('button', name='Выше: Улица Баумана').click()
    expect(page.locator('.visit-item h3').first).to_have_text('Улица Баумана')
    page.get_by_role('button', name='Добавить место').click()
    page.get_by_label('Выбрать существующее').check()
    page.get_by_label('Сохранённое место').select_option(label='Казанский кремль · Казань, Кремлёвская улица, 2')
    page.get_by_role('button', name='Добавить посещение').click()
    expect(page.locator('.visit-item')).to_have_count(3)
    page.once('dialog', lambda dialog: dialog.accept())
    page.get_by_role('button', name='Удалить посещение: Казанский кремль').last.click()
    expect(page.locator('.visit-item')).to_have_count(2)
    page.get_by_role('button', name='8 нояб.').click()
    expect(page.get_by_text('Пока нет мест на этот день')).to_be_visible()
    page.get_by_role('button', name='9 нояб.').click()
    page.get_by_role('button', name='Добавить место').first.click()
    page.get_by_label('Название места (обязательно)').fill('Центр семьи Казан')
    page.get_by_role('button', name='Добавить посещение').click()
    expect(page.locator('.visit-item')).to_have_count(1)
    page.get_by_role('button', name='Редактировать поездку').click()
    page.get_by_label('Дата окончания').fill('2026-11-08')
    page.get_by_role('button', name='Сохранить изменения').click()
    expect(page.get_by_text('Перенесите или удалите их перед изменением дат', exact=False)).to_be_visible()
    expect(page.get_by_text('Центр семьи Казан')).to_be_visible()
    page.get_by_role('button', name='Отмена').click()
    expect(page.locator('.day-button')).to_have_count(3)
    page.get_by_role('button', name='Все поездки').click()
    expect(page.get_by_role('button', name='Открыть план', exact=False)).to_have_count(1)
    page.get_by_role('button', name='Открыть план', exact=False).click()
    expect(page.get_by_role('heading', name='Выходные в Казани')).to_be_visible()
    page.get_by_role('button', name='7 нояб.').click()
    expect(page.locator('.visit-item')).to_have_count(2)
    return 'С-1–С-4: создание, выбор места, порядок, удаление, конфликт, повторное открытие: OK'


def main():
    evidence = ROOT / 'lab/lab10/evidence'
    evidence.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='travel-ui-') as name:
        directory = Path(name)
        port = unused_port()
        proc = start_server(directory, port)
        cookie = None

        def client(path, method, body):
            nonlocal cookie
            if not path:
                return {'status': 200, 'body': '{}'}
            headers = {'content-type': 'application/json'}
            if cookie:
                headers['cookie'] = cookie
            request = urllib.request.Request(f'http://127.0.0.1:{port}{path}', method=method, headers=headers,
                                             data=body.encode('utf-8') if body is not None else None)
            try:
                response = urllib.request.urlopen(request, timeout=5)
            except urllib.error.HTTPError as error:
                response = error
            with response:
                received_cookie = response.headers.get('set-cookie')
                if received_cookie:
                    cookie = received_cookie.split(';')[0]
                return {'status': response.status, 'body': response.read().decode('utf-8')}

        try:
            with sync_playwright() as playwright:
                executable = os.environ.get('CHROMIUM_PATH')
                if executable is None and Path('/usr/bin/chromium').exists():
                    executable = '/usr/bin/chromium'
                settings = {'headless': True, 'args': ['--no-sandbox']}
                if executable:
                    settings['executable_path'] = executable
                browser = playwright.chromium.launch(**settings)
                page = browser.new_page(viewport={'width': 1440, 'height': 900}, locale='ru-RU')
                errors = []
                page.on('pageerror', lambda error: errors.append(str(error)))
                print(exercise_ui(page, client))
                fresh = browser.new_page(viewport={'width': 390, 'height': 844}, locale='ru-RU')
                mount_ui(fresh, client)
                expect(fresh.get_by_role('button', name='Открыть план', exact=False)).to_have_count(1)
                fresh.get_by_role('button', name='Открыть план', exact=False).click()
                fresh.get_by_role('button', name='7 нояб.').click()
                expect(fresh.locator('.visit-item')).to_have_count(2)
                print('Повторное открытие в новом документе с той же сессией: OK')
                fresh.close()
                page.screenshot(path=str(evidence / 'demo-desktop.png'), full_page=True)
                for width in [320, 390, 1440]:
                    page.set_viewport_size({'width': width, 'height': 900})
                    page.wait_for_timeout(100)
                    scroll = page.evaluate('document.documentElement.scrollWidth')
                    print(f'Viewport {width}px: scrollWidth={scroll}px')
                    assert scroll <= width, f'Horizontal overflow at {width}px'
                    if width == 390:
                        page.screenshot(path=str(evidence / 'demo-mobile.png'), full_page=True)
                assert not errors, errors
                print('Browser JS errors: 0')
                browser.close()
        finally:
            proc.terminate()
            proc.wait(timeout=5)


if __name__ == '__main__':
    main()
