import { authenticatedClient } from './client';

export const operations = authenticatedClient('/api/operations');
export const getInventory = async () => (await operations.get('/inventory')).data;
