#!/usr/bin/env python3
# -*- coding: UTF-8 -*-
"""Make the boundary files used by the tests.

Writes a made-up reserve outline (a five-sided shape with a hole) as:
a zipped shapefile in UTM zone 35S, a KMZ and a KML. The UTM
coordinates come from the forward Transverse Mercator series, written
independently of the reverse series in app/boundary.js, so the test
checks one against the other.

Usage:
    python3 tests/make_boundary_fixtures.py
"""
import io
import math
import os
import struct
import zipfile

HERE = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'fixtures')

OUTER = [(28.20, -22.20), (28.80, -22.20), (28.85, -22.45),
         (28.50, -22.70), (28.20, -22.60), (28.20, -22.20)]
HOLE = [(28.40, -22.40), (28.40, -22.30), (28.30, -22.30),
        (28.30, -22.40), (28.40, -22.40)]

A = 6378137.0
F = 1 / 298.257223563
K0 = 0.9996
LON0 = 27.0
FALSE_EASTING = 500000.0
FALSE_NORTHING = 10000000.0

PRJ = ('PROJCS["WGS_1984_UTM_Zone_35S",GEOGCS["GCS_WGS_1984",'
       'DATUM["D_WGS_1984",SPHEROID["WGS_1984",6378137.0,298.257223563]],'
       'PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]],'
       'PROJECTION["Transverse_Mercator"],'
       'PARAMETER["False_Easting",500000.0],'
       'PARAMETER["False_Northing",10000000.0],'
       'PARAMETER["Central_Meridian",27.0],'
       'PARAMETER["Scale_Factor",0.9996],'
       'PARAMETER["Latitude_Of_Origin",0.0],UNIT["Meter",1.0]]')


def to_utm(lon, lat):
    """Return (easting, northing) in UTM zone 35S for a point in degrees.

    Snyder, Map Projections: A Working Manual (1987), formulas 8-9 to
    8-11.
    """
    e2 = F * (2 - F)
    ep2 = e2 / (1 - e2)
    phi = math.radians(lat)
    n = A / math.sqrt(1 - e2 * math.sin(phi) ** 2)
    t = math.tan(phi) ** 2
    c = ep2 * math.cos(phi) ** 2
    a = math.cos(phi) * math.radians(lon - LON0)
    m = A * ((1 - e2 / 4 - 3 * e2 ** 2 / 64 - 5 * e2 ** 3 / 256) * phi
             - (3 * e2 / 8 + 3 * e2 ** 2 / 32 + 45 * e2 ** 3 / 1024)
             * math.sin(2 * phi)
             + (15 * e2 ** 2 / 256 + 45 * e2 ** 3 / 1024)
             * math.sin(4 * phi)
             - (35 * e2 ** 3 / 3072) * math.sin(6 * phi))
    x = K0 * n * (a + (1 - t + c) * a ** 3 / 6
                  + (5 - 18 * t + t ** 2 + 72 * c - 58 * ep2) * a ** 5 / 120)
    y = K0 * (m + n * math.tan(phi) * (
        a ** 2 / 2 + (5 - t + 9 * c + 4 * c ** 2) * a ** 4 / 24
        + (61 - 58 * t + t ** 2 + 600 * c - 330 * ep2) * a ** 6 / 720))
    return x + FALSE_EASTING, y + FALSE_NORTHING


def shapefile(rings):
    """Return (shp, shx, dbf) bytes for one polygon made of the rings."""
    points = [p for ring in rings for p in ring]
    xs = [p[0] for p in points]
    ys = [p[1] for p in points]
    box = (min(xs), min(ys), max(xs), max(ys))
    parts = []
    start = 0
    for ring in rings:
        parts.append(start)
        start += len(ring)
    content = struct.pack('<i4d2i', 5, *box, len(rings), len(points))
    content += struct.pack('<%di' % len(parts), *parts)
    for x, y in points:
        content += struct.pack('<2d', x, y)
    record = struct.pack('>2i', 1, len(content) // 2) + content
    shp_len = (100 + len(record)) // 2
    header = struct.pack('>7i', 9994, 0, 0, 0, 0, 0, shp_len)
    header += struct.pack('<2i4d4d', 1000, 5, *box, 0, 0, 0, 0)
    shp = header + record
    shx_header = struct.pack('>7i', 9994, 0, 0, 0, 0, 0, (100 + 8) // 2)
    shx_header += struct.pack('<2i4d4d', 1000, 5, *box, 0, 0, 0, 0)
    shx = shx_header + struct.pack('>2i', 50, len(content) // 2)
    dbf = (struct.pack('<4BIHH20x', 3, 126, 12, 3, 1, 65, 11)
           + b'ID\0\0\0\0\0\0\0\0\0N' + b'\0' * 4
           + struct.pack('<B', 10) + b'\0' * 15 + b'\r'
           + b' ' + b'1'.rjust(10) + b'\x1a')
    return shp, shx, dbf


def kml_text():
    """Return the outline as KML."""
    def coords(ring):
        return ' '.join('%.7f,%.7f,0' % p for p in ring)
    return ('<?xml version="1.0" encoding="UTF-8"?>\n'
            '<kml xmlns="http://www.opengis.net/kml/2.2"><Document>'
            '<Placemark><name>Test reserve</name><Polygon>'
            '<outerBoundaryIs><LinearRing><coordinates>'
            + coords(OUTER) +
            '</coordinates></LinearRing></outerBoundaryIs>'
            '<innerBoundaryIs><LinearRing><coordinates>'
            + coords(HOLE) +
            '</coordinates></LinearRing></innerBoundaryIs>'
            '</Polygon></Placemark></Document></kml>\n')


def main():
    """Write the three test files."""
    os.makedirs(HERE, exist_ok=True)
    utm_rings = [[to_utm(*p) for p in OUTER],
                 [to_utm(*p) for p in HOLE]]
    shp, shx, dbf = shapefile(utm_rings)
    with zipfile.ZipFile(os.path.join(HERE, 'test-reserve-utm35s.zip'),
                         'w', zipfile.ZIP_DEFLATED) as z:
        z.writestr('test-reserve.shp', shp)
        z.writestr('test-reserve.shx', shx)
        z.writestr('test-reserve.dbf', dbf)
        z.writestr('test-reserve.prj', PRJ)
    kml = kml_text()
    with open(os.path.join(HERE, 'test-reserve.kml'), 'w',
              encoding='utf-8') as f:
        f.write(kml)
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, 'w', zipfile.ZIP_DEFLATED) as z:
        z.writestr('doc.kml', kml)
    with open(os.path.join(HERE, 'test-reserve.kmz'), 'wb') as f:
        f.write(buf.getvalue())
    print('written to', HERE)


if __name__ == '__main__':
    main()
