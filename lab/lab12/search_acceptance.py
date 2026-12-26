"""Приёмочные тесты T-009 по требованиям, без опоры на будущую реализацию."""

import json
import os
import re
import unittest
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


ROOT = Path(__file__).resolve().parents[2]
WEB = ROOT / "web"
TRIPS = [
    {"id": "00000000-0000-4000-8000-000000000067", "name": "КАЗАНЬ на выходные", "destination": "Казань", "startDate": "2026-11-07", "endDate": "2026-11-09"},
    {"id": "00000000-0000-4000-8000-000000000068", "name": "Альбина в Москве", "destination": "Москва", "startDate": "2026-12-01", "endDate": "2026-12-04"},
    {"id": "00000000-0000-4000-8000-000000000069", "name": "Поездка в Казань", "destination": "Казань", "startDate": "2026-12-10", "endDate": "2026-12-12"},
]


FETCH_STUB = r"""
({trips, failList}) => {
  const data = {trips, failList, listRequests: 0};
  window.__testData = data;
  window.fetch = async (input, options = {}) => {
    const path = new URL(input, 'http://punktir.test').pathname;
    const method = options.method || 'GET';
    const reply = (status, body) => new Response(status === 204 ? null : JSON.stringify(body), {
      status, headers: {'content-type': 'application/json'}
    });
    if (path === '/api/v1/trips' && method === 'GET') {
      data.listRequests++;
      return data.failList
        ? reply(503, {error: {code: 'server_error', message: 'Временная ошибка'}})
        : reply(200, {trips: data.trips});
    }
    const match = /^\/api\/v1\/trips\/([0-9a-f-]{36})(?:\/(places))?$/.exec(path);
    if (match) {
      const trip = data.trips.find(item => item.id === match[1]);
      if (!trip) return reply(404, {error: {code: 'not_found', message: 'Не найдено'}});
      if (method === 'DELETE' && !match[2]) {
        data.trips.splice(data.trips.indexOf(trip), 1);
        return reply(204);
      }
      if (method === 'GET' && match[2] === 'places') return reply(200, {places: []});
      if (method === 'GET' && !match[2])
        return reply(200, {...trip, days: [{date: trip.startDate, visits: []}]});
    }
    return reply(404, {error: {code: 'not_found', message: 'Не найдено'}});
  };
}
"""


class SearchAcceptanceTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        expect.set_options(timeout=1200)
        cls.playwright = sync_playwright().start()
        executable = os.getenv("PLAYWRIGHT_CHROMIUM_PATH")
        options = {"headless": True}
        if executable:
            options["executable_path"] = executable
        elif Path("/usr/bin/chromium").exists():
            options["executable_path"] = "/usr/bin/chromium"
        cls.browser = cls.playwright.chromium.launch(**options)

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.playwright.stop()

    def setUp(self):
        self.trips = [dict(trip) for trip in TRIPS]
        self.fail_list = False
        self.context = self.browser.new_context(viewport={"width": 1440, "height": 900})
        self.page = self.context.new_page()
        self.page.set_default_timeout(1200)

    def tearDown(self):
        self.context.close()

    def visit(self, count=3):
        source = (WEB / "index.html").read_text(encoding="utf-8")
        source = source.replace('<script src="/app.js" defer></script>', '')
        source = source.replace('<link rel="stylesheet" href="/style.css">', '')
        self.page.set_content(source)
        self.page.add_style_tag(content=(WEB / "style.css").read_text(encoding="utf-8"))
        self.page.evaluate(FETCH_STUB, {"trips": self.trips, "failList": self.fail_list})
        self.page.add_script_tag(content=(WEB / "app.js").read_text(encoding="utf-8"))
        expect(self.page.locator(".trip-card")).to_have_count(count)

    def search(self):
        field = self.page.get_by_label(re.compile("поиск", re.I))
        expect(field).to_be_visible()
        return field

    def trip_names(self):
        return self.page.locator(".trip-card h3").all_text_contents()

    def test_01_matches_substring_trimmed_and_case_insensitive_in_original_order(self):
        self.visit()
        self.search().fill("  кАз  ")
        self.assertEqual(self.trip_names(), ["КАЗАНЬ на выходные", "Поездка в Казань"])

    def test_02_clearing_query_restores_all_cards(self):
        self.visit()
        self.search().fill("Москва")
        self.assertEqual(self.trip_names(), ["Альбина в Москве"])
        self.search().fill("")
        self.assertEqual(self.trip_names(), [trip["name"] for trip in TRIPS])

    def test_03_no_matches_has_its_own_message_and_reset(self):
        self.visit()
        self.search().fill("несуществующий маршрут")
        expect(self.page.locator(".trip-card")).to_have_count(0)
        expect(self.page.get_by_text("Поездки не найдены")).to_be_visible()
        expect(self.page.get_by_text("Пока нет поездок")).to_have_count(0)
        self.page.get_by_role("button", name=re.compile("сбросить|очистить", re.I)).click()
        self.assertEqual(self.trip_names(), [trip["name"] for trip in TRIPS])

    def test_04_no_trips_is_not_a_search_miss(self):
        self.trips.clear()
        self.visit(count=0)
        expect(self.page.get_by_text("Пока нет поездок")).to_be_visible()
        expect(self.page.get_by_text("Поездки не найдены")).to_have_count(0)

    def test_05_load_error_is_not_a_search_miss(self):
        self.fail_list = True
        self.visit(count=0)
        expect(self.page.get_by_text("Не удалось загрузить поездки")).to_be_visible()
        expect(self.page.get_by_text("Поездки не найдены")).to_have_count(0)

    def test_06_input_keeps_keyboard_focus_and_does_not_reload_list(self):
        self.visit()
        field = self.search()
        field.focus()
        count_before = self.page.evaluate("window.__testData.listRequests")
        self.page.keyboard.type("каз")
        self.assertEqual(field.input_value(), "каз")
        self.assertTrue(field.evaluate("node => document.activeElement === node"), "после ввода поиск потерял фокус")
        self.assertEqual(self.page.evaluate("window.__testData.listRequests"), count_before, "фильтрация не должна снова запрашивать список")

    def test_07_search_field_fits_small_and_large_viewports(self):
        self.visit()
        for width in (320, 390, 1440):
            with self.subTest(width=width):
                self.page.set_viewport_size({"width": width, "height": 900})
                expect(self.search()).to_be_visible()
                self.assertTrue(self.page.evaluate("document.documentElement.scrollWidth <= innerWidth"), f"горизонтальная прокрутка при {width}px")

    def test_08_open_and_delete_buttons_still_work(self):
        self.visit()
        self.page.locator(".trip-card").first.get_by_role("button", name=re.compile("открыть", re.I)).click()
        expect(self.page.get_by_role("heading", name="КАЗАНЬ на выходные")).to_be_visible()
        self.page.get_by_role("button", name=re.compile("все поездки", re.I)).click()
        expect(self.page.locator(".trip-card")).to_have_count(3)
        self.page.once("dialog", lambda dialog: dialog.accept())
        self.page.locator(".trip-card").first.get_by_role("button", name=re.compile("удалить", re.I)).click()
        expect(self.page.locator(".trip-card")).to_have_count(2)
        self.assertEqual(self.trip_names(), ["Альбина в Москве", "Поездка в Казань"])


if __name__ == "__main__":
    unittest.main(verbosity=2)
