import math

# Central city coordinates matching the lat/lng clusters inside the Twiggy dataset.
CITY_CENTERS: dict[str, tuple[float, float, str]] = {
    "bengaluru": (12.9716, 77.5946, "MG Road, Indiranagar, Bengaluru"),
    "bangalore": (12.9716, 77.5946, "MG Road, Indiranagar, Bengaluru"),
    "mumbai": (19.0760, 72.8777, "Bandra West, Mumbai"),
    "delhi": (28.6139, 77.2090, "Connaught Place, New Delhi"),
    "new delhi": (28.6139, 77.2090, "Connaught Place, New Delhi"),
    "hyderabad": (17.3850, 78.4867, "Banjara Hills, Hyderabad"),
    "chennai": (13.0827, 80.2707, "T. Nagar, Chennai"),
    "pune": (18.5204, 73.8567, "Koregaon Park, Pune"),
}


def default_location_for_city(city: str) -> tuple[float, float, str]:
    key = (city or "Bengaluru").strip().lower()
    if key in CITY_CENTERS:
        return CITY_CENTERS[key]
    return CITY_CENTERS["bengaluru"][0], CITY_CENTERS["bengaluru"][1], f"City Center, {city}"


def normalize_city_name(city: str) -> str:
    key = (city or "").strip().lower()
    mapping = {
        "bangalore": "Bengaluru",
        "bengaluru": "Bengaluru",
        "mumbai": "Mumbai",
        "delhi": "Delhi",
        "new delhi": "Delhi",
        "hyderabad": "Hyderabad",
        "chennai": "Chennai",
        "pune": "Pune",
    }
    return mapping.get(key, city.strip().title())


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6371.0
    p1 = math.radians(lat1)
    p2 = math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return r * 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def estimate_travel_minutes(distance_km: float) -> int:
    # Realistic urban India delivery speed (~18 km/h average + 4 min pickup/handoff)
    minutes = round((distance_km / 18.0) * 60) + 4
    return max(5, min(60, minutes))


def estimate_eta_minutes(prep_minutes: int, user_lat: float, user_lng: float, rest_lat: float, rest_lng: float) -> tuple[float, int]:
    dist = haversine_km(user_lat, user_lng, rest_lat, rest_lng)
    travel = estimate_travel_minutes(dist)
    return round(dist, 2), int(prep_minutes) + travel
