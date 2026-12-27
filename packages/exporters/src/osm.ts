import type { ApiParcelPoint } from '@paczkomapa/core';
import { buildOsmTags } from './geojson.js';
import { escapeXml } from './xml.js';

/**
 * Generates an OSM XML 0.6 reference overlay for JOSM/QGIS/OsmAnd workflows.
 * Uses negative temporary node IDs and `action="modify"` omitted so it cannot
 * accidentally be uploaded without proper OSM Import Guidelines review.
 */
export function toOsmXml(points: readonly ApiParcelPoint[]): string {
  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<osm version="0.6" generator="PaczkoMapa (https://paczkomapa.wojciech-duda.com)">',
  ];

  points.forEach((p, idx) => {
    const tempId = -(idx + 1);
    const tags = buildOsmTags(p);
    lines.push(
      `  <node id="${tempId}" visible="true" lat="${p.lat.toFixed(6)}" lon="${p.lon.toFixed(6)}">`,
    );
    for (const [k, v] of Object.entries(tags)) {
      lines.push(`    <tag k="${escapeXml(k)}" v="${escapeXml(v)}" />`);
    }
    lines.push('  </node>');
  });

  lines.push('</osm>');
  return `${lines.join('\n')}\n`;
}
