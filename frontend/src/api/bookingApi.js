import { authenticatedClient } from './client';
const api = authenticatedClient('/api/bookings');

export const createBooking = async (data) => {
  // Map fields to Pydantic CreateBookingRequest schema
  const payload = {
    customerName: data.customerName,
    mobileNumber: data.mobileNumber,
    emailId: data.emailId || '-',
    statueNumber: data.statueNumber,
    statueImageBase64: data.statueImageBase64 || '',
    bookingDate: data.bookingDate || '',
    totalAmount: parseFloat(data.totalAmount) || 0,
    advanceAmount: parseFloat(data.advanceAmount) || 0,
    paymentMode: data.paymentMode || 'कॅश',
    bookedByOwner: data.bookedByOwner || 'शिव',
  };

  const response = await api.post('/', payload);
  return response.data;
};

export const getAllBookings = async () => {
  const response = await api.get('/');
  return response.data?.bookings || [];
};

export const searchBooking = async (query) => {
  const response = await api.get(`/search?q=${encodeURIComponent(query)}`);
  return response.data;
};

export const markBookingPaid = async (bookingId, payload) => {
  const response = await api.patch(`/${bookingId}/pay`, payload);
  return response.data;
};

export const cancelBooking = async (bookingId, payload) => {
  const response = await api.patch(`/${bookingId}/cancel`, payload);
  return response.data;
};

export const refundBooking = async (bookingId, data) =>
  (await api.post(`/${bookingId}/refund`, data)).data;

export const requestId = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2, '0')).join('');

export function financialError(error) {
  const detail = error.response?.data?.detail;
  if (typeof detail === 'string') return detail;
  return detail ? 'रक्कम आणि इतर तपशील तपासा.' : 'उत्तर मिळाले नाही. पुन्हा नोंद करण्यापूर्वी व्यवहार तपासा.';
}
