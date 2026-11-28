"use client";

import { useEffect, useRef, useState } from "react";
import maplibregl, { LngLatBounds, Marker, NavigationControl, type Map as MapLibreMap } from "maplibre-gl";
import type { TravelImportClusterInterface } from "@/lib/types";

interface ImportClusterMapProps {
  clusters: TravelImportClusterInterface[];
  selectedClusterIds: string[];
  onSelect: (clusterId: string, additive: boolean) => void;
  onClearSelection: () => void;
}

const MAP_STYLE = "https://tiles.openfreemap.org/styles/positron";
const RADIUS_SOURCE = "import-selected-radius";

function circleFeature(longitude: number, latitude: number, radiusMeters: number): GeoJSON.Feature<GeoJSON.Polygon> {
  const coordinates: [number, number][] = [];
  const latitudeRadius = radiusMeters / 111_320;
  const longitudeRadius = radiusMeters / (111_320 * Math.cos(latitude * Math.PI / 180));
  for (let step = 0; step <= 64; step += 1) {
    const angle = step / 64 * Math.PI * 2;
    coordinates.push([longitude + Math.cos(angle) * longitudeRadius, latitude + Math.sin(angle) * latitudeRadius]);
  }
  return { type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [coordinates] } };
}

export function ImportClusterMap({ clusters, selectedClusterIds, onSelect, onClearSelection }: ImportClusterMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const markersRef = useRef<Map<string, Marker>>(new Map());
  const fittedClusterSetRef = useRef<string | null>(null);
  const selectRef = useRef(onSelect);
  const clearSelectionRef = useRef(onClearSelection);
  const [mapInstance, setMapInstance] = useState<MapLibreMap | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => { selectRef.current = onSelect; }, [onSelect]);
  useEffect(() => { clearSelectionRef.current = onClearSelection; }, [onClearSelection]);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const markers = markersRef.current;
    const map = new maplibregl.Map({ container: containerRef.current, style: MAP_STYLE, center: [126.978, 37.5665], zoom: 11, maxCanvasSize: [8192, 8192] });
    mapRef.current = map;
    setMapInstance(map);
    map.addControl(new NavigationControl({ showCompass: false }), "bottom-right");
    const initializeStyle = () => {
      if (!map.getSource(RADIUS_SOURCE)) {
        map.addSource(RADIUS_SOURCE, { type: "geojson", data: { type: "FeatureCollection", features: [] } });
        map.addLayer({ id: `${RADIUS_SOURCE}-fill`, type: "fill", source: RADIUS_SOURCE, paint: { "fill-color": "#62d6bd", "fill-opacity": 0.12 } });
        map.addLayer({ id: `${RADIUS_SOURCE}-line`, type: "line", source: RADIUS_SOURCE, paint: { "line-color": "#62d6bd", "line-width": 1.5, "line-dasharray": [2, 2] } });
      }
      setReady(true);
    };
    map.on("load", initializeStyle);
    map.on("style.load", initializeStyle);
    const clearSelection = () => clearSelectionRef.current();
    map.on("click", clearSelection);
    if (map.isStyleLoaded()) initializeStyle();
    const observer = new ResizeObserver(() => map.resize());
    observer.observe(containerRef.current);
    return () => {
      observer.disconnect();
      map.off("load", initializeStyle);
      map.off("style.load", initializeStyle);
      map.off("click", clearSelection);
      markers.forEach((marker) => marker.remove());
      markers.clear();
      map.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapInstance;
    if (!map) return;
    markersRef.current.forEach((marker) => marker.remove());
    markersRef.current.clear();
    const bounds = new LngLatBounds();
    clusters.forEach((cluster, index) => {
      const marker = document.createElement("button");
      marker.type = "button";
      marker.className = "import-cluster-marker";
      marker.innerHTML = `<span>${index + 1}</span><small>${cluster.assetIds.length}</small>`;
      marker.setAttribute("aria-label", `${cluster.name || `장소 후보 ${index + 1}`} · 사진 ${cluster.assetIds.length}장`);
      marker.addEventListener("click", (event) => {
        event.stopPropagation();
        selectRef.current(cluster.id, event.metaKey || event.ctrlKey || event.shiftKey);
      });
      const instance = new Marker({ element: marker, anchor: "center" }).setLngLat([cluster.longitude, cluster.latitude]).addTo(map);
      markersRef.current.set(cluster.id, instance);
      bounds.extend([cluster.longitude, cluster.latitude]);
    });
    const clusterSetKey = clusters.map((cluster) => cluster.id).sort().join("|");
    if (clusters.length > 0 && !bounds.isEmpty() && fittedClusterSetRef.current !== clusterSetKey) {
      fittedClusterSetRef.current = clusterSetKey;
      map.fitBounds(bounds, { padding: 72, maxZoom: 15, duration: 500 });
    } else if (!clusters.length) {
      fittedClusterSetRef.current = null;
    }
  }, [clusters, mapInstance]);

  useEffect(() => {
    const selectedIds = new Set(selectedClusterIds);
    markersRef.current.forEach((marker, clusterId) => {
      marker.getElement().classList.toggle("is-selected", selectedIds.has(clusterId));
    });
  }, [clusters, selectedClusterIds]);

  useEffect(() => {
    const map = mapInstance;
    if (!map || !ready) return;
    const selected = clusters.find((cluster) => cluster.id === selectedClusterIds[0]);
    const source = map.getSource(RADIUS_SOURCE) as maplibregl.GeoJSONSource | undefined;
    source?.setData(selected
      ? circleFeature(selected.longitude, selected.latitude, selected.radiusMeters || 100)
      : { type: "FeatureCollection", features: [] });
  }, [clusters, mapInstance, ready, selectedClusterIds]);

  return (
    <div className="import-map-frame">
      <div ref={containerRef} className="travel-map" />
      <div className="import-map-legend"><span className="radius-dot" /> 선택 장소 100m 반경 <span>⌘/Ctrl 클릭: 병합 선택</span></div>
    </div>
  );
}
