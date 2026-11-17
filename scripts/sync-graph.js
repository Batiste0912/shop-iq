import { readFileSync, writeFileSync } from 'node:fs';

const statePath = '.graph/state.json';
const state = JSON.parse(readFileSync(statePath, 'utf8'));

// Function to update dashboard HTML
function syncDashboard(stateObj) {
  const stateStr = JSON.stringify(stateObj);
  const graphDashPath = '.graph/dashboard.html';
  const rootDashPath = 'dashboard.html';

  let html = readFileSync(graphDashPath, 'utf8');
  html = html.replace(/\/\*STATE\*\/window\.STATE=[\s\S]*?\/\*END\*\//, `/*STATE*/window.STATE=${stateStr};/*END*/`);
  
  writeFileSync(graphDashPath, html, 'utf8');
  writeFileSync(rootDashPath, html, 'utf8');
}

syncDashboard(state);
console.log('Graph dashboard synced');
