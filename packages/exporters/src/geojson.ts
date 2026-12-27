import {
  CARRIER_INFO,
  formatAddressLine,
  roundCoord,
  type ApiParcelPoint,
} from '@paczkomapa/core';

export interface GeoJsonFeature {
  type: 'Feature';
  id: string;
  geometry: {
    type: 'Point';
    coordinates: [number, number];
  };
  properties: Record<string, string | number | boolean | null | string[]>;
}

export interface GeoJsonCollection {
  type: 'FeatureCollection';
  name: string;
  metadata: {
    source: 'PaczkoMapa';
    homepage: string;
    license: 'ODbL-1.0';
    generated_at: string;
    count: number;
  };
  features: GeoJsonFeature[];
}

export function buildOsmTags(point: ApiParcelPoint): Record<string, string> {
  const info = CARRIER_INFO[point.carrier];
  const tags: Record<string, string> = {};

  if (point.type === 'locker') {
    tags['amenity'] = 'parcel_locker';
    tags['parcel_pickup'] = 'yes';
    tags['parcel_mail_in'] = 'yes';
  } else {
    tags['post_office'] = 'post_partner';
    tags['parcel_pickup'] = 'yes';
  }

  tags['brand'] = info.brand;
  tags['operator'] = info.operator;
  tags['ref'] = point.external_id;
  tags['name'] = point.name;
  tags['source'] = 'PaczkoMapa (ODbL-1.0)';

  if (point.address.street) tags['addr:street'] = point.address.street;
  if (point.address.building) tags['addr:housenumber'] = point.address.building;
  if (point.address.city) tags['addr:city'] = point.address.city;
  if (point.address.postal_code) tags['addr:postcode'] = point.address.postal_code;
  if (point.is_24_7) {
    tags['opening_hours'] = '24/7';
  } else if (point.opening_hours) {
    tags['description:opening_hours'] = point.opening_hours;
  }
  if (point.wheelchair_accessible === true) tags['wheelchair'] = 'yes';
  if (point.wheelchair_accessible === false) tags['wheelchair'] = 'no';
  if (point.last_scanned_at) tags['check_date'] = point.last_scanned_at.slice(0, 10);

  return tags;
}

export function toGeoJson(
  points: readonly ApiParcelPoint[],
  options: { name?: string; osmTags?: boolean; generatedAt?: string } = {},
): GeoJsonCollection {
  const features: GeoJsonFeature[] = points.map((p) => {
    const info = CARRIER_INFO[p.carrier];
    const baseProps: Record<string, string | number | boolean | null | string[]> = options.osmTags
      ? {
          ...buildOsmTags(p),
          'paczkomapa:id': p.id,
          'paczkomapa:carrier': p.carrier,
          'paczkomapa:type': p.type,
          'paczkomapa:status': p.status,
          'paczkomapa:created_at': p.created_at,
          'paczkomapa:updated_at': p.updated_at,
          'paczkomapa:last_scanned_at': p.last_scanned_at,
        }
      : {
          id: p.id,
          carrier: p.carrier,
          carrier_name: info.display_name,
          external_id: p.external_id,
          type: p.type,
          status: p.status,
          name: p.name,
          address: formatAddressLine(p) || null,
          street: p.address.street ?? null,
          building: p.address.building ?? null,
          city: p.address.city ?? null,
          postal_code: p.address.postal_code ?? null,
          voivodeship: p.address.voivodeship ?? null,
          location_description: p.location_description ?? null,
          opening_hours: p.opening_hours ?? null,
          is_24_7: p.is_24_7 ?? null,
          partner: p.partner ?? null,
          created_at: p.created_at,
          updated_at: p.updated_at,
          removed_at: p.removed_at,
          last_scanned_at: p.last_scanned_at,
        };

    return {
      type: 'Feature',
      id: p.id,
      geometry: {
        type: 'Point',
        coordinates: [roundCoord(p.lon), roundCoord(p.lat)],
      },
      properties: baseProps,
    };
  });

  return {
    type: 'FeatureCollection',
    name: options.name ?? 'PaczkoMapa — punkty odbioru',
    metadata: {
      source: 'PaczkoMapa',
      homepage: 'https://paczkomapa.wojciech-duda.com',
      license: 'ODbL-1.0',
      generated_at: options.generatedAt ?? new Date().toISOString(),
      count: features.length,
    },
    features,
  };
}

export function toGeoJsonString(
  points: readonly ApiParcelPoint[],
  options: { name?: string; osmTags?: boolean; generatedAt?: string } = {},
): string {
  return JSON.stringify(toGeoJson(points, options));
}
