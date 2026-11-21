import math

import pytest

EARTH_RADIUS_MILES = 3958.8

WASHINGTON_DC = (38.9072, -77.0369)
NEW_YORK_CITY = (40.7128, -74.0060)


def haversine(lat1, lon1, lat2, lon2):
    """Great-circle distance in miles between two (lat, lon) points in degrees."""
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlambda = math.radians(lon2 - lon1)
    a = math.sin(dphi / 2) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(dlambda / 2) ** 2
    return 2 * EARTH_RADIUS_MILES * math.asin(math.sqrt(a))


def test_distance_to_self_is_zero():
    assert haversine(*WASHINGTON_DC, *WASHINGTON_DC) == 0.0


def test_dc_to_nyc_is_about_204_miles():
    assert haversine(*WASHINGTON_DC, *NEW_YORK_CITY) == pytest.approx(204, abs=3)


def test_distance_is_symmetric():
    assert haversine(*WASHINGTON_DC, *NEW_YORK_CITY) == pytest.approx(
        haversine(*NEW_YORK_CITY, *WASHINGTON_DC)
    )
