import io
import unittest
import zipfile

from web_calendar import app


class PlannerHymnsTest(unittest.TestCase):
    def test_wizard_serves_connection_and_separate_communion_hymn(self):
        client = app.test_client()
        html = client.get('/wizard').get_data(as_text=True)
        self.assertIn('Connect Liturgy Planner', html)
        self.assertIn('data-planner-origin="https://liturgylite.beaudette.me"', html)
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

    def test_all_hymn_rows_preview_and_export_with_unique_safe_names(self):
        payload = {
            'date': '2026-12-13', 'serviceType': 'eucharist', 'style': 'classic',
            'serviceDetails': {'openingHymn': 'Obsolete legacy value', 'hymns': [
                {'position': 'Communion', 'reference': 'H 321', 'title': 'First'},
                {'position': 'Communion', 'reference': 'H 324', 'title': 'Second'},
                {'position': '../Local / devotion', 'reference': '', 'title': 'Custom hymn'},
            ]}, 'readings': {}, 'extras': {},
        }
        client = app.test_client()
        preview = client.post('/api/wizard_preview', json=payload)
        self.assertEqual(preview.status_code, 200)
        names = [item['name'] for item in preview.json['previews'] if item['category'] == 'service_details']
        self.assertEqual(names, ['Communion Hymn', 'Communion Hymn', '../Local / devotion'])
        response = client.post('/api/wizard_export', json=payload)
        self.assertEqual(response.status_code, 200)
        with zipfile.ZipFile(io.BytesIO(response.data)) as package:
            files = [name for name in package.namelist() if '/service_details/' in name]
            self.assertEqual(len(files), 3)
            self.assertEqual(len(set(files)), 3)
            self.assertIn('2026-12-13/service_details/Communion_Hymn.png', files)
            self.assertIn('2026-12-13/service_details/Communion_Hymn_2.png', files)
            self.assertFalse(any('/../' in name for name in files))

    def test_removed_rows_override_legacy_fields_and_malformed_rows_fail(self):
        from web_calendar import wizard_hymn_items
        self.assertEqual(wizard_hymn_items({'hymns': [], 'openingHymn': 'Removed'}), [])
        payload = {'date': '2026-12-13', 'serviceType': 'eucharist',
                   'serviceDetails': {'hymns': [{'position': 'Entrance', 'title': {}, 'reference': ''}]}}
        client = app.test_client()
        for endpoint in ['/api/wizard_preview', '/api/wizard_export']:
            self.assertEqual(client.post(endpoint, json=payload).status_code, 400)
