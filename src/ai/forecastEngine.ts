import { MCPServer } from '../mcp/server.ts';

export type SupportedLocale = 'fr' | 'en';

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

const WEATHER_LABELS: Record<string, { fr: string; en: string }> = {
  snow: { fr: 'Neige', en: 'Snow' },
  cold: { fr: 'Froid sec', en: 'Cold' },
  clear: { fr: 'Dégagé', en: 'Clear' },
  rain: { fr: 'Pluie froide', en: 'Cold Rain' },
};

function localizeWeatherCondition(rawCondition: string | undefined, locale: SupportedLocale): string {
  const key = (rawCondition || '').trim().toLowerCase();
  if (key && WEATHER_LABELS[key]) {
    return WEATHER_LABELS[key][locale];
  }
  if (rawCondition && rawCondition.trim().length > 0) {
    return rawCondition.trim();
  }
  return locale === 'en' ? 'Cold' : 'Froid sec';
}

export class ForecastEngine {
  private mcp: MCPServer;

  constructor(mcp: MCPServer) {
    this.mcp = mcp;
  }

  public async generateDailyForecast(
    date: string = '2026-11-16',
    locale: SupportedLocale = 'fr'
  ): Promise<DailyForecast> {
    const parsedDate = Date.parse(`${date}T12:00:00Z`);
    const dayOfWeek = Number.isNaN(parsedDate) ? 6 : new Date(parsedDate).getUTCDay();

    const [baselineRes, weatherRes, eventsRes, inventoryRes] = await Promise.all([
      this.mcp.executeTool('get_sales_baseline', { day_of_week: dayOfWeek }),
      this.mcp.executeTool('get_boston_weather', { date }),
      this.mcp.executeTool('get_boston_events', { date }),
      this.mcp.executeTool('get_stand_inventory'),
    ]);

    const products = inventoryRes.data?.products || inventoryRes.data?.items || [];

    const weatherEntries = weatherRes.data?.weather || weatherRes.data?.forecast || [];
    const primaryWeather =
      weatherRes.data?.current ||
      weatherEntries.find((w: any) => Number(w.hour) === 12) ||
      weatherEntries[0];
    const tempC = Number(
      primaryWeather?.temperature_c ??
      primaryWeather?.temp_c ??
      weatherRes.data?.average_temp_c ??
      -2
    );
    const condLabel = localizeWeatherCondition(primaryWeather?.condition, locale);
    const weatherCondStr = `${tempC > 0 ? `+${tempC}` : tempC}°C ${condLabel}`;

    let baselineRev = Number(baselineRes.data?.average_revenue || 0);
    if (baselineRev <= 0 && products.length > 0) {
      baselineRev = Math.round(
        products.reduce(
          (acc: number, p: any) => acc + (Number(p.price) || 0) * Math.min(Number(p.stock) || 10, 15),
          0
        )
      );
    }

    if (products.length === 0 && baselineRev <= 0) {
      return {
        date,
        projected_revenue: 0,
        baseline_revenue: 0,
        boost_percentage: 0,
        pedestrian_footfall: 0,
        dominant_weather: weatherCondStr,
        hourly_curve: [],
      };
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

    if (tempC < 0) {
      multiplier += 0.15; // Cold weather boosts comforting warm snacks & drinks
    }

    const projectedRevenue = Math.round(baselineRev * multiplier);
    const boostPct = baselineRev > 0
      ? Math.round(((projectedRevenue - baselineRev) / baselineRev) * 100)
      : 0;

    // Hourly Curve generation from 10h to 20h
    const hours = [10, 12, 14, 16, 18, 20];
    const curveDistribution = [0.08, 0.14, 0.15, 0.20, 0.30, 0.13];

    const hourlyCurve: HourlyForecast[] = hours.map((hour, idx) => {
      const share = curveDistribution[idx];
      const hourRev = projectedRevenue > 0 ? Math.max(1, Math.round(projectedRevenue * share)) : 0;
      const isPeak = hour === 18 && hasBigEvent;

      return {
        hour,
        label: locale === 'en' ? `${hour}:00` : `${hour}h00`,
        projected_revenue: hourRev,
        pedestrian_traffic: Math.round(footfall * (share * 1.2)),
        weather_condition: weatherCondStr,
        is_peak: isPeak,
      };
    });

    return {
      date,
      projected_revenue: projectedRevenue,
      baseline_revenue: baselineRev,
      boost_percentage: boostPct,
      pedestrian_footfall: footfall,
      dominant_weather: weatherCondStr,
      hourly_curve: hourlyCurve,
    };
  }
}
