export class ApiClient {
  private baseUrl: string;

  constructor(baseUrl: string = '') {
    this.baseUrl = baseUrl.replace(/\/$/, '');
  }

  public async getProducts(): Promise<any[]> {
    const res = await fetch(`${this.baseUrl}/api/products`);
    if (!res.ok) throw new Error('Erreur chargement produits');
    return res.json();
  }

  public async createProduct(product: any): Promise<any> {
    const res = await fetch(`${this.baseUrl}/api/products`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(product)
    });
    if (!res.ok) throw new Error('Erreur création produit');
    return res.json();
  }

  public async deleteProduct(id: number): Promise<boolean> {
    const res = await fetch(`${this.baseUrl}/api/products/${id}`, {
      method: 'DELETE'
    });
    return res.ok;
  }

  public async getContext(date?: string): Promise<any> {
    const query = date ? `?date=${encodeURIComponent(date)}` : '';
    const res = await fetch(`${this.baseUrl}/api/context${query}`);
    if (!res.ok) throw new Error('Erreur chargement contexte');
    return res.json();
  }

  public async getDailyForecast(date?: string): Promise<any> {
    // In live mode, computes forecast via MCP or context
    const context = await this.getContext(date);
    return {
      date: date || '2026-11-16',
      context
    };
  }

  public async simulateScenario(scenario: string): Promise<any> {
    return {
      scenario,
      timestamp: new Date().toISOString()
    };
  }

  public async uploadCSV(csvContent: string): Promise<any> {
    // Basic CSV lines parser to send batch to API
    const lines = csvContent.trim().split(/\r?\n/).filter(l => l.trim().length > 0);
    const records = [];
    for (let i = 1; i < lines.length; i++) {
      const [date, prod, qty, total] = lines[i].split(',').map(s => s.trim());
      if (date && prod && qty && total) {
        records.push({
          date,
          day_of_week: 6,
          product_name: prod,
          quantity: parseInt(qty, 10),
          revenue: parseFloat(total)
        });
      }
    }

    const res = await fetch(`${this.baseUrl}/api/sales/import-batch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ records })
    });
    if (!res.ok) throw new Error('Erreur import CSV');
    return res.json();
  }
}
