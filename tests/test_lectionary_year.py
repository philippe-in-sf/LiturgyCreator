"""Regression coverage for Advent rollover and date-specific source selection."""

from datetime import datetime
import unittest
from unittest.mock import Mock, patch

from lectionary_year import liturgical_year
from liturgy_fetcher import LiturgyFetcher
from web_calendar import app, web_calendar


CALENDAR = '''<a name="november"></a><table><tr>
<td><font>13</font><a href="../YearA_RCL/Other.html">Other month</a></td>
</tr></table><a name="december"></a><table><tr>
<td colspan="7">December 2026</td></tr><tr>
<td><font>6</font><a href="../YearB_RCL/Advent/BAdv2_RCL.html">Advent 2</a></td>
<td><font>13</font><a href="../YearB_RCL/Advent/BAdv3_RCL.html">Advent 3</a></td>
<td><font>25</font><a href="../YearB_RCL/Christmas/BChristmas1_RCL.html">Christmas I</a></td>
</tr></table>'''

LESSONS = '''<h1>Third Sunday of Advent</h1>
<article><h2>The Collect</h2><p>Collect text.</p></article>
<article><h2>Old Testament</h2><h3>Isaiah 61:1-4, 8-11</h3>
<p><span>T</span>he first lesson.<br>Another line.</p></article>
<article><h2>The Response</h2><h3>Psalm 126</h3>
<p class="psalmLatin">Latin title</p><p>First response.</p>
<h3>Canticle 15</h3><p>Alternative response.</p></article>
<article><h2>The Epistle</h2><h3>1 Thessalonians 5:16-24</h3>
<p>Second lesson.</p></article>
<article><h2>The Gospel</h2><h3>John 1:6-8,19-28</h3>
<p>Gospel text.</p></article>'''


class LectionaryYearTest(unittest.TestCase):
    def test_advent_rollovers_across_cycles(self):
        cases = {
            '2024-11-30': 'Year B', '2024-12-01': 'Year C',
            '2025-11-29': 'Year C', '2025-11-30': 'Year A',
            '2026-11-28': 'Year A', '2026-11-29': 'Year B',
            '2026-12-13': 'Year B', '2027-01-01': 'Year B',
            '2027-11-27': 'Year B', '2027-11-28': 'Year C',
            '2028-12-02': 'Year C', '2028-12-03': 'Year A',
        }
        fetcher = LiturgyFetcher()
        for day, expected in cases.items():
            with self.subTest(day=day):
                date = datetime.fromisoformat(day)
                self.assertEqual(liturgical_year(date), expected)
                self.assertEqual(web_calendar.get_liturgical_year(date), expected)
                self.assertEqual(fetcher._get_liturgical_year(date), expected)

    def test_calendar_header_uses_correct_december_year(self):
        response = app.test_client().get('/api/calendar/2026/12')
        self.assertEqual(response.json['liturgical_year'], 'Year B')

    def test_readings_api_calculates_year_when_source_omits_it(self):
        data = {'source': 'Verified source', 'readings': {
            'gospel': {'reference': 'John 1:6-8', 'text': 'Test lesson.'}}}
        with patch.object(web_calendar.liturgy_fetcher, 'fetch_daily_readings', return_value=data):
            response = app.test_client().get('/api/readings/2026-12-13')
        self.assertEqual(response.json['liturgical_year'], 'Year B')


class AppointedReadingsTest(unittest.TestCase):
    def setUp(self):
        self.fetcher = LiturgyFetcher()

    def test_follows_exact_month_and_day_then_parses_complete_lessons(self):
        calendar = Mock(text=CALENDAR)
        lessons = Mock(text=LESSONS)
        with patch.object(self.fetcher.session, 'get', side_effect=[calendar, lessons]) as get:
            result = self.fetcher.fetch_daily_readings(datetime(2026, 12, 13))
            get.assert_any_call('https://www.lectionarypage.net/YearB_RCL/Advent/BAdv3_RCL.html', timeout=10)
        self.assertEqual(result['liturgical_year'], 'Year B')
        self.assertEqual(set(result['readings']), {'collect', 'first_reading', 'psalm', 'second_reading', 'gospel'})
        self.assertEqual(result['readings']['first_reading']['text'], 'The first lesson.\nAnother line.')
        self.assertEqual(result['readings']['psalm']['text'], 'First response.')
        self.assertEqual(result['readings']['gospel']['reference'], 'John 1:6-8,19-28')

    def test_palm_sunday_uses_the_word_readings(self):
        palms = """<h2><i>at</i> The Liturgy of the Palms</h2>
        <h2>The Gospel</h2><h3>Matthew 21:1-11</h3><p>Procession Gospel.</p>
        <h2>The Psalm</h2><h3>Psalm 118</h3><p>Procession Psalm.</p>
        <h2><i>at</i> The Liturgy of the Word</h2>"""
        word = LESSONS.replace('Psalm 126', 'Psalm 31:9-16').replace('John 1:6-8,19-28', 'Matthew 26:14–27:66')
        result = self.fetcher._parse_appointed_lessons(palms + word, datetime(2026, 3, 29))
        readings = result['readings']
        self.assertEqual(readings['psalm']['reference'], 'Psalm 31:9-16')
        self.assertEqual(readings['gospel'], {'reference': 'Matthew 26:14–27:66', 'text': 'Gospel text.'})

    def test_final_lesson_ends_at_structured_or_unmarked_footer(self):
        footer = """<p>Optional parts of the readings are set off in square brackets.</p>
        <p>Publication information.</p><p>Return to <a href="/">The Lectionary Page</a></p>"""
        for tail in (f'<footer>{footer}</footer>', footer):
            with self.subTest(tail=tail):
                result = self.fetcher._parse_appointed_lessons(LESSONS + tail, datetime(2026, 12, 13))
                self.assertEqual(result['readings']['gospel']['text'], 'Gospel text.')

    def test_missing_day_returns_unavailable_instead_of_sample_readings(self):
        with patch.object(self.fetcher.session, 'get', return_value=Mock(text=CALENDAR)):
            result = self.fetcher.fetch_daily_readings(datetime(2026, 12, 20))
        self.assertIsNone(result)
        self.assertIsNone(self.fetcher._parse_vanderbilt_html('<html>Anything</html>', '2026-12-20'))

    def test_unrelated_page_is_rejected(self):
        self.assertIsNone(self.fetcher._parse_appointed_lessons('<html>Unavailable</html>', datetime(2026, 12, 13)))

    def test_lessons_outside_article_tags_and_alternate_collects(self):
        html = LESSONS.replace('<article>', '').replace('</article>', '')
        html = html.replace('Old Testament', 'The First Reading')
        html = html.replace('The Epistle', 'The Second Reading')
        html = html.replace('<p>Collect text.</p>', '<p>Collect text.</p><p>or this</p><p>Alternative collect.</p>')
        result = self.fetcher._parse_appointed_lessons(html, datetime(2026, 12, 13))
        self.assertEqual(len(result['readings']), 5)
        self.assertEqual(result['readings']['collect']['text'], 'Collect text.')

    def test_missing_feast_does_not_substitute_another_sunday(self):
        with patch.object(self.fetcher, '_fetch_from_api', return_value=None):
            with patch.object(self.fetcher, '_get_date_specific_readings', side_effect=[None, {'gospel': {'reference': 'Wrong Sunday'}}]) as local:
                self.assertIsNone(self.fetcher.fetch_daily_readings(datetime(2026, 1, 6)))
                self.assertEqual(local.call_count, 1)

    def test_network_failure_does_not_fabricate_readings(self):
        with patch.object(self.fetcher.session, 'get', side_effect=OSError('offline')):
            self.assertIsNone(self.fetcher.fetch_daily_readings(datetime(2026, 12, 13)))

    def test_verified_online_readings_take_precedence_over_legacy_data(self):
        verified = {'date': '2026-12-13', 'readings': {'gospel': {'reference': 'John 1'}}}
        with patch.object(self.fetcher, '_fetch_from_api', return_value=verified):
            with patch.object(self.fetcher, '_get_date_specific_readings') as local:
                self.assertEqual(self.fetcher.fetch_daily_readings(datetime(2026, 12, 13)), verified)
                local.assert_not_called()

    def test_christmas_eve_uses_christmas_appointments(self):
        with patch.object(self.fetcher.session, 'get', side_effect=[Mock(text=CALENDAR), Mock(text=LESSONS)]) as get:
            result = self.fetcher._fetch_lectionary_page_readings('2026-12-24')
        self.assertEqual(result['date'], '2026-12-24')
        get.assert_any_call('https://www.lectionarypage.net/YearB_RCL/Christmas/BChristmas1_RCL.html', timeout=10)


if __name__ == '__main__':
    unittest.main()
