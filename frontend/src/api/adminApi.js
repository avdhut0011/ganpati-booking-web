import { authenticatedClient, publicClient } from './client';
const api = authenticatedClient('/api/admin');
const stalls = authenticatedClient('/api/stalls');

export const adminLogin = async (username, password) => {
  const formData = new URLSearchParams();
  formData.append('username', username);
  formData.append('password', password);
  
  const response = await publicClient.post('/api/admin/login', formData, {
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded'
    }
  });
  return response.data;
};

export const updateProfile = async data => (await api.put('/me', data)).data;

export const getAdminMe = async (scope) => {
  const response = await api.get('/me', {scope});
  return response.data;
};

export const getOwners = async () => {
  const response = await api.get('/owners');
  return response.data;
};

export const createOwner = async (data) => {
  const response = await api.post('/owners', data);
  return response.data;
};

export const updateOwner = async (id, data) => {
  const response = await api.put(`/owners/${id}`, data);
  return response.data;
};

export const deleteOwner = async (id) => {
  const response = await api.delete(`/owners/${id}`);
  return response.data;
};

export const getAdminBookings = async () => {
  const response = await api.get('/bookings');
  return response.data?.bookings || [];
};

export const updateBooking = async (id, data) => {
  const response = await api.put(`/bookings/${id}`, data);
  return response.data;
};

export const deleteBooking = async (id) => {
  const response = await api.delete(`/bookings/${id}`);
  return response.data;
};

export const getStats = async (day) => {
  const response = await api.get('/stats', { params: { day: day || undefined } });
  return response.data;
};

export const exportCsv = async () => {
  const response = await api.get('/export/csv', { responseType: 'blob' });
  const url = window.URL.createObjectURL(new Blob([response.data]));
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', `ganpati_bookings_${new Date().toISOString().slice(0,10)}.csv`);
  document.body.appendChild(link);
  link.click();
  link.remove();
};

export const changePassword = async (data) => {
  const response = await api.post('/change-password', data);
  return response.data;
};

export const getStalls = async () => {
  const response = await stalls.get('/');
  return response.data?.stalls || [];
};

export const createStall = async (data) => {
  const response = await stalls.post('/', data);
  return response.data;
};

export const updateStall = async (id, data) => {
  const response = await stalls.put(`/${id}`, data);
  return response.data;
};

export const getSetupStatus = async () => {
  const response = await publicClient.get('/api/setup/status');
  return response.data;
};

export const initFirstTimeSetup = async (data, key) => {
  const response = await publicClient.post('/api/setup/init', data, { headers: { 'X-Setup-Key': key } });
  return response.data;
};

export const getActiveOwners = async () => {
  const response = await api.get('/active-owners');
  return Array.isArray(response.data) ? response.data : [];
};

export const getAIInsights = async (language = 'mr') => {
  const response = await api.get('/ai/insights', { params: { language } });
  return response.data;
};

export const askAIQuery = async (query, language = 'mr') => {
  const response = await api.post('/ai/query', { query, language });
  return response.data;
};

export const getAIStatus = async () => {
  const response = await api.get('/ai/status');
  return response.data;
};

export const saveAIApiKey = async (apiKey) => {
  const response = await api.post('/ai/api-key', { apiKey });
  return response.data;
};

