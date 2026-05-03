import api from './api';

// Open the Razorpay Checkout for an awarded auction. On success, calls
// /payment/verify and resolves with { ok: true, payment_status }. On failure
// or dismissal, rejects with an Error whose message is safe to show to the
// user.
//
// Caller is responsible for refreshing any local auction state on success.
export function payForAuction({ auctionId, prefill = {}, onSuccess } = {}) {
  return new Promise(async (resolve, reject) => {
    if (!auctionId) {
      reject(new Error('Missing auction id'));
      return;
    }
    if (typeof window === 'undefined' || !window.Razorpay) {
      reject(new Error('Payment SDK failed to load. Refresh and try again.'));
      return;
    }

    let order;
    try {
      const { data } = await api.post(`/auctions/${auctionId}/payment/order`);
      order = data;
    } catch (err) {
      reject(new Error(err?.response?.data?.detail || 'Could not start payment.'));
      return;
    }

    const rzp = new window.Razorpay({
      key: order.key_id,
      amount: order.amount,
      currency: order.currency,
      order_id: order.razorpay_order_id,
      name: 'CampusBid',
      description: order.auction_title || 'Auction payment',
      theme: { color: '#f5c842' },
      prefill,
      modal: {
        ondismiss: () => reject(new Error('Payment cancelled')),
      },
      handler: async (response) => {
        try {
          const { data } = await api.post(`/auctions/${auctionId}/payment/verify`, {
            razorpay_order_id: response.razorpay_order_id,
            razorpay_payment_id: response.razorpay_payment_id,
            razorpay_signature: response.razorpay_signature,
          });
          if (typeof onSuccess === 'function') {
            try { await onSuccess(data); } catch { /* swallow caller errors */ }
          }
          resolve(data);
        } catch (err) {
          reject(new Error(err?.response?.data?.detail || 'Payment verification failed.'));
        }
      },
    });

    rzp.on('payment.failed', (resp) => {
      reject(new Error(resp?.error?.description || 'Payment failed. Please try again.'));
    });
    rzp.open();
  });
}
