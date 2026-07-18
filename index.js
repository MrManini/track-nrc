require('dotenv').config();
const axios = require('axios');
const cheerio = require('cheerio');
const fs = require('fs');
const path = require('path');

const STATE_FILE = path.join(__dirname, 'state.json');
const CHECK_INTERVAL_MS = (parseInt(process.env.CHECK_INTERVAL_MINUTES || '10', 10)) * 60 * 1000;

const NRC_LIST = (process.env.NRC_LIST || '').split(',').map(s => s.trim()).filter(Boolean);

const NTFY_TOPIC = process.env.NTFY_TOPIC;

const BASE_URL = 'https://guayacan02.uninorte.edu.co/4PL1CACI0N35/registro/resultado_nrc1.php';

function loadState() {
  if (!fs.existsSync(STATE_FILE)) return {};
  return JSON.parse(fs.readFileSync(STATE_FILE, 'utf-8'));
}

function saveState(state) {
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
}

async function fetchNRC(nrc) {
  const payload = new URLSearchParams({
    valida: 'OK',
    nrc: nrc,
    BtnNRC: 'Buscar',
    datos_periodo: process.env.PERIODO_CODE || '202630',
    nom_periodo: process.env.PERIODO_NAME || 'Segundo Semestre 2026',
    datos_nivel: 'PR',
    nom_nivel: 'Pregrado',
  });

  const res = await axios.post(BASE_URL, payload.toString(), {
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'User-Agent': 'Mozilla/5.0',
      'Origin': 'https://guayacan02.uninorte.edu.co',
      'Referer': 'https://guayacan02.uninorte.edu.co/4PL1CACI0N35/registro/consulta_horarios.php',
    },
    timeout: 15000,
    validateStatus: () => true,
  });

  return res.data;
}

function parseResult(html) {
  const $ = cheerio.load(html);
  const text = $('body').text().replace(/\s+/g, ' ').trim();

  const seatsMatch = text.match(/Cupos Disponibles Totales:\s*(\d+)/i);
  if (!seatsMatch) return null;

  const nameMatch = text.match(/^([A-ZÁÉÍÓÚÑ0-9 .,-]{4,})Departamento:/);

  return {
    seats: parseInt(seatsMatch[1], 10),
    name: nameMatch ? nameMatch[1].trim() : null,
  };
}

async function notify(title, message) {
  if (!NTFY_TOPIC) {
    console.log('[notify skipped, NTFY_TOPIC not set]', title, '-', message);
    return;
  }
  try {
    await axios.post(`https://ntfy.sh/${NTFY_TOPIC}`, message, {
      headers: { 'Title': title, 'Priority': 'default' },
    });
  } catch (err) {
    console.error('Failed to send ntfy notification:', err.message);
  }
}

async function checkOne(nrc, state) {
  try {
    const html = await fetchNRC(nrc);
    const parsed = parseResult(html);

    if (!parsed) {
      console.warn(`[${nrc}] Could not find seat count in the response.`);
      return;
    }

    const prev = state[nrc]?.seats;
    const label = parsed.name || nrc;

    if (prev === undefined) {
      console.log(`[${nrc}] First check — "${label}": ${parsed.seats} cupos`);
    } else if (prev !== parsed.seats) {
      const arrow = parsed.seats > prev ? 'up' : 'down';
      console.log(`[${nrc}] Change: ${prev} -> ${parsed.seats} (${arrow})`);
      await notify(
        `NRC ${nrc} seats ${arrow}`,
        `${label}: ${prev} -> ${parsed.seats} cupos disponibles`
      );
    } else {
      console.log(`[${nrc}] No change (${parsed.seats})`);
    }

    state[nrc] = { seats: parsed.seats, name: label, lastChecked: new Date().toISOString() };
  } catch (err) {
    console.error(`[${nrc}] Request failed:`, err.message);
  }
}

async function checkAll() {
  const state = loadState();
  for (const nrc of NRC_LIST) {
    await checkOne(nrc, state);
    await new Promise(r => setTimeout(r, 2000)); // polite delay between requests
  }
  saveState(state);
}

async function main() {
  if (NRC_LIST.length === 0) {
    console.error('No NRCs configured in NRC_LIST (.env). Exiting.');
    process.exit(1);
  }

  console.log(`Tracking NRCs: ${NRC_LIST.join(', ')}`);
  console.log(`Checking every ${CHECK_INTERVAL_MS / 60000} minute(s).`);

  await checkAll();
  setInterval(checkAll, CHECK_INTERVAL_MS);
}

main();
