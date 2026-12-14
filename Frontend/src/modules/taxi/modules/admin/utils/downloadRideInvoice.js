import toast from 'react-hot-toast';
import { TAXI_API_BASE, getAdminToken } from '@taxi/shared/api/session';

/// The server's invoice PDF (admin copy) of a trip or delivery at any stage.
/// Used by the Trips and Deliveries lists.
export const downloadInvoice = async (row) => {
  try {
    const token = getAdminToken();
    const res = await fetch(
      `${TAXI_API_BASE}/admin/rides/${row.id}/invoice`,
      { headers: token ? { Authorization: `Bearer ${token}` } : {} },
    );
    if (!res.ok) throw new Error(`Invoice failed (${res.status})`);
    const blob = await res.blob();
    const name = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') || '')?.[1] || `${row.requestId}.pdf`;
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  } catch (err) {
    console.error(err);
    toast.error('Could not download the invoice');
  }
};
