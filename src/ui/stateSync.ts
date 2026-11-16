import { ApiClient } from './apiClient.ts';

export async function syncAppWithBackend(api: ApiClient): Promise<{ products: any[]; context: any }> {
  try {
    const [products, context] = await Promise.all([
      api.getProducts(),
      api.getContext()
    ]);
    return { products, context };
  } catch (err) {
    console.warn('Backend API not reachable, running in local in-memory fallback:', err);
    return { products: [], context: null };
  }
}
