"""Shared Sunday lectionary cycle, changing on the First Sunday of Advent."""

from datetime import date, datetime, timedelta


def liturgical_year(day: date) -> str:
    if isinstance(day, datetime):
        day = day.date()
    november_27 = date(day.year, 11, 27)
    advent = november_27 + timedelta(days=(6 - november_27.weekday()) % 7)
    cycle_year = day.year + (day >= advent)
    return ('Year A', 'Year B', 'Year C')[(cycle_year - 2023) % 3]
