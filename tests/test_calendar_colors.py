"""Check the displayed calendar and actual wizard image colors."""

import base64
from datetime import date
import io
import re
import unittest
import zipfile

from PIL import Image

from web_calendar import app


class SundayCalendarTest(unittest.TestCase):
    def test_headers_and_dates_start_on_sunday(self):
        client = app.test_client()
        html = client.get('/').get_data(as_text=True)
        headers = re.findall(r'<th>(.*?)</th>', html)
        self.assertEqual(headers, ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'])
        for year, month in [(2026, 12), (2026, 2), (2026, 11)]:
            with self.subTest(year=year, month=month):
                weeks = client.get(f'/api/calendar/{year}/{month}').json['weeks']
                days = []
                for week in weeks:
                    for column, cell in enumerate(week):
                        if cell['day']:
                            day = date.fromisoformat(cell['date'])
                            self.assertEqual((day.weekday() + 1) % 7, column)
                            days.append(day.day)
                self.assertEqual(days, list(range(1, max(days) + 1)))


class WizardColorsTest(unittest.TestCase):
    @staticmethod
    def payload(day, override=''):
        return {
            'date': day, 'serviceType': 'eucharist', 'style': 'classic',
            'liturgicalOverride': override,
            'readings': {'first_reading': {'reference': 'Isaiah 61:1-4', 'text': 'Test reading.'}},
            'serviceDetails': {'openingHymn': 'Test hymn'},
            'extras': {
                'includeAnnouncements': True,
                'announcements': [{'title': 'Parish news', 'type': 'general', 'fields': {}}],
                'includeServiceOrder': True, 'serviceOrderItems': ['Opening hymn'],
                'includeCountdown': True, 'countdownTimes': [5],
                'includeCustomTitleSlide': True, 'customTitleText': 'Welcome',
                'includeCustomLowerThirds': True,
                'customLowerThirds': [{'label': 'Guest', 'content': 'Test guest'}],
            },
        }

    def test_gaudete_preview_and_every_exported_graphic_use_pink(self):
        client = app.test_client()
        payload = self.payload('2026-12-13')
        rose = (219, 112, 147)
        response = client.post('/api/wizard_preview', json=payload)
        self.assertEqual(response.status_code, 200)
        for preview in response.json['previews']:
            image = Image.open(io.BytesIO(base64.b64decode(preview['image'].split(',', 1)[1]))).convert('RGB')
            self.assertIn(rose, image.getdata(), preview['name'])
        response = client.post('/api/wizard_export', json=payload)
        self.assertEqual(response.status_code, 200)
        with zipfile.ZipFile(io.BytesIO(response.data)) as package:
            pngs = [name for name in package.namelist() if name.endswith('.png')]
            self.assertGreaterEqual(len(pngs), 9)
            for name in pngs:
                image = Image.open(io.BytesIO(package.read(name))).convert('RGB')
                self.assertIn(rose, image.getdata(), name)

    def test_neighboring_advent_sunday_and_explicit_override_stay_blue(self):
        client = app.test_client()
        for day, override in [('2026-12-06', ''), ('2026-12-13', 'advent_blue')]:
            with self.subTest(day=day, override=override):
                response = client.post('/api/wizard_preview', json=self.payload(day, override))
                self.assertEqual(response.status_code, 200)
                title = response.json['previews'][0]['image'].split(',', 1)[1]
                image = Image.open(io.BytesIO(base64.b64decode(title))).convert('RGB')
                self.assertEqual(image.getpixel((30, 30)), (65, 105, 225))


if __name__ == '__main__':
    unittest.main()
