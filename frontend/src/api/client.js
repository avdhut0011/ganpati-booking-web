import axios from 'axios';
import { receiptUrl } from './origin';

export const publicClient = axios.create({ baseURL: __API_ORIGIN__ });
export const fileLink = path => receiptUrl(__API_ORIGIN__ || window.location.origin, path);

export function authenticatedClient(baseURL) {
  const client = axios.create({ baseURL: __API_ORIGIN__ + baseURL });
  client.interceptors.request.use(config => {
    const token = localStorage.getItem('ganpati_admin_token');
    const stall = config.scope ? config.scope.id : sessionStorage.getItem('selectedStall');
    if (token) config.headers.Authorization = `Bearer ${token}`;
    const season = config.scope ? config.scope.season : sessionStorage.getItem('season');
    if (season) config.headers['X-Season'] = season;
    if (stall) config.headers['X-Stall-Id'] = stall;
    return config;
  });
  client.interceptors.response.use(response => response, error => {
    const token = localStorage.getItem('ganpati_admin_token');
    if (error.response?.status === 401 && token &&
        error.config?.headers?.Authorization === `Bearer ${token}`) {
      localStorage.removeItem('ganpati_admin_token');
      sessionStorage.removeItem('selectedStall');
      window.location.replace('/login');
    }
    return Promise.reject(error);
  });
  return client;
}
