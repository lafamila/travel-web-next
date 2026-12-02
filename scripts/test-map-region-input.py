#!/usr/bin/env python3
"""Static wiring regression for map click priority and region gesture intent."""

from pathlib import Path


SOURCE = (Path(__file__).parents[1] / "src/app/_components/TravelMapBoard.tsx").read_text()
assert "const REGION_CLICK_DELAY_MS = 500" in SOURCE


def between(start: str, end: str) -> str:
    return SOURCE.split(start, 1)[1].split(end, 1)[0]


region_action = between("const regionActionRef", "const queueRegionClick")
assert "allowExplicit = true" in region_action
assert "allowExplicit && regionPickingRef.current" in region_action
assert "if (!modified && !explicit) return false" in region_action
assert "viewport.bounds, 'discover'" in region_action

queued_click = between("const queueRegionClick", "useEffect(() => {\n    onMapPickRef")
assert "window.setTimeout" in queued_click
assert "REGION_CLICK_DELAY_MS" in queued_click
assert "if (map.isMoving()) return" in queued_click
assert "map.isMoving()" in queued_click
assert "queuedRegionClickRef.current = commitRegionClick" in queued_click
assert "mode === 'discover'" in queued_click
assert "onRegionPickRef.current(coords, viewport.zoom, viewport.bounds, mode)" in queued_click

keyboard = between("const handleCanvasKeyDown", "const handleCanvasContextMenu")
assert "regionPickingRef.current" in keyboard
assert "viewport.bounds,\n        'discover'" in keyboard

map_click = between("map.on('click'", "map.on('dblclick'")
priority = [
    "regionActionRef.current(",
    "if (regionPickingRef.current",
    "airportOverlay.handleClick(event)",
    "if (pickingRef.current)",
    "if (onPoiPickRef.current)",
    "queueRegionClick(map, { latitude: point.lat, longitude: point.lng }, 'saved')",
]
positions = [map_click.index(item) for item in priority]
assert positions == sorted(positions), "map click priority changed"
assert "{ latitude: point.lat, longitude: point.lng },\n        false," in map_click
assert "queueRegionClick(map, { latitude: point.lat, longitude: point.lng }, 'discover')" in map_click
assert map_click.count("event.originalEvent.detail > 1") == 2
assert "if (poi?.geometry.type === 'Point')" in map_click
assert "onPoiPickRef.current" in map_click
assert map_click.index("return;", positions[4]) < positions[5], "POI click must not select a region"

double_click = between("map.on('dblclick'", "map.on('dragstart'")
assert "clearQueuedRegionClick" in double_click
assert "preventDefault" not in double_click, "native MapLibre double-click zoom must remain enabled"

drag_start = between("map.on('dragstart'", "map.on('dragend'")
assert "clearQueuedRegionClick" in drag_start

move_start = between("map.on('movestart'", "map.on('moveend'")
assert "clearQueuedRegionClick" in move_start
assert "clearQueuedRegionViewportChange" in move_start

cleanup = between("return () => {", "map.remove();")
assert "clearQueuedRegionClick" in cleanup
assert "removeEventListener('pointerdown', handleSupersedingInput, true)" in cleanup
assert "removeEventListener('keydown', handleSupersedingInput, true)" in cleanup

superseding_input = between("const handleSupersedingInput", "const handleCanvasKeyDown")
assert "clearQueuedRegionClick" in superseding_input
assert "flushQueuedRegionClick" in superseding_input
assert "isMapTarget(event.target)" in superseding_input
listener_wiring = between("window.addEventListener('pointerdown'", "map.on('load'")
assert "handleSupersedingInput, true" in listener_wiring
assert "window.addEventListener('keydown', handleSupersedingInput, true)" in listener_wiring

markers = between("places.forEach((place)", "if (existingMarker)")
assert "event.stopPropagation()" in markers
assert "regionActionRef.current(mouseEvent" in markers
assert "regionActionRef.current(mouseEvent, { latitude: place.latitude, longitude: place.longitude }, false)" not in markers

region_marker = between("const regionOverlay =", "regionOverlayRef.current")
assert "resetRegionViewportTracking(map)" in region_marker
assert "regionActionRef.current(event, { latitude: place.latitude, longitude: place.longitude })" in region_marker

print("map region input wiring: PASS")
