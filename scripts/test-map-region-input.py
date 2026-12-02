#!/usr/bin/env python3
"""Static wiring regression for map click priority and region-selection intent."""

from pathlib import Path


SOURCE = (Path(__file__).parents[1] / "src/app/_components/TravelMapBoard.tsx").read_text()


def between(start: str, end: str) -> str:
    return SOURCE.split(start, 1)[1].split(end, 1)[0]


region_action = between("const regionActionRef", "useEffect(() => {\n    onMapPickRef")
assert "if (!modified && !explicit) return false" in region_action
assert "viewport.bounds, 'discover'" in region_action

keyboard = between("const handleCanvasKeyDown", "const handleCanvasContextMenu")
assert "regionPickingRef.current" in keyboard
assert "viewport.bounds,\n        'discover'" in keyboard

map_click = between("map.on('click'", "map.on('dragstart'")
priority = [
    "regionActionRef.current(event.originalEvent",
    "airportOverlay.handleClick(event)",
    "if (pickingRef.current)",
    "if (onPoiPickRef.current)",
    "viewport.bounds,\n        'saved'",
]
positions = [map_click.index(item) for item in priority]
assert positions == sorted(positions), "map click priority changed"
assert "if (poi?.geometry.type === 'Point')" in map_click
assert "onPoiPickRef.current" in map_click
assert map_click.index("return;", positions[3]) < positions[4], "POI click must not select a region"

markers = between("places.forEach((place)", "if (existingMarker)")
assert "event.stopPropagation()" in markers
assert "regionActionRef.current(mouseEvent" in markers

print("map region input wiring: PASS")
