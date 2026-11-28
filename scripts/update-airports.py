"""Refresh the read-only airport data shown on the Travel map."""

import csv
import io
import json
from pathlib import Path
from urllib.request import urlopen


SOURCE = "https://raw.githubusercontent.com/davidmegginson/ourairports-data/main/airports.csv"
AIRPORT_TYPES = {"large_airport", "medium_airport", "small_airport"}
DESTINATION = Path(__file__).resolve().parent.parent / "public" / "maps"


def main():
    groups = {"scheduled": [], "other": []}
    with urlopen(SOURCE, timeout=30) as response:
        for row in csv.DictReader(io.TextIOWrapper(response, encoding="utf-8-sig")):
            if row["type"] not in AIRPORT_TYPES or not row["name"].strip():
                continue

            latitude, longitude = map(float, (row["latitude_deg"], row["longitude_deg"]))
            if not (-90 <= latitude <= 90 and -180 <= longitude <= 180):
                continue

            group = "scheduled" if row["scheduled_service"] == "yes" else "other"
            groups[group].append([
                round(longitude, 6), round(latitude, 6), row["name"],
                row["iata_code"], row["icao_code"],
            ])

    if any(not rows for rows in groups.values()):
        raise SystemExit("Airport export is incomplete")

    DESTINATION.mkdir(parents=True, exist_ok=True)
    for group, rows in groups.items():
        destination = DESTINATION / f"airports-{group}.json"
        with destination.open("w", encoding="utf-8") as output:
            output.write("[\n")
            output.write(",\n".join(json.dumps(row, ensure_ascii=False, separators=(",", ":")) for row in rows))
            output.write("\n]\n")
        print(f"{destination.name}: {len(rows):,} airports")


if __name__ == "__main__":
    main()
