import { DatabaseSync } from 'node:sqlite';
import type { WeatherData, LocalEvent } from './repositories.ts';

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
