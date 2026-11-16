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

    const baselineRev = baselineRes.data?.average_revenue || 1080;
    
    // Impact calculations
    let multiplier = 1.0;
    let footfall = 3500;
    let hasCeltics = false;

    if (eventsRes.data?.events) {
      for (const e of eventsRes.data.events) {
        if (e.title.includes('Celtics')) {
          multiplier += 0.25;
          footfall += 1500;
          hasCeltics = true;
        }
        if (e.category === 'market') {
          multiplier += 0.10;
        }
      }
    }

    if (weatherRes.data?.is_freezing) {
      multiplier += 0.15; // Cold weather boosts warm drinks and hot snacks
    }

    const projectedRevenue = Math.round(baselineRev * multiplier);
    const boostPct = Math.round(((projectedRevenue - baselineRev) / baselineRev) * 100);

    // Hourly Curve generation from 10h to 20h
    const hours = [10, 12, 14, 16, 18, 20];
    const curveDistribution = [0.08, 0.14, 0.15, 0.20, 0.30, 0.13];

    const hourlyCurve: HourlyForecast[] = hours.map((hour, idx) => {
      const share = curveDistribution[idx];
      const hourRev = Math.round(projectedRevenue * share);
      const isPeak = hour === 18 && hasCeltics;

      return {
        hour,
        label: `${hour}h00`,
        projected_revenue: hourRev,
        pedestrian_traffic: Math.round(footfall * (share * 1.2)),
        weather_condition: '-2°C Neige',
        is_peak: isPeak
      };
    });

    return {
      date,
      projected_revenue: projectedRevenue,
      baseline_revenue: baselineRev,
      boost_percentage: boostPct,
      pedestrian_footfall: footfall,
      dominant_weather: '-2°C • Neige fine',
      hourly_curve: hourlyCurve
    };
  }

  public async simulateScenario(scenarioName: string): Promise<DailyForecast> {
    const base = await this.generateDailyForecast();

    switch (scenarioName) {
      case 'rain': {
        const reducedRev = Math.round(base.baseline_revenue * 0.75);
        return {
          ...base,
          scenario_applied: 'rain',
          projected_revenue: reducedRev,
          boost_percentage: -25,
          pedestrian_footfall: 1800,
          dominant_weather: '3°C • Pluie battante & rafales',
          hourly_curve: base.hourly_curve.map(h => ({
            ...h,
            projected_revenue: Math.round(h.projected_revenue * 0.65),
            is_peak: false
          }))
        };
      }

      case 'celtics': {
        const boostedRev = Math.max(Math.round(base.projected_revenue * 1.15), Math.round(base.baseline_revenue * 1.48));
        return {
          ...base,
          scenario_applied: 'celtics',
          projected_revenue: boostedRev,
          boost_percentage: 48,
          pedestrian_footfall: 5600,
          dominant_weather: '-1°C • Soirée TD Garden',
          hourly_curve: base.hourly_curve.map(h => ({
            ...h,
            projected_revenue: h.hour === 18 ? Math.round(h.projected_revenue * 1.6) : h.projected_revenue,
            is_peak: h.hour === 18
          }))
        };
      }

      case 'sunny': {
        const sunnyRev = Math.round(base.baseline_revenue * 1.18);
        return {
          ...base,
          scenario_applied: 'sunny',
          projected_revenue: sunnyRev,
          boost_percentage: 18,
          pedestrian_footfall: 4900,
          dominant_weather: '6°C • Douceur & éclaircies',
          hourly_curve: base.hourly_curve.map(h => ({
            ...h,
            projected_revenue: Math.round(h.projected_revenue * 1.1),
            is_peak: h.hour === 14
          }))
        };
      }

      case 'snow':
      default:
        return {
          ...base,
          scenario_applied: 'snow'
        };
    }
  }
}
