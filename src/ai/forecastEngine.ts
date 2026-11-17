import { MCPServer } from '../mcp/server.ts';

export interface HourlyForecast {
  hour: number;
  label: string;
  projected_revenue: number;
  pedestrian_traffic: number;
  weather_condition: string;
  is_peak: boolean;
}

export interface DailyForecast {
  date: string;
  projected_revenue: number;
  baseline_revenue: number;
  boost_percentage: number;
  pedestrian_footfall: number;
  dominant_weather: string;
  hourly_curve: HourlyForecast[];
  scenario_applied?: string;
}

export class ForecastEngine {
  private mcp: MCPServer;

  constructor(mcp: MCPServer) {
    this.mcp = mcp;
  }

  public async generateDailyForecast(date: string = '2026-11-16'): Promise<DailyForecast> {
    const baselineRes = await this.mcp.executeTool('get_sales_baseline', { day_of_week: 6 });
    const weatherRes = await this.mcp.executeTool('get_boston_weather', { date });
    const eventsRes = await this.mcp.executeTool('get_boston_events', { date });
    const inventoryRes = await this.mcp.executeTool('get_stand_inventory');

    const products = inventoryRes.data?.items || [];
    
    // Calculate baseline: from historical sales or derived from real products catalog
    let baselineRev = baselineRes.data?.average_revenue || 0;
    if (baselineRev <= 0 && products.length > 0) {
      // Derive baseline from merchant real products (assuming average turnover of stock)
      baselineRev = Math.round(
        products.reduce((acc: number, p: any) => acc + (Number(p.price) || 0) * Math.min(Number(p.stock) || 10, 15), 0)
      );
      if (baselineRev === 0) baselineRev = 850;
    } else if (baselineRev <= 0) {
      baselineRev = 950;
    }

    // Impact calculations from real Boston autonomous context
    let multiplier = 1.0;
    let footfall = 3500;
    let hasBigEvent = false;

    if (eventsRes.data?.events && eventsRes.data.events.length > 0) {
      for (const e of eventsRes.data.events) {
        const title = e.title || e.name || '';
        if (title.toLowerCase().includes('celtics')) {
          multiplier += 0.25;
          footfall += 1800;
          hasBigEvent = true;
        } else if (title.toLowerCase().includes('market') || title.toLowerCase().includes('marché')) {
          multiplier += 0.12;
          footfall += 600;
        } else {
          multiplier += 0.08;
          footfall += 400;
        }
      }
    }

    const currentWeather = weatherRes.data?.current || (weatherRes.data?.forecast && weatherRes.data.forecast[0]) || { temp_c: -2, condition: 'Froid Sec' };
    if (currentWeather.temp_c < 0) {
      multiplier += 0.15; // Cold weather boosts comforting warm snacks & drinks
    }

    const projectedRevenue = Math.round(baselineRev * multiplier);
    const boostPct = Math.round(((projectedRevenue - baselineRev) / baselineRev) * 100);

    // Hourly Curve generation from 10h to 20h
    const hours = [10, 12, 14, 16, 18, 20];
    const curveDistribution = [0.08, 0.14, 0.15, 0.20, 0.30, 0.13];

    const weatherCondStr = `${currentWeather.temp_c > 0 ? `+${currentWeather.temp_c}` : currentWeather.temp_c}°C ${currentWeather.condition}`;

    const hourlyCurve: HourlyForecast[] = hours.map((hour, idx) => {
      const share = curveDistribution[idx];
      const hourRev = Math.max(1, Math.round(projectedRevenue * share));
      const isPeak = hour === 18 && hasBigEvent;

      return {
        hour,
        label: `${hour}h00`,
        projected_revenue: hourRev,
        pedestrian_traffic: Math.round(footfall * (share * 1.2)),
        weather_condition: weatherCondStr,
        is_peak: isPeak
      };
    });

    return {
      date,
      projected_revenue: projectedRevenue,
      baseline_revenue: baselineRev,
      boost_percentage: boostPct,
      pedestrian_footfall: footfall,
      dominant_weather: weatherCondStr,
      hourly_curve: hourlyCurve
    };
  }
}
