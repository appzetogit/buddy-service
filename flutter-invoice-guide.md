# Flutter: invoice download (Food, Marketplace, Taxi)

The server builds the PDF. The app only downloads and opens it, so **do not draw an invoice in Flutter**.
If the app already calls these URLs, it gets the new design with no change.

## Endpoints (customer token, `Authorization: Bearer <token>`)

| Service | GET | When to show the button |
|---|---|---|
| Food | `/api/v1/food/orders/{orderId}/invoice` | on the order detail screen |
| Marketplace | `/api/v1/quick-commerce/orders/{orderId}/invoice` | on the order detail screen (`orderType == "quick"`) |
| Taxi ride / parcel | `/api/v1/taxi/rides/{rideId}/invoice` | only when `status == "completed"` |

`orderId` accepts the Mongo `_id` or the order number. Guest Marketplace orders pass `?sessionId=...` as they do
for order detail.

## Response

- `200`: binary `application/pdf`. The file name is in `Content-Disposition`.
- `401`: log in again.
- `404`: not this customer's order.
- `409` (taxi): the trip is not completed yet.
- `500`: show "Could not create the invoice" and let the user retry.

Errors are JSON (`{ "success": false, "message": "..." }`), so check the status before saving the file.

## Code

`pubspec.yaml`: `dio`, `path_provider`, `open_filex` (skip any you already have).

```dart
import 'package:dio/dio.dart';
import 'package:open_filex/open_filex.dart';
import 'package:path_provider/path_provider.dart';

enum InvoiceService { food, marketplace, taxi }

Future<void> downloadInvoice(Dio dio, InvoiceService service, String id) async {
  final path = switch (service) {
    InvoiceService.food => '/api/v1/food/orders/$id/invoice',
    InvoiceService.marketplace => '/api/v1/quick-commerce/orders/$id/invoice',
    InvoiceService.taxi => '/api/v1/taxi/rides/$id/invoice',
  };
  final dir = await getTemporaryDirectory();
  final file = '${dir.path}/Invoice-$id.pdf';
  // Dio throws on a non-2xx status and deletes the partial file.
  await dio.download(path, file);
  await OpenFilex.open(file);
}
```

`dio` is the app's existing instance with the base URL and the auth interceptor. If its base URL already ends
in `/api/v1`, drop that prefix from the paths.

Show a loader on the button while downloading, and catch `DioException` to show the message.

## Notes

- The driver and restaurant apps need no change.
- A field with no data prints as `-` (for example HSN for Marketplace items).
- Amounts are exactly what the order was charged; nothing is recalculated.
