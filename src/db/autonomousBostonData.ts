import { DatabaseSync } from 'node:sqlite';
import type { WeatherData, LocalEvent } from './repositories.ts';

export type ContextLocale = 'fr' | 'en';

const WEATHER_CONDITION_LABELS: Record<string, { fr: string; en: string }> = {
  snow: { fr: 'Neige', en: 'Snow' },
  cold: { fr: 'Froid sec', en: 'Cold' },
  clear: { fr: 'Dégagé', en: 'Clear' },
  rain: { fr: 'Pluie froide', en: 'Cold Rain' },
};

const WEATHER_DESCRIPTION_EN: Record<string, string> = {
  "Chute de neige légère, brise d'est froide": 'Light snowfall, cold east breeze',
  'Froid polaire sec et ciel dégagé': 'Dry polar cold and clear skies',
  "Tempête de neige côtière (Nor'easter)": "Coastal snowstorm (Nor'easter)",
  'Gelée nocturne et vent mordant': 'Overnight frost and biting wind',
  "Belle éclaircie d'hiver sur Boston Common": 'Bright winter clearing over Boston Common',
  'Pluie froide verglaçante et vent de mer': 'Cold freezing rain and sea wind',
  'Temps couvert et froid persistant': 'Overcast skies and persistent cold',
  'Neige fine et poudreuse': 'Fine powdery snow',
  "Douceur d'après-midi ensoleillée": 'Mild sunny afternoon',
  'Froid vif et gelée blanche': 'Crisp cold and white frost',
  "Flurries d'hiver sur Tremont Street": 'Winter flurries on Tremont Street',
  'Ciel bleu d\'hiver et soleil bas': 'Winter blue sky and low sun',
  'Crachin froid et brouillard marin': 'Cold drizzle and sea fog',
  'Neige continue avant le week-end': 'Steady snow ahead of the weekend',
  'Dimanche hivernal lumineux sur Back Bay': 'Bright winter Sunday over Back Bay',
  'Bise sèche du nord-ouest sur Beacon Hill': 'Dry northwest breeze over Beacon Hill',
  'Premières neiges de décembre sur Boston Common': 'First December snow over Boston Common',
  'Froid piquant en soirée': 'Biting evening cold',
  "Ciel limpide et soleil d'hiver": 'Crisp clear sky and winter sun',
  'Averses froides côtières sur le port': 'Cold coastal showers over the harbor',
  'Averses de neige modérées pour le week-end': 'Moderate snow showers for the weekend',
};

const BOSTON_EVENT_TITLE_EN: Record<string, string> = {
  'Inauguration des Chalets du Boston Common': 'Boston Common Winter Chalets Opening',
  'Match NBA Celtics vs Knicks': 'NBA Game: Celtics vs Knicks',
  "Chorale d'Hiver & Décoration Frog Pond": 'Winter Choir & Frog Pond Holiday Decor',
  'Soirée Match Celtics vs Raptors & Fan Zone': 'Celtics vs Raptors Game Night & Fan Zone',
  'Marché Artisanal des Créateurs de Tremont': 'Tremont Artisans & Makers Market',
  "Flânerie d'Hiver & Vitrines Illuminées": 'Winter Stroll & Illuminated Window Displays',
  'Match NHL Bruins vs Canadiens': 'NHL Game: Bruins vs Canadiens',
  "Festival des Lanternes et Dégustation d'Érable": 'Lantern Festival & Maple Tasting',
  'Nocturne du Marché de Noël & Dégustations': 'Holiday Night Market & Tastings',
  'Match NBA Celtics vs Bucks': 'NBA Game: Celtics vs Bucks',
  'Dimanche Glisse en Famille Frog Pond': 'Sunday Family Ice Skating at Frog Pond',
  "Marché d'Antiquités & Brocante de Fête": 'Holiday Antiques & Vintage Market',
  "Concert Symphonique d'Hiver en Plein Air": 'Outdoor Winter Symphony Concert',
  'Match NBA Celtics vs 76ers': 'NBA Game: Celtics vs 76ers',
  'Grande Parade de Thanksgiving Boston Common': 'Boston Common Thanksgiving Parade',
  'Black Friday & Forte Affluence Commerces': 'Black Friday & High Retail Foot Traffic',
  'Illumination Officielle du Sapin de Faneuil Hall': 'Official Faneuil Hall Tree Lighting',
  "Marché des Artisans d'Hiver & Patinoire Frog Pond": 'Winter Artisans Market & Frog Pond Ice Rink',
  'Match NHL Bruins vs Rangers': 'NHL Game: Bruins vs Rangers',
  'Lancement des Illuminations de Noël de Copley Square': 'Copley Square Holiday Lights Kickoff',
  'Match NBA Celtics vs Heat': 'NBA Game: Celtics vs Heat',
  "Cérémonie de l'Arbre de Noël du Boston Common": 'Boston Common Christmas Tree Lighting Ceremony',
  'Soirée Nocturne des Chalets & Chorale de Beacon Hill': 'Chalet Late-Night Market & Beacon Hill Choir',
  'Grand Week-end Holiday Market & Village Gastronomique': 'Grand Weekend Holiday Market & Food Village',
};

function normalizeLocale(lang?: string): ContextLocale {
  if (typeof lang === 'string' && lang.trim().toLowerCase().startsWith('en')) {
    return 'en';
  }
  return 'fr';
}

export function localizeWeatherData<
  T extends { condition?: string; description: string; condition_label?: string },
>(entry: T, lang: string = 'fr'): T & { condition_label: string } {
  const locale = normalizeLocale(lang);
  const condKey = (entry.condition || '').trim().toLowerCase();
  const conditionLabel =
    WEATHER_CONDITION_LABELS[condKey]?.[locale] ??
    (locale === 'en' ? 'Winter Weather' : 'Météo hivernale');

  if (locale === 'en') {
    const translatedDescription = WEATHER_DESCRIPTION_EN[entry.description] ?? entry.description;
    return {
      ...entry,
      description: translatedDescription,
      condition_label: conditionLabel,
    };
  }

  return {
    ...entry,
    description: entry.description,
    condition_label: conditionLabel,
  };
}

export function localizeBostonEvent<T extends { title: string }>(
  event: T,
  lang: string = 'fr'
): T {
  const locale = normalizeLocale(lang);
  if (locale === 'en') {
    return {
      ...event,
      title: BOSTON_EVENT_TITLE_EN[event.title] ?? event.title,
    };
  }
  return { ...event };
}

export function generateBostonWinterWeather(): Omit<WeatherData, 'id'>[] {
  const weatherList: Omit<WeatherData, 'id'>[] = [];
  const baseDate = new Date('2026-11-15T00:00:00Z');

  // 21 days (2026-11-15 through 2026-12-05) of realistic Boston winter weather
  const dayPatterns = [
    { cond: 'snow', min: -4, max: -1, desc: 'Chute de neige légère, brise d\'est froide' },
    { cond: 'cold', min: -6, max: -2, desc: 'Froid polaire sec et ciel dégagé' },
    { cond: 'snow', min: -3, max: 0, desc: 'Tempête de neige côtière (Nor\'easter)' },
    { cond: 'cold', min: -7, max: -3, desc: 'Gelée nocturne et vent mordant' },
    { cond: 'clear', min: -2, max: 3, desc: 'Belle éclaircie d\'hiver sur Boston Common' },
    { cond: 'rain', min: 1, max: 4, desc: 'Pluie froide verglaçante et vent de mer' },
    { cond: 'cold', min: -4, max: 1, desc: 'Temps couvert et froid persistant' },
    { cond: 'snow', min: -5, max: -1, desc: 'Neige fine et poudreuse' },
    { cond: 'clear', min: -1, max: 5, desc: 'Douceur d\'après-midi ensoleillée' },
    { cond: 'cold', min: -6, max: -2, desc: 'Froid vif et gelée blanche' },
    { cond: 'snow', min: -3, max: 0, desc: 'Flurries d\'hiver sur Tremont Street' },
    { cond: 'clear', min: -2, max: 2, desc: 'Ciel bleu d\'hiver et soleil bas' },
    { cond: 'rain', min: 2, max: 5, desc: 'Crachin froid et brouillard marin' },
    { cond: 'snow', min: -4, max: -1, desc: 'Neige continue avant le week-end' },
    { cond: 'clear', min: -1, max: 3, desc: 'Dimanche hivernal lumineux sur Back Bay' },
    { cond: 'cold', min: -5, max: -1, desc: 'Bise sèche du nord-ouest sur Beacon Hill' },
    { cond: 'snow', min: -4, max: 0, desc: 'Premières neiges de décembre sur Boston Common' },
    { cond: 'cold', min: -6, max: -2, desc: 'Froid piquant en soirée' },
    { cond: 'clear', min: -2, max: 4, desc: 'Ciel limpide et soleil d\'hiver' },
    { cond: 'rain', min: 1, max: 4, desc: 'Averses froides côtières sur le port' },
    { cond: 'snow', min: -3, max: 0, desc: 'Averses de neige modérées pour le week-end' }
  ];

  for (let d = 0; d < 21; d++) {
    const currentDate = new Date(baseDate);
    currentDate.setUTCDate(baseDate.getUTCDate() + d);
    const dateStr = currentDate.toISOString().slice(0, 10);
    const pattern = dayPatterns[d % dayPatterns.length];

    for (let h = 0; h < 24; h++) {
      const hourFactor = Math.sin(((h - 8) / 24) * 2 * Math.PI);
      const temp = Math.round((pattern.min + ((pattern.max - pattern.min) * (hourFactor + 1) / 2)) * 10) / 10;
      const feelsLike = Math.round((temp - (h >= 17 || h <= 8 ? 4 : 2)) * 10) / 10;

      weatherList.push({
        date: dateStr,
        hour: h,
        temperature_c: temp,
        feels_like_c: feelsLike,
        condition: pattern.cond,
        description: pattern.desc
      });
    }
  }

  return weatherList;
}

export function getBostonEventsCalendar(): Omit<LocalEvent, 'id'>[] {
  const events: Omit<LocalEvent, 'id'>[] = [
    // Base Anchor Events (2026-11-15 through 2026-12-05)
    {
      date: '2026-11-15',
      time: '18:00',
      title: 'Inauguration des Chalets du Boston Common',
      location: 'Boston Common',
      category: 'market',
      expected_attendance: 5500,
      impact_level: 'high'
    },
    {
      date: '2026-11-16',
      time: '19:30',
      title: 'Match NBA Celtics vs Knicks',
      location: 'TD Garden',
      category: 'sports',
      expected_attendance: 19500,
      impact_level: 'high'
    },
    {
      date: '2026-11-16',
      time: '16:00',
      title: 'Chorale d\'Hiver & Décoration Frog Pond',
      location: 'Boston Common Frog Pond',
      category: 'market',
      expected_attendance: 4200,
      impact_level: 'high'
    },
    {
      date: '2026-11-17',
      time: '18:30',
      title: 'Soirée Match Celtics vs Raptors & Fan Zone',
      location: 'TD Garden - Causeway St',
      category: 'sports',
      expected_attendance: 19200,
      impact_level: 'high'
    },
    {
      date: '2026-11-17',
      time: '15:00',
      title: 'Marché Artisanal des Créateurs de Tremont',
      location: 'Boston Common - Tremont St',
      category: 'market',
      expected_attendance: 4800,
      impact_level: 'high'
    },
    {
      date: '2026-11-17',
      time: '17:00',
      title: 'Flânerie d\'Hiver & Vitrines Illuminées',
      location: 'Newbury Street - Back Bay',
      category: 'leisure',
      expected_attendance: 3600,
      impact_level: 'medium'
    },
    {
      date: '2026-11-18',
      time: '19:00',
      title: 'Match NHL Bruins vs Canadiens',
      location: 'TD Garden',
      category: 'sports',
      expected_attendance: 18200,
      impact_level: 'high'
    },
    {
      date: '2026-11-19',
      time: '17:00',
      title: 'Festival des Lanternes et Dégustation d\'Érable',
      location: 'Boston Common',
      category: 'market',
      expected_attendance: 5100,
      impact_level: 'high'
    },
    {
      date: '2026-11-20',
      time: '17:30',
      title: 'Nocturne du Marché de Noël & Dégustations',
      location: 'Boston Common',
      category: 'market',
      expected_attendance: 6200,
      impact_level: 'high'
    },
    {
      date: '2026-11-21',
      time: '20:00',
      title: 'Match NBA Celtics vs Bucks',
      location: 'TD Garden',
      category: 'sports',
      expected_attendance: 19800,
      impact_level: 'high'
    },
    {
      date: '2026-11-22',
      time: '14:00',
      title: 'Dimanche Glisse en Famille Frog Pond',
      location: 'Boston Common',
      category: 'leisure',
      expected_attendance: 3800,
      impact_level: 'medium'
    },
    {
      date: '2026-11-23',
      time: '16:30',
      title: 'Marché d\'Antiquités & Brocante de Fête',
      location: 'Beacon Hill - Charles St',
      category: 'market',
      expected_attendance: 3200,
      impact_level: 'medium'
    },
    {
      date: '2026-11-24',
      time: '18:00',
      title: 'Concert Symphonique d\'Hiver en Plein Air',
      location: 'Faneuil Hall Marketplace',
      category: 'culture',
      expected_attendance: 4500,
      impact_level: 'high'
    },
    {
      date: '2026-11-25',
      time: '19:30',
      title: 'Match NBA Celtics vs 76ers',
      location: 'TD Garden',
      category: 'sports',
      expected_attendance: 19500,
      impact_level: 'high'
    },
    {
      date: '2026-11-26',
      time: '11:00',
      title: 'Grande Parade de Thanksgiving Boston Common',
      location: 'Boston Common',
      category: 'leisure',
      expected_attendance: 12500,
      impact_level: 'high'
    },
    {
      date: '2026-11-27',
      time: '10:00',
      title: 'Black Friday & Forte Affluence Commerces',
      location: 'Newbury Street - Back Bay',
      category: 'market',
      expected_attendance: 8500,
      impact_level: 'high'
    },
    {
      date: '2026-11-28',
      time: '18:30',
      title: 'Illumination Officielle du Sapin de Faneuil Hall',
      location: 'Faneuil Hall Marketplace',
      category: 'market',
      expected_attendance: 7800,
      impact_level: 'high'
    },
    {
      date: '2026-11-29',
      time: '15:00',
      title: 'Marché des Artisans d\'Hiver & Patinoire Frog Pond',
      location: 'Boston Common',
      category: 'market',
      expected_attendance: 5400,
      impact_level: 'high'
    },
    {
      date: '2026-11-30',
      time: '19:00',
      title: 'Match NHL Bruins vs Rangers',
      location: 'TD Garden',
      category: 'sports',
      expected_attendance: 18500,
      impact_level: 'high'
    },
    {
      date: '2026-12-01',
      time: '17:30',
      title: 'Lancement des Illuminations de Noël de Copley Square',
      location: 'Copley Square - Back Bay',
      category: 'holiday',
      expected_attendance: 6400,
      impact_level: 'high'
    },
    {
      date: '2026-12-02',
      time: '19:30',
      title: 'Match NBA Celtics vs Heat',
      location: 'TD Garden',
      category: 'sports',
      expected_attendance: 19500,
      impact_level: 'high'
    },
    {
      date: '2026-12-03',
      time: '18:00',
      title: 'Cérémonie de l\'Arbre de Noël du Boston Common',
      location: 'Boston Common',
      category: 'holiday',
      expected_attendance: 9200,
      impact_level: 'high'
    },
    {
      date: '2026-12-04',
      time: '17:00',
      title: 'Soirée Nocturne des Chalets & Chorale de Beacon Hill',
      location: 'Boston Common - Tremont St',
      category: 'market',
      expected_attendance: 6800,
      impact_level: 'high'
    },
    {
      date: '2026-12-05',
      time: '13:00',
      title: 'Grand Week-end Holiday Market & Village Gastronomique',
      location: 'Seaport & Boston Common',
      category: 'market',
      expected_attendance: 11200,
      impact_level: 'high'
    }
  ];

  return events;
}

export function seedAutonomousContext(db: DatabaseSync): void {
  // Weather
  db.exec('DELETE FROM boston_weather;');
  const insertWeather = db.prepare(`
    INSERT INTO boston_weather (date, hour, temperature_c, feels_like_c, condition, description)
    VALUES (?, ?, ?, ?, ?, ?)
  `);

  const weather = generateBostonWinterWeather();
  for (const w of weather) {
    insertWeather.run(w.date, w.hour, w.temperature_c, w.feels_like_c, w.condition, w.description);
  }

  // Events
  db.exec('DELETE FROM boston_events;');
  const insertEvent = db.prepare(`
    INSERT INTO boston_events (date, time, title, location, category, expected_attendance, impact_level)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  const events = getBostonEventsCalendar();
  for (const e of events) {
    insertEvent.run(e.date, e.time, e.title, e.location, e.category, e.expected_attendance, e.impact_level);
  }
}
