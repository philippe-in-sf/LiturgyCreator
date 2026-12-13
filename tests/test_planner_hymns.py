import io
import unittest
import zipfile

from web_calendar import app


class PlannerHymnsTest(unittest.TestCase):
    def test_wizard_serves_connection_and_separate_communion_hymn(self):
        client = app.test_client()
        html = client.get('/wizard').get_data(as_text=True)
        self.assertIn('Connect Liturgy Planner', html)
        self.assertIn('data-planner-origin="https://liturgy.trinity-connector.org"', html)
        self.assertIn('id="communionHymn"', html)
        with client.get('/static/planner-hymns.mjs') as response:
            self.assertEqual(response.status_code, 200)
            self.assertIn('javascript', response.mimetype)

    def test_selected_communion_hymn_and_motet_export_independently(self):
        payload = {
            'date': '2026-12-13', 'serviceType': 'eucharist', 'style': 'classic',
            'serviceDetails': {
                'communionHymn': 'H 321 — My God, thy table now is spread',
                'communionMotet': 'Ave verum corpus',
            },
            'readings': {}, 'extras': {},
        }
        response = app.test_client().post('/api/wizard_export', json=payload)
        self.assertEqual(response.status_code, 200)
        with zipfile.ZipFile(io.BytesIO(response.data)) as package:
            names = package.namelist()
            self.assertIn('2026-12-13/service_details/Communion_Hymn.png', names)
            self.assertIn('2026-12-13/service_details/Communion_Motet.png', names)
