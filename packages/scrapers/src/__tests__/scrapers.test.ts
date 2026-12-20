import { zipSync } from 'fflate';
import iconv from 'iconv-lite';
import { describe, expect, it } from 'vitest';
import {
  parseDhlEntry,
  parseDpdItem,
  parseGlsEntry,
  parseInPostItem,
  parseOrlenXml,
  parsePocztaZip,
} from '../index.js';

describe('carrier parsers', () => {
  it('parses InPost locker and skips virtual points', () => {
    const locker = parseInPostItem({
      name: 'ABR01NG',
      display_name: 'InPost Paczkomat ABR01NG',
      type: ['parcel_locker'],
      status: 'Operating',
      virtual: '0',
      location: { latitude: 51.46231, longitude: 22.30115 },
      location_description: 'Przy Stokrotce',
      opening_hours: '24/7',
      location_247: true,
      easy_access_zone: true,
      payment_available: true,
      functions: ['parcel_collect', 'parcel_send'],
      address_details: {
        city: 'Abramów',
        province: 'lubelskie',
        post_code: '21-143',
        street: 'Szkolna',
        building_number: '7',
        flat_number: null,
      },
      image_url: 'https://static.easypack24.net/points/pl/images/ABR01NG.jpg',
    });
    expect(locker).not.toBeNull();
    expect(locker?.type).toBe('locker');
    expect(locker?.status).toBe('active');
    expect(locker?.is_24_7).toBe(true);
    expect(locker?.wheelchair_accessible).toBe(true);
    expect(locker?.address.building).toBe('7');

    expect(
      parseInPostItem({
        name: 'VIRT1',
        virtual: '1',
        location: { latitude: 51.46, longitude: 22.3 },
      }),
    ).toBeNull();
  });

  it('parses ORLEN Paczka SOAP XML preserving zip codes and diacritics', () => {
    const xml = `<?xml version="1.0" encoding="utf-8"?>
    <soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">
      <soap:Body>
        <GiveMeAllLocationWithAllDataWithZipCodeResponse xmlns="https://91.242.220.103/WebServicePwR">
          <GiveMeAllLocationWithAllDataWithZipCodeResult>
            <diffgr:diffgram xmlns:diffgr="urn:schemas-microsoft-com:xml-diffgram-v1">
              <NewDataSet>
                <LocationWithAllData2>
                  <DestinationCode>OR-001</DestinationCode>
                  <StreetName>NAŚCISZOWSKA</StreetName>
                  <BuildingNumber>39</BuildingNumber>
                  <City>Nowy Sącz</City>
                  <Zipcode>00-010</Zipcode>
                  <Longitude>20.7060310</Longitude>
                  <Latitude>49.6280470</Latitude>
                  <Province>małopolskie</Province>
                  <CashOnDelivery>false</CashOnDelivery>
                  <OpeningHours>24/7</OpeningHours>
                  <Location>Przy sklepie</Location>
                  <Available>T</Available>
                  <PointType>APM</PointType>
                </LocationWithAllData2>
                <LocationWithAllData2>
                  <DestinationCode>NS-002</DestinationCode>
                  <City>Kraków</City>
                  <Zipcode>30-001</Zipcode>
                  <Longitude>19.94</Longitude>
                  <Latitude>50.06</Latitude>
                  <Available>N</Available>
                  <PointType>PKN</PointType>
                </LocationWithAllData2>
              </NewDataSet>
            </diffgr:diffgram>
          </GiveMeAllLocationWithAllDataWithZipCodeResult>
        </GiveMeAllLocationWithAllDataWithZipCodeResponse>
      </soap:Body>
    </soap:Envelope>`;

    const points = parseOrlenXml(xml);
    expect(points).toHaveLength(2);
    expect(points[0]?.type).toBe('locker');
    expect(points[0]?.status).toBe('active');
    expect(points[0]?.address.postal_code).toBe('00-010');
    expect(points[0]?.address.city).toBe('Nowy Sącz');
    expect(points[1]?.type).toBe('pudo');
    expect(points[1]?.status).toBe('inactive');
    expect(points[1]?.partner).toBe('ORLEN');
  });

  it('decodes Poczta Polska cp1250 zipped CSV correctly', () => {
    const csv = [
      'PNI;y;x;województwo;powiat;gmina;nazwa placówki;kod pocztowy;miejscowość;ulica;telefon;godziny pracy - opis;stan placówki;typ;rodzaj;fasttrack;funkcja;platnKarta;platnBlik;platnOnline;pobranie;kwotaPobrania;opis2;typGlowny;',
      '556577;50.695338;16.631300;DOLNOŚLĄSKIE;dzierżoniowski;Bielawa;Placówka Pocztowa;58-260;Bielawa;ul. Stefana Żeromskiego 21;74 833 44 45;Pon.: 09:00-16:00#Sob.: nieczynne;Czynna;POCZTA;UP;0;NAD_ODD;T;T;N;T;5000;;POCZTA;',
      '999111;52.229700;21.012200;MAZOWIECKIE;warszawski;Warszawa;Automat Pocztex;00-001;Warszawa;ul. Prosta 1;;24/7 całodobowy;Czynna;AUTOMAT_POCZTEX;APM;0;ODD;T;N;N;N;;;AUTOMATY;',
    ].join('\r\n');
    const cp1250Bytes = iconv.encode(csv, 'win1250');
    const zipBytes = zipSync({ 'Odbior_w_punkcie-PlacowkiPP-csv-K48S.csv': new Uint8Array(cp1250Bytes) });

    const points = parsePocztaZip(zipBytes);
    expect(points).toHaveLength(2);
    expect(points[0]?.address.city).toBe('Bielawa');
    expect(points[0]?.address.street).toBe('ul. Stefana Żeromskiego 21');
    expect(points[0]?.opening_hours).toBe('Pon.: 09:00-16:00; Sob.: nieczynne');
    expect(points[1]?.type).toBe('locker');
    expect(points[1]?.is_24_7).toBe(true);
  });

  it('parses DPD basic and enriched entries with postal code normalization', () => {
    const basic = parseDpdItem({
      id: 'PL85798',
      name: 'Automat DPD Pickup',
      lat: 51.81918,
      lng: 19.28695,
      enabled: true,
      pudoType: '400402',
      isSwipBoxInfinity: true,
    });
    expect(basic?.type).toBe('locker');
    expect(basic?.details_enriched).toBe(false);

    const enriched = parseDpdItem(
      {
        id: 'PL59079',
        name: 'DPD Pickup Lidl',
        lat: 51.75831,
        lng: 19.43198,
        enabled: true,
        pudoType: '500501',
        partner: 'Lidl',
      },
      {
        point_name: 'DPD Pickup - Lidl',
        disabled_friendly: true,
        address: 'Karolewska 53',
        city: 'Łódź',
        post_code: '90560',
        opening_hours_1: [{ day: 'Pon', hours: '06:00-22:00' }],
        opening_hours_2: [{ day: 'Sob', hours: '06:00-22:00' }],
        services: [{ service: 'Odbiór' }],
      },
    );
    expect(enriched?.type).toBe('pudo');
    expect(enriched?.details_enriched).toBe(true);
    expect(enriched?.address.postal_code).toBe('90-560');
    expect(enriched?.opening_hours).toBe('Pon: 06:00-22:00, Sob: 06:00-22:00');
    expect(enriched?.wheelchair_accessible).toBe(true);
  });

  it('parses GLS keyed entries and batch details', () => {
    const locker = parseGlsEntry(
      'GLS_PL-100',
      { active: '1', t: '2', gps_lati: '51.35964', gps_long: '19.36786', type: 'siec_partnerska' },
      { fullname: 'GLS Automat 100', street: 'WOJSKA POLSKIEGO 23', post: '97400', city: 'BELCHATOW' },
    );
    expect(locker?.type).toBe('locker');
    expect(locker?.address.postal_code).toBe('97-400');
    expect(locker?.details_enriched).toBe(true);

    expect(
      parseGlsEntry('GLS_PL-200', { active: '0', t: '1', gps_lati: '51.3', gps_long: '19.3' }),
    ).toBeNull();
  });

  it('parses DHL list and detail entries stripping HTML breaks', () => {
    const locker = parseDhlEntry(
      { ID: '199245', P_TYPE: 'ecobox', SZ_GEOGRAFICZNA: '50.0413', DL_GEOGRAFICZNA: '21.999' },
      {
        name: 'Automat DHL BOX 24/7',
        street: 'Warzywna',
        streetNo: '24',
        houseNo: '',
        zip: '35-310',
        city: 'Rzeszów',
        hours: 'pon-niedz: 24H<br />',
      },
    );
    expect(locker?.type).toBe('locker');
    expect(locker?.is_24_7).toBe(true);
    expect(locker?.opening_hours).toBe('pon-niedz: 24H');
    expect(locker?.address.building).toBe('24');

    const pudo = parseDhlEntry({
      ID: '156286',
      P_TYPE: 'zabka',
      SZ_GEOGRAFICZNA: '51.401552',
      DL_GEOGRAFICZNA: '16.188729',
    });
    expect(pudo?.type).toBe('pudo');
    expect(pudo?.partner).toBe('Żabka');
    expect(pudo?.details_enriched).toBe(false);
  });
});
