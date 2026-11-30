#!/usr/bin/env python3
"""Refresh the pinned administrative-boundary assets used by mapAdminSelection."""

from __future__ import annotations

import json
import math
import os
import tempfile
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any


ROOT = Path(__file__).resolve().parents[1]
MAPS = ROOT / "public" / "maps"
MAPCN_COMMIT = "06c7a3456dd82965bd29042130441515717519ab"
GEOBOUNDARIES_SNAPSHOT = "1c423398df24ddf6e730b116567d2181c9782778d0459c3f3b76ca2f9f12b6bc"
GEOBOUNDARIES_VERSION = "8.0"
TILE_SIZE = 10
CATALOG_URL = (
    "https://www.geoboundaries.org/api/catalog/snapshots/"
    f"{GEOBOUNDARIES_SNAPSHOT}/browse"
)


def fetch_json(url: str) -> Any:
    request = urllib.request.Request(url, headers={"User-Agent": "travel-web-next boundary updater"})
    with urllib.request.urlopen(request, timeout=90) as response:
        return json.load(response)


def write_json(path: Path, value: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    handle, temporary = tempfile.mkstemp(dir=path.parent, prefix=f".{path.name}.")
    try:
        with os.fdopen(handle, "w", encoding="utf-8") as output:
            json.dump(value, output, ensure_ascii=False, separators=(",", ":"))
            output.write("\n")
            os.fchmod(output.fileno(), 0o644)
        os.replace(temporary, path)
    except BaseException:
        os.unlink(temporary)
        raise


def positions(value: Any):
    if (
        isinstance(value, list)
        and len(value) >= 2
        and isinstance(value[0], (int, float))
        and isinstance(value[1], (int, float))
    ):
        yield float(value[0]), float(value[1])
        return
    if isinstance(value, list):
        for item in value:
            yield from positions(item)


def geometry_bounds(collection: dict[str, Any]) -> list[float]:
    coordinates = (
        point
        for feature in collection.get("features", [])
        for point in positions(feature.get("geometry", {}).get("coordinates"))
    )
    first = next(coordinates, None)
    if first is None:
        raise ValueError("Boundary geometry has no coordinates")
    min_lon = max_lon = first[0]
    min_lat = max_lat = first[1]
    for longitude, latitude in coordinates:
        min_lon = min(min_lon, longitude)
        max_lon = max(max_lon, longitude)
        min_lat = min(min_lat, latitude)
        max_lat = max(max_lat, latitude)
    return [min_lon, min_lat, max_lon, max_lat]


def tile_range(minimum: float, maximum: float, offset: float, count: int):
    start = max(0, min(count - 1, math.floor((minimum + offset) / TILE_SIZE)))
    end = max(0, min(count - 1, math.floor((maximum + offset) / TILE_SIZE)))
    return range(start, end + 1)


def compact_level(metadata: dict[str, Any]) -> dict[str, str]:
    return {
        "url": metadata["simplifiedGeometryGeoJSON"],
        "licenseName": metadata.get("boundaryLicense") or "See source",
        "licenseUrl": metadata.get("licenseSource") or "https://www.geoboundaries.org/#usage",
        "source": metadata.get("boundarySource") or "geoBoundaries contributors",
        "year": metadata.get("boundaryYearRepresented") or metadata.get("boundaryYear") or "",
    }


def main() -> None:
    for level in ("sido", "sgg"):
        source = (
            "https://raw.githubusercontent.com/DevMinGeonPark/mapcn-kr/"
            f"{MAPCN_COMMIT}/data/{level}.json"
        )
        write_json(MAPS / f"admin-korea-{level}.geojson", fetch_json(source))

    catalog = fetch_json(CATALOG_URL)
    records = {
        entry["key"]: entry["metadata"]
        for entry in catalog["entries"]
        if entry.get("adm") in {"ADM0", "ADM1", "ADM2"}
    }
    countries: dict[str, dict[str, Any]] = {}
    for key, metadata in records.items():
        iso, level = key.split("_")
        country = countries.setdefault(
            iso,
            {"countryName": metadata.get("boundaryName") or iso, "levels": {}},
        )
        country["levels"][level.removeprefix("ADM")] = compact_level(metadata)

    def fetch_bounds(item: tuple[str, dict[str, Any]]):
        iso, country = item
        level_zero = country["levels"].get("0")
        if not level_zero:
            return iso, None
        return iso, geometry_bounds(fetch_json(level_zero["url"]))

    with ThreadPoolExecutor(max_workers=12) as pool:
        for iso, bounds in pool.map(fetch_bounds, sorted(countries.items())):
            if bounds is not None:
                countries[iso]["bounds"] = bounds

    tiles: dict[str, list[str]] = {}
    for iso, country in countries.items():
        bounds = country.get("bounds")
        if not bounds:
            continue
        min_lon, min_lat, max_lon, max_lat = bounds
        for lat_tile in tile_range(min_lat, max_lat, 90, 18):
            for lon_tile in tile_range(min_lon, max_lon, 180, 36):
                tiles.setdefault(f"{lat_tile},{lon_tile}", []).append(iso)

    for candidates in tiles.values():
        candidates.sort()

    write_json(
        MAPS / "admin-world-index.json",
        {
            "version": 1,
            "tileSize": TILE_SIZE,
            "geoBoundariesVersion": GEOBOUNDARIES_VERSION,
            "geoBoundariesSnapshot": GEOBOUNDARIES_SNAPSHOT,
            "countries": dict(sorted(countries.items())),
            "tiles": dict(sorted(tiles.items())),
        },
    )


if __name__ == "__main__":
    main()
