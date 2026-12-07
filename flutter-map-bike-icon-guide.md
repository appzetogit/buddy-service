# Buddy bike icon on the map: Flutter guide (Driver app + User app)

The client wants this rider icon for **bike** orders in Food, Marketplace (Quick Commerce) and Taxi / Parcel, on the map and moving along the route line.

**Icon:** `https://sooperbuddy.in/buddy-bike.png` (256x256, transparent, the bike faces **up / north**)

Download it once and add it to the app as an asset (`assets/map/buddy_bike.png`), so the marker never waits for the network.

## All vehicle icons (same green Buddy theme, face north, 256x256 transparent)

| Vehicle | URL |
|---|---|
| Bike | `https://sooperbuddy.in/buddy-bike.png` |
| Auto | `https://sooperbuddy.in/map-vehicles/buddy-auto.png` |
| Car / Cab | `https://sooperbuddy.in/map-vehicles/buddy-car.png` |
| SUV | `https://sooperbuddy.in/map-vehicles/buddy-suv.png` |
| Premium | `https://sooperbuddy.in/map-vehicles/buddy-premium.png` |
| Luxury | `https://sooperbuddy.in/map-vehicles/buddy-luxury.png` |
| Mini truck | `https://sooperbuddy.in/map-vehicles/buddy-minitruck.png` |
| Truck | `https://sooperbuddy.in/map-vehicles/buddy-truck.png` |

The same marker code and route snapping below apply to every vehicle. For Taxi, `vehicleIconUrl` in the ride payload already points to these for new rides.

## Which icon to use

| Job | Icon |
|---|---|
| Food / Marketplace delivery, rider on a bike or scooter | `buddy_bike.png` |
| Taxi / Parcel ride with a bike | `vehicleIconUrl` from the ride payload (it is this icon for new rides); if empty, `buddy_bike.png` |
| Taxi with car / auto / truck | `vehicleIconUrl`; if empty, the matching URL from the table above |

## Marker (google_maps_flutter)

```dart
final bikeIcon = await BitmapDescriptor.asset(
  const ImageConfiguration(size: Size(64, 64)), // google_maps_flutter 2.9+; older: BitmapDescriptor.fromAssetImage
  'assets/map/buddy_bike.png',
);

Marker riderMarker(LatLng position, double heading) => Marker(
      markerId: const MarkerId('rider'),
      position: position,
      icon: bikeIcon,
      rotation: heading,          // degrees, 0 = north
      flat: true,                 // turns with the map
      anchor: const Offset(0.5, 0.5),
      zIndexInt: 10,              // above the polyline (older versions: zIndex: 10)
    );
```

## Keeping the bike on the polyline

GPS drifts a few metres off the road. Show the bike at the nearest point of the route and point it along that segment. If the rider is more than 40 m from the route, show the real position (they took another road; re-fetch the route).

```dart
import 'dart:math' as math;
import 'package:geolocator/geolocator.dart';

({LatLng position, double heading}) snapToRoute(LatLng gps, List<LatLng> route, double fallbackHeading) {
  var best = (position: gps, heading: fallbackHeading);
  var bestDistance = 40.0; // metres
  final kx = math.cos(gps.latitude * math.pi / 180);
  for (var i = 0; i < route.length - 1; i++) {
    final a = route[i], b = route[i + 1];
    final dx = (b.longitude - a.longitude) * kx, dy = b.latitude - a.latitude;
    final len = dx * dx + dy * dy;
    if (len == 0) continue;
    final t = (((gps.longitude - a.longitude) * kx * dx + (gps.latitude - a.latitude) * dy) / len).clamp(0.0, 1.0);
    final p = LatLng(a.latitude + dy * t, a.longitude + (b.longitude - a.longitude) * t);
    final d = Geolocator.distanceBetween(gps.latitude, gps.longitude, p.latitude, p.longitude);
    if (d < bestDistance) {
      bestDistance = d;
      best = (position: p, heading: (math.atan2(dx, dy) * 180 / math.pi + 360) % 360);
    }
  }
  return best;
}
```

Use the snapped position only for drawing; keep sending the real GPS to the server.

## Test

1. Food order, Marketplace order and Taxi bike ride each show the new icon.
2. The bike points in the direction of travel, also on turns.
3. It stays on the route line and is drawn above it.
