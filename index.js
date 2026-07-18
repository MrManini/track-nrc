require('dotenv').config();
const axios = require('axios');
const cheerio = require('cheerio');
const http = require('http'); // Added for Render health check

// Keep state in memory since a Render background service stays up continuously
let memoryState = {}; 

const CHECK_INTERVAL_MINUTES = parseInt(process.env.CHECK_INTERVAL_MINUTES || '5', 10);
const CHECK_INTERVAL_MS = CHECK_INTERVAL_MINUTES * 60 * 1000;
const NRC_LIST = (process.env.NRC_LIST || '').split(',').map(s => s.trim()).filter(Boolean);
const NTFY_TOPIC = process.env.NTFY_TOPIC;
const BASE_URL = 'https://guayacan02.uninorte.edu.co/4PL1CACI0N35/registro/resultado_nrc1.php';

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
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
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
    console.log('[notify skipped]', title, '-', message);
    return;
  }
  try {
    await axios.post(`https://ntfy.sh/${NTFY_TOPIC}`, message, {
      headers: { 'Title': title, 'Priority': 'high' }, // High priority triggers instant push
    });
  } catch (err) {
    console.error('Failed to send ntfy notification:', err.message);
  }
}

async function checkOne(nrc) {
  try {
    const html = await fetchNRC(nrc);
    const parsed = parseResult(html);

    if (!parsed) {
      console.warn(`[${nrc}] Could not find seat count. Check your PERIODO_CODE.`);
      return;
    }

    const prev = memoryState[nrc]?.seats;
    const label = parsed.name || nrc;

    if (prev === undefined) {
      console.log(`[${nrc}] Initialized — "${label}": ${parsed.seats} cupos`);
    } else if (prev !== parsed.seats) {
      const arrow = parsed.seats > prev ? '⬆️ up' : '⬇️ down';
      console.log(`[${nrc}] Change detected: ${prev} -> ${parsed.seats}`);
      await notify(
        `Cupos Cambiaron para ${nrc}!`,
        `${label}: Pasó de ${prev} a ${parsed.seats} cupos disponibles.`
      );
    } else {
      console.log(`[${nrc}] No change (${parsed.seats})`);
    }

    memoryState[nrc] = { seats: parsed.seats, name: label };
  } catch (err) {
    console.error(`[${nrc}] Request failed:`, err.message);
  }
}

async function checkAll() {
  console.log(`--- Starting check cycle: ${new Date().toLocaleTimeString()} ---`);
  for (const nrc of NRC_LIST) {
    await checkOne(nrc);
    await new Promise(r => setTimeout(r, 2000));
  }
}

async function main() {
  if (NRC_LIST.length === 0) {
    console.error('No NRCs configured in NRC_LIST. Exiting.');
    process.exit(1);
  }

  // Create dummy server so Render knows your app is alive and healthy
  const port = process.env.PORT || 3000;
  http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('Bot is running smoothly.');
  }).listen(port, () => {
    console.log(`Health check server listening on port ${port}`);
  });

  console.log(`Tracking NRCs: ${NRC_LIST.join(', ')}`);
  await checkAll();
  setInterval(checkAll, CHECK_INTERVAL_MS);
}

main();
