/**
 * LocalPilot AI - Real UI Application State
 */

export interface AppStateData {
  onboardingCompleted: boolean;
  merchant: {
    id?: string;
    name: string;
    location: string;
    activity_type: string;
    instagram_handle: string;
    onboarding_completed: number;
  } | null;
  products: Array<{
    id?: number;
    name: string;
    category: string;
    price: number;
    cost: number;
    stock: number;
    threshold: number;
    perishable: number;
    expiry_date: string | null;
    sensitivity: string;
  }>;
  weather: Array<{
    hour: number;
    temp_c: number;
    condition: string;
    icon?: string;
  }>;
  events: Array<{
    name: string;
    location?: string;
    time: string;
    impact: string;
  }>;
  dailySales: Array<{
    date: string;
    total_revenue: number;
    transaction_count: number;
    star_product: string;
  }>;
}

export class AppState {
  data: AppStateData = {
    onboardingCompleted: false,
    merchant: null,
    products: [],
    weather: [],
    events: [],
    dailySales: []
  };

  baseUrl: string;

  constructor(baseUrl: string = '') {
    this.baseUrl = baseUrl;
  }

  async checkOnboardingStatus(): Promise<{ completed: boolean; merchant: any }> {
    try {
      const res = await fetch(`${this.baseUrl}/api/onboarding/status`);
      if (!res.ok) throw new Error(`HTTP error ${res.status}`);
      const json = await res.json();
      this.data.onboardingCompleted = Boolean(json.completed);
      this.data.merchant = json.merchant || null;
      return json;
    } catch (err) {
      console.warn('Failed to fetch onboarding status:', err);
      return { completed: false, merchant: null };
    }
  }

  async fetchProducts(): Promise<any[]> {
    try {
      const res = await fetch(`${this.baseUrl}/api/products`);
      if (!res.ok) throw new Error(`HTTP error ${res.status}`);
      const json = await res.json();
      this.data.products = Array.isArray(json) ? json : [];
      return this.data.products;
    } catch (err) {
      console.warn('Failed to fetch products:', err);
      return [];
    }
  }

  async fetchContext(): Promise<{ weather: any[]; events: any[] }> {
    try {
      const res = await fetch(`${this.baseUrl}/api/context`);
      if (!res.ok) throw new Error(`HTTP error ${res.status}`);
      const json = await res.json();
      this.data.weather = json.weather || [];
      this.data.events = json.events || [];
      return { weather: this.data.weather, events: this.data.events };
    } catch (err) {
      console.warn('Failed to fetch context:', err);
      return { weather: [], events: [] };
    }
  }

  async fetchSales(): Promise<any[]> {
    try {
      const res = await fetch(`${this.baseUrl}/api/sales/daily`);
      if (!res.ok) throw new Error(`HTTP error ${res.status}`);
      const json = await res.json();
      this.data.dailySales = Array.isArray(json) ? json : [];
      return this.data.dailySales;
    } catch (err) {
      console.warn('Failed to fetch sales:', err);
      return [];
    }
  }

  async loadInitialData(): Promise<AppStateData> {
    await this.checkOnboardingStatus();
    if (this.data.onboardingCompleted) {
      await Promise.all([
        this.fetchProducts(),
        this.fetchContext(),
        this.fetchSales()
      ]);
    }
    return this.data;
  }
}
