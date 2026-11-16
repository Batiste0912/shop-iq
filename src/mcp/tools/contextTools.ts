import { DatabaseSync } from 'node:sqlite';
import { getBostonWeather, getBostonEvents } from '../../db/repositories.ts';

export function getBostonWeatherTool(db: DatabaseSync, date?: string) {
  const targetDate = date || '2026-11-16';
  const weather = getBostonWeather(db, targetDate);
  const avgTemp = weather.length > 0 
    ? Math.round(weather.reduce((acc, w) => acc + w.temperature_c, 0) / weather.length) 
    : -2;

  return {
    date: targetDate,
    average_temp_c: avgTemp,
    is_freezing: avgTemp <= 0,
    weather
  };
}

export function getBostonEventsTool(db: DatabaseSync, date?: string) {
  const targetDate = date || '2026-11-16';
  const events = getBostonEvents(db, targetDate);
  const totalAttendance = events.reduce((acc, e) => acc + e.expected_attendance, 0);

  return {
    date: targetDate,
    total_events: events.length,
    total_expected_attendance: totalAttendance,
    events
  };
}
